// Inert template rendered with the exact canonical Core parser path; this is
// not a launcher, verifier of machine code, or substitute for deployment.
mod extensions {
    pub mod broker {
        pub mod worker_provenance {
            pub mod linux_image {
                use std::fs::File;
                use std::io::SeekFrom;
                use std::os::unix::fs::MetadataExt;
                const MAX_BINARY: u64 = 256 * 1024 * 1024;
                #[derive(Clone, Copy, Debug, PartialEq, Eq)]
                enum Arch { X86_64, Aarch64 }
                #[derive(Clone, Copy, Debug, PartialEq, Eq)]
                enum ProvenanceError { StaticImageProfileUnavailable }
                type Result<T> = std::result::Result<T, ProvenanceError>;
                #[path = "@PARSER@"]
                mod static_elf;
                pub fn inspect_fd(fd: i32, bytes: u64, page: u64) -> bool {
                    use std::os::fd::FromRawFd;
                    if fd <= 2 { return false; }
                    // Only the inherited, held, read-only descriptor passed by
                    // the Python parent, never reopen by filesystem name.
                    let mut file = unsafe { File::from_raw_fd(fd) };
                    let Ok(before) = file.metadata() else { return false };
                    if !before.is_file() || before.nlink() != 1 || before.len() != bytes { return false; }
                    if static_elf::inspect(&mut file, bytes, Arch::X86_64, page).is_err() { return false; }
                    let Ok(after) = file.metadata() else { return false };
                    let key = |m: &std::fs::Metadata| (m.dev(),m.ino(),m.uid(),m.gid(),m.mode(),m.nlink(),m.len(),m.mtime(),m.mtime_nsec(),m.ctime(),m.ctime_nsec());
                    key(&before) == key(&after)
                }
            }
        }
    }
}
fn main() {
    let args: Vec<_> = std::env::args().collect();
    if args.len() != 4 { std::process::exit(2); }
    let fd = args[1].parse::<i32>().unwrap_or(-1);
    let bytes = args[2].parse::<u64>().unwrap_or(0);
    let page = args[3].parse::<u64>().unwrap_or(0);
    if !extensions::broker::worker_provenance::linux_image::inspect_fd(fd,bytes,page) {
        std::process::exit(1);
    }
    println!("unchanged-Core-static-ELF-shape-accepted");
}
