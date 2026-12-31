// Test-only native fixture: creates a genuine Shell Link without WScript.Shell.
use std::ffi::OsString;
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
use windows::Win32::Foundation::HANDLE;
use windows::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    GetFileInformationByHandle,
};
use std::path::{Path, PathBuf};
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
    CoUninitialize, IPersistFile, STGM_READ,
};
use windows::Win32::UI::Shell::{IShellLinkW, SLGP_RAWPATH, ShellLink};
use windows::core::{Interface, PCWSTR};

struct Apartment;

impl Apartment {
    fn enter() -> Self {
        // A new dedicated thread holds the COM apartment and all interface objects.
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok() }.unwrap();
        Self
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

fn wide(path: &Path) -> Vec<u16> {
    assert!(path.is_absolute());
    let mut units: Vec<_> = path.as_os_str().encode_wide().collect();
    assert!(!units.contains(&0));
    units.push(0);
    units
}

fn create_link(link: &Path, target: &Path) {
    let link_w = wide(link);
    let target_w = wide(target);
    // The only COM class instantiated is the standard in-process Shell Link.
    unsafe {
        let shell: IShellLinkW =
            CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
        shell.SetPath(PCWSTR(target_w.as_ptr())).unwrap();
        let persist: IPersistFile = shell.cast().unwrap();
        persist.Save(PCWSTR(link_w.as_ptr()), true).unwrap();
    }
}

fn read_link(link: &Path) -> PathBuf {
    let link_w = wide(link);
    let mut output = [0_u16; 260];
    unsafe {
        // Fresh object, not the writer: independently read the saved link.
        let shell: IShellLinkW =
            CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
        let persist: IPersistFile = shell.cast().unwrap();
        persist.Load(PCWSTR(link_w.as_ptr()), STGM_READ).unwrap();
        // GetPath may return S_FALSE with an empty buffer. Reject that below.
        shell
            .GetPath(&mut output, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32)
            .unwrap();
    }
    let end = output.iter().position(|&unit| unit == 0).unwrap();
    assert!(end > 0);
    let observed = PathBuf::from(OsString::from_wide(&output[..end]));
    assert!(observed.is_absolute());
    observed
}

fn file_identity(file: &std::fs::File) -> (u32, u32, u32) {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }.unwrap();
    assert_ne!(info.dwFileAttributes & 0x10, 0); // directory
    assert_eq!(info.dwFileAttributes & 0x400, 0); // not a reparse point
    (info.dwVolumeSerialNumber, info.nFileIndexHigh, info.nFileIndexLow)
}

pub(super) struct DirectoryIdentity {
    file: std::fs::File,
    canonical: PathBuf,
    identity: (u32, u32, u32),
}

pub(super) fn checked_directory(path: &Path) -> DirectoryIdentity {
    let meta = std::fs::symlink_metadata(path).unwrap();
    assert!(meta.is_dir() && (meta.file_attributes() & 0x400) == 0);
    let file = std::fs::OpenOptions::new()
        .access_mode(0)
        .share_mode(7) // read/write/delete sharing; no fixture directory lock
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
        .open(path)
        .unwrap();
    let identity = file_identity(&file);
    let canonical = std::fs::canonicalize(path).unwrap();
    DirectoryIdentity { file, canonical, identity }
}

pub(super) fn assert_same_directory(held: &DirectoryIdentity, current: &Path) {
    let actual = checked_directory(current);
    assert_eq!(actual.canonical, held.canonical);
    assert_eq!(actual.identity, held.identity);
    assert_eq!(file_identity(&held.file), held.identity);
}

pub(super) fn create_verified_directory_shortcut(link: &Path, target: &Path) {
    let canonical_target = checked_directory(target);
    let canonical_parent = checked_directory(link.parent().unwrap());
    assert!(matches!(
        std::fs::symlink_metadata(link),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound
    ));
    let link = link.to_owned();
    let target = target.to_owned();
    std::thread::spawn(move || {
        let _apartment = Apartment::enter();
        create_link(&link, &target);
        let meta = std::fs::symlink_metadata(&link).unwrap();
        assert!(meta.is_file() && (meta.file_attributes() & 0x400) == 0);
        let observed = read_link(&link);
        // Do not stat an unexpected raw path (which could name a foreign location).
        assert_eq!(observed, target);
        assert_same_directory(&canonical_target, &observed);
        assert_same_directory(&canonical_parent, link.parent().unwrap());
    })
    .join()
    .unwrap();
}
