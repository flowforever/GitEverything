//! Windows local named-pipe connection-origin observation. The kernel
//! reports the opener PID/session; the host holds a preselected process
//! handle and exact file identity, with a private logon-SID DACL. This does
//! NOT prove a transferred pipe handle's per-message sender or the exact
//! process's loaded PE section. No production endpoint/admission/launch.
#![cfg(windows)]
mod overlapped_io;
pub(in crate::extensions::broker) use overlapped_io::NativeWindowsPeerIo;
use super::git_identity::{ExactDirectory,check_handle_path};
use ring::digest;
use std::{ffi::{c_void,OsString},fs::{File,OpenOptions},io::{Read,Seek,SeekFrom},
    mem::{size_of,MaybeUninit},os::windows::{ffi::OsStringExt,fs::{MetadataExt,OpenOptionsExt},io::{AsRawHandle,FromRawHandle,OwnedHandle}},
    path::{Path,PathBuf},ptr,time::{Duration,Instant,SystemTime}};
use uuid::Uuid;
use windows_sys::Win32::{
    Foundation::{HANDLE,LocalFree,GetLastError,INVALID_HANDLE_VALUE,FILETIME,WAIT_TIMEOUT,ERROR_INSUFFICIENT_BUFFER,
        ERROR_PIPE_CONNECTED,ERROR_PIPE_LISTENING},
    Security::{GetTokenInformation,IsValidSid,IsValidAcl,TokenUser,TokenLogonSid,TokenSessionId,TOKEN_INFORMATION_CLASS,
        TOKEN_USER,TOKEN_GROUPS,TOKEN_QUERY,PSID,ACL,ACE_HEADER,ACCESS_ALLOWED_ACE,GetAce,GetLengthSid,
        GetSecurityDescriptorControl,GetSecurityDescriptorDacl,SECURITY_ATTRIBUTES,PSECURITY_DESCRIPTOR},
    Security::Authorization::{ConvertSidToStringSidW,ConvertStringSecurityDescriptorToSecurityDescriptorW,GetSecurityInfo,SE_FILE_OBJECT},
    Storage::FileSystem::{FILE_ID_INFO,FileIdInfo,FILE_STANDARD_INFO,FileStandardInfo,GetFileInformationByHandleEx,
        FILE_FLAG_OPEN_REPARSE_POINT,FILE_SHARE_READ,FILE_FLAG_FIRST_PIPE_INSTANCE,PIPE_ACCESS_DUPLEX},
    System::{Pipes::{CreateNamedPipeW,ConnectNamedPipe,GetNamedPipeClientProcessId,GetNamedPipeClientSessionId,
        PIPE_TYPE_MESSAGE,PIPE_READMODE_MESSAGE,PIPE_NOWAIT,PIPE_REJECT_REMOTE_CLIENTS},
        Threading::{GetCurrentProcess,GetCurrentProcessId,OpenProcess,OpenProcessToken,GetProcessId,GetProcessTimes,
        QueryFullProcessImageNameW,WaitForSingleObject,PROCESS_QUERY_LIMITED_INFORMATION}},
};
const MAX_IMAGE:u64=256*1024*1024;
const WALL:Duration=Duration::from_secs(10);
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Error{Denied,Unavailable,IdentityChanged,Expired,Closed}
type Result<T>=std::result::Result<T,Error>;
fn handle(raw:HANDLE)->Result<OwnedHandle>{
    if raw.is_null()||raw==INVALID_HANDLE_VALUE{return Err(Error::Unavailable);}
    // SAFETY: every caller passes a newly owned valid non-pseudo handle.
    Ok(unsafe{OwnedHandle::from_raw_handle(raw)})
}
struct Local(*mut c_void);
impl Drop for Local{fn drop(&mut self){if !self.0.is_null(){unsafe{LocalFree(self.0);}}}}
fn wide(s:&str)->Result<Vec<u16>>{
    if s.is_empty()||s.contains('\0')||s.len()>4096{return Err(Error::Denied);}
    Ok(s.encode_utf16().chain(Some(0)).collect())
}
unsafe fn sid_string(sid:PSID)->Result<String>{
    if sid.is_null()||IsValidSid(sid)==0{return Err(Error::Unavailable);}
    let mut text=ptr::null_mut();
    if ConvertSidToStringSidW(sid,&mut text)==0||text.is_null(){return Err(Error::Unavailable);}
    let _owned=Local(text.cast());
    // SAFETY: ConvertSidToStringSidW returns allocated NUL-terminated SID
    // text. Its maximum possible length is bounded by Windows SID format.
    let mut units=Vec::new();
    for i in 0..256{let c=*text.add(i);if c==0{
        let out=String::from_utf16(&units).map_err(|_|Error::Unavailable)?;
        if !out.starts_with("S-1-")||!out.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'S'|b'-')){
            return Err(Error::Unavailable);}
        return Ok(out);
    }units.push(c);}
    Err(Error::Unavailable)
}
fn token_buffer(token:&OwnedHandle,class:TOKEN_INFORMATION_CLASS)->Result<(Vec<usize>,usize)>{
    let mut required=0u32;
    // SAFETY: valid borrowed token, initial size query, then aligned storage
    // exactly bounded. No caller-controlled pointer.
    if unsafe{GetTokenInformation(token.as_raw_handle(),class,ptr::null_mut(),0,&mut required)}!=0||
        unsafe{GetLastError()}!=ERROR_INSUFFICIENT_BUFFER||required==0||required>65536{return Err(Error::Unavailable);}
    let n=required as usize;let mut buf=vec![0usize;n.div_ceil(size_of::<usize>())];let mut used=0;
    if unsafe{GetTokenInformation(token.as_raw_handle(),class,buf.as_mut_ptr().cast(),required,&mut used)}==0||
        used==0||used>required{return Err(Error::Unavailable);}
    Ok((buf,used as usize))
}
#[derive(Debug,Clone,PartialEq,Eq)]
struct Principal{user:String,logon:String,session:u32}
fn principal(process:HANDLE)->Result<Principal>{
    let mut raw=ptr::null_mut();
    // SAFETY: borrowed process handle, one owned output token on success.
    if unsafe{OpenProcessToken(process,TOKEN_QUERY,&mut raw)}==0{return Err(Error::Unavailable);}
    let token=handle(raw)?;
    let (user,n)=token_buffer(&token,TokenUser)?;
    if n<size_of::<TOKEN_USER>(){return Err(Error::Unavailable);}
    let user=unsafe{sid_string((*(user.as_ptr().cast::<TOKEN_USER>())).User.Sid)?};
    let (group,n)=token_buffer(&token,TokenLogonSid)?;
    if n<size_of::<TOKEN_GROUPS>(){return Err(Error::Unavailable);}
    let group=unsafe{&*(group.as_ptr().cast::<TOKEN_GROUPS>())};
    // SE_GROUP_LOGON_ID (0xc0000000), not a user/group SID fallback.
    if group.GroupCount!=1||group.Groups[0].Attributes&0xc0000000!=0xc0000000{return Err(Error::Unavailable);}
    let logon=unsafe{sid_string(group.Groups[0].Sid)?};
    if !logon.starts_with("S-1-5-5-"){return Err(Error::Denied);}
    let (session,n)=token_buffer(&token,TokenSessionId)?;
    if n!=size_of::<u32>(){return Err(Error::Unavailable);}
    let session=unsafe{*(session.as_ptr().cast::<u32>())};
    Ok(Principal{user,logon,session})
}
// Current host process only, not a renderer-selected account or PID.
pub(super) fn current_host_principal()->std::result::Result<(String,String,u32),&'static str>{
    // SAFETY: current-process pseudo handle, never closed by principal().
    let p=principal(unsafe{GetCurrentProcess()}).map_err(|_|"native local account unavailable")?;
    if p.session==0{return Err("native interactive account unavailable")}
    Ok((p.user,p.logon,p.session))
}
// User-level local provider profile root only. This checks the actual
// held directory DACL and current interactive principal, without editing
// permissions or claiming hostile same-user/administrator confinement.
fn local_profile_sid_allowed(sid:&str,host:&Principal)->bool{
    sid==host.user||sid==host.logon||matches!(sid,"S-1-5-18"|"S-1-5-32-544")
}
fn verify_local_directory_acl(directory:&ExactDirectory,p:&Principal)->Result<()>{
    directory.verify().map_err(|_|Error::IdentityChanged)?;
    verify_local_file_acl(directory.held_file(),p)?;
    directory.verify().map_err(|_|Error::IdentityChanged)
}
fn verify_local_file_acl(file:&File,p:&Principal)->Result<()>{
    let mut owner:PSID=ptr::null_mut();let mut acl:*mut ACL=ptr::null_mut();let mut sd:PSECURITY_DESCRIPTOR=ptr::null_mut();
    // SAFETY: the exact directory's live held handle was opened with
    // read access (including READ_CONTROL). Returned SD owns all pointers.
    if unsafe{GetSecurityInfo(file.as_raw_handle(),SE_FILE_OBJECT,0x1|0x4,&mut owner,ptr::null_mut(),&mut acl,ptr::null_mut(),&mut sd)}!=0||sd.is_null(){
        return Err(Error::Unavailable);
    }
    let _owned=Local(sd);
    let(mut control,mut revision,mut present,mut defaulted)=(0u16,0u32,0i32,0i32);
    let mut exact_acl=ptr::null_mut();
    if unsafe{GetSecurityDescriptorControl(sd,&mut control,&mut revision)}==0||
        unsafe{GetSecurityDescriptorDacl(sd,&mut present,&mut exact_acl,&mut defaulted)}==0||
        control&0x4==0||present==0||acl.is_null()||exact_acl!=acl||unsafe{IsValidAcl(acl)}==0||
        unsafe{sid_string(owner)?}!=p.user{
        return Err(Error::Denied)
    }
    let count=unsafe{(*acl).AceCount};let acl_size=unsafe{(*acl).AclSize as usize};
    if count==0||count>64||acl_size<size_of::<ACL>(){return Err(Error::Denied)}
    let mut user_allow=false;
    for i in 0..u32::from(count){
        let mut ace=ptr::null_mut();
        if unsafe{GetAce(acl,i,&mut ace)}==0||ace.is_null(){return Err(Error::Unavailable)}
        let offset=(ace as usize).checked_sub(acl as usize).ok_or(Error::Denied)?;
        if offset.checked_add(size_of::<ACE_HEADER>()).is_none_or(|n|n>acl_size){return Err(Error::Denied)}
        let header=unsafe{&*ace.cast::<ACE_HEADER>()};
        let ace_size=header.AceSize as usize;
        // Ordinary allow/deny ACE only. Object/callback/conditional or
        // unknown flags need a distinct verifier; never infer their grant.
        if !matches!(header.AceType,0|1)||header.AceFlags&!0x1f!=0||ace_size<size_of::<ACCESS_ALLOWED_ACE>()||
            offset.checked_add(ace_size).is_none_or(|n|n>acl_size){return Err(Error::Denied)}
        // Ordinary deny ACE has the same Mask/SidStart wire layout.
        let a=unsafe{&*ace.cast::<ACCESS_ALLOWED_ACE>()};
        let sid_offset=std::mem::offset_of!(ACCESS_ALLOWED_ACE,SidStart);
        if sid_offset.checked_add(8).is_none_or(|n|n>ace_size){return Err(Error::Denied)}
        let sid_ptr=(&a.SidStart as *const u32).cast::<u8>();
        let subs=unsafe{*sid_ptr.add(1)} as usize;
        if subs>15||sid_offset.checked_add(8+4*subs).is_none_or(|n|n>ace_size){return Err(Error::Denied)}
        let sid=sid_ptr.cast_mut().cast();
        if unsafe{IsValidSid(sid)}==0||unsafe{GetLengthSid(sid)} as usize!=8+4*subs{return Err(Error::Denied)}
        let sid=unsafe{sid_string(sid)?};
        if header.AceType==0&&a.Mask!=0{
            // Even inherited or inherit-only grants to unknown principals
            // are rejected. Existing SYSTEM/Administrators access is normal
            // Windows administration, not a sandbox security boundary.
            if !local_profile_sid_allowed(&sid,p){return Err(Error::Denied)}
            if header.AceFlags&8==0&&(sid==p.user||sid==p.logon){user_allow=true}
        }
    }
    if !user_allow{return Err(Error::Denied)}
    Ok(())
}
pub(super) fn verify_local_bridge_file(file:&File,path:&Path)->std::result::Result<(),&'static str>{
    fn verify(file:&File,path:&Path)->Result<()>{
        let host=principal(unsafe{GetCurrentProcess()})?;
        if host.session==0{return Err(Error::Denied)}
        let parent=ExactDirectory::capture(path.parent().ok_or(Error::Denied)?).map_err(|_|Error::IdentityChanged)?;
        verify_local_directory_acl(&parent,&host)?;
        check_handle_path(file,path).map_err(|_|Error::IdentityChanged)?;
        let before=stamp_file(file,true)?;
        verify_local_file_acl(file,&host)?;
        check_handle_path(file,path).map_err(|_|Error::IdentityChanged)?;
        if stamp_file(file,true)?!=before{return Err(Error::IdentityChanged)}
        parent.verify().map_err(|_|Error::IdentityChanged)
    }
    verify(file,path).map_err(|_|"native bridge held file owner/ACL unavailable")
}
pub(super) fn verify_local_profile_owner(directory:&ExactDirectory)->std::result::Result<(),&'static str>{
    let host=principal(unsafe{GetCurrentProcess()}).map_err(|_|"native profile owner unavailable")?;
    if host.session==0{return Err("native profile owner is not interactive")}
    verify_local_directory_acl(directory,&host).map_err(|_|"native provider profile owner/ACL proof unavailable")
}

fn private_sd(p:&Principal)->Result<Local>{
    // Explicit owner + protected single logon-session ACE. No default,
    // Everyone, network users, Administrators-group owner or inherited ACE.
    // Generic read/write only: no generic-all, WRITE_DAC/delete ACE.
    // FILE_CREATE_PIPE_INSTANCE is aliased to FILE_APPEND_DATA, so the
    // first-instance+max-one boundary is also required. Same-logon/owner
    // processes are not a sandbox; actual kernel PID is checked too.
    let sddl=wide(&format!("O:{}D:P(A;;GRGW;;;{})",p.user,p.logon))?;
    let mut raw:PSECURITY_DESCRIPTOR=ptr::null_mut();
    if unsafe{ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(),1,&mut raw,ptr::null_mut())}==0||raw.is_null(){
        return Err(Error::Unavailable);}
    Ok(Local(raw))
}
fn verify_acl(pipe:HANDLE,p:&Principal)->Result<()>{
    let mut owner:PSID=ptr::null_mut();let mut acl:*mut ACL=ptr::null_mut();let mut sd:PSECURITY_DESCRIPTOR=ptr::null_mut();
    // OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION. GetSecurityInfo
    // accepts named pipe handles; only its returned allocation owns pointers.
    if unsafe{GetSecurityInfo(pipe,SE_FILE_OBJECT,0x1|0x4,&mut owner,ptr::null_mut(),&mut acl,ptr::null_mut(),&mut sd)}!=0||sd.is_null(){
        return Err(Error::Unavailable);}
    let _owned=Local(sd);
    let mut control=0u16;let mut revision=0u32;let mut present=0i32;let mut defaulted=0i32;let mut exact_acl=ptr::null_mut();
    if unsafe{GetSecurityDescriptorControl(sd,&mut control,&mut revision)}==0||
        unsafe{GetSecurityDescriptorDacl(sd,&mut present,&mut exact_acl,&mut defaulted)}==0||
        control&0x1004!=0x1004||present==0||defaulted!=0||acl.is_null()||exact_acl!=acl||unsafe{IsValidAcl(acl)}==0||
        unsafe{sid_string(owner)?}!=p.user{return Err(Error::Denied);}
    // SAFETY: ACL and ACE are pointers into live validated OS-returned SD.
    // Require one ordinary allow ACE, no inherited/object/deny/extra ACE.
    if unsafe{(*acl).AceCount}!=1{return Err(Error::Denied);}
    let mut ace=ptr::null_mut();if unsafe{GetAce(acl,0,&mut ace)}==0||ace.is_null(){return Err(Error::Unavailable);}
    let offset=(ace as usize).checked_sub(acl as usize).ok_or(Error::Denied)?;
    let acl_size=unsafe{(*acl).AclSize as usize};
    if offset.checked_add(size_of::<ACE_HEADER>()).is_none_or(|n|n>acl_size){return Err(Error::Denied);}
    let header=unsafe{&*ace.cast::<ACE_HEADER>()};
    let ace_size=header.AceSize as usize;
    if header.AceType!=0||header.AceFlags!=0||ace_size<size_of::<ACCESS_ALLOWED_ACE>()||
        offset.checked_add(ace_size).is_none_or(|n|n>acl_size){return Err(Error::Denied);}
    let a=unsafe{&*ace.cast::<ACCESS_ALLOWED_ACE>()};
    // Equivalent generic read/write or their exact file-object mapping.
    if !matches!(a.Mask,0xc0000000|0x0012019f){return Err(Error::Denied);}
    let sid_offset=std::mem::offset_of!(ACCESS_ALLOWED_ACE,SidStart);
    if sid_offset.checked_add(8).is_none_or(|n|n>ace_size){return Err(Error::Denied);}
    let sid_bytes_ptr=(&a.SidStart as *const u32).cast::<u8>();
    let sub_authorities=unsafe{*sid_bytes_ptr.add(1)} as usize;
    if sub_authorities>15||sid_offset.checked_add(8+4*sub_authorities).is_none_or(|n|n>ace_size){return Err(Error::Denied);}
    let sid=sid_bytes_ptr.cast_mut().cast();
    if unsafe{IsValidSid(sid)}==0{return Err(Error::Denied);}
    let sid_bytes=unsafe{GetLengthSid(sid)} as usize;
    if sid_bytes!=8+4*sub_authorities{return Err(Error::Denied);}
    if std::mem::offset_of!(ACCESS_ALLOWED_ACE,SidStart).checked_add(sid_bytes).is_none_or(|n|n>ace_size)||
        unsafe{sid_string(sid)?}!=p.logon{return Err(Error::Denied);}
    Ok(())
}
/// Create one local OpenCode bridge instance with the very same protected
/// interactive-logon-only descriptor used by the existing native endpoint.
/// No listener is installed on an unverified default DACL. All errors
/// retire the pipe; caller never reconnects or accepts another client.
pub(super) fn create_local_bridge_named_pipe(name:&str)->std::result::Result<tokio::net::windows::named_pipe::NamedPipeServer,&'static str>{
    fn create(name:&str)->Result<tokio::net::windows::named_pipe::NamedPipeServer>{
        use tokio::net::windows::named_pipe::{ServerOptions,PipeMode};
        let suffix=name.strip_prefix(r"\\.\pipe\ge-oc-capability-").ok_or(Error::Denied)?;
        if suffix.len()!=32||!suffix.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))||suffix.bytes().all(|b|b==b'0'){return Err(Error::Denied);}
        let host=principal(unsafe{GetCurrentProcess()})?;
        if host.session==0{return Err(Error::Denied);}
        let sd=private_sd(&host)?;
        let mut attributes=SECURITY_ATTRIBUTES{nLength:size_of::<SECURITY_ATTRIBUTES>()as u32,lpSecurityDescriptor:sd.0,bInheritHandle:0};
        let mut options=ServerOptions::new();
        options.first_pipe_instance(true).max_instances(1).reject_remote_clients(true).pipe_mode(PipeMode::Byte)
            .access_inbound(true).access_outbound(true).in_buffer_size(8192).out_buffer_size(8192);
        // SAFETY: live descriptor and SECURITY_ATTRIBUTES until synchronous
        // CreateNamedPipe has copied both; no inheritable server handle.
        let pipe=unsafe{options.create_with_security_attributes_raw(name,(&mut attributes as *mut SECURITY_ATTRIBUTES).cast())}.map_err(|_|Error::Unavailable)?;
        verify_acl(pipe.as_raw_handle(),&host)?;Ok(pipe)
    }
    create(name).map_err(|_|"native OpenCode private pipe unavailable")
}
pub(super) fn verify_local_bridge_named_pipe(pipe:&tokio::net::windows::named_pipe::NamedPipeServer,expected_pid:u32)->std::result::Result<(),&'static str>{
    fn verify(pipe:&tokio::net::windows::named_pipe::NamedPipeServer,expected_pid:u32)->Result<()>{
        let host=principal(unsafe{GetCurrentProcess()})?;
        if expected_pid==0||host.session==0{return Err(Error::Denied);}
        let h=pipe.as_raw_handle();verify_acl(h,&host)?;
        let(mut pid,mut session)=(0u32,0u32);
        if unsafe{GetNamedPipeClientProcessId(h,&mut pid)}==0||unsafe{GetNamedPipeClientSessionId(h,&mut session)}==0||pid!=expected_pid||session!=host.session{return Err(Error::Denied);}
        verify_acl(h,&host)
    }
    verify(pipe,expected_pid).map_err(|_|"native OpenCode private pipe peer unavailable")
}
#[cfg(test)]
mod local_opencode_pipe_tests{
    use super::*;
    #[tokio::test]
    async fn exact_private_first_instance_and_actual_kernel_client(){
        use tokio::net::windows::named_pipe::ClientOptions;
        let name=format!(r"\\.\pipe\ge-oc-capability-{}",Uuid::new_v4().simple());
        let pipe=create_local_bridge_named_pipe(&name).unwrap();
        assert!(create_local_bridge_named_pipe(&name).is_err());
        assert!(create_local_bridge_named_pipe(r"\\server\pipe\ge-oc-capability-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").is_err());
        assert!(create_local_bridge_named_pipe(r"\\.\pipe\ge-oc-capability-00000000000000000000000000000000").is_err());
        let client=ClientOptions::new().open(&name).unwrap();
        tokio::time::timeout(Duration::from_secs(2),pipe.connect()).await.unwrap().unwrap();
        let own=unsafe{GetCurrentProcessId()};
        assert!(verify_local_bridge_named_pipe(&pipe,own).is_ok());
        assert!(verify_local_bridge_named_pipe(&pipe,0).is_err());
        assert!(verify_local_bridge_named_pipe(&pipe,own.wrapping_add(1)).is_err());
        drop(client);drop(pipe);
    }
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct ImageStamp{volume:u64,id:[u8;16],bytes:u64,modified:SystemTime}
fn stamp(file:&File)->Result<ImageStamp>{stamp_file(file,false)}
fn stamp_file(file:&File,allow_empty:bool)->Result<ImageStamp>{
    let meta=file.metadata().map_err(|_|Error::IdentityChanged)?;
    if !meta.is_file()||meta.file_attributes()&0x400!=0||(!allow_empty&&meta.len()==0)||meta.len()>MAX_IMAGE{return Err(Error::Denied);}
    let mut id=MaybeUninit::<FILE_ID_INFO>::uninit();let mut stat=MaybeUninit::<FILE_STANDARD_INFO>::uninit();
    if unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileIdInfo,id.as_mut_ptr().cast(),size_of::<FILE_ID_INFO>() as u32)}==0||
        unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileStandardInfo,stat.as_mut_ptr().cast(),size_of::<FILE_STANDARD_INFO>() as u32)}==0{
        return Err(Error::Unavailable);}
    let id=unsafe{id.assume_init()};let stat=unsafe{stat.assume_init()};
    if id.VolumeSerialNumber==0||id.FileId.Identifier==[0;16]||stat.NumberOfLinks!=1{return Err(Error::Denied);}
    Ok(ImageStamp{volume:id.VolumeSerialNumber,id:id.FileId.Identifier,bytes:meta.len(),modified:meta.modified().map_err(|_|Error::Unavailable)?})
}
fn file_hash(file:&mut File,expected:ImageStamp)->Result<[u8;32]>{
    if stamp(file)?!=expected{return Err(Error::IdentityChanged);}
    file.seek(SeekFrom::Start(0)).map_err(|_|Error::Unavailable)?;
    let mut ctx=digest::Context::new(&digest::SHA256);let mut buf=[0;65536];let mut total=0u64;
    loop{let n=file.read(&mut buf).map_err(|_|Error::Unavailable)?;if n==0{break;}
        total=total.checked_add(n as u64).filter(|n|*n<=expected.bytes).ok_or(Error::IdentityChanged)?;ctx.update(&buf[..n]);}
    if total!=expected.bytes||stamp(file)?!=expected{return Err(Error::IdentityChanged);}
    Ok(ctx.finish().as_ref().try_into().expect("SHA256 length"))
}
struct ExpectedImage{parent:ExactDirectory,path:PathBuf,file:File,stamp:ImageStamp,sha:[u8;32]}
fn open_exact(path:&Path)->Result<File>{
    let file=OpenOptions::new().read(true).share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT).open(path).map_err(|_|Error::Unavailable)?;
    check_handle_path(&file,path).map_err(|_|Error::IdentityChanged)?;stamp(&file)?;Ok(file)
}
impl ExpectedImage{
    fn capture(path:&Path,expected_sha:[u8;32])->Result<Self>{
        let parent=ExactDirectory::capture(path.parent().ok_or(Error::Denied)?).map_err(|_|Error::Denied)?;
        let path=parent.path().join(path.file_name().ok_or(Error::Denied)?);
        let mut file=open_exact(&path)?;let stamp=stamp(&file)?;
        if file_hash(&mut file,stamp)?!=expected_sha{return Err(Error::IdentityChanged);}
        Ok(Self{parent,path,file,stamp,sha:expected_sha})
    }
    fn verify_reported_path(&mut self,path:&Path)->Result<()>{
        self.parent.verify().map_err(|_|Error::IdentityChanged)?;
        check_handle_path(&self.file,path).map_err(|_|Error::IdentityChanged)?;
        let mut reopened=open_exact(&self.path)?;
        if stamp(&reopened)?!=self.stamp||file_hash(&mut reopened,self.stamp)?!=self.sha||
            file_hash(&mut self.file,self.stamp)?!=self.sha{return Err(Error::IdentityChanged);}
        self.parent.verify().map_err(|_|Error::IdentityChanged)
    }
}
struct ExpectedProcess{handle:OwnedHandle,pid:u32,created:u64,principal:Principal}
fn created(h:HANDLE)->Result<u64>{
    let mut c:FILETIME=unsafe{std::mem::zeroed()};let mut e=c;let mut k=c;let mut u=c;
    if unsafe{GetProcessTimes(h,&mut c,&mut e,&mut k,&mut u)}==0{return Err(Error::Unavailable);}
    let time=((c.dwHighDateTime as u64)<<32)|c.dwLowDateTime as u64;
    if time==0{return Err(Error::Unavailable);}Ok(time)
}
fn image_path(h:HANDLE)->Result<PathBuf>{
    let mut buf=vec![0u16;32768];let mut n=buf.len() as u32;
    if unsafe{QueryFullProcessImageNameW(h,0,buf.as_mut_ptr(),&mut n)}==0||n==0||n as usize>=buf.len(){return Err(Error::Unavailable);}
    Ok(PathBuf::from(OsString::from_wide(&buf[..n as usize])))
}
/// Check only the actual freshly created suspended user-level process
/// against the retained current user and exact selected native image path.
/// No signed peer, loaded PE section or malicious same-user proof.
pub(super) fn verify_local_child_process(process:&OwnedHandle,pid:u32,executable:&Path)->std::result::Result<(),&'static str>{
    let check=(||->Result<()>{
        let h=process.as_raw_handle();
        if pid==0||unsafe{GetProcessId(h)}!=pid||unsafe{WaitForSingleObject(h,0)}!=WAIT_TIMEOUT||
            principal(h)?!=principal(unsafe{GetCurrentProcess()})?{return Err(Error::Denied)}
        let _creation=created(h)?;
        let reported=image_path(h)?;
        let actual=open_exact(&reported)?;
        check_handle_path(&actual,executable).map_err(|_|Error::IdentityChanged)?;
        let expected=open_exact(executable)?;
        if stamp(&actual)?!=stamp(&expected)?{return Err(Error::IdentityChanged)}
        if unsafe{WaitForSingleObject(h,0)}!=WAIT_TIMEOUT||unsafe{GetProcessId(h)}!=pid{return Err(Error::Closed)}
        Ok(())
    })();
    check.map_err(|_|"native Windows selected child identity unavailable")
}
impl ExpectedProcess{
    fn capture(pid:u32,host:&Principal)->Result<Self>{
        if pid==0||pid==unsafe{GetCurrentProcessId()}{return Err(Error::Denied);}
        // PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE. Never terminate,
        // inject, impersonate, duplicate process handles, or enable a privilege.
        let handle=handle(unsafe{OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|0x00100000,0,pid)})?;
        let created=created(handle.as_raw_handle())?;let principal=principal(handle.as_raw_handle())?;
        if &principal!=host{return Err(Error::Denied);}
        let p=Self{handle,pid,created,principal};p.verify_live()?;Ok(p)
    }
    fn verify_live(&self)->Result<()>{
        let h=self.handle.as_raw_handle();
        if unsafe{WaitForSingleObject(h,0)}!=WAIT_TIMEOUT||unsafe{GetProcessId(h)}!=self.pid||
            created(h)?!=self.created||principal(h)?!=self.principal{return Err(Error::Closed);}Ok(())
    }
}
/// Uninhabited production authority pending selected-process/live image and
/// signed context trust. Test fixture only; not a mint from a PID/path.
struct EndpointAuthority{
    #[cfg(not(test))]
    _unavailable:std::convert::Infallible,
}
struct Endpoint{pipe:OwnedHandle,name:String,host:Principal}
impl Endpoint{
    fn create(_authority:EndpointAuthority)->Result<Self>{
        let host=principal(unsafe{GetCurrentProcess()})?;
        let name=format!(r"\\.\pipe\GitEverythingSyntheticPeer-{}",Uuid::new_v4());
        let name_w=wide(&name)?;let sd=private_sd(&host)?;
        let attrs=SECURITY_ATTRIBUTES{nLength:size_of::<SECURITY_ATTRIBUTES>() as u32,lpSecurityDescriptor:sd.0,bInheritHandle:0};
        // One private local-only first instance. PIPE_NOWAIT is only for
        // bounded fixture observation, not asynchronous production transport.
        let pipe=handle(unsafe{CreateNamedPipeW(name_w.as_ptr(),PIPE_ACCESS_DUPLEX|FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_TYPE_MESSAGE|PIPE_READMODE_MESSAGE|PIPE_NOWAIT|PIPE_REJECT_REMOTE_CLIENTS,1,4096,4096,1000,&attrs)})?;
        verify_acl(pipe.as_raw_handle(),&host)?;
        Ok(Self{pipe,name,host})
    }
    fn connect(self,process:ExpectedProcess,image:ExpectedImage,deadline:Instant)->Result<PeerObservation>{
        loop{
            if Instant::now()>=deadline{return Err(Error::Expired);}
            process.verify_live()?;
            let ok=unsafe{ConnectNamedPipe(self.pipe.as_raw_handle(),ptr::null_mut())};
            if ok!=0{
                // In nonblocking mode an initial successful call can mean
                // listening. Require actual kernel client PID below.
                let mut pid=0;
                if unsafe{GetNamedPipeClientProcessId(self.pipe.as_raw_handle(),&mut pid)}!=0&&pid!=0{break;}
            }else{match unsafe{GetLastError()}{
                ERROR_PIPE_CONNECTED=>break,ERROR_PIPE_LISTENING=>{},_=>return Err(Error::Unavailable),
            }}
            std::thread::sleep(Duration::from_millis(5));
        }
        let mut observation=PeerObservation{endpoint:self,process,image};observation.recheck()?;Ok(observation)
    }
}
/// Retained observation only. No payload reader, secret, transport grant or
/// process launch; per-message OS sender identity is not provided by named pipes.
struct PeerObservation{endpoint:Endpoint,process:ExpectedProcess,image:ExpectedImage}
impl PeerObservation{
    fn recheck(&mut self)->Result<()>{
        self.process.verify_live()?;verify_acl(self.endpoint.pipe.as_raw_handle(),&self.endpoint.host)?;
        let mut pid=0;let mut session=0;let pipe=self.endpoint.pipe.as_raw_handle();
        if unsafe{GetNamedPipeClientProcessId(pipe,&mut pid)}==0||pid!=self.process.pid||
            unsafe{GetNamedPipeClientSessionId(pipe,&mut session)}==0||session!=self.process.principal.session||
            self.process.principal!=self.endpoint.host{return Err(Error::IdentityChanged);}
        let path=image_path(self.process.handle.as_raw_handle())?;
        self.image.verify_reported_path(&path)?;
        self.process.verify_live()?;
        let mut fresh=0;
        if unsafe{GetNamedPipeClientProcessId(pipe,&mut fresh)}==0||fresh!=pid{return Err(Error::IdentityChanged);}
        Ok(())
    }
}
pub(crate) fn production_windows_companion_available()->bool{false}

#[cfg(test)]
mod tests{
    use super::*;
    use std::{fs,process::{Child,Command,Stdio}};
    const MARKER:&str="GE_TEST_WINDOWS_COMPANION_ORIGIN";
    const CHILD_TEST:&str="extensions::broker::windows_companion_identity::tests::windows_companion_fixed_fixture_child";
    struct ChildGuard(Child);
    impl Drop for ChildGuard{fn drop(&mut self){let _=self.0.kill();let _=self.0.wait();}}
    fn spawn(endpoint:&Endpoint,path:&Path)->ChildGuard{
        let exe=fs::canonicalize(std::env::current_exe().unwrap()).unwrap();
        let mut cmd=Command::new(exe);
        cmd.args(["--exact",CHILD_TEST,"--nocapture","--test-threads=1"]).current_dir(path)
            .env_clear().env(MARKER,&endpoint.name).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        for var in ["SYSTEMROOT","WINDIR"]{if let Some(v)=std::env::var_os(var).filter(|v|Path::new(v).is_absolute()){cmd.env(var,v);}}
        ChildGuard(cmd.spawn().unwrap())
    }
    fn expected_image(path:&Path)->ExpectedImage{
        let mut file=open_exact(path).unwrap();let st=stamp(&file).unwrap();let sha=file_hash(&mut file,st).unwrap();
        drop(file);ExpectedImage::capture(path,sha).unwrap()
    }
    #[test]
    fn windows_companion_fixed_fixture_child(){
        let Some(name)=std::env::var(MARKER).ok()else{return;};
        let suffix=name.strip_prefix(r"\\.\pipe\GitEverythingSyntheticPeer-").expect("private fixture namespace");
        assert!(Uuid::parse_str(suffix).is_ok());
        // Fixed helper test only: connect to synthetic local host, no
        // credentials, process launch, arbitrary endpoint, or payload.
        let _pipe=OpenOptions::new().read(true).write(true).share_mode(0)
            .custom_flags(0x00100000|0x00010000).open(name).unwrap();
        std::thread::sleep(Duration::from_secs(15));
    }
    #[test]
    fn windows_companion_real_named_pipe_origin_acl_process_handle_and_exit(){
        let root=tempfile::tempdir().unwrap();
        let endpoint=Endpoint::create(EndpointAuthority{}).unwrap();
        let exe=fs::canonicalize(std::env::current_exe().unwrap()).unwrap();let image=expected_image(&exe);
        let mut child=spawn(&endpoint,root.path());let process=ExpectedProcess::capture(child.0.id(),&endpoint.host).unwrap();
        let mut peer=endpoint.connect(process,image,Instant::now()+WALL).unwrap();
        peer.recheck().unwrap();
        assert_eq!(peer.process.pid,child.0.id());assert!(!production_windows_companion_available());
        child.0.kill().unwrap();child.0.wait().unwrap();
        assert!(matches!(peer.recheck(),Err(Error::Closed|Error::IdentityChanged)));
    }
    #[test]
    fn windows_companion_same_bytes_other_path_and_current_pid_deny(){
        let root=tempfile::tempdir().unwrap();
        let root_path=fs::canonicalize(root.path()).unwrap();
        let endpoint=Endpoint::create(EndpointAuthority{}).unwrap();
        assert!(matches!(ExpectedProcess::capture(unsafe{GetCurrentProcessId()},&endpoint.host),Err(Error::Denied)));
        let exe=fs::canonicalize(std::env::current_exe().unwrap()).unwrap();
        let copy=root_path.join("other-synthetic.exe");fs::copy(&exe,&copy).unwrap();
        let image=expected_image(&copy);let child=spawn(&endpoint,&root_path);
        let process=ExpectedProcess::capture(child.0.id(),&endpoint.host).unwrap();
        // Real client PID is correct but it did not open the approved
        // same-byte copy. Path/file identity, never hashes alone.
        assert!(matches!(endpoint.connect(process,image,Instant::now()+WALL),Err(Error::IdentityChanged)));
    }
}
