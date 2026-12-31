//! Stable directory identity for the private immutable Git broker only.
//! Holds the original directory open and compares fresh handle identity at
//! each operation boundary. No filesystem path or OS identifier is published
//! to the extension. This does NOT pin Git child's cwd to an OS handle.
use super::{fail, BrokerError, BrokerResult, ErrorCode};
use std::{fs::{self, File}, path::{Component, Path, PathBuf}};

fn stale() -> BrokerError {
    fail(ErrorCode::StaleContext, "Exact local Git checkout identity changed or is unavailable.")
}
fn plain(meta: &fs::Metadata) -> BrokerResult<()> {
    if crate::extensions::package::plain_dir(meta) { Ok(()) } else { Err(stale()) }
}

/// Do not silently resolve a redirected approved path into a different
/// repository. Windows permits ordinary disk-letter/prefix spelling only.
pub(super) fn canonical_directory(path: &Path) -> BrokerResult<PathBuf> {
    if !path.is_absolute() || path.as_os_str().len() > 4096 ||
        path.components().any(|part| matches!(part, Component::ParentDir | Component::CurDir)) {
        return Err(stale());
    }
    #[cfg(windows)]
    {
        use std::path::Prefix;
        let Some(Component::Prefix(prefix)) = path.components().next() else { return Err(stale()); };
        let drive=match prefix.kind(){
            Prefix::Disk(letter)|Prefix::VerbatimDisk(letter)=>letter,
            _=>return Err(stale()),
        };
        // Disk-letter spelling alone does not exclude a mapped network drive.
        // Refuse remote/unknown volumes before inspecting directory names.
        let root=[drive as u16,58,92,0];
        // SAFETY: one fixed NUL-terminated DOS drive root.
        let kind=unsafe{windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(root.as_ptr())};
        if !local_drive_kind(kind){return Err(stale());}
    }
    plain(&fs::symlink_metadata(path).map_err(|_| stale())?)?;
    let canonical = fs::canonicalize(path).map_err(|_| stale())?;
    #[cfg(unix)]
    if canonical != path { return Err(stale()); }
    #[cfg(windows)]
    if !same_windows_path(&canonical, path) { return Err(stale()); }
    Ok(canonical)
}

#[cfg(windows)]
fn local_drive_kind(kind:u32)->bool{
    // Microsoft GetDriveTypeW: removable (2), fixed (3), RAM disk (6).
    // Unknown, absent, remote, and optical media are denied.
    matches!(kind,2|3|6)
}
#[cfg(windows)]
fn same_windows_path(a: &Path, b: &Path) -> bool {
    // Both must use an actual local disk; simplify only the Win32 verbatim
    // prefix. Components preserve case-insensitive spelling and delimiters.
    use std::os::windows::ffi::OsStrExt;
    let a = dunce::simplified(a);
    let b = dunce::simplified(b);
    let mut ac = a.components();
    let mut bc = b.components();
    loop {
        match (ac.next(), bc.next()) {
            (None, None) => return true,
            (Some(x), Some(y)) => {
                let fold=|c:u16| if (65..=90).contains(&c) { c+32 } else { c };
                if !x.as_os_str().encode_wide().map(fold).eq(y.as_os_str().encode_wide().map(fold)) {
                    return false;
                }
            }
            _ => return false,
        }
    }
}

#[cfg(unix)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct DirectoryId { device: u64, inode: u64 }
#[cfg(unix)]
fn directory_id(file: &File) -> BrokerResult<DirectoryId> {
    use std::os::unix::fs::MetadataExt;
    let meta = file.metadata().map_err(|_| stale())?;
    plain(&meta)?;
    let id = DirectoryId { device: meta.dev(), inode: meta.ino() };
    if id.inode == 0 { return Err(stale()); }
    Ok(id)
}
#[cfg(unix)]
fn open_chain(path: &Path) -> BrokerResult<File> {
    // Reuse the reviewed openat(O_NOFOLLOW|O_DIRECTORY) walk from package
    // verification. No mutable worktree bytes are interpreted.
    crate::extensions::package::open_directory_chain(path).map_err(|_| stale())
}

#[cfg(windows)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct DirectoryId { volume: u64, file: [u8; 16] }
#[cfg(windows)]
fn directory_id(file: &File) -> BrokerResult<DirectoryId> {
    use std::{ffi::c_void, mem::{size_of, MaybeUninit}, os::windows::io::AsRawHandle};
    use windows_sys::Win32::Storage::FileSystem::{FILE_ID_INFO, FileIdInfo, GetFileInformationByHandleEx};
    plain(&file.metadata().map_err(|_| stale())?)?;
    let mut info = MaybeUninit::<FILE_ID_INFO>::uninit();
    // SAFETY: borrowed live directory handle and one exactly sized writable
    // FILE_ID_INFO buffer. Consume initialized bytes only on Win32 success.
    if unsafe { GetFileInformationByHandleEx(file.as_raw_handle(), FileIdInfo,
        info.as_mut_ptr().cast::<c_void>(), size_of::<FILE_ID_INFO>() as u32) } == 0 {
        return Err(stale());
    }
    let info = unsafe { info.assume_init() };
    let id = DirectoryId { volume: info.VolumeSerialNumber, file: info.FileId.Identifier };
    // Never fall back to path or legacy 64-bit file index. Unsupported
    // filesystems or unavailable full identity are denied.
    if id.volume == 0 || id.file == [0; 16] { return Err(stale()); }
    Ok(id)
}
#[cfg(windows)]
pub(super) fn check_handle_path(file: &File, path: &Path) -> BrokerResult<()> {
    use std::{ffi::OsString, os::windows::{ffi::OsStringExt, io::AsRawHandle}};
    use windows_sys::Win32::Storage::FileSystem::GetFinalPathNameByHandleW;
    let mut buffer = vec![0_u16; 32768];
    // SAFETY: live borrowed file handle and exact writable UTF-16 capacity.
    let count = unsafe { GetFinalPathNameByHandleW(file.as_raw_handle(),
        buffer.as_mut_ptr(), buffer.len() as u32, 0) };
    if count == 0 || count as usize >= buffer.len() { return Err(stale()); }
    let actual = PathBuf::from(OsString::from_wide(&buffer[..count as usize]));
    if !same_windows_path(&actual, path) { return Err(stale()); }
    Ok(())
}
#[cfg(windows)]
fn open_chain(path: &Path) -> BrokerResult<File> {
    use std::{fs::OpenOptions, os::windows::fs::OpenOptionsExt, path::Prefix};
    use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE};
    let mut components = path.components();
    let Some(Component::Prefix(prefix)) = components.next() else { return Err(stale()); };
    if !matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) { return Err(stale()); }
    let Some(root @ Component::RootDir) = components.next() else { return Err(stale()); };
    let mut current = PathBuf::from(prefix.as_os_str());
    current.push(root.as_os_str());
    let open_one = |path: &Path| -> BrokerResult<File> {
        let file = OpenOptions::new().read(true)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            // Do not hold a delete-deny lock on a user's active Worktree.
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
            .open(path).map_err(|_| stale())?;
        plain(&file.metadata().map_err(|_| stale())?)?;
        check_handle_path(&file, path)?;
        Ok(file)
    };
    let mut final_file = open_one(&current)?;
    // Each prefix is opened as a non-reparse final component, and the actual
    // opened path is checked. A later recheck repeats the entire walk.
    for part in components {
        let Component::Normal(name) = part else { return Err(stale()); };
        current.push(name);
        final_file = open_one(&current)?;
    }
    Ok(final_file)
}

#[cfg(not(any(unix, windows)))]
compile_error!("Native immutable Git directory identity requires Unix or Windows.");

pub(super) struct ExactDirectory {
    path: PathBuf,
    held: File,
    id: DirectoryId,
}
impl ExactDirectory {
    pub(super) fn capture(path: &Path) -> BrokerResult<Self> {
        let path = canonical_directory(path)?;
        let held = open_chain(&path)?;
        let id = directory_id(&held)?;
        let result = Self { path, held, id };
        result.verify()?;
        Ok(result)
    }
    pub(super) fn path(&self) -> &Path { &self.path }
    #[cfg(any(unix,windows))]
    pub(super) fn held_file(&self) -> &File { &self.held }
    pub(super) fn verify(&self) -> BrokerResult<()> {
        if canonical_directory(&self.path)? != self.path || directory_id(&self.held)? != self.id {
            return Err(stale());
        }
        let current = open_chain(&self.path)?;
        if directory_id(&current)? != self.id { return Err(stale()); }
        Ok(())
    }
}
pub(super) struct CheckoutDirectories {
    pub(super) checkout: ExactDirectory,
    pub(super) common: ExactDirectory,
}
impl CheckoutDirectories {
    pub(super) fn capture(checkout: &Path, common: &Path) -> BrokerResult<Self> {
        let result = Self { checkout: ExactDirectory::capture(checkout)?, common: ExactDirectory::capture(common)? };
        result.verify()?;
        Ok(result)
    }
    pub(super) fn verify(&self) -> BrokerResult<()> {
        self.checkout.verify()?;
        self.common.verify()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replaced_same_path_directory_is_not_original_identity() {
        let temp = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(temp.path()).unwrap();
        let old = root.join("approved");
        let moved = root.join("moved");
        fs::create_dir(&old).unwrap();
        let identity = ExactDirectory::capture(&old).unwrap();
        fs::rename(&old, &moved).unwrap();
        fs::create_dir(&old).unwrap();
        assert!(identity.verify().is_err());
        assert!(ExactDirectory::capture(&old).is_ok());
    }
    #[cfg(windows)]
    #[test]
    fn mapped_remote_unknown_and_optical_volumes_fail_closed(){
        for kind in [0,1,4,5,7]{assert!(!local_drive_kind(kind));}
        for kind in [2,3,6]{assert!(local_drive_kind(kind));}
    }
    #[cfg(unix)]
    #[test]
    fn redirected_ancestor_is_refused_even_if_final_dir_and_original_id_match() {
        use std::os::unix::fs::symlink;
        let temp = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(temp.path()).unwrap();
        let parent = root.join("parent");
        let old = parent.join("approved");
        let moved = root.join("moved");
        fs::create_dir_all(&old).unwrap();
        let identity = ExactDirectory::capture(&old).unwrap();
        fs::rename(&parent, &moved).unwrap();
        symlink(&moved, &parent).unwrap();
        assert!(fs::symlink_metadata(&old).unwrap().is_dir());
        assert!(identity.verify().is_err());
        assert!(ExactDirectory::capture(&old).is_err());
    }
}
