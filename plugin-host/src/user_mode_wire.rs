//! Separate, bounded user-mode worker pipe protocol. No authority from frames:
//! only the native Core caller validates the active grant and operation.
use std::io::{self,Read,Write};
use crate::{MAX_FRAME_REQUEST,MAX_OUTPUT};

const MAGIC:[u8;8]=*b"GEUMRPC1";
pub const USER_MODE_MAX_CALLS:u32=16;
pub const USER_MODE_MAX_REQUEST:usize=64*1024;
pub const USER_MODE_MAX_REPLY:usize=256*1024+1;
const FINAL_MAX:usize=8+16+16+32+32+1+4+MAX_OUTPUT;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
#[repr(u8)]
pub enum UserModeFrameKind{Initial=1,Call=2,Reply=3,Final=4}
impl UserModeFrameKind{
    fn parse(value:u8)->io::Result<Self>{
        match value{1=>Ok(Self::Initial),2=>Ok(Self::Call),3=>Ok(Self::Reply),4=>Ok(Self::Final),_=>Err(invalid())}
    }
    fn len_limit(self)->usize{
        match self{Self::Initial=>MAX_FRAME_REQUEST,Self::Call=>USER_MODE_MAX_REQUEST,Self::Reply=>USER_MODE_MAX_REPLY,Self::Final=>FINAL_MAX}
    }
    fn sequence_valid(self,sequence:u32)->bool{
        match self{Self::Initial=>sequence==0,Self::Call|Self::Reply=>(1..=USER_MODE_MAX_CALLS).contains(&sequence),Self::Final=>sequence<=USER_MODE_MAX_CALLS}
    }
}
#[derive(Debug,PartialEq,Eq)]
pub struct UserModeFrame{
    pub kind:UserModeFrameKind,pub run:[u8;16],pub sequence:u32,pub payload:Vec<u8>,
}
fn invalid()->io::Error{io::Error::new(io::ErrorKind::InvalidData,"invalid user-mode worker frame")}
fn validate(kind:UserModeFrameKind,run:[u8;16],sequence:u32,len:usize)->io::Result<()>{
    if run==[0;16]||!kind.sequence_valid(sequence)||len==0||len>kind.len_limit(){return Err(invalid())}
    Ok(())
}
/// Reads exactly one bounded frame; does not require EOF, unlike fixed ABI1.
pub fn read_user_mode_frame(mut reader:impl Read)->io::Result<UserModeFrame>{
    let mut magic=[0;8];reader.read_exact(&mut magic)?;
    if magic!=MAGIC{return Err(invalid())}
    let mut kind=[0;1];reader.read_exact(&mut kind)?;let kind=UserModeFrameKind::parse(kind[0])?;
    let mut run=[0;16];reader.read_exact(&mut run)?;
    let mut sequence=[0;4];reader.read_exact(&mut sequence)?;let sequence=u32::from_be_bytes(sequence);
    let mut len=[0;4];reader.read_exact(&mut len)?;let len=u32::from_be_bytes(len) as usize;
    validate(kind,run,sequence,len)?;
    let mut payload=vec![0;len];reader.read_exact(&mut payload)?;
    Ok(UserModeFrame{kind,run,sequence,payload})
}
pub fn write_user_mode_frame(mut writer:impl Write,frame:&UserModeFrame)->io::Result<()>{
    validate(frame.kind,frame.run,frame.sequence,frame.payload.len())?;
    let len=u32::try_from(frame.payload.len()).map_err(|_|invalid())?;
    writer.write_all(&MAGIC)?;writer.write_all(&[frame.kind as u8])?;writer.write_all(&frame.run)?;
    writer.write_all(&frame.sequence.to_be_bytes())?;writer.write_all(&len.to_be_bytes())?;
    writer.write_all(&frame.payload)?;writer.flush()
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn user_mode_frames_are_sequential_bounded_and_no_eof_required(){
        let a=UserModeFrame{kind:UserModeFrameKind::Call,run:[1;16],sequence:1,payload:b"{}".to_vec()};
        let b=UserModeFrame{kind:UserModeFrameKind::Reply,run:[1;16],sequence:1,payload:vec![0,123,125]};
        let mut bytes=Vec::new();write_user_mode_frame(&mut bytes,&a).unwrap();write_user_mode_frame(&mut bytes,&b).unwrap();
        let mut reader=bytes.as_slice();assert_eq!(read_user_mode_frame(&mut reader).unwrap(),a);assert_eq!(read_user_mode_frame(&mut reader).unwrap(),b);assert!(reader.is_empty());
        for (kind,run,sequence,len) in [(UserModeFrameKind::Call,[0;16],1,1),(UserModeFrameKind::Call,[1;16],0,1),
            (UserModeFrameKind::Initial,[1;16],1,1),(UserModeFrameKind::Reply,[1;16],17,1),
            (UserModeFrameKind::Call,[1;16],1,USER_MODE_MAX_REQUEST+1)]{
            assert!(write_user_mode_frame(Vec::new(),&UserModeFrame{kind,run,sequence,payload:vec![1;len]}).is_err());
        }
        let mut bad=bytes.clone();bad[29..33].copy_from_slice(&u32::MAX.to_be_bytes());assert!(read_user_mode_frame(bad.as_slice()).is_err());
        assert!(read_user_mode_frame(&bytes[..bytes.len().min(20)]).is_err());
    }
}
