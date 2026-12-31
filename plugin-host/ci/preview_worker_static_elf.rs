// Standalone read-only adapter around the *unchanged* app ELF parser.
// This process inspects a held FD supplied by the candidate producer;
// neither this shim nor the producer executes the Worker bytes.
use std::io::SeekFrom;
const MAX_BINARY:u64=256*1024*1024;
#[derive(Clone,Copy)] enum Arch{X86_64,Aarch64}
#[derive(Debug)] enum ProvenanceError{StaticImageProfileUnavailable}
type Result<T>=std::result::Result<T,ProvenanceError>;
#[path="../../src-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs"]
mod static_elf;
fn main(){
    use std::{fs::File,os::fd::FromRawFd};
    let args:Vec<String>=std::env::args().collect();
    assert_eq!(args.len(),5);
    let fd:i32=args[1].parse().expect("held fd");assert!(fd>=3);
    let bytes:u64=args[2].parse().expect("exact length");
    let arch=match args[3].as_str(){"x86_64"=>Arch::X86_64,"aarch64"=>Arch::Aarch64,_=>panic!("foreign target")};
    let page:u64=args[4].parse().expect("exact page");
    let mut file=unsafe{File::from_raw_fd(fd)};
    let meta=file.metadata().expect("held metadata");
    assert!(meta.is_file()&&meta.len()==bytes);
    static_elf::inspect(&mut file,bytes,arch,page).expect("strict app static ELF parser rejected candidate");
    assert_eq!(file.metadata().expect("held metadata").len(),bytes);
    println!("strict-existing-static-elf-layout-ok");
}
