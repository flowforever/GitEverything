//! Fixed C/XPC shim boundary. Only the independently signed macOS helper
//! calls this function; no exported Tauri/renderer/native plugin API. Exact
//! bounded Worker protocol and same Wasmtime runtime, no path/provider.
use crate::{read_request,write_response,execute_component,MAX_FRAME_REQUEST};
use crate::protocol::MAX_FRAME_RESPONSE;
use std::{io::Cursor,panic::{catch_unwind,AssertUnwindSafe}};
/// # Safety
/// Trusted helper C shim owns valid, non-overlapping buffers for the exact
/// specified lengths. This is not a safe API for a component or renderer.
/// Return 0 on any invalid frame/output or failure; never partial bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ge_worker_xpc_execute(input:*const u8,n:usize,output:*mut u8,capacity:usize)->usize{
    if input.is_null()||output.is_null()||n==0||n>MAX_FRAME_REQUEST||capacity!=MAX_FRAME_RESPONSE{return 0;}
    let a=input as usize;let b=output as usize;
    let Some(ae)=a.checked_add(n) else{return 0;};let Some(be)=b.checked_add(capacity) else{return 0;};
    if a<be&&b<ae{return 0;}
    // Safety: caller C shim owns exact nonoverlapping buffers for this call.
    let bytes=unsafe{std::slice::from_raw_parts(input,n)};
    let result=catch_unwind(AssertUnwindSafe(||{
        let req=read_request(Cursor::new(bytes)).ok()?;
        let response=execute_component(&req);let mut encoded=Vec::with_capacity(MAX_FRAME_RESPONSE);
        write_response(&mut encoded,&response).ok()?;
        if encoded.is_empty()||encoded.len()>capacity{return None;}
        Some(encoded)
    }));
    let Ok(Some(encoded))=result else{return 0;};
    unsafe{std::ptr::copy_nonoverlapping(encoded.as_ptr(),output,encoded.len());}
    encoded.len()
}
#[cfg(test)]
mod tests{
    use super::*;
    use crate::{digest,read_response,write_request,Request,Status};
    #[test]
    fn xpc_ffi_exact_fixed_component_and_rejected_bad_frame(){
        let component=wat::parse_str(include_str!("../tests/fixtures/echo.wat")).unwrap();
        let req=Request::new([1;16],[2;16],digest(&component),component,b"bounded synthetic XPC frame".to_vec()).unwrap();let mut frame=Vec::new();write_request(&mut frame,&req).unwrap();
        let mut out=vec![0u8;MAX_FRAME_RESPONSE];let n=unsafe{ge_worker_xpc_execute(frame.as_ptr(),frame.len(),out.as_mut_ptr(),out.len())};
        assert!(n>0);let response=read_response(Cursor::new(&out[..n]),req.identity()).unwrap();assert_eq!(response.status,Status::Ok);assert_eq!(response.output,b"bounded synthetic XPC frame");
        let invalid=b"invalid";assert_eq!(unsafe{ge_worker_xpc_execute(invalid.as_ptr(),invalid.len(),out.as_mut_ptr(),out.len())},0);
        assert_eq!(unsafe{ge_worker_xpc_execute(std::ptr::null(),0,out.as_mut_ptr(),out.len())},0);
    }
}
