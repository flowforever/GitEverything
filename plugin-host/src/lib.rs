#![forbid(unsafe_code)]
//! Private isolated Component worker foundation. Not linked into the app.
mod protocol;
mod runtime;
mod supervisor;

pub use protocol::{digest, read_request, read_response, write_request, write_response, Identity, Request, Response, Status, MAX_COMPONENT, MAX_INPUT, MAX_OUTPUT, MAX_FRAME_REQUEST};
pub use supervisor::{execute_worker, execute_worker_with_spawn_signal, WorkerIdentity};
pub use runtime::execute_component;
