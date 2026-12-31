//! Fixed synthetic typed input and expected result. No arbitrary CLI inputs.
use ge_worktree_status_contract::{synthetic_snapshot,transform,Budget,COMPUTE_STEPS};
use std::io::{self,Write};
fn main()->io::Result<()>{
    if std::env::args_os().count()!=1{return Err(io::Error::other("fixed fixture only"));}
    let request=synthetic_snapshot().encode().expect("fixed snapshot");
    let result=transform(&request,&mut Budget::new(COMPUTE_STEPS)).expect("fixed typed result");
    let mut out=io::stdout().lock();
    for (name,bytes) in [("request",request.as_slice()),("result",result.as_slice())]{
        write!(out,"{name} ")?;for byte in bytes{write!(out,"{byte:02x}")?;}writeln!(out)?;
    }Ok(())
}
