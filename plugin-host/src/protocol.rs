//! One request and one response over private pipes. No paths, shell strings,
//! credentials, grants, local resource handles, or arbitrary protocol extras.
use ring::digest::{digest as ring_digest, SHA256};
use std::io::{self, Read, Write};

const REQUEST_MAGIC: &[u8;8] = b"GEWASM1Q";
const RESPONSE_MAGIC: &[u8;8] = b"GEWASM1R";
const COMPONENT_MAGIC: &[u8;8] = b"\0asm\x0d\0\x01\0";
pub const MAX_COMPONENT:usize=1024*1024;
pub const MAX_INPUT:usize=64*1024;
pub const MAX_OUTPUT:usize=64*1024;
pub const MAX_FRAME_RESPONSE:usize=8+16+16+32+32+1+4+MAX_OUTPUT;
pub const MAX_FRAME_REQUEST:usize=8+16+16+32+32+4+4+MAX_COMPONENT+MAX_INPUT;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
#[repr(u8)]
pub enum Status {
    Ok=0, InvalidRequest=1, IncompatibleAbi=2, ImportDenied=3, GuestTrap=4,
    GuestTimeout=5, ResponseTooLarge=6, Cancelled=7, WorkerTimeout=8,
    WorkerFailed=9, InvalidResponse=10, FuelExhausted=11,
}
impl Status {
    fn from_byte(value:u8)->Option<Self>{
        Some(match value{
            0=>Self::Ok,1=>Self::InvalidRequest,2=>Self::IncompatibleAbi,3=>Self::ImportDenied,
            4=>Self::GuestTrap,5=>Self::GuestTimeout,6=>Self::ResponseTooLarge,
            7=>Self::Cancelled,8=>Self::WorkerTimeout,9=>Self::WorkerFailed,10=>Self::InvalidResponse,11=>Self::FuelExhausted,
            _=>return None,
        })
    }
    fn worker_allowed(self)->bool{
        matches!(self,Self::Ok|Self::InvalidRequest|Self::IncompatibleAbi|Self::ImportDenied|Self::GuestTrap|Self::GuestTimeout|Self::ResponseTooLarge|Self::FuelExhausted)
    }
}
pub fn digest(bytes:&[u8])->[u8;32]{
    let mut out=[0;32];
    out.copy_from_slice(ring_digest(&SHA256,bytes).as_ref());
    out
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub struct Identity {
    pub run_id:[u8;16],
    pub generation:[u8;16],
    pub component_digest:[u8;32],
    pub input_digest:[u8;32],
}
impl Identity {
    fn valid(self)->bool{self.run_id!=[0;16]&&self.generation!=[0;16]}
    fn read(reader:&mut impl Read)->io::Result<Self>{
        let mut out=Self{run_id:[0;16],generation:[0;16],component_digest:[0;32],input_digest:[0;32]};
        reader.read_exact(&mut out.run_id)?;reader.read_exact(&mut out.generation)?;
        reader.read_exact(&mut out.component_digest)?;reader.read_exact(&mut out.input_digest)?;
        if !out.valid(){return Err(invalid());}
        Ok(out)
    }
    fn write(self,writer:&mut impl Write)->io::Result<()>{
        if !self.valid(){return Err(invalid());}
        writer.write_all(&self.run_id)?;writer.write_all(&self.generation)?;
        writer.write_all(&self.component_digest)?;writer.write_all(&self.input_digest)
    }
}
#[derive(Debug,Clone)]
pub struct Request {
    identity:Identity,
    component:Vec<u8>,
    input:Vec<u8>,
}
impl Request {
    // expected_component_digest must come from the Core's verified immutable
    // package bytes, never from an untrusted plugin-supplied authorization.
    pub fn new(run_id:[u8;16],generation:[u8;16],expected_component_digest:[u8;32],
               component:Vec<u8>,input:Vec<u8>)->Result<Self,Status>{
        if component.len()>MAX_COMPONENT||input.len()>MAX_INPUT{return Err(Status::InvalidRequest);}
        let identity=Identity{run_id,generation,component_digest:expected_component_digest,input_digest:digest(&input)};
        let req=Self{identity,component,input};
        if !req.valid(){return Err(Status::InvalidRequest);}
        Ok(req)
    }
    fn valid(&self)->bool{
        self.identity.valid()&&self.component.len()<=MAX_COMPONENT&&self.input.len()<=MAX_INPUT&&
        self.component.starts_with(COMPONENT_MAGIC)&&
        digest(&self.component)==self.identity.component_digest&&digest(&self.input)==self.identity.input_digest
    }
    pub fn identity(&self)->Identity{self.identity}
    pub(crate) fn component(&self)->&[u8]{&self.component}
    pub(crate) fn input(&self)->&[u8]{&self.input}
}
#[derive(Debug,Clone,PartialEq,Eq)]
pub struct Response{
    pub identity:Identity,
    pub status:Status,
    pub output:Vec<u8>,
}
impl Response{
    pub(crate) fn failure(identity:Identity,status:Status)->Self{
        Self{identity,status,output:Vec::new()}
    }
}
fn invalid()->io::Error{io::Error::new(io::ErrorKind::InvalidData,"invalid worker frame")}
fn read_len(reader:&mut impl Read,limit:usize)->io::Result<usize>{
    let mut size=[0;4];reader.read_exact(&mut size)?;
    let len=u32::from_be_bytes(size) as usize;
    if len>limit{return Err(invalid());}
    Ok(len)
}
fn write_len(writer:&mut impl Write,len:usize,limit:usize)->io::Result<()>{
    if len>limit{return Err(invalid());}
    writer.write_all(&(len as u32).to_be_bytes())
}
fn finish_read(reader:&mut impl Read)->io::Result<()>{
    let mut next=[0;1];
    if reader.read(&mut next)?!=0{return Err(invalid());}
    Ok(())
}
pub fn read_request(mut reader:impl Read)->io::Result<Request>{
    let mut magic=[0;8];reader.read_exact(&mut magic)?;
    if &magic!=REQUEST_MAGIC{return Err(invalid());}
    let identity=Identity::read(&mut reader)?;
    let component_len=read_len(&mut reader,MAX_COMPONENT)?;
    let input_len=read_len(&mut reader,MAX_INPUT)?;
    let mut component=vec![0;component_len];let mut input=vec![0;input_len];
    reader.read_exact(&mut component)?;reader.read_exact(&mut input)?;finish_read(&mut reader)?;
    let request=Request{identity,component,input};
    if !request.valid(){return Err(invalid());}
    Ok(request)
}
pub fn write_request(mut writer:impl Write,request:&Request)->io::Result<()>{
    if !request.valid(){return Err(invalid());}
    writer.write_all(REQUEST_MAGIC)?;request.identity.write(&mut writer)?;
    write_len(&mut writer,request.component.len(),MAX_COMPONENT)?;
    write_len(&mut writer,request.input.len(),MAX_INPUT)?;
    writer.write_all(&request.component)?;writer.write_all(&request.input)?;writer.flush()
}
pub fn read_response(mut reader:impl Read,expected:Identity)->io::Result<Response>{
    let mut magic=[0;8];reader.read_exact(&mut magic)?;
    if &magic!=RESPONSE_MAGIC{return Err(invalid());}
    let identity=Identity::read(&mut reader)?;
    if identity!=expected{return Err(invalid());}
    let mut code=[0;1];reader.read_exact(&mut code)?;
    let status=Status::from_byte(code[0]).ok_or_else(invalid)?;
    if !status.worker_allowed(){return Err(invalid());}
    let len=read_len(&mut reader,MAX_OUTPUT)?;
    if status!=Status::Ok&&len!=0{return Err(invalid());}
    let mut output=vec![0;len];reader.read_exact(&mut output)?;finish_read(&mut reader)?;
    Ok(Response{identity,status,output})
}
pub fn write_response(mut writer:impl Write,response:&Response)->io::Result<()>{
    if response.output.len()>MAX_OUTPUT||!response.status.worker_allowed()||(response.status!=Status::Ok&&!response.output.is_empty()){
        return Err(invalid());
    }
    writer.write_all(RESPONSE_MAGIC)?;response.identity.write(&mut writer)?;
    writer.write_all(&[response.status as u8])?;write_len(&mut writer,response.output.len(),MAX_OUTPUT)?;
    writer.write_all(&response.output)?;writer.flush()
}
