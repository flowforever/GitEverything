//! Native macOS separately-signed sandboxed Worker XPC identity. Validate
//! the actual sender of EACH XPC message using Security.framework's public
//! audit-token-backed SecCodeCreateWithXPCMessage, not a caller PID or old
//! stream handshake. No signing credential, launch grant, helper execution,
//! file entitlement or arbitrary Mach service name is added.
use super::*;
const APP_ID:&str="io.github.flowforever.gitdesktop";
const HELPER_ID:&str="io.github.flowforever.gitdesktop.WorkerService";
const BUNDLE:&str="Contents/XPCServices/WorkerService.xpc";
const BINARY:&str="ge-plugin-worker-xpc";
const VALIDATE:u32=(1u32<<31)|(1u32<<30); // expiry + explicit revocation, no offline fallback
const STATIC_VALIDATE:u32=VALIDATE|(1<<0)|(1<<3)|(1<<4)|(1<<7); // all arch/nested/strict/symlinks
const SIGNING_INFO:u32=(1<<1)|(1<<2);
const HARDENED_RUNTIME:u32=0x10000;
const ADHOC:u32=0x0002;
const ALLOWED_ENTITLEMENTS:&[&str]=&["com.apple.security.app-sandbox","com.apple.security.cs.allow-jit"];
#[link(name="CoreFoundation",kind="framework")]
extern "C"{
    fn CFStringCreateWithBytes(allocator:Cf,bytes:*const u8,length:isize,encoding:u32,external:u8)->Cf;
    fn CFStringGetCString(value:Cf,buffer:*mut i8,capacity:isize,encoding:u32)->u8;
    fn CFStringGetTypeID()->usize;
    fn CFDictionaryGetCount(dict:Cf)->isize;
    fn CFDictionaryGetTypeID()->usize;
    fn CFURLGetTypeID()->usize;
    fn CFBooleanGetTypeID()->usize;
    fn CFBooleanGetValue(value:Cf)->u8;
    fn CFNumberGetTypeID()->usize;
    fn CFNumberGetValue(value:Cf,kind:i32,out:*mut c_void)->u8;
    #[cfg(test)] static kCFBooleanTrue:Cf;
    #[cfg(test)] static kCFBooleanFalse:Cf;
}
#[link(name="Security",kind="framework")]
extern "C"{
    static kSecCodeInfoIdentifier:Cf;
    static kSecCodeInfoTeamIdentifier:Cf;
    static kSecCodeInfoEntitlementsDict:Cf;
    static kSecCodeInfoFlags:Cf;
    static kSecCodeInfoMainExecutable:Cf;
    fn SecRequirementCreateWithString(value:Cf,flags:u32,requirement:*mut Cf)->i32;
}
const UTF8:u32=0x08000100;
fn cfstr(s:&str)->Result<OwnedCf>{
    if s.is_empty()||s.len()>1024||s.as_bytes().contains(&0){return Err(Error::Denied);}
    OwnedCf::new(unsafe{CFStringCreateWithBytes(ptr::null(),s.as_ptr(),s.len() as isize,UTF8,0)})
}
fn string(value:Cf)->Result<String>{
    if value.is_null()||unsafe{CFGetTypeID(value)}!=unsafe{CFStringGetTypeID()}{return Err(Error::SignatureInvalid);}
    let mut b=[0u8;512];if unsafe{CFStringGetCString(value,b.as_mut_ptr().cast(),b.len() as isize,UTF8)}==0{return Err(Error::SignatureInvalid);}
    let end=b.iter().position(|c|*c==0).filter(|&n|n>0).ok_or(Error::SignatureInvalid)?;
    std::str::from_utf8(&b[..end]).map(str::to_owned).map_err(|_|Error::SignatureInvalid)
}
fn valid_team(team:&str)->bool{team.len()==10&&team.bytes().all(|b|b.is_ascii_uppercase()||b.is_ascii_digit())}
fn requirement(team:&str,id:&str)->Result<OwnedCf>{
    if !valid_team(team)||!matches!(id,APP_ID|HELPER_ID){return Err(Error::Denied);}
    // Fixed identifier plus verified native signer pin, never an arbitrary
    // interpolated requirement/renderer-supplied predicate.
    let text=cfstr(&format!("anchor apple generic and identifier \"{id}\" and certificate leaf[subject.OU] = \"{team}\""))?;
    let mut raw=ptr::null();let status=unsafe{SecRequirementCreateWithString(text.0,0,&mut raw)};OwnedCf::output(status,raw)
}
fn validate_entitlements(dict:Cf)->Result<()>{
    if dict.is_null()||unsafe{CFGetTypeID(dict)}!=unsafe{CFDictionaryGetTypeID()}||
        unsafe{CFDictionaryGetCount(dict)}!=ALLOWED_ENTITLEMENTS.len() as isize{return Err(Error::SignatureInvalid);}
    // Exact allowlist: no network, user files, group containers, inherit,
    // disable-library-validation, unsigned-executable-memory, get-task-allow,
    // or unrelated true/false entitlement. Only minimal App Sandbox + JIT.
    for key in ALLOWED_ENTITLEMENTS{
        let c=cfstr(key)?;let value=unsafe{CFDictionaryGetValue(dict,c.0)};
        if value.is_null()||unsafe{CFGetTypeID(value)}!=unsafe{CFBooleanGetTypeID()}||unsafe{CFBooleanGetValue(value)}==0{return Err(Error::SignatureInvalid);}
    }
    Ok(())
}
fn static_bundle(path:&Path,req:&OwnedCf)->Result<OwnedCf>{
    let bytes=path.as_os_str().as_bytes();if bytes.is_empty()||bytes.len()>4096||bytes.contains(&0){return Err(Error::Denied);}
    let url=OwnedCf::new(unsafe{CFURLCreateFromFileSystemRepresentation(ptr::null(),bytes.as_ptr(),bytes.len() as isize,1)})?;
    let mut raw=ptr::null();let code=OwnedCf::output(unsafe{SecStaticCodeCreateWithPath(url.0,0,&mut raw)},raw)?;
    if unsafe{SecStaticCodeCheckValidity(code.0,STATIC_VALIDATE,req.0)}!=0{return Err(Error::SignatureInvalid);}
    if code_path(&code)?!=path{return Err(Error::IdentityChanged);}
    Ok(code)
}
fn helper_info(code:&OwnedCf,team:&str,executable:&Path)->Result<()>{
    let mut raw=ptr::null();let info=OwnedCf::output(unsafe{SecCodeCopySigningInformation(code.0,SIGNING_INFO,&mut raw)},raw)?;
    if unsafe{CFGetTypeID(info.0)}!=unsafe{CFDictionaryGetTypeID()}{return Err(Error::SignatureInvalid);}
    let read=|key:Cf|unsafe{CFDictionaryGetValue(info.0,key)};
    if string(read(unsafe{kSecCodeInfoIdentifier}))?!=HELPER_ID||string(read(unsafe{kSecCodeInfoTeamIdentifier}))?!=team{return Err(Error::SignatureInvalid);}
    validate_entitlements(read(unsafe{kSecCodeInfoEntitlementsDict}))?;
    let flags=read(unsafe{kSecCodeInfoFlags});let mut n:i32=0;
    if flags.is_null()||unsafe{CFGetTypeID(flags)}!=unsafe{CFNumberGetTypeID()}||unsafe{CFNumberGetValue(flags,3,(&mut n as *mut i32).cast())}==0||
        (n as u32)&HARDENED_RUNTIME==0||(n as u32)&ADHOC!=0{return Err(Error::SignatureInvalid);}
    let url=read(unsafe{kSecCodeInfoMainExecutable});let mut path=[0u8;4096];
    if url.is_null()||unsafe{CFGetTypeID(url)}!=unsafe{CFURLGetTypeID()}||unsafe{CFURLGetFileSystemRepresentation(url,1,path.as_mut_ptr(),path.len() as isize)}==0{return Err(Error::SignatureInvalid);}
    let end=path.iter().position(|&b|b==0).filter(|&n|n>0).ok_or(Error::SignatureInvalid)?;
    if PathBuf::from(OsString::from_vec(path[..end].to_vec()))!=executable{return Err(Error::IdentityChanged);}
    Ok(())
}
enum MissingInstalledHelperAuthority{}
/// Future release trust loader must bind the authored nested helper and
/// independently authenticated app installation. No test signer or caller
/// path can instantiate the production pin.
pub(super) struct WorkerHelperPin{
    app:ExactDirectory,bundle:ExactDirectory,parent:ExactDirectory,file:File,stamp:ImageStamp,
    executable:PathBuf,team:String,sha:[u8;32],code_id:Vec<u8>,app_req:OwnedCf,req:OwnedCf,
    _installed:MissingInstalledHelperAuthority,
}
impl WorkerHelperPin{
    fn capture(app:&Path,team:String,sha:[u8;32],code_id:Vec<u8>,authority:MissingInstalledHelperAuthority)->Result<Self>{
        if !valid_team(&team)||sha==[0;32]||!(20..=64).contains(&code_id.len()){return Err(Error::Denied);}
        let app=ExactDirectory::capture(app).map_err(|_|Error::IdentityChanged)?;
        let app_req=requirement(&team,APP_ID)?;static_bundle(app.path(),&app_req)?;
        let bundle=ExactDirectory::capture(&app.path().join(BUNDLE)).map_err(|_|Error::IdentityChanged)?;
        let parent=ExactDirectory::capture(&bundle.path().join("Contents/MacOS")).map_err(|_|Error::IdentityChanged)?;
        let executable=parent.path().join(BINARY);let mut file=open_exact(&parent,std::ffi::OsStr::new(BINARY))?;
        let stamp=file_stamp(&file)?;if hash(&mut file,stamp)?!=sha{return Err(Error::IdentityChanged);}
        let req=requirement(&team,HELPER_ID)?;let code=static_bundle(bundle.path(),&req)?;
        helper_info(&code,&team,&executable)?;if unique_code_id(&code)?!=code_id{return Err(Error::SignatureInvalid);}
        let mut pin=Self{app,bundle,parent,file,stamp,executable,team,sha,code_id,app_req,req,_installed:authority};
        pin.recheck()?;Ok(pin)
    }
    fn recheck(&mut self)->Result<()>{
        self.app.verify().map_err(|_|Error::IdentityChanged)?;self.bundle.verify().map_err(|_|Error::IdentityChanged)?;self.parent.verify().map_err(|_|Error::IdentityChanged)?;
        static_bundle(self.app.path(),&self.app_req)?;
        let code=static_bundle(self.bundle.path(),&self.req)?;helper_info(&code,&self.team,&self.executable)?;
        if unique_code_id(&code)?!=self.code_id{return Err(Error::SignatureInvalid);}
        let mut current=open_exact(&self.parent,std::ffi::OsStr::new(BINARY))?;
        if file_stamp(&current)?!=self.stamp||hash(&mut current,self.stamp)?!=self.sha||hash(&mut self.file,self.stamp)?!=self.sha{return Err(Error::IdentityChanged);}
        self.app.verify().map_err(|_|Error::IdentityChanged)?;self.bundle.verify().map_err(|_|Error::IdentityChanged)?;self.parent.verify().map_err(|_|Error::IdentityChanged)
    }
    /// Actual per-message audit-backed sender, not the process ID in a
    /// dictionary and not the connection-origin token of a transferred FD.
    /// Must be called independently on every readiness/result before broker
    /// dispatch/publication and current owner lease revalidation.
    fn verify_message(&mut self,message:&NativeXpcMessage)->Result<()>{
        // Public API lookup permits older unsupported OS to fail closed
        // without loading an unavailable symbol into the host executable.
        type Create=unsafe extern "C" fn(*const c_void,u32,*mut Cf)->i32;
        let address=unsafe{libc::dlsym(libc::RTLD_DEFAULT,c"SecCodeCreateWithXPCMessage".as_ptr())};
        if address.is_null(){return Err(Error::Unavailable);}
        let create:Create=unsafe{std::mem::transmute(address)};
        if message.object.is_null(){return Err(Error::Denied);}
        self.recheck()?;let mut raw=ptr::null();let status=unsafe{create(message.object,0,&mut raw)};let dynamic=OwnedCf::output(status,raw)?;
        if unsafe{SecCodeCheckValidity(dynamic.0,VALIDATE,self.req.0)}!=0{return Err(Error::SignatureInvalid);}
        let mut raw=ptr::null();let status=unsafe{SecCodeCopyStaticCode(dynamic.0,0,&mut raw)};let actual=OwnedCf::output(status,raw)?;
        if code_path(&actual)?!=self.bundle.path()||unique_code_id(&actual)?!=self.code_id{return Err(Error::SignatureInvalid);}
        helper_info(&actual,&self.team,&self.executable)?;
        self.recheck()?;
        if unsafe{SecCodeCheckValidity(dynamic.0,VALIDATE,self.req.0)}!=0{return Err(Error::SignatureInvalid);}
        Ok(())
    }
}
enum MissingNativeXpcCallback{}
/// Lifetime-bound actual received xpc_object_t supplied only by a future
/// native transport callback. No pointer constructor for renderer/guest.
struct NativeXpcMessage{object:*const c_void,_callback:MissingNativeXpcCallback}

#[cfg(test)]
mod tests{
    use super::*;
    fn dict(values:&[(&str,Cf)])->OwnedCf{
        let ks=values.iter().map(|(k,_)|cfstr(k).unwrap()).collect::<Vec<_>>();
        let keys=ks.iter().map(|k|k.0).collect::<Vec<_>>();let vals=values.iter().map(|(_,v)|*v).collect::<Vec<_>>();
        OwnedCf::new(unsafe{CFDictionaryCreate(ptr::null(),keys.as_ptr(),vals.as_ptr(),keys.len() as isize,ptr::addr_of!(kCFTypeDictionaryKeyCallBacks).cast(),ptr::addr_of!(kCFTypeDictionaryValueCallBacks).cast())}).unwrap()
    }
    #[test]
    fn worker_helper_exact_sandbox_and_jit_entitlements_without_extra_access(){
        let yes=unsafe{kCFBooleanTrue};let no=unsafe{kCFBooleanFalse};
        let good=dict(&[(ALLOWED_ENTITLEMENTS[0],yes),(ALLOWED_ENTITLEMENTS[1],yes)]);
        assert!(validate_entitlements(good.0).is_ok());
        for values in [
            vec![(ALLOWED_ENTITLEMENTS[0],yes)],
            vec![(ALLOWED_ENTITLEMENTS[0],yes),(ALLOWED_ENTITLEMENTS[1],no)],
            vec![(ALLOWED_ENTITLEMENTS[0],yes),(ALLOWED_ENTITLEMENTS[1],yes),("com.apple.security.network.client",yes)],
            vec![(ALLOWED_ENTITLEMENTS[0],yes),("com.apple.security.inherit",yes)],
            vec![(ALLOWED_ENTITLEMENTS[0],yes),("com.apple.security.get-task-allow",yes)],
        ]{assert!(validate_entitlements(dict(&values).0).is_err());}
    }
    #[test]
    fn worker_helper_publisher_requirement_fixed_syntax_and_injection_denied(){
        // This is only requirement compiler syntax, not real publisher trust.
        assert!(requirement("A1B2C3D4E5",HELPER_ID).is_ok());
        assert!(requirement("A1B2C3D4E5",APP_ID).is_ok());
        for bad in ["", "bad\" or true","AAAAAAAAAAA","abc1234567"]{assert!(requirement(bad,HELPER_ID).is_err());}
        assert!(requirement("A1B2C3D4E5","foreign").is_err());
    }
}
