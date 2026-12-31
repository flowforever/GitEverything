#![deny(unsafe_code)]
//! Private isolated Component worker foundation. Not linked into the app.
#[cfg(target_os="macos")]
#[allow(unsafe_code)]
mod macos_xpc_ffi;
mod protocol;
mod runtime;
mod supervisor;
mod snapshot_wire;
mod user_mode_wire;

pub use protocol::{digest, read_request, read_response, write_request, write_response, Identity, Request, Response, Status, MAX_COMPONENT, MAX_INPUT, MAX_OUTPUT, MAX_FRAME_REQUEST};
pub use supervisor::{execute_worker, execute_worker_with_spawn_signal, WorkerIdentity};
pub use runtime::execute_component;
pub use runtime::user_mode_host::run_user_mode_host;
