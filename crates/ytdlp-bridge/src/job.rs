use crate::{Error, Progress, Stage};
use async_channel::{bounded, Receiver, Sender};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

#[derive(Clone, Default)]
pub struct CancelHandle(Arc<AtomicBool>);
impl CancelHandle {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Release);
    }
}

/// Latest snapshot only. A slow receiver never blocks the worker.
pub struct Updates(Receiver<Progress>);
impl Updates {
    pub async fn recv(&self) -> Option<Progress> {
        self.0.recv().await.ok()
    }
    pub fn recv_blocking(&self) -> Option<Progress> {
        self.0.recv_blocking().ok()
    }
}
#[must_use = "dropping the job requests cancellation"]
pub struct Job<T> {
    cancel: CancelHandle,
    updates: Receiver<Progress>,
    result: Receiver<Result<T, Error>>,
}
impl<T> Job<T> {
    pub fn cancel_handle(&self) -> CancelHandle {
        self.cancel.clone()
    }
    pub fn progress(&self) -> Updates {
        Updates(self.updates.clone())
    }
    pub fn wait(self) -> Result<T, Error> {
        self.result
            .recv_blocking()
            .map_err(|_| Error::ProtocolError)?
    }
    pub async fn wait_async(self) -> Result<T, Error> {
        self.result.recv().await.map_err(|_| Error::ProtocolError)?
    }
}
impl<T> Drop for Job<T> {
    fn drop(&mut self) {
        self.cancel.cancel();
    }
}
pub(crate) struct Context {
    cancel: CancelHandle,
    deadline: Instant,
    updates: Sender<Progress>,
}
impl Context {
    pub fn check(&self) -> Result<(), Error> {
        if self.cancel.0.load(Ordering::Acquire) {
            return Err(Error::Cancelled);
        }
        if Instant::now() >= self.deadline {
            return Err(Error::Timeout);
        }
        Ok(())
    }
    pub fn emit(&self, progress: Progress) {
        let _ = self.updates.force_send(progress);
    }
    pub fn stage(&self, stage: Stage) {
        self.emit(Progress {
            stage,
            ..Default::default()
        });
    }
}
struct Permit(Arc<AtomicUsize>);
impl Drop for Permit {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}
pub(crate) fn launch<T: Send + 'static>(
    slots: Arc<AtomicUsize>,
    limit: usize,
    timeout: Duration,
    work: impl FnOnce(&Context) -> Result<T, Error> + Send + 'static,
) -> Result<Job<T>, Error> {
    let deadline = Instant::now()
        .checked_add(timeout)
        .ok_or(Error::InvalidOptions("timeout"))?;
    slots
        .fetch_update(Ordering::AcqRel, Ordering::Acquire, |n| {
            (n < limit).then_some(n + 1)
        })
        .map_err(|_| Error::Busy)?;
    let permit = Permit(slots);
    let (send, result) = bounded(1);
    let (tx, updates) = bounded(1);
    let cancel = CancelHandle::default();
    let ctx = Context {
        cancel: cancel.clone(),
        deadline,
        updates: tx,
    };
    std::thread::Builder::new()
        .name("ytdlp-bridge".into())
        .spawn(move || {
            let outcome = work(&ctx);
            if outcome.is_ok() {
                ctx.stage(Stage::Finished);
            }
            drop(ctx);
            drop(permit);
            let _ = send.try_send(outcome);
        })?;
    Ok(Job {
        cancel,
        updates,
        result,
    })
}
