//! ABI2 immutable snapshot wire data only. This codec does NOT authorize
//! execution, prove a trusted peer, allocate a worker, or mint a capability.
//! The two native crates intentionally share byte-identical implementations.
//! The existing ABI1 GEWASM1Q/R protocol and worker main remain unchanged.
#![allow(dead_code)]
use ring::digest::{digest as ring_digest,SHA256};
use std::io::{self,Read,Write};

const REQUEST_MAGIC:[u8;8]=*b"GEWASM2Q";
const RESPONSE_MAGIC:[u8;8]=*b"GEWASM2R";
const COMPONENT_MAGIC:[u8;8]=*b"\0asm\x0d\0\x01\0";
const MAX_COMPONENT:usize=1024*1024;
const MAX_SNAPSHOT:usize=64*1024;
const MAX_OUTPUT:usize=64*1024;
pub(crate) const MAX_REQUEST_FRAME:usize=8+16+16+16+32+32+32+4+4+MAX_COMPONENT+MAX_SNAPSHOT;
pub(crate) const MAX_RESPONSE_FRAME:usize=8+16+16+16+32+32+32+1+4+MAX_OUTPUT;

pub(crate) fn sha(bytes:&[u8])->[u8;32]{ring_digest(&SHA256,bytes).as_ref().try_into().expect("SHA256 width")}
fn invalid()->io::Error{io::Error::new(io::ErrorKind::InvalidData,"invalid authorized-snapshot frame")}
fn eof(reader:&mut impl Read)->io::Result<()>{let mut next=[0;1];if reader.read(&mut next)?==0{Ok(())}else{Err(invalid())}}
fn len_read(reader:&mut impl Read,max:usize)->io::Result<usize>{
    let mut raw=[0;4];reader.read_exact(&mut raw)?;let n=u32::from_be_bytes(raw)as usize;if n>max{Err(invalid())}else{Ok(n)}
}
fn len_write(writer:&mut impl Write,n:usize,max:usize)->io::Result<()>{
    if n>max{return Err(invalid())}writer.write_all(&(n as u32).to_be_bytes())
}
fn bytes_read(reader:&mut impl Read,n:usize)->io::Result<Vec<u8>>{let mut bytes=vec![0;n];reader.read_exact(&mut bytes)?;Ok(bytes)}

/// Opaque identity data, NOT a capability. Nonces are native-minted by a real
/// owner/transport controller; receiving matching wire fields grants nothing.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(crate) struct FrameIdentity{
    pub(crate) run:[u8;16],pub(crate) generation:[u8;16],pub(crate) lease_nonce:[u8;16],
    pub(crate) component_sha:[u8;32],pub(crate) input_sha:[u8;32],pub(crate) snapshot_sha:[u8;32],
}
impl FrameIdentity{
    pub(crate) fn new(run:[u8;16],generation:[u8;16],lease_nonce:[u8;16],component_sha:[u8;32],snapshot_sha:[u8;32])->io::Result<Self>{
        let v=Self{run,generation,lease_nonce,component_sha,input_sha:sha(&[]),snapshot_sha};
        if v.valid(){Ok(v)}else{Err(invalid())}
    }
    fn valid(self)->bool{
        self.run!=[0;16]&&self.generation!=[0;16]&&self.lease_nonce!=[0;16]&&
        self.component_sha!=[0;32]&&self.snapshot_sha!=[0;32]&&self.input_sha==sha(&[])
    }
    fn read(reader:&mut impl Read)->io::Result<Self>{
        let mut v=Self{run:[0;16],generation:[0;16],lease_nonce:[0;16],component_sha:[0;32],input_sha:[0;32],snapshot_sha:[0;32]};
        reader.read_exact(&mut v.run)?;reader.read_exact(&mut v.generation)?;reader.read_exact(&mut v.lease_nonce)?;
        reader.read_exact(&mut v.component_sha)?;reader.read_exact(&mut v.input_sha)?;reader.read_exact(&mut v.snapshot_sha)?;
        if v.valid(){Ok(v)}else{Err(invalid())}
    }
    fn write(self,writer:&mut impl Write)->io::Result<()>{
        if !self.valid(){return Err(invalid())}
        writer.write_all(&self.run)?;writer.write_all(&self.generation)?;writer.write_all(&self.lease_nonce)?;
        writer.write_all(&self.component_sha)?;writer.write_all(&self.input_sha)?;writer.write_all(&self.snapshot_sha)
    }
}
/// Wire request is inert data, with no authority or public serialization.
/// No raw bytes Debug or serde is exposed; only native code can read it.
pub(crate) struct SnapshotRequest{identity:FrameIdentity,component:Vec<u8>,snapshot:Vec<u8>}
impl SnapshotRequest{
    pub(crate) fn new(identity:FrameIdentity,component:Vec<u8>,snapshot:Vec<u8>)->io::Result<Self>{
        let v=Self{identity,component,snapshot};
        if v.valid(){Ok(v)}else{Err(invalid())}
    }
    fn valid(&self)->bool{
        self.identity.valid()&&self.component.len()<=MAX_COMPONENT&&self.snapshot.len()<=MAX_SNAPSHOT&&
        self.component.starts_with(&COMPONENT_MAGIC)&&sha(&self.component)==self.identity.component_sha&&sha(&self.snapshot)==self.identity.snapshot_sha
    }
    pub(crate) fn identity(&self)->FrameIdentity{self.identity}
    pub(crate) fn snapshot(&self)->&[u8]{&self.snapshot}
    pub(crate) fn into_parts(self)->(FrameIdentity,Vec<u8>,Vec<u8>){(self.identity,self.component,self.snapshot)}
}
pub(crate) fn write_request(mut writer:impl Write,request:&SnapshotRequest)->io::Result<()>{
    if !request.valid(){return Err(invalid())}
    writer.write_all(&REQUEST_MAGIC)?;request.identity.write(&mut writer)?;
    len_write(&mut writer,request.component.len(),MAX_COMPONENT)?;len_write(&mut writer,request.snapshot.len(),MAX_SNAPSHOT)?;
    writer.write_all(&request.component)?;writer.write_all(&request.snapshot)
}
pub(crate) fn read_request(mut reader:impl Read)->io::Result<SnapshotRequest>{
    let mut magic=[0;8];reader.read_exact(&mut magic)?;if magic!=REQUEST_MAGIC{return Err(invalid())}
    let identity=FrameIdentity::read(&mut reader)?;let cn=len_read(&mut reader,MAX_COMPONENT)?;let sn=len_read(&mut reader,MAX_SNAPSHOT)?;
    let component=bytes_read(&mut reader,cn)?;let snapshot=bytes_read(&mut reader,sn)?;eof(&mut reader)?;
    SnapshotRequest::new(identity,component,snapshot)
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
#[repr(u8)]
pub(crate) enum SnapshotStatus{Ok=0,InvalidRequest=1,IncompatibleAbi=2,ImportDenied=3,GuestTrap=4,GuestTimeout=5,ResponseTooLarge=6,FuelExhausted=11}
impl SnapshotStatus{
    fn read(n:u8)->io::Result<Self>{match n{
        0=>Ok(Self::Ok),1=>Ok(Self::InvalidRequest),2=>Ok(Self::IncompatibleAbi),3=>Ok(Self::ImportDenied),4=>Ok(Self::GuestTrap),
        5=>Ok(Self::GuestTimeout),6=>Ok(Self::ResponseTooLarge),11=>Ok(Self::FuelExhausted),_=>Err(invalid())}}
}
/// Bounded raw response is not a UI result. Core must independently verify
/// owner, private pipe/cleanup, current registry/context and typed output.
pub(crate) struct SnapshotResponse{identity:FrameIdentity,status:SnapshotStatus,output:Vec<u8>}
impl SnapshotResponse{
    pub(crate) fn new(identity:FrameIdentity,status:SnapshotStatus,output:Vec<u8>)->io::Result<Self>{
        let v=Self{identity,status,output};if v.valid(){Ok(v)}else{Err(invalid())}
    }
    fn valid(&self)->bool{
        self.identity.valid()&&self.output.len()<=MAX_OUTPUT&&(self.status==SnapshotStatus::Ok||self.output.is_empty())
    }
    pub(crate) fn identity(&self)->FrameIdentity{self.identity}
    pub(crate) fn status(&self)->SnapshotStatus{self.status}
    pub(crate) fn into_parts(self)->(FrameIdentity,SnapshotStatus,Vec<u8>){(self.identity,self.status,self.output)}
}
pub(crate) fn write_response(mut writer:impl Write,response:&SnapshotResponse)->io::Result<()>{
    if !response.valid(){return Err(invalid())}
    writer.write_all(&RESPONSE_MAGIC)?;response.identity.write(&mut writer)?;writer.write_all(&[response.status as u8])?;
    len_write(&mut writer,response.output.len(),MAX_OUTPUT)?;writer.write_all(&response.output)
}
pub(crate) fn read_response(mut reader:impl Read,expected:FrameIdentity)->io::Result<SnapshotResponse>{
    let mut magic=[0;8];reader.read_exact(&mut magic)?;if magic!=RESPONSE_MAGIC{return Err(invalid())}
    let identity=FrameIdentity::read(&mut reader)?;if identity!=expected{return Err(invalid())}
    let mut status=[0;1];reader.read_exact(&mut status)?;let status=SnapshotStatus::read(status[0])?;
    let n=len_read(&mut reader,MAX_OUTPUT)?;if status!=SnapshotStatus::Ok&&n!=0{return Err(invalid())}
    let output=bytes_read(&mut reader,n)?;eof(&mut reader)?;SnapshotResponse::new(identity,status,output)
}

#[cfg(test)]
mod tests{
    use super::*;
    fn hex(bytes:&[u8])->String{bytes.iter().map(|b|format!("{b:02x}")).collect::<Vec<_>>().join("")}
    fn fixture()->SnapshotRequest{
        let component=COMPONENT_MAGIC.to_vec();let snapshot=b"actual bounded synthetic snapshot".to_vec();
        let id=FrameIdentity::new([1;16],[2;16],[3;16],sha(&component),sha(&snapshot)).unwrap();
        SnapshotRequest::new(id,component,snapshot).unwrap()
    }
    #[test]
    fn snapshot_wire_exact_shared_frame_and_no_abi1_confusion(){
        let request=fixture();let expected=request.identity();let mut bytes=Vec::new();write_request(&mut bytes,&request).unwrap();
        assert_eq!(&bytes[..8],b"GEWASM2Q");
        assert_eq!(hex(&sha(&bytes)),"8216086ee5815bef3759f4e8e0a6c24a8cc5e2d459cd73ab65c6713cd58f4e8e");
        assert_eq!(bytes.len(),8+48+96+8+8+request.snapshot().len());
        let parsed=read_request(bytes.as_slice()).unwrap();assert_eq!(parsed.identity(),expected);assert_eq!(parsed.snapshot(),request.snapshot());
        let response=SnapshotResponse::new(expected,SnapshotStatus::Ok,b"bounded response".to_vec()).unwrap();
        let mut raw=Vec::new();write_response(&mut raw,&response).unwrap();assert_eq!(&raw[..8],b"GEWASM2R");
        assert_eq!(hex(&sha(&raw)),"02307a6c11dda739dac09617a8ba8e8b7a0224554963acf48614b2f00179a0f5");
        assert_eq!(read_response(raw.as_slice(),expected).unwrap().into_parts().2,b"bounded response");
        bytes[..8].copy_from_slice(b"GEWASM1Q");assert!(read_request(bytes.as_slice()).is_err());
        raw[..8].copy_from_slice(b"GEWASM1R");assert!(read_response(raw.as_slice(),expected).is_err());
    }
    #[test]
    fn snapshot_wire_rejects_digest_mismatch_bounds_trailing_wrong_owner_and_failure_bytes(){
        let request=fixture();let expected=request.identity();let mut frame=Vec::new();write_request(&mut frame,&request).unwrap();
        for at in [56,88,120,frame.len()-1]{let mut wrong=frame.clone();wrong[at]^=1;assert!(read_request(wrong.as_slice()).is_err());}
        let mut trailing=frame.clone();trailing.push(0);assert!(read_request(trailing.as_slice()).is_err());
        let mut oversized=frame.clone();oversized[152..156].copy_from_slice(&((MAX_COMPONENT+1)as u32).to_be_bytes());assert!(read_request(oversized.as_slice()).is_err());
        for n in [0,7,8,151,159,frame.len()-1]{assert!(read_request(&frame[..n]).is_err());}
        let response=SnapshotResponse::new(expected,SnapshotStatus::Ok,vec![1]).unwrap();let mut raw=Vec::new();write_response(&mut raw,&response).unwrap();
        for wrong in [FrameIdentity{run:[4;16],..expected},FrameIdentity{generation:[4;16],..expected},FrameIdentity{lease_nonce:[4;16],..expected},FrameIdentity{snapshot_sha:[4;32],..expected}]{
            assert!(read_response(raw.as_slice(),wrong).is_err());
        }
        let mut bad=raw.clone();bad[152]=3;assert!(read_response(bad.as_slice(),expected).is_err());
        let mut bad=raw.clone();bad[152]=7;assert!(read_response(bad.as_slice(),expected).is_err());
        let mut bad=raw;bad.push(0);assert!(read_response(bad.as_slice(),expected).is_err());
        assert!(SnapshotResponse::new(expected,SnapshotStatus::GuestTrap,vec![1]).is_err());
    }
}
