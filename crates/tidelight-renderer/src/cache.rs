// One replaceable file for built-in pipelines. No user WGSL or scene data.
use crate::scene;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use wgpu::{AdapterInfo, Device, ErrorFilter, PipelineCache, PipelineCacheDescriptor};

const MAX_BYTES: usize = 16 * 1024 * 1024;
const HEADER: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CacheStatus {
    Memory,
    Saved,
    Loaded,
}

struct Store {
    path: PathBuf,
    key: [u8; 32],
}

impl Store {
    fn open(root: &Path, adapter: &AdapterInfo) -> Option<Self> {
        let id = wgpu::util::pipeline_cache_key(adapter)?;
        let mut hash = Sha256::new();
        for value in [
            "tidelight-v1",
            &id,
            &adapter.name,
            &adapter.driver,
            &adapter.driver_info,
            scene::VERTEX,
            scene::SHADER,
        ] {
            hash.update((value.len() as u64).to_le_bytes());
            hash.update(value.as_bytes());
        }
        let dir = root.join("gpu");
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.recursive(true).create(&dir).ok()?;
        let meta = dir.symlink_metadata().ok()?;
        if !meta.is_dir() || !private(&meta) {
            return None;
        }
        Some(Self {
            path: dir.join("scenes.bin"),
            key: hash.finalize().into(),
        })
    }

    fn read(&self) -> Option<Vec<u8>> {
        let mut options = OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        }
        let meta = self.path.symlink_metadata().ok()?;
        if !meta.is_file() || !private(&meta) || meta.len() > (HEADER + MAX_BYTES) as u64 {
            return None;
        }
        let mut file = options.read(true).open(&self.path).ok()?;
        let mut header = [0; HEADER];
        file.read_exact(&mut header).ok()?;
        if header[..32] != self.key {
            return None;
        }
        let mut bytes = Vec::new();
        file.take(MAX_BYTES as u64 + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        if bytes.is_empty() || bytes.len() > MAX_BYTES || Sha256::digest(&bytes)[..] != header[32..]
        {
            return None;
        }
        Some(bytes)
    }

    fn write(&self, bytes: &[u8]) -> io::Result<()> {
        if bytes.is_empty() || bytes.len() > MAX_BYTES {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let mut temp = tempfile::NamedTempFile::new_in(self.path.parent().unwrap())?;
        temp.write_all(&self.key)?;
        temp.write_all(&Sha256::digest(bytes))?;
        temp.write_all(bytes)?;
        temp.persist(&self.path)?;
        Ok(())
    }
}

#[cfg(unix)]
fn private(meta: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    // SAFETY: geteuid takes no arguments and has no preconditions.
    meta.uid() == unsafe { libc::geteuid() } && meta.mode() & 0o077 == 0
}
#[cfg(not(unix))]
fn private(meta: &fs::Metadata) -> bool {
    !meta.file_type().is_symlink()
}

pub(super) struct DriverCache {
    pub pipeline: PipelineCache,
    store: Store,
    previous: Option<Vec<u8>>,
}

impl DriverCache {
    pub async fn open(device: &Device, adapter: &AdapterInfo, root: &Path) -> Option<Self> {
        let store = Store::open(root, adapter)?;
        let previous = store.read();
        device.push_error_scope(ErrorFilter::Validation);
        // SAFETY: the only writer in the trusted per-app directory is finish(),
        // which persists get_data() unchanged. Check the adapter key, source,
        // driver and checksum before passing bytes to wgpu's own validation.
        let pipeline = unsafe {
            device.create_pipeline_cache(&PipelineCacheDescriptor {
                label: Some("Tidelight built-in scenes"),
                data: previous.as_deref(),
                fallback: true,
            })
        };
        if device.pop_error_scope().await.is_some() {
            return None;
        }
        Some(Self {
            pipeline,
            store,
            previous,
        })
    }

    pub fn finish(self) -> CacheStatus {
        let Some(bytes) = self.pipeline.get_data() else {
            return CacheStatus::Memory;
        };
        if self.previous.as_ref() == Some(&bytes) {
            return CacheStatus::Loaded;
        }
        if self.store.write(&bytes).is_ok() {
            CacheStatus::Saved
        } else {
            CacheStatus::Memory
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wgpu::{Backend, DeviceType};
    fn adapter() -> AdapterInfo {
        AdapterInfo {
            backend: Backend::Vulkan,
            name: "test".into(),
            vendor: 1,
            device: 2,
            device_type: DeviceType::Cpu,
            driver: "mesa".into(),
            driver_info: "1.0".into(),
        }
    }

    #[test]
    fn cache_rejects_changed_adapter_driver_and_invalid_files() {
        let root = tempfile::tempdir().unwrap();
        let mut info = adapter();
        let store = Store::open(root.path(), &info).unwrap();
        assert!(store.read().is_none());
        store.write(b"test envelope").unwrap();
        assert_eq!(store.read().unwrap(), b"test envelope");
        info.driver_info = "2.0".into();
        assert!(Store::open(root.path(), &info).unwrap().read().is_none());
        info = adapter();
        info.device += 1;
        assert!(Store::open(root.path(), &info).unwrap().read().is_none());
        info.backend = Backend::Metal;
        assert!(Store::open(root.path(), &info).is_none());
        info.backend = Backend::Dx12;
        assert!(Store::open(root.path(), &info).is_none());
        assert!(store.write(&[]).is_err());
        assert_eq!(store.read().unwrap(), b"test envelope");
        let file = OpenOptions::new().write(true).open(&store.path).unwrap();
        for size in [40, (MAX_BYTES + HEADER + 1) as u64] {
            file.set_len(size).unwrap();
            assert!(store.read().is_none());
        }
    }

    #[cfg(unix)]
    #[test]
    fn ignores_links_and_non_private_files() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(root.path(), &adapter()).unwrap();
        store.write(b"original").unwrap();
        fs::set_permissions(&store.path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(store.read().is_none());
        fs::set_permissions(&store.path, fs::Permissions::from_mode(0o600)).unwrap();
        let other = root.path().join("other");
        fs::rename(&store.path, &other).unwrap();
        symlink(&other, &store.path).unwrap();
        assert!(store.read().is_none());
        store.write(b"new").unwrap();
        assert!(fs::read(other).unwrap().ends_with(b"original"));
        fs::set_permissions(root.path().join("gpu"), fs::Permissions::from_mode(0o777)).unwrap();
        assert!(Store::open(root.path(), &adapter()).is_none());
    }
}
