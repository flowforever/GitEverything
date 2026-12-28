//! Fixed no-std Rust guest, canonical ABI for isolated-transform@1.0.0.
//! One invocation per store. The example intentionally uses no WASI or
//! allocator imports; a confined worker later componentizes the compiled
//! core module against the exact checked-in WIT. Not a host executable.
#![no_std]
#![cfg_attr(not(target_arch="wasm32"), allow(dead_code))]
#[cfg(not(target_arch="wasm32"))]
compile_error!("This reference is a wasm32-unknown-unknown guest only");

const MAX:usize=65536;
static mut INPUT:[u8;MAX]=[0;MAX];
static mut OUTPUT:[u8;MAX]=[0;MAX];
static mut RESULT:[u32;2]=[0;2];

#[panic_handler]
fn panic(_:&core::panic::PanicInfo<'_>)->! { core::arch::wasm32::unreachable() }

#[unsafe(export_name="abi-version")]
pub extern "C" fn abi_version()->u32 {1}

// Canonical lowering of the one list<u8> parameter into our fixed input
// buffer. No arbitrary foreign pointer, dynamic heap or realloc growth.
#[unsafe(no_mangle)]
pub extern "C" fn cabi_realloc(old:u32,old_size:u32,align:u32,new_size:u32)->u32 {
    if old!=0 || old_size!=0 || align!=1 || new_size as usize>MAX {
        core::arch::wasm32::unreachable()
    }
    if new_size==0 {return 0}
    core::ptr::addr_of_mut!(INPUT).cast::<u8>() as u32
}

#[unsafe(export_name="run")]
pub extern "C" fn run(ptr:u32,len:u32)->u32 {
    let source=core::ptr::addr_of!(INPUT).cast::<u8>();
    let target=core::ptr::addr_of_mut!(OUTPUT).cast::<u8>();
    let result=core::ptr::addr_of_mut!(RESULT).cast::<u32>();
    if len as usize>MAX || (len>0 && ptr!=source as u32) {
        core::arch::wasm32::unreachable()
    }
    // SAFETY: exact own static pointers, checked length, non-overlapping
    // input/output and one single-threaded invocation. No host pointer access.
    // Deliberately non-echo transform gives an independent Rust result oracle.
    unsafe {
        for i in 0..len as usize { target.add(i).write(source.add(i).read() ^ 0xa5); }
        result.write(if len==0 {0} else {target as u32});
        result.add(1).write(len);
    }
    result as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn cabi_post_run(ptr:u32) {
    if ptr!=core::ptr::addr_of!(RESULT).cast::<u32>() as u32 {
        core::arch::wasm32::unreachable()
    }
}
