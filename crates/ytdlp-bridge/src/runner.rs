use crate::{job::Context, Error, Progress, Stage};
use process_wrap::std::*;
use std::{
    io::{BufRead, BufReader, Read},
    path::Path,
    process::{Command, Stdio},
    sync::mpsc::{self, RecvTimeoutError, SyncSender},
    thread,
    time::Duration,
};

pub(crate) enum Mode {
    Version,
    Probe,
    Download,
}
const MAX_JSON: usize = 8 * 1024 * 1024;
const MAX_LINE: usize = 64 * 1024;
const MAX_OUTPUT: usize = 32 * 1024 * 1024;

struct Line {
    stdout: bool,
    data: Vec<u8>,
}
fn drain(reader: impl Read, stdout: bool, max: usize, tx: SyncSender<Result<Line, Error>>) {
    let mut input = BufReader::new(reader);
    loop {
        let mut data = Vec::new();
        let n = (&mut input)
            .take(max as u64 + 1)
            .read_until(b'\n', &mut data);
        let result = match n {
            Ok(0) => return,
            Ok(n) if n > max => Err(Error::OutputLimit),
            Ok(_) => Ok(Line { stdout, data }),
            Err(e) => Err(e.into()),
        };
        let failed = result.is_err();
        if tx.send(result).is_err() || failed {
            return;
        }
    }
}

#[derive(Default)]
struct Response {
    payload: Option<String>,
    bytes: usize,
    diagnostic: Option<&'static str>,
}
impl Response {
    fn accept(&mut self, line: Line, mode: &Mode, ctx: &Context) -> Result<(), Error> {
        self.bytes += line.data.len();
        if self.bytes > MAX_OUTPUT {
            return Err(Error::OutputLimit);
        }
        let text = String::from_utf8_lossy(&line.data);
        let text = text.trim();
        if text.is_empty() {
            return Ok(());
        }
        match mode {
            Mode::Version if line.stdout && self.payload.is_none() => {
                self.payload = Some(text.chars().take(160).collect());
                return Ok(());
            }
            Mode::Probe if line.stdout => {
                if self.payload.is_some() {
                    return Err(Error::ProtocolError);
                }
                self.payload = Some(text.to_owned());
                return Ok(());
            }
            Mode::Download => {
                if let Some(json) = text.strip_prefix("FILE:") {
                    if self.payload.is_some() {
                        return Err(Error::InvalidOutput);
                    }
                    self.payload = Some(json.to_owned());
                    return Ok(());
                }
                for (prefix, stage) in [
                    ("PROGRESS:", Stage::Downloading),
                    ("PROCESS:", Stage::Processing),
                ] {
                    if let Some(json) = text.strip_prefix(prefix) {
                        let mut p: Progress =
                            serde_json::from_str(json).map_err(|_| Error::ProtocolError)?;
                        p.stage = stage;
                        ctx.emit(p);
                        return Ok(());
                    }
                }
            }
            _ => {}
        }
        // Only fixed descriptions cross the boundary. Raw logs may contain
        // signed media URLs, request headers, cookies or local file names.
        for (hint, label) in [
            (
                "Requested format is not available",
                "requested format unavailable",
            ),
            ("Unsupported URL", "unsupported site or URL"),
            ("HTTP Error 403", "HTTP 403"),
            ("HTTP Error 404", "HTTP 404"),
            ("no such option", "unsupported command line option"),
            ("Sign in", "authentication required"),
            ("is not available", "media unavailable"),
        ] {
            if text.contains(hint) {
                self.diagnostic = Some(label);
                break;
            }
        }
        Ok(())
    }
}

pub(crate) fn run(
    mut cmd: Command,
    mode: Mode,
    ctx: &Context,
    tool: &'static str,
) -> Result<String, Error> {
    ctx.check()?;
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut wrap = CommandWrap::from(cmd);
    #[cfg(unix)]
    wrap.wrap(ProcessGroup::leader());
    #[cfg(windows)]
    wrap.wrap(CreationFlags(0x0800_0000)).wrap(JobObject);
    let mut child = wrap.spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => Error::MissingTool(tool),
        std::io::ErrorKind::PermissionDenied => Error::IncompatibleTool(tool),
        _ => e.into(),
    })?;
    let stdout = child.stdout().take().expect("piped stdout");
    let stderr = child.stderr().take().expect("piped stderr");
    let mut response = Response::default();
    let status = thread::scope(|scope| {
        let result: Result<_, Error> = (|| {
            let (tx, rx) = mpsc::sync_channel(2);
            let tx_out = tx.clone();
            let max = if matches!(mode, Mode::Probe) {
                MAX_JSON
            } else {
                MAX_LINE
            };
            thread::Builder::new().spawn_scoped(scope, move || drain(stdout, true, max, tx_out))?;
            thread::Builder::new()
                .spawn_scoped(scope, move || drain(stderr, false, MAX_LINE, tx))?;
            // Keep the leader unreaped while descendants still hold a pipe.
            loop {
                ctx.check()?;
                match rx.recv_timeout(Duration::from_millis(20)) {
                    Ok(line) => response.accept(line?, &mode, ctx)?,
                    Err(RecvTimeoutError::Timeout) => continue,
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
            loop {
                ctx.check()?;
                if let Some(status) = child.try_wait()? {
                    return Ok(status);
                }
                thread::sleep(Duration::from_millis(10));
            }
        })();
        if result.is_err() {
            let _ = child.start_kill();
            let _ = child.wait();
        }
        result
    })?;
    if !status.success() {
        if response.diagnostic == Some("unsupported command line option") {
            return Err(Error::IncompatibleTool(tool));
        }
        return Err(Error::ProcessFailed {
            code: status.code(),
            diagnostic: response.diagnostic.unwrap_or("external tool failed"),
        });
    }
    response.payload.ok_or(match mode {
        Mode::Download => Error::InvalidOutput,
        Mode::Version => Error::IncompatibleTool(tool),
        Mode::Probe => Error::ProtocolError,
    })
}

pub(crate) fn tool(
    name: &'static str,
    explicit: Option<&Path>,
) -> Result<std::path::PathBuf, Error> {
    let resolve = |path: &Path| path.canonicalize().ok().filter(|p| p.is_file());
    let found = if let Some(path) = explicit {
        resolve(path)
    } else {
        std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
            .filter(|dir| dir.is_absolute())
            .find_map(|dir| resolve(&dir.join(format!("{name}{}", std::env::consts::EXE_SUFFIX))))
    };
    let path = found.ok_or(Error::MissingTool(name))?;
    #[cfg(windows)]
    if !path
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("exe"))
    {
        return Err(Error::IncompatibleTool(name));
    }
    Ok(path)
}
