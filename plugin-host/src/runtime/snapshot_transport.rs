//! Private ABI2 worker wire entry. Not registered in public stdio or IPC.
//! Parsed frames alone never confer execution authority; the caller must
//! supply an independently held affine native grant and exact lease nonce.
use super::{authorized_snapshot::SnapshotGrant,execute_component_with_snapshot};
use crate::{snapshot_wire as wire,Request,Status};
use std::io;

#[allow(dead_code)]
pub(crate) struct WireSnapshotGrant{identity:wire::FrameIdentity,grant:SnapshotGrant}
#[cfg(test)]
impl WireSnapshotGrant{
    fn fixture(identity:wire::FrameIdentity,grant:SnapshotGrant)->Self{Self{identity,grant}}
}
fn denied()->io::Error{io::Error::new(io::ErrorKind::PermissionDenied,"snapshot wire authorization denied")}
fn worker_status(status:Status)->io::Result<wire::SnapshotStatus>{
    use wire::SnapshotStatus as S;
    Ok(match status{
        Status::Ok=>S::Ok,Status::InvalidRequest=>S::InvalidRequest,Status::IncompatibleAbi=>S::IncompatibleAbi,
        Status::ImportDenied=>S::ImportDenied,Status::GuestTrap=>S::GuestTrap,Status::GuestTimeout=>S::GuestTimeout,
        Status::ResponseTooLarge=>S::ResponseTooLarge,Status::FuelExhausted=>S::FuelExhausted,
        _=>return Err(denied()),
    })
}
/// Same one-shot runtime, but behind a separate exact native-held lease.
/// No worker main/stdio switch is introduced. Grant is uninhabited outside
/// tests until a separately authenticated native issuer is deployed.
#[allow(dead_code)]
pub(crate) fn execute_authorized_snapshot_wire(raw:&[u8],authority:WireSnapshotGrant)->io::Result<Vec<u8>>{
    if raw.len()>wire::MAX_REQUEST_FRAME{return Err(denied())}
    let frame=wire::read_request(raw)?;
    if frame.identity()!=authority.identity||
        !authority.grant.matches_snapshot(frame.snapshot(),authority.identity.snapshot_sha){return Err(denied())}
    let (identity,component,_snapshot)=frame.into_parts();
    // The exact grant's request identity is checked AGAIN at runtime before
    // any component compilation or host-call permission is enabled.
    let request=Request::new(identity.run,identity.generation,identity.component_sha,component,vec![]).map_err(|_|denied())?;
    if request.identity().input_digest!=identity.input_sha{return Err(denied())}
    let answer=execute_component_with_snapshot(&request,authority.grant);
    if answer.identity!=request.identity(){return Err(denied())}
    let response=wire::SnapshotResponse::new(identity,worker_status(answer.status)?,answer.output)?;
    let mut out=Vec::new();wire::write_response(&mut out,&response)?;Ok(out)
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::digest;
    use std::time::{Duration,Instant};
    fn fixture()->(wire::FrameIdentity,Vec<u8>,Vec<u8>,Vec<u8>){
        let component=wat::parse_str(include_str!("../../tests/fixtures/authorized-snapshot.wat")).unwrap();
        let snapshot=b"actual native-owned immutable fixture".to_vec();
        let id=wire::FrameIdentity::new([1;16],[2;16],[3;16],digest(&component),digest(&snapshot)).unwrap();
        let frame=wire::SnapshotRequest::new(id,component.clone(),snapshot.clone()).unwrap();
        let mut raw=Vec::new();wire::write_request(&mut raw,&frame).unwrap();(id,component,snapshot,raw)
    }
    fn grant(id:wire::FrameIdentity,component:Vec<u8>,snapshot:Vec<u8>)->WireSnapshotGrant{
        let request=Request::new(id.run,id.generation,id.component_sha,component,vec![]).unwrap();
        WireSnapshotGrant::fixture(id,SnapshotGrant::fixture(request.identity(),digest(&snapshot),snapshot,Instant::now()+Duration::from_secs(10)))
    }
    #[test]
    fn actual_authorized_abi2_wire_roundtrip_requires_same_native_held_lease(){
        let (id,component,snapshot,raw)=fixture();
        let bytes=execute_authorized_snapshot_wire(&raw,grant(id,component.clone(),snapshot.clone())).unwrap();
        let result=wire::read_response(bytes.as_slice(),id).unwrap();assert_eq!(result.status(),wire::SnapshotStatus::Ok);
        assert_eq!(result.into_parts().2,snapshot);
        let wrong=wire::FrameIdentity{lease_nonce:[9;16],..id};
        assert!(execute_authorized_snapshot_wire(&raw,grant(wrong,component.clone(),snapshot.clone())).is_err());
        let wrong=wire::FrameIdentity{generation:[9;16],..id};
        assert!(execute_authorized_snapshot_wire(&raw,grant(wrong,component.clone(),snapshot.clone())).is_err());
        let mut changed=raw.clone();*changed.last_mut().unwrap()^=1;
        assert!(execute_authorized_snapshot_wire(&changed,grant(id,component,snapshot)).is_err());
    }
}
