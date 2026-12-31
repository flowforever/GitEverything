//! Exact first-party Linux pure-transform mode. No compiler dependencies.
//! The trusted, pinned binary finishes startup before this function, installs
//! an irreversible kernel allowlist, and only then accepts host snapshot bytes.
//! Not a generic sandbox for arbitrary native binaries or other same-UID code.
use ge_worktree_status_contract::{transform,Budget,COMPUTE_STEPS,REQUEST_SIZE,RESPONSE_SIZE};
use core::ffi::{c_int,c_long,c_ulong,c_void};
#[repr(C)]
#[derive(Clone,Copy)]
struct Filter{code:u16,jt:u8,jf:u8,k:u32}
#[repr(C)]
struct Program{len:u16,filter:*const Filter}
unsafe extern "C"{
    fn prctl(option:c_int,...)->c_int;
    fn syscall(number:c_long,...)->c_long;
    fn read(fd:c_int,buf:*mut c_void,n:usize)->isize;
    fn write(fd:c_int,buf:*const c_void,n:usize)->isize;
    fn _exit(code:c_int)->!;
}
// Linux UAPI audit.h, seccomp.h, filter.h and unistd.h for these
// two explicitly little-endian ABIs only.
#[cfg(target_arch="x86_64")]
const ABI:(u32,u32,u32,u32,u32,c_long)=(0xc000003e,0,1,60,231,317);
#[cfg(target_arch="aarch64")]
const ABI:(u32,u32,u32,u32,u32,c_long)=(0xc00000b7,63,64,93,94,277);
const KILL:u32=0x80000000;
const ALLOW:u32=0x7fff0000;
const READY:[u8;8]=*b"GEWTSBX1";
const fn load(offset:u32)->Filter{Filter{code:0x20,jt:0,jf:0,k:offset}}
const fn equal(k:u32,jt:u8,jf:u8)->Filter{Filter{code:0x15,jt,jf,k}}
const fn ret(k:u32)->Filter{Filter{code:6,jt:0,jf:0,k}}
const fn rules()->[Filter;18]{
    let(arch,r,w,e,eg,_)=ABI;
    [load(4),equal(arch,1,0),ret(KILL),
    load(0),equal(r,0,4),load(16),equal(0,0,1),ret(ALLOW),ret(KILL),
    equal(w,0,4),load(16),equal(1,0,1),ret(ALLOW),ret(KILL),
    equal(e,2,0),equal(eg,1,0),ret(KILL),ret(ALLOW)]
}
fn seal()->bool{
    // SAFETY: fixed no-new-privs arguments; sock_fprog points at the fixed
    // BPF array for the duration of this syscall. TSYNC must succeed;
    // no fallback to a per-thread-only filter or weaker policy.
    let filter=rules();let program=Program{len:18,filter:filter.as_ptr()};
    unsafe{prctl(38,1 as c_ulong,0 as c_ulong,0 as c_ulong,0 as c_ulong)==0&&
        syscall(ABI.5,1 as c_ulong,1 as c_ulong,&program as *const Program)==0}
}
fn read_all(bytes:&mut[u8])->bool{
    let mut offset=0;
    while offset<bytes.len(){
        let n=unsafe{read(0,bytes[offset..].as_mut_ptr().cast(),bytes.len()-offset)};
        if n<=0||n as usize>bytes.len()-offset{return false}
        offset+=n as usize;
    }true
}
fn write_all(bytes:&[u8])->bool{
    let mut offset=0;
    while offset<bytes.len(){
        let n=unsafe{write(1,bytes[offset..].as_ptr().cast(),bytes.len()-offset)};
        if n<=0||n as usize>bytes.len()-offset{return false}
        offset+=n as usize;
    }true
}
pub(super) fn run()->!{
    // Fixed stack-only state, no Rust runtime cleanup, allocation, filesystem,
    // networking, subprocess, clock or library calls after the kernel seal
    // beyond raw read/write and exit. Any unexpected syscall kills this child.
    let mut input=[0u8;REQUEST_SIZE];let mut extra=[0u8;1];
    let good=seal()&&write_all(&READY)&&read_all(&mut input)&&
        unsafe{read(0,extra.as_mut_ptr().cast(),1)==0};
    if !good{unsafe{_exit(2)}}
    let Ok(result):Result<[u8;RESPONSE_SIZE],_>=transform(&input,&mut Budget::new(COMPUTE_STEPS))else{unsafe{_exit(2)}};
    unsafe{_exit(if write_all(&result){0}else{2})}
}
#[cfg(test)]
mod tests{
    use super::*;
    fn eval(arch:u32,n:u32,fd:u32)->u32{
        let mut a=0;let mut pc=0;let filter=rules();
        for _ in 0..filter.len(){
            let f=filter[pc];pc+=1;
            match f.code{0x20=>a=match f.k{0=>n,4=>arch,16=>fd,_=>panic!("unknown load")},
                0x15=>pc+=if a==f.k{f.jt}else{f.jf} as usize,
                6=>return f.k,_=>panic!("unknown opcode")}
        }panic!("filter must terminate")
    }
    #[test]fn only_fixed_fds_and_exit_allowed(){
        let(a,r,w,e,eg,_)=ABI;
        for n in 0..1024{for fd in [0,1,2,u32::MAX]{
            assert_eq!(eval(a,n,fd),if (n==r&&fd==0)||(n==w&&fd==1)||n==e||n==eg{ALLOW}else{KILL});
        }}
        assert_eq!(eval(a^1,r,0),KILL);
        assert_eq!(eval(a,0x40000000|r,0),KILL);
    }
}
