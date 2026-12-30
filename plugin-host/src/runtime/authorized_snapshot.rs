//! Private ABI2 capability: an affine, already-authorized immutable snapshot.
//! No path, account, endpoint, host process, live repository reference or
//! authority from a guest/request frame. Production issuance remains closed.
use crate::{digest,Identity,Request,Status,MAX_INPUT};
use std::time::{Duration,Instant};

pub(super) const IMPORT_NAME:&str="giteverything:extension/authorized-snapshot@1.0.0";
const MAX_GRANT:Duration=Duration::from_secs(10);
/// This intentionally cannot be constructed by production code. The future
/// authenticated native issuer must independently validate the exact installed
/// executable, approved snapshot and run, held worker/OS boundary and an
/// affine one-time authorization. Never convert a renderer or request frame.
#[allow(dead_code)]
pub(crate) struct SnapshotGrant{
    identity:Identity,expected_snapshot_digest:[u8;32],bytes:Vec<u8>,expires:Instant,
    #[cfg(not(test))]
    _missing_native_issuer:std::convert::Infallible,
}
impl SnapshotGrant{
    /// Exact immutable copy equality from an independently held grant, never
    /// a grant constructed from the transport. The wire's lease nonce is
    /// checked separately by its native transport authorization.
    pub(super) fn matches_snapshot(&self,bytes:&[u8],expected:[u8;32])->bool{
        self.expected_snapshot_digest==expected&&self.bytes.as_slice()==bytes&&digest(bytes)==expected
    }
    pub(super) fn consume(self,request:&Request,now:Instant)->Result<SnapshotState,Status>{
        if self.expires<=now{return Err(Status::GuestTimeout);}
        if self.expires.duration_since(now)>MAX_GRANT||self.identity!=request.identity()||
            self.identity.run_id==[0;16]||self.identity.generation==[0;16]||
            self.identity.component_digest!=digest(request.component())||
            self.identity.input_digest!=digest(request.input())||
            // ABI2 has no unbound args or guest input lowering/realloc phase.
            !request.input().is_empty()||
            self.bytes.len()>MAX_INPUT||self.expected_snapshot_digest==[0;32]||
            digest(&self.bytes)!=self.expected_snapshot_digest{return Err(Status::InvalidRequest);}
        Ok(SnapshotState{bytes:Some(self.bytes),expires:self.expires,running:false,consumed:false,violation:None})
    }
    #[cfg(test)]
    pub(super) fn fixture(identity:Identity,expected_snapshot_digest:[u8;32],bytes:Vec<u8>,expires:Instant)->Self{
        Self{identity,expected_snapshot_digest,bytes,expires}
    }
}
/// Held inside one Wasmtime store. Even a repeated/foreign guest call cannot
/// consume a second snapshot. Denials poison the invocation before output.
pub(super) struct SnapshotState{bytes:Option<Vec<u8>>,expires:Instant,running:bool,consumed:bool,violation:Option<Status>}
impl SnapshotState{
    fn deny<T>(&mut self,status:Status)->Result<T,Status>{
        if self.violation.is_none(){self.violation=Some(status);}
        self.bytes.take();Err(status)
    }
    pub(super) fn begin(&mut self,now:Instant)->Result<(),Status>{
        if self.expires<=now{return self.deny(Status::GuestTimeout);}
        if self.violation.is_some()||self.running||self.consumed{return self.deny(Status::ImportDenied);}
        self.running=true;Ok(())
    }
    pub(super) fn read(&mut self,now:Instant)->Result<Vec<u8>,Status>{
        if self.expires<=now{return self.deny(Status::GuestTimeout);}
        if !self.running||self.consumed||self.violation.is_some(){return self.deny(Status::ImportDenied);}
        let Some(bytes)=self.bytes.take()else{return self.deny(Status::ImportDenied);};
        self.consumed=true;Ok(bytes)
    }
    pub(super) fn finish(&mut self,now:Instant)->Result<(),Status>{
        if self.expires<=now{return self.deny(Status::GuestTimeout);}
        if !self.running||!self.consumed||self.violation.is_some(){return self.deny(Status::ImportDenied);}
        self.running=false;Ok(())
    }
    pub(super) fn violation(&self)->Option<Status>{self.violation}
}

#[cfg(test)]
mod tests{
    use super::*;
    fn req(run:u8,generation:u8,component:Vec<u8>,input:Vec<u8>)->Request{
        Request::new([run;16],[generation;16],digest(&component),component,input).unwrap()
    }
    fn binary()->Vec<u8>{wat::parse_str("(component)").unwrap()}
    fn grant(r:&Request,bytes:Vec<u8>,now:Instant)->SnapshotGrant{
        SnapshotGrant::fixture(r.identity(),digest(&bytes),bytes,now+Duration::from_secs(5))
    }
    #[test]
    fn exact_run_generation_module_input_snapshot_digest_and_expiry_are_independent(){
        let now=Instant::now();let r=req(1,2,binary(),vec![]);let bytes=b"synthetic authorized snapshot".to_vec();
        let variants=[
            req(3,2,binary(),vec![]),req(1,4,binary(),vec![]),
            req(1,2,wat::parse_str("(component (core module))").unwrap(),vec![]),
            req(1,2,binary(),vec![1]),
        ];
        for foreign in variants{assert!(matches!(grant(&r,bytes.clone(),now).consume(&foreign,now),Err(Status::InvalidRequest)));}
        let bad=SnapshotGrant::fixture(r.identity(),digest(b"other"),bytes.clone(),now+Duration::from_secs(1));
        assert!(matches!(bad.consume(&r,now),Err(Status::InvalidRequest)));
        assert!(matches!(SnapshotGrant::fixture(r.identity(),digest(&bytes),bytes.clone(),now).consume(&r,now),Err(Status::GuestTimeout)));
        assert!(matches!(SnapshotGrant::fixture(r.identity(),digest(&bytes),bytes.clone(),now+MAX_GRANT+Duration::from_millis(1)).consume(&r,now),Err(Status::InvalidRequest)));
        assert!(matches!(grant(&r,vec![0;MAX_INPUT+1],now).consume(&r,now),Err(Status::InvalidRequest)));
        let with_args=req(1,2,binary(),vec![1]);assert!(matches!(grant(&with_args,bytes,now).consume(&with_args,now),Err(Status::InvalidRequest)));
    }
    #[test]
    fn pre_run_double_read_missing_read_and_expiry_poison_even_if_guest_returns(){
        let now=Instant::now();let r=req(1,2,binary(),vec![]);
        let mut before=grant(&r,vec![1],now).consume(&r,now).unwrap();
        assert_eq!(before.read(now),Err(Status::ImportDenied));assert_eq!(before.violation(),Some(Status::ImportDenied));assert!(before.begin(now).is_err());
        let mut normal=grant(&r,vec![1,2],now).consume(&r,now).unwrap();normal.begin(now).unwrap();
        assert_eq!(normal.read(now),Ok(vec![1,2]));normal.finish(now).unwrap();assert!(normal.begin(now).is_err());
        let mut duplicate=grant(&r,vec![1],now).consume(&r,now).unwrap();duplicate.begin(now).unwrap();duplicate.read(now).unwrap();
        assert_eq!(duplicate.read(now),Err(Status::ImportDenied));assert_eq!(duplicate.violation(),Some(Status::ImportDenied));assert!(duplicate.finish(now).is_err());
        let mut omitted=grant(&r,vec![],now).consume(&r,now).unwrap();omitted.begin(now).unwrap();assert_eq!(omitted.finish(now),Err(Status::ImportDenied));
        let mut expired=grant(&r,vec![1],now).consume(&r,now).unwrap();expired.begin(now).unwrap();
        assert_eq!(expired.read(now+Duration::from_secs(5)),Err(Status::GuestTimeout));
    }
}
