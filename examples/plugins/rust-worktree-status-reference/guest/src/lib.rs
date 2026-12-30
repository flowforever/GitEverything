//! First-party Rust WASM guest for the same shared Worktree status contract.
//! Exact existing isolated-transform WIT byte ABI; no WASI or host imports.
#![no_std]
#[cfg(not(target_arch="wasm32"))]
compile_error!("Guest must be built for wasm32-unknown-unknown");
use ge_worktree_status_contract::{transform,Budget,COMPUTE_STEPS,REQUEST_SIZE,RESPONSE_SIZE};
static mut INPUT:[u8;REQUEST_SIZE]=[0;REQUEST_SIZE];
static mut OUTPUT:[u8;RESPONSE_SIZE]=[0;RESPONSE_SIZE];
static mut RET:[u32;2]=[0;2];
#[panic_handler]
fn panic(_:&core::panic::PanicInfo<'_>)->!{core::arch::wasm32::unreachable()}
#[unsafe(export_name="abi-version")]
pub extern "C" fn abi_version()->u32{1}
#[unsafe(no_mangle)]
pub extern "C" fn cabi_realloc(old:u32,old_size:u32,align:u32,new_size:u32)->u32{
    if old!=0||old_size!=0||align!=1||new_size as usize!=REQUEST_SIZE{core::arch::wasm32::unreachable();}
    core::ptr::addr_of_mut!(INPUT).cast::<u8>() as u32
}
#[unsafe(export_name="run")]
pub extern "C" fn run(ptr:u32,len:u32)->u32{
    let source=core::ptr::addr_of!(INPUT).cast::<u8>();let dest=core::ptr::addr_of_mut!(OUTPUT).cast::<u8>();let ret=core::ptr::addr_of_mut!(RET).cast::<u32>();
    if len as usize!=REQUEST_SIZE||ptr!=source as u32{core::arch::wasm32::unreachable();}
    // SAFETY: source and dest are distinct own static buffers of exact
    // validated widths; host receives only immutable returned bytes.
    unsafe{
        let input=core::slice::from_raw_parts(source,REQUEST_SIZE);
        let Ok(result)=transform(input,&mut Budget::new(COMPUTE_STEPS)) else{core::arch::wasm32::unreachable()};
        core::ptr::copy_nonoverlapping(result.as_ptr(),dest,RESPONSE_SIZE);
        ret.write(dest as u32);ret.add(1).write(RESPONSE_SIZE as u32);
    }
    ret as u32
}
#[unsafe(no_mangle)]
pub extern "C" fn cabi_post_run(ptr:u32){if ptr!=core::ptr::addr_of!(RET).cast::<u32>() as u32{core::arch::wasm32::unreachable();}}
