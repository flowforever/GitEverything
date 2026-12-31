//! Host-owned, read-only selected executable identity. This is a readiness
//! checkpoint, not an executable grant, launch API or provider-version probe.
//! The native picker/approval and confined launcher are not installed yet.
use super::{PackageIdentity, VerifiedContext};
use super::git_identity::{ExactDirectory, CheckoutDirectories};
use super::native_run::Provider;
mod signed_profile;
mod external_trust;
#[cfg(feature="native-companion-fixture")]
pub(crate) mod native_fixture;
pub(crate) mod host_context;
mod pi_observation;
mod local_dev_profile;
mod pi_receipt;
pub(in crate::extensions) mod native_approval;
use ring::digest;
use std::{fs::{self,File},io::{Read,Seek,SeekFrom},path::{Path,PathBuf,Component},time::{Duration,Instant,SystemTime}};
use uuid::Uuid;

const MAX_BINARY:u64=256*1024*1024;
const MAX_APPROVAL:Duration=Duration::from_secs(600);
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Error{Denied,WrongScope,InvalidSelection,IdentityChanged,ContentChanged,Expired,Closed}
type Result<T>=std::result::Result<T,Error>;
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(crate) enum ExternalReadiness{
    NativeSelectionUnavailable,
    ExistingBuiltinUnaffected,
    VersionProfileUnverified,
}
/// Product capability resolver: a documented adapter or selection path is
/// never a runtime grant. Existing Codex/Claude entrypoints are not routed here.
pub(crate) fn external_adapter_readiness(provider:Provider)->ExternalReadiness{
    match provider{
        Provider::Codex|Provider::Claude=>ExternalReadiness::ExistingBuiltinUnaffected,
        Provider::OpenCode|Provider::Pi=>ExternalReadiness::NativeSelectionUnavailable,
    }
}

#[derive(Debug,Clone,PartialEq,Eq)]
struct ExactScope{
    provider:Provider,package:PackageIdentity,context:VerifiedContext,
}
impl ExactScope{
    fn valid(&self)->bool{
        matches!(self.provider,Provider::OpenCode|Provider::Pi)
            &&self.context.worktree().is_some()
    }
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct Stamp{volume:u64,id:[u8;16],bytes:u64,modified:SystemTime}
fn check_regular_for(meta:&fs::Metadata,executable:bool)->Result<()>{
    #[cfg(windows)] let _=executable;
    if !meta.is_file()||meta.file_type().is_symlink()||meta.len()==0||meta.len()>MAX_BINARY{
        return Err(Error::InvalidSelection);
    }
    #[cfg(unix)]{
        use std::os::unix::fs::MetadataExt;
        if meta.nlink()!=1||(executable&&meta.mode()&0o111==0)||meta.ino()==0{return Err(Error::InvalidSelection);}
    }
    #[cfg(windows)]{
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes()&0x400!=0{return Err(Error::InvalidSelection);}
    }
    Ok(())
}
#[cfg(unix)]
fn stamp_for(file:&File,executable:bool)->Result<Stamp>{
    use std::os::unix::fs::MetadataExt;
    let m=file.metadata().map_err(|_|Error::IdentityChanged)?;
    check_regular_for(&m,executable)?;
    let mut id=[0;16];id[..8].copy_from_slice(&m.ino().to_be_bytes());
    Ok(Stamp{volume:m.dev(),id,bytes:m.len(),modified:m.modified().map_err(|_|Error::IdentityChanged)?})
}
#[cfg(windows)]
fn stamp_for(file:&File,executable:bool)->Result<Stamp>{
    use std::{ffi::c_void,mem::{size_of,MaybeUninit},os::windows::io::AsRawHandle};
    use windows_sys::Win32::Storage::FileSystem::{FILE_ID_INFO,FileIdInfo,FILE_STANDARD_INFO,FileStandardInfo,GetFileInformationByHandleEx};
    let m=file.metadata().map_err(|_|Error::IdentityChanged)?;check_regular_for(&m,executable)?;
    let mut id=MaybeUninit::<FILE_ID_INFO>::uninit();let mut standard=MaybeUninit::<FILE_STANDARD_INFO>::uninit();
    // SAFETY: exact initialized-on-success buffers and live borrowed handle.
    if unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileIdInfo,id.as_mut_ptr().cast::<c_void>(),size_of::<FILE_ID_INFO>() as u32)}==0||
        unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileStandardInfo,standard.as_mut_ptr().cast::<c_void>(),size_of::<FILE_STANDARD_INFO>() as u32)}==0{
        return Err(Error::IdentityChanged);
    }
    let id=unsafe{id.assume_init()};let standard=unsafe{standard.assume_init()};
    if id.VolumeSerialNumber==0||id.FileId.Identifier==[0;16]||standard.NumberOfLinks!=1{return Err(Error::InvalidSelection);}
    Ok(Stamp{volume:id.VolumeSerialNumber,id:id.FileId.Identifier,bytes:m.len(),modified:m.modified().map_err(|_|Error::IdentityChanged)?})
}
fn open_regular_for(parent:&ExactDirectory,name:&std::ffi::OsStr,executable:bool)->Result<File>{
    if !matches!(Path::new(name).components().collect::<Vec<_>>().as_slice(),[Component::Normal(_)]){
        return Err(Error::InvalidSelection);
    }
    #[cfg(windows)]{
        use std::os::windows::ffi::OsStrExt;
        let units=name.encode_wide().collect::<Vec<_>>();
        // Reject alternate streams, device/special names, and trailing
        // alias spellings before open. Exact handle path is checked below.
        if units.is_empty()||units.iter().any(|u|matches!(*u,0..=31|34|42|58|60|62|63|124))||
            matches!(units.last().copied(),Some(32|46)){return Err(Error::InvalidSelection);}
    }
    parent.verify().map_err(|_|Error::IdentityChanged)?;
    let path=parent.path().join(name);
    check_regular_for(&fs::symlink_metadata(&path).map_err(|_|Error::InvalidSelection)?,executable)?;
    #[cfg(unix)]
    let file={
        use std::{ffi::CString,os::{fd::{AsRawFd,FromRawFd},unix::ffi::OsStrExt}};
        let name=CString::new(name.as_bytes()).map_err(|_|Error::InvalidSelection)?;
        // SAFETY: one validated basename, held verified directory, nofollow,
        // nonblocking read-only open. Reject non-regular descriptors below.
        let fd=unsafe{libc::openat(parent.held_file().as_raw_fd(),name.as_ptr(),libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC)};
        if fd<0{return Err(Error::InvalidSelection);}
        unsafe{File::from_raw_fd(fd)}
    };
    #[cfg(windows)]
    let file={
        use std::{fs::OpenOptions,os::windows::fs::OpenOptionsExt};
        use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_OPEN_REPARSE_POINT,FILE_SHARE_READ,FILE_SHARE_WRITE,FILE_SHARE_DELETE};
        let file=OpenOptions::new().read(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .share_mode(FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE).open(&path).map_err(|_|Error::InvalidSelection)?;
        super::git_identity::check_handle_path(&file,&path).map_err(|_|Error::IdentityChanged)?;
        file
    };
    stamp_for(&file,executable)?;
    parent.verify().map_err(|_|Error::IdentityChanged)?;
    Ok(file)
}
fn hash_regular_for(file:&mut File,expected:Stamp,executable:bool,deadline:Option<Instant>)->Result<[u8;32]>{
    if deadline.is_some_and(|d|Instant::now()>=d){return Err(Error::Expired)}
    if stamp_for(file,executable)?!=expected{return Err(Error::IdentityChanged);}
    file.seek(SeekFrom::Start(0)).map_err(|_|Error::IdentityChanged)?;
    let mut hash=digest::Context::new(&digest::SHA256);let mut buf=[0u8;64*1024];let mut total=0u64;
    loop{
        if deadline.is_some_and(|d|Instant::now()>=d){return Err(Error::Expired)}
        let n=file.read(&mut buf).map_err(|_|Error::ContentChanged)?;
        if deadline.is_some_and(|d|Instant::now()>=d){return Err(Error::Expired)}
        if n==0{break;}
        total=total.checked_add(n as u64).filter(|n|*n<=expected.bytes&&*n<=MAX_BINARY).ok_or(Error::ContentChanged)?;
        hash.update(&buf[..n]);
    }
    if total!=expected.bytes||stamp_for(file,executable)?!=expected{return Err(Error::ContentChanged);}
    Ok(hash.finish().as_ref().try_into().expect("SHA256 length"))
}
// Existing executable observation and signed profile paths retain their
// exact policy; the metadata-only developer picker uses explicit false.
fn check_regular(meta:&fs::Metadata)->Result<()>{check_regular_for(meta,true)}
fn stamp(file:&File)->Result<Stamp>{stamp_for(file,true)}
fn open_selected(parent:&ExactDirectory,name:&std::ffi::OsStr)->Result<File>{open_regular_for(parent,name,true)}
fn hash_exact(file:&mut File,expected:Stamp)->Result<[u8;32]>{hash_regular_for(file,expected,true,None)}
/// Native picker authority is a private affine value; no renderer, installed
/// manifest, path setting, environment variable or discovery can mint it.
struct PickerSelection{
    scope:ExactScope,path:PathBuf,checkout:PathBuf,common:PathBuf,
    #[cfg(not(any(test,feature="native-companion-fixture")))]
    _unavailable:std::convert::Infallible,
}
struct SelectedExecutable{
    scope:ExactScope, id:Uuid, parent:ExactDirectory,name:std::ffi::OsString,
    checkout:CheckoutDirectories,file:File,file_stamp:Stamp,sha:[u8;32],
}
impl SelectedExecutable{
    fn capture(selected:PickerSelection)->Result<Self>{
        if !selected.scope.valid()||!selected.path.is_absolute()||selected.path.as_os_str().len()>4096||
            selected.path.components().any(|p|matches!(p,Component::ParentDir|Component::CurDir)){
            return Err(Error::InvalidSelection);
        }
        let name=selected.path.file_name().ok_or(Error::InvalidSelection)?.to_owned();
        let parent=ExactDirectory::capture(selected.path.parent().ok_or(Error::InvalidSelection)?).map_err(|_|Error::InvalidSelection)?;
        let checkout=CheckoutDirectories::capture(&selected.checkout,&selected.common).map_err(|_|Error::WrongScope)?;
        let mut file=open_selected(&parent,&name)?;
        let file_stamp=stamp(&file)?;let sha=hash_exact(&mut file,file_stamp)?;
        let mut verified=Self{scope:selected.scope,id:Uuid::new_v4(),parent,name,checkout,file,file_stamp,sha};
        verified.recheck()?;Ok(verified)
    }
    fn recheck(&mut self)->Result<()>{
        self.checkout.verify().map_err(|_|Error::WrongScope)?;
        self.parent.verify().map_err(|_|Error::IdentityChanged)?;
        let mut current=open_selected(&self.parent,&self.name)?;
        if stamp(&current)?!=self.file_stamp{return Err(Error::IdentityChanged);}
        if hash_exact(&mut current,self.file_stamp)?!=self.sha||hash_exact(&mut self.file,self.file_stamp)?!=self.sha{
            return Err(Error::ContentChanged);
        }
        if stamp(&open_selected(&self.parent,&self.name)?)?!=self.file_stamp{return Err(Error::IdentityChanged);}
        self.parent.verify().map_err(|_|Error::IdentityChanged)?;
        self.checkout.verify().map_err(|_|Error::WrongScope)
    }
    /// A future explicit host consent can only approve this exact previewed
    /// selection, not a different file with identical bytes or sibling repo.
    fn approve(mut self,consent:Consent,now:Instant)->Result<LaunchReadiness>{
        if consent.id!=self.id||consent.scope!=self.scope||consent.sha!=self.sha||!consent.explicit{
            return Err(Error::Denied);
        }
        if consent.expires<=now||consent.expires.saturating_duration_since(now)>MAX_APPROVAL{return Err(Error::Expired);}
        self.recheck()?;
        Ok(LaunchReadiness{selected:self,expires:consent.expires,revoked:false})
    }
}
struct Consent{
    id:Uuid,scope:ExactScope,sha:[u8;32],explicit:bool,expires:Instant,
    #[cfg(not(any(test,feature="native-companion-fixture")))]
    _unavailable:std::convert::Infallible,
}
/// Noncloneable admission checkpoint, with no executable/argv/path getter,
/// launch token, IPC, credentials or native process. Failure latches closed.
struct LaunchReadiness{selected:SelectedExecutable,expires:Instant,revoked:bool}
// The profile is bound to this exact retained selection, not merely equal bytes.
struct BoundProfile{verified:signed_profile::VerifiedProfile,selection:Uuid}
impl LaunchReadiness{
    fn check(&mut self,scope:&ExactScope,now:Instant)->Result<ExternalReadiness>{
        if self.revoked{return Err(Error::Closed);}
        if scope!=&self.selected.scope{return Err(Error::WrongScope);}
        if now>=self.expires{self.revoked=true;return Err(Error::Expired);}
        if let Err(err)=self.selected.recheck(){self.revoked=true;return Err(err);}
        // Byte identity does not establish installed provider version, argv,
        // interpreter/dependencies, or OS confinement. No environment override.
        Ok(ExternalReadiness::VersionProfileUnverified)
    }
    /// Host-owned profile authentication remains closed until the exact
    /// release catalog is configured. Never accept a caller-supplied key.
    fn authenticate_profile(&mut self,scope:&ExactScope,now:Instant,raw:&[u8],sig:&[u8])
        ->std::result::Result<BoundProfile,signed_profile::ProfileError>{
        self.check(scope,now).map_err(signed_profile::ProfileError::Selection)?;
        let catalog=signed_profile::TrustedCatalog::current()?;
        self.verify_profile_with_catalog(scope,now,&catalog,raw,sig,SystemTime::now())
    }
    fn verify_profile_with_catalog(&mut self,scope:&ExactScope,now:Instant,
        catalog:&signed_profile::TrustedCatalog,raw:&[u8],sig:&[u8],wall:SystemTime)
        ->std::result::Result<BoundProfile,signed_profile::ProfileError>{
        self.check(scope,now).map_err(signed_profile::ProfileError::Selection)?;
        catalog.verify(&self.selected.scope,self.selected.sha,raw,sig,wall)
            .map(|verified|BoundProfile{verified,selection:self.selected.id})
    }
    fn revoke(&mut self){self.revoked=true;}
}
#[cfg(test)]
mod tests{
    use super::*;
    pub(super) fn fixture(provider:Provider)->(tempfile::TempDir,PickerSelection){
        let temp=tempfile::tempdir().unwrap();let root=fs::canonicalize(temp.path()).unwrap();
        let checkout=root.join("checkout");let common=root.join("common");let bin=root.join("bin");
        for dir in [&checkout,&common,&bin]{fs::create_dir(dir).unwrap();}
        let path=bin.join("harness-fixture");write_fixture(&path,b"synthetic opaque executable bytes");
        let package=PackageIdentity::verified("fixture.adapter".into(),"fixture".into(),"1.0.0".into(),"a".repeat(64)).unwrap();
        let context=VerifiedContext::verified("repo".into(),Some("worktree".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
        (temp,PickerSelection{scope:ExactScope{provider,package,context},path,checkout,common})
    }
    pub(super) fn write_fixture(path:&Path,b:&[u8]){
        fs::write(path,b).unwrap();
        #[cfg(unix)]{use std::os::unix::fs::PermissionsExt;fs::set_permissions(path,fs::Permissions::from_mode(0o700)).unwrap();}
    }
    pub(super) fn consent(selected:&SelectedExecutable,now:Instant)->Consent{
        Consent{id:selected.id,scope:selected.scope.clone(),sha:selected.sha,explicit:true,expires:now+Duration::from_secs(30)}
    }
    #[test]
    fn harness_selection_exact_scope_consent_only_proves_readiness_never_launch(){
        for provider in [Provider::OpenCode,Provider::Pi]{
            let (_temp,picker)=fixture(provider);let scope=picker.scope.clone();let chosen=SelectedExecutable::capture(picker).unwrap();
            let now=Instant::now();let c=consent(&chosen,now);let mut lease=chosen.approve(c,now).unwrap();
            assert_eq!(lease.check(&scope,now),Ok(ExternalReadiness::VersionProfileUnverified));
            assert_eq!(external_adapter_readiness(provider),ExternalReadiness::NativeSelectionUnavailable);
            let mut foreign=scope.clone();foreign.context=VerifiedContext::verified("other".into(),Some("worktree".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
            assert_eq!(lease.check(&foreign,now),Err(Error::WrongScope));
            assert_eq!(lease.check(&scope,now),Ok(ExternalReadiness::VersionProfileUnverified));
            lease.revoke();assert_eq!(lease.check(&scope,now),Err(Error::Closed));
        }
    }
    #[test]
    fn harness_selection_missing_expired_or_mismatched_review_consent_denies(){
        for mode in 0..5{
            let (_temp,picker)=fixture(Provider::Pi);let chosen=SelectedExecutable::capture(picker).unwrap();let now=Instant::now();
            let mut c=consent(&chosen,now);
            match mode{0=>c.explicit=false,1=>c.sha=[0;32],2=>c.id=Uuid::new_v4(),3=>c.expires=now,_=>c.expires=now+MAX_APPROVAL+Duration::from_secs(1)}
            assert!(chosen.approve(c,now).is_err());
        }
        for provider in [Provider::Codex,Provider::Claude]{
            let (_temp,picker)=fixture(provider);assert!(SelectedExecutable::capture(picker).is_err());
            assert_eq!(external_adapter_readiness(provider),ExternalReadiness::ExistingBuiltinUnaffected);
        }
    }
    #[test]
    fn harness_selection_same_bytes_replacement_and_hardlink_alias_deny(){
        let (_temp,picker)=fixture(Provider::Pi);let path=picker.path.clone();let scope=picker.scope.clone();
        let chosen=SelectedExecutable::capture(picker).unwrap();let now=Instant::now();let c=consent(&chosen,now);
        let mut lease=chosen.approve(c,now).unwrap();
        let moved=path.with_file_name("moved");fs::rename(&path,&moved).unwrap();write_fixture(&path,b"synthetic opaque executable bytes");
        assert!(lease.check(&scope,now).is_err());fs::remove_file(&path).unwrap();fs::rename(&moved,&path).unwrap();
        assert_eq!(lease.check(&scope,now),Err(Error::Closed));
        let (_temp,picker)=fixture(Provider::Pi);fs::hard_link(&picker.path,picker.path.with_file_name("alias")).unwrap();
        assert!(SelectedExecutable::capture(picker).is_err());
    }
    #[test]
    fn harness_selection_content_and_checkout_replacement_expiry_latch_closed(){
        for mode in 0..3{
            let (_temp,picker)=fixture(Provider::OpenCode);let path=picker.path.clone();let checkout=picker.checkout.clone();let scope=picker.scope.clone();
            let chosen=SelectedExecutable::capture(picker).unwrap();let now=Instant::now();let c=consent(&chosen,now);
            let mut lease=chosen.approve(c,now).unwrap();
            let observed=match mode{
                0=>{write_fixture(&path,b"tampered bytes");now},
                1=>{fs::rename(&checkout,checkout.with_file_name("old")).unwrap();fs::create_dir(&checkout).unwrap();now},
                _=>now+Duration::from_secs(31),
            };
            assert!(lease.check(&scope,observed).is_err());assert_eq!(lease.check(&scope,now),Err(Error::Closed));
        }
    }
    #[cfg(unix)]
    #[test]
    fn harness_selection_symlink_and_redirected_parent_deny(){
        use std::os::unix::fs::symlink;
        let (_temp,mut picker)=fixture(Provider::Pi);let real=picker.path.clone();let link=real.with_file_name("link");
        symlink(&real,&link).unwrap();picker.path=link;assert!(SelectedExecutable::capture(picker).is_err());
        let (_temp,picker)=fixture(Provider::Pi);let parent=picker.path.parent().unwrap().to_owned();let moved=parent.with_file_name("moved-bin");
        fs::rename(&parent,&moved).unwrap();symlink(&moved,&parent).unwrap();assert!(SelectedExecutable::capture(picker).is_err());
    }
}
