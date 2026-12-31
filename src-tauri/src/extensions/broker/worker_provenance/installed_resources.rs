//! Fixed native installed-byte acquisition only. Neither the packaged app
//! identity nor the detached trust files establish trust. A provisioned
//! platform verifier, independently pinned release root, protected rollback
//! state and native owner issuer must authenticate them before use.
use super::*;
use tauri::{AppHandle,Manager};
use std::path::PathBuf;
const IDENTITY:&str="app-identity.json";
const WORKER_MANIFEST:&str="worker-manifest.json";
const TRUST_DIRECTORY:&str="worker-trust-input-v1";
const STABLE_RESOURCE_DIRECTORY:&str="worker-resources-v1";
const SIGNED_NAMES:[&str;4]=["release-policy.json","release-policy.sig","deployment-receipt.json","deployment-receipt.sig"];
const WORKER_LOCK:&[u8]=include_bytes!("../../../../../plugin-host/Cargo.lock");
const APP_MANIFEST:&[u8]=include_bytes!("../../../../Cargo.toml");
const APP_LOCK:&[u8]=include_bytes!("../../../../Cargo.lock");
const FRONTEND_PACKAGE:&[u8]=include_bytes!("../../../../../package.json");
const FRONTEND_LOCK:&[u8]=include_bytes!("../../../../../pnpm-lock.yaml");

/// Host-selected acquisition mode only; never inferred from unsigned resource
/// bytes. Even a matching candidate needs the independent protected issuer and
/// signed installation/Worker/release receipts before it can be used.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
enum InstalledChannel{RefactorPreview,ForkStable}
impl InstalledChannel{
    fn from_host(preview:bool,stable:bool,identifier:&str)->Result<Self>{
        use crate::app_identity::{REFACTOR_PREVIEW_IDENTIFIER,FORK_STABLE_IDENTIFIER};
        match (preview,stable,identifier){
            (true,false,REFACTOR_PREVIEW_IDENTIFIER)=>Ok(Self::RefactorPreview),
            (false,true,FORK_STABLE_IDENTIFIER)=>Ok(Self::ForkStable),
            _=>Err(ProvenanceError::SigningMetadataUnavailable),
        }
    }
    fn label(self)->&'static str{match self{Self::RefactorPreview=>"refactor-preview",Self::ForkStable=>"fork-stable"}}
    fn identifier(self)->&'static str{match self{
        Self::RefactorPreview=>crate::app_identity::REFACTOR_PREVIEW_IDENTIFIER,
        Self::ForkStable=>crate::app_identity::FORK_STABLE_IDENTIFIER,
    }}
    /// Strictly the current stable release target matrix. A universal macOS
    /// App carries two *thin* Worker resource roots, with distinct detached
    /// inputs for the running native architecture (including Rosetta).
    fn stable_target_key(target:Target)->Result<&'static str>{match (target.platform,target.arch){
        (Platform::Linux,Arch::X86_64)=>Ok("linux-x86_64"),
        (Platform::Windows,Arch::X86_64)=>Ok("windows-x86_64"),
        (Platform::Macos,Arch::X86_64)=>Ok("macos-x86_64"),
        (Platform::Macos,Arch::Aarch64)=>Ok("macos-aarch64"),
        _=>Err(ProvenanceError::UnsupportedTarget),
    }}
    fn installed_paths(self,target:Target,resources:&Path,app_data:&Path)->Result<(PathBuf,PathBuf)>{
        let trust=app_data.join(TRUST_DIRECTORY);
        match self{
            Self::RefactorPreview=>Ok((resources.to_path_buf(),trust)),
            Self::ForkStable=>{
                let key=Self::stable_target_key(target)?;
                // Both roots remain untrusted until existing held-directory,
                // signed installation and protected role checks succeed. No
                // generic/other-architecture/Preview fallback.
                Ok((resources.join(STABLE_RESOURCE_DIRECTORY).join(key),trust.join(key)))
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct AppIdentity{
    schema_version:u32,channel:String,source_sha:String,source_tree:String,
    source_version:String,bundle_version:String,app_identifier:String,
    run_number:u64,run_attempt:u64,platform:Platform,arch:Arch,
    app_config_sha256:String,app_cargo_manifest_sha256:String,app_cargo_lock_sha256:String,
    frontend_package_sha256:String,frontend_lock_sha256:String,
}
#[derive(Debug,PartialEq,Eq)]
struct MetaIdentity{volume:u64,id:[u8;16],len:u64,modified:SystemTime}
fn metadata_stamp(file:&File,limit:usize)->Result<MetaIdentity>{
    let m=file.metadata().map_err(|_|file_error())?;
    if !crate::extensions::package::plain_file(&m)||m.len()==0||m.len()>limit as u64{return Err(file_error());}
    #[cfg(unix)]
    let (volume,id)={
        use std::os::unix::fs::MetadataExt;
        if m.ino()==0{return Err(file_error());}
        let mut id=[0;16];id[..8].copy_from_slice(&m.ino().to_be_bytes());(m.dev(),id)
    };
    #[cfg(windows)]
    let (volume,id)={
        use std::{ffi::c_void,mem::{size_of,MaybeUninit},os::windows::io::AsRawHandle};
        use windows_sys::Win32::Storage::FileSystem::{FILE_ID_INFO,FileIdInfo,FILE_STANDARD_INFO,FileStandardInfo,GetFileInformationByHandleEx};
        let mut id=MaybeUninit::<FILE_ID_INFO>::uninit();let mut standard=MaybeUninit::<FILE_STANDARD_INFO>::uninit();
        if unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileIdInfo,id.as_mut_ptr().cast::<c_void>(),size_of::<FILE_ID_INFO>()as u32)}==0||
            unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileStandardInfo,standard.as_mut_ptr().cast::<c_void>(),size_of::<FILE_STANDARD_INFO>()as u32)}==0{return Err(file_error());}
        let id=unsafe{id.assume_init()};let standard=unsafe{standard.assume_init()};
        if id.VolumeSerialNumber==0||id.FileId.Identifier==[0;16]||standard.NumberOfLinks!=1{return Err(file_error());}
        (id.VolumeSerialNumber,id.FileId.Identifier)
    };
    Ok(MetaIdentity{volume,id,len:m.len(),modified:m.modified().map_err(|_|file_error())?})
}
fn open_metadata(parent:&ExactDirectory,name:&str)->Result<Option<File>>{
    if !matches!(name,IDENTITY|WORKER_MANIFEST|"release-policy.json"|"release-policy.sig"|"deployment-receipt.json"|"deployment-receipt.sig"){return Err(file_error());}
    parent.verify().map_err(|_|file_error())?;
    #[cfg(unix)]
    let result={
        use std::{ffi::CString,os::fd::{AsRawFd,FromRawFd}};
        let name=CString::new(name).map_err(|_|file_error())?;
        let fd=unsafe{libc::openat(parent.held_file().as_raw_fd(),name.as_ptr(),libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC)};
        if fd<0{Err(std::io::Error::last_os_error())}else{Ok(unsafe{File::from_raw_fd(fd)})}
    };
    #[cfg(windows)]
    let result={
        use std::os::windows::fs::OpenOptionsExt;
        fs::OpenOptions::new().read(true).custom_flags(0x00200000).share_mode(0x1).open(parent.path().join(name))
    };
    let file=match result{Ok(file)=>file,Err(e)if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(_)=>return Err(file_error())};
    #[cfg(windows)]
    crate::extensions::package::verify_registry_file(&file,&parent.path().join(name)).map_err(|_|file_error())?;
    parent.verify().map_err(|_|file_error())?;
    Ok(Some(file))
}
struct HeldMetadata{name:&'static str,file:File,stamp:MetaIdentity,bytes:Vec<u8>,limit:usize}
impl HeldMetadata{
    fn acquire(parent:&ExactDirectory,name:&'static str,limit:usize)->Result<Option<Self>>{
        let Some(file)=open_metadata(parent,name)? else{return Ok(None);};
        let stamp=metadata_stamp(&file,limit)?;
        let mut bytes=Vec::new();(&file).take(limit as u64+1).read_to_end(&mut bytes).map_err(|_|file_error())?;
        let mut out=Self{name,file,stamp,bytes,limit};out.recheck(parent)?;Ok(Some(out))
    }
    fn recheck(&mut self,parent:&ExactDirectory)->Result<()>{
        let fresh=open_metadata(parent,self.name)?.ok_or_else(file_error)?;
        if metadata_stamp(&fresh,self.limit)?!=self.stamp||metadata_stamp(&self.file,self.limit)?!=self.stamp||self.bytes.len()as u64!=self.stamp.len{return Err(file_error());}
        let mut raw=Vec::new();self.file.seek(SeekFrom::Start(0)).map_err(|_|file_error())?;
        (&self.file).take(self.limit as u64+1).read_to_end(&mut raw).map_err(|_|file_error())?;
        if raw!=self.bytes||metadata_stamp(&self.file,self.limit)?!=self.stamp||metadata_stamp(&fresh,self.limit)?!=self.stamp{return Err(file_error());}
        parent.verify().map_err(|_|file_error())?;Ok(())
    }
}
pub(super) struct DetachedSignedInputs{
    root:ExactDirectory,files:[HeldMetadata;4],
}
impl DetachedSignedInputs{
    /// These bytes are merely detached input, not verified signatures.
    pub(super) fn recheck(&mut self)->Result<()>{
        for file in &mut self.files{file.recheck(&self.root)?;}Ok(())
    }
    pub(super) fn raw(&self)->(&[u8],&[u8],&[u8],&[u8]){
        (&self.files[0].bytes,&self.files[1].bytes,&self.files[2].bytes,&self.files[3].bytes)
    }
}
// Present owns the held signed inputs directly; retain the affine custody transfer.
#[allow(clippy::large_enum_variant)]
pub(super) enum DetachedStatus{Missing,Present(DetachedSignedInputs)}
fn signed_inputs(path:&Path)->Result<DetachedStatus>{
    match fs::symlink_metadata(path){Err(e)if e.kind()==std::io::ErrorKind::NotFound=>return Ok(DetachedStatus::Missing),Ok(_)=>{},Err(_)=>return Err(file_error())}
    let root=ExactDirectory::capture(path).map_err(|_|file_error())?;
    let mut files=Vec::new();
    for(i,name)in SIGNED_NAMES.into_iter().enumerate(){
        let limit=if i%2==0{MAX_DEPLOYMENT_RECEIPT}else{64};
        if let Some(f)=HeldMetadata::acquire(&root,name,limit)?{if i%2==1&&f.bytes.len()!=64{return Err(file_error());}files.push(f)}
    }
    if files.is_empty(){return Ok(DetachedStatus::Missing);}
    let files=files.try_into().map_err(|_|file_error())?;
    let mut candidate=DetachedSignedInputs{root,files};candidate.recheck()?;Ok(DetachedStatus::Present(candidate))
}
/// Untrusted observed values for comparison with an independent signed
/// installation attestation. Installer/inspector claims are intentionally
/// absent: only the separately provisioned platform verifier can supply them.
pub(super) struct ResourceObservation{
    pub(super) app_identifier:String,pub(super) source_version:String,pub(super) bundle_version:String,
    pub(super) source_commit:String,pub(super) source_tree:String,pub(super) app_identity_sha256:String,
    pub(super) worker_manifest_sha256:String,pub(super) worker_lock_sha256:String,
    pub(super) platform:Platform,pub(super) arch:Arch,
}
/// Deliberately cannot construct InstalledIdentity, release lease, signer,
/// owner binding, authenticated deployment or Worker launch authority.
pub(super) struct UntrustedInstalledResources{
    root:ExactDirectory,identity:HeldMetadata,manifest:HeldMetadata,worker:VerifiedCandidate,
    pub(super) detached:DetachedStatus,
}
impl UntrustedInstalledResources{
    pub(super) fn from_app(app:&AppHandle)->Result<Self>{
        let identifier=&app.config().identifier;
        let channel=InstalledChannel::from_host(crate::app_identity::REFACTOR_PREVIEW,
            option_env!("GITDESKTOP_FORK_STABLE").is_some(),identifier)?;
        let resources=app.path().resource_dir().map_err(|_|file_error())?;
        let app_data=app.path().app_data_dir().map_err(|_|file_error())?;
        let (resources,trust)=channel.installed_paths(Target::current()?,&resources,&app_data)?;
        Self::read_for_channel(&resources,&trust,&app.package_info().version.to_string(),channel)
    }
    fn from_app_user_mode(app:&AppHandle)->Result<Self>{
        let identifier=&app.config().identifier;
        let channel=InstalledChannel::from_host(crate::app_identity::REFACTOR_PREVIEW,
            option_env!("GITDESKTOP_FORK_STABLE").is_some(),identifier)?;
        let resources=app.path().resource_dir().map_err(|_|file_error())?;
        let app_data=app.path().app_data_dir().map_err(|_|file_error())?;
        let (resources,trust)=channel.installed_paths(Target::current()?,&resources,&app_data)?;
        // Do not consume separate strict role metadata or infer its success.
        Self::read_bundle(&resources,&trust,channel.identifier(),&app.package_info().version.to_string(),channel.label(),false)
    }
    // Existing deterministic synthetic Preview fixture, never a host selector.
    #[cfg(test)]
    pub(super) fn read(resources:&Path,trust:&Path,identifier:&str,bundle:&str)->Result<Self>{
        Self::read_untrusted_bytes(resources,trust,identifier,bundle,InstalledChannel::RefactorPreview.label())
    }
    fn read_for_channel(resources:&Path,trust:&Path,bundle:&str,channel:InstalledChannel)->Result<Self>{
        Self::read_untrusted_bytes(resources,trust,channel.identifier(),bundle,channel.label())
    }
    fn read_untrusted_bytes(resources:&Path,trust:&Path,identifier:&str,bundle:&str,channel:&str)->Result<Self>{
        Self::read_bundle(resources,trust,identifier,bundle,channel,true)
    }
    fn read_bundle(resources:&Path,trust:&Path,identifier:&str,bundle:&str,channel:&str,strict_detached:bool)->Result<Self>{
        let root=ExactDirectory::capture(resources).map_err(|_|file_error())?;
        let identity=HeldMetadata::acquire(&root,IDENTITY,MAX_MANIFEST)?.ok_or_else(file_error)?;
        let manifest=HeldMetadata::acquire(&root,WORKER_MANIFEST,MAX_MANIFEST)?.ok_or_else(file_error)?;
        let i:AppIdentity=serde_json::from_slice(&identity.bytes).map_err(|_|ProvenanceError::ManifestMismatch)?;
        let target=Target::current()?;
        if i.schema_version!=1||i.channel!=channel||i.app_identifier!=identifier||i.bundle_version!=bundle||
            i.source_version!=env!("CARGO_PKG_VERSION")||i.platform!=target.platform||i.arch!=target.arch||
            !git_object_id(&i.source_sha)||!git_object_id(&i.source_tree)||i.source_sha.len()!=i.source_tree.len()||
            i.run_number==0||i.run_attempt==0||!exact_sha(&i.app_config_sha256)||
            i.app_cargo_manifest_sha256!=hex(&sha(APP_MANIFEST))||i.app_cargo_lock_sha256!=hex(&sha(APP_LOCK))||
            i.frontend_package_sha256!=hex(&sha(FRONTEND_PACKAGE))||i.frontend_lock_sha256!=hex(&sha(FRONTEND_LOCK)){
            return Err(ProvenanceError::BundleMismatch);
        }
        let pins=Expected{app_identifier:identifier.into(),bundle_version:bundle.into(),source_version:i.source_version,
            app_manifest:sha(&identity.bytes),worker_lock:sha(WORKER_LOCK),worker_manifest:sha(&manifest.bytes),target};
        // Only candidate byte/layout verification. The app identity source
        // commit/tree and installer assertions are still unauthenticated.
        let worker=verify_contract(root.path(),&pins,&manifest.bytes)?;
        let detached=if strict_detached{signed_inputs(trust)?}else{DetachedStatus::Missing};
        let mut out=Self{root,identity,manifest,worker,detached};out.recheck()?;Ok(out)
    }
    pub(super) fn recheck(&mut self)->Result<()>{
        self.root.verify().map_err(|_|file_error())?;
        self.identity.recheck(&self.root)?;self.manifest.recheck(&self.root)?;self.worker.recheck()?;
        if let DetachedStatus::Present(signed)=&mut self.detached{signed.recheck()?;}
        self.root.verify().map_err(|_|file_error())?;Ok(())
    }
    pub(super) fn observation(&mut self)->Result<ResourceObservation>{
        self.recheck()?;
        let i:AppIdentity=serde_json::from_slice(&self.identity.bytes).map_err(|_|ProvenanceError::ManifestMismatch)?;
        Ok(ResourceObservation{app_identifier:i.app_identifier,source_version:i.source_version,bundle_version:i.bundle_version,
            source_commit:i.source_sha,source_tree:i.source_tree,app_identity_sha256:hex(&sha(&self.identity.bytes)),
            worker_manifest_sha256:hex(&sha(&self.manifest.bytes)),worker_lock_sha256:hex(&sha(WORKER_LOCK)),platform:i.platform,arch:i.arch})
    }
    /// Pins must come from the independent signed release/installation join.
    /// Preserve comparison to the actual previously held candidate; no
    /// caller path or replacement worker with merely matching name.
    pub(super) fn authenticate(&mut self,pins:&DeploymentPins,receipt:&[u8],signature:&[u8])->Result<AuthenticatedDeploymentCandidate>{
        self.recheck()?;
        let candidate=verify_authenticated_deployment(self.root.path(),pins,receipt,signature,&self.manifest.bytes)?;
        if candidate.worker.file_stamp!=self.worker.file_stamp{return Err(ProvenanceError::FileIdentityMismatch);}
        self.recheck()?;
        Ok(candidate)
    }
    pub(super) fn raw_identity(&self)->&[u8]{&self.identity.bytes}
    pub(super) fn raw_manifest(&self)->&[u8]{&self.manifest.bytes}
}


/// A distinct ordinary App-bundle trust path. The native binary contains the
/// manifest digest from its reviewed build before App compilation; a resource
/// cannot authorize itself by recomputing a manifest. This does NOT construct
/// InstalledInvocationTrust, an independent release signer or OS sandbox proof.
fn select_user_mode_worker_pin(preview:bool,stable:bool,target:Target,pins:[Option<&str>;5])->Option<&str>{
    if preview==stable{return None;}
    let pin=if preview{pins[0]}else{match(target.platform,target.arch){
        (Platform::Linux,Arch::X86_64)=>pins[1],(Platform::Windows,Arch::X86_64)=>pins[2],
        (Platform::Macos,Arch::X86_64)=>pins[3],(Platform::Macos,Arch::Aarch64)=>pins[4],_=>None,
    }};
    pin.filter(|pin|exact_sha(pin))
}
/// Preview and stable compilation use distinct pins. For universal macOS
/// each target slice receives the corresponding thin worker manifest pin;
/// stable never falls back to a Preview or another architecture's digest.
pub(in crate::extensions::broker) fn user_mode_worker_compile_pin()->Option<&'static str>{
    select_user_mode_worker_pin(crate::app_identity::REFACTOR_PREVIEW,option_env!("GITDESKTOP_FORK_STABLE").is_some(),
        Target::current().ok()?,[
        option_env!("GE_USER_WORKER_MANIFEST_SHA256"),option_env!("GE_USER_WORKER_MANIFEST_SHA256_LINUX_X64"),
        option_env!("GE_USER_WORKER_MANIFEST_SHA256_WINDOWS_X64"),option_env!("GE_USER_WORKER_MANIFEST_SHA256_MACOS_X64"),
        option_env!("GE_USER_WORKER_MANIFEST_SHA256_MACOS_ARM64")])
}
fn verify_user_mode_manifest_pin(raw:&[u8],pin:Option<&str>)->Result<()>{
    let pin=pin.filter(|pin|exact_sha(pin)).ok_or(ProvenanceError::SigningMetadataUnavailable)?;
    if hex(&sha(raw))!=pin{return Err(ProvenanceError::ManifestMismatch);}
    Ok(())
}
pub(in crate::extensions::broker) struct UserModeWorker{resources:UntrustedInstalledResources}
impl UserModeWorker{
    pub(in crate::extensions::broker) fn from_app(app:&AppHandle)->Result<Self>{
        let pin=user_mode_worker_compile_pin();
        if pin.is_none_or(|pin|!exact_sha(pin)){return Err(ProvenanceError::SigningMetadataUnavailable);}
        let mut resources=UntrustedInstalledResources::from_app_user_mode(app)?;
        verify_user_mode_manifest_pin(resources.raw_manifest(),pin)?;
        resources.recheck()?;
        Ok(Self{resources})
    }
    pub(in crate::extensions::broker) fn recheck(&mut self)->Result<()>{
        verify_user_mode_manifest_pin(self.resources.raw_manifest(),user_mode_worker_compile_pin())?;
        self.resources.recheck()
    }
    /// Resolve the actual reviewed local binary before the async typed host
    /// launch. The retained resource object remains owned through child exit.
    pub(in crate::extensions::broker) fn checked_host_path(&mut self)->Result<(PathBuf,PathBuf)>{
        self.recheck()?;
        let worker=&self.resources.worker;
        Ok((worker.parent.path().join(worker.target.filename()),worker.parent.path().to_path_buf()))
    }
    /// Fixed no-WASI Worker only, not an OS process sandbox. The user chose
    /// the normal local App integrity assumption: malicious same-account
    /// replacement between final identity check and OS exec is not covered.
    /// The blocking owner always kills/reaps its exact child on every exit.
    pub(in crate::extensions::broker) fn execute(mut self,frame:Vec<u8>,cancel:&std::sync::atomic::AtomicBool,
        deadline:std::time::Instant)->Result<Vec<u8>>{
        use std::{io::Write,process::{Command,Stdio},sync::{atomic::Ordering,mpsc},thread,time::{Duration,Instant}};
        use crate::extensions::worker_readiness::{MAX_COMPONENT_BYTES,MAX_CONTEXT_BYTES,MAX_OUTPUT_BYTES};
        const MAX_REQUEST:usize=112+MAX_COMPONENT_BYTES+MAX_CONTEXT_BYTES;
        const MAX_RESPONSE:usize=109+MAX_OUTPUT_BYTES;
        let denied=||ProvenanceError::PrivateTransportUnavailable;
        let current=||!cancel.load(Ordering::Acquire)&&Instant::now()<deadline;
        if frame.is_empty()||frame.len()>MAX_REQUEST||!current(){return Err(denied());}
        self.recheck()?;
        let worker=&self.resources.worker;
        let path=worker.parent.path().join(worker.target.filename());
        if !current(){return Err(denied());}
        let mut command=Command::new(path);
        command.arg("--worker-v1").current_dir(worker.parent.path()).env_clear()
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]{
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        // This guard owns the sole spawned child; no caller PID and no
        // kill-by-name. Worker carries no WASI imports or guest spawn API.
        struct HeldChild(std::process::Child,bool);
        impl Drop for HeldChild{fn drop(&mut self){
            if !self.1{let _=self.0.kill();let _=self.0.wait();}
        }}
        let mut child=HeldChild(command.spawn().map_err(|_|denied())?,false);
        let mut stdin=child.0.stdin.take().ok_or_else(denied)?;
        let stdout=child.0.stdout.take().ok_or_else(denied)?;
        let (wt,wr)=mpsc::sync_channel(1);
        drop(thread::Builder::new().name("ge-user-worker-input".into()).spawn(move||{
            let written=stdin.write_all(&frame).is_ok();drop(stdin);let _=wt.send(written);
        }).map_err(|_|denied())?);
        let (rt,rr)=mpsc::sync_channel(1);
        drop(thread::Builder::new().name("ge-user-worker-output".into()).spawn(move||{
            let mut raw=Vec::new();
            let result=stdout.take(MAX_RESPONSE as u64+1).read_to_end(&mut raw);
            let _=rt.send((result.is_ok()&&raw.len()<=MAX_RESPONSE).then_some(raw));
        }).map_err(|_|denied())?);
        loop{
            if !current(){return Err(denied());}
            match child.0.try_wait().map_err(|_|denied())?{
                Some(exit)=>{child.1=true;if !exit.success(){return Err(denied());}break;}
                None=>thread::sleep(Duration::from_millis(5)),
            }
        }
        let grace=||deadline.saturating_duration_since(Instant::now()).min(Duration::from_millis(250));
        if !current()||!wr.recv_timeout(grace()).unwrap_or(false){return Err(denied());}
        let raw=rr.recv_timeout(grace()).map_err(|_|denied())?.ok_or_else(denied)?;
        if !current(){return Err(denied());}
        self.recheck()?;
        if !current(){return Err(denied());}
        Ok(raw)
    }
}

#[cfg(test)]
pub(super) mod tests{
    use super::*;
    pub(in crate::extensions::broker::worker_provenance) fn fixture()->(tempfile::TempDir,std::path::PathBuf,String,String){
        let (temp,root,pins,_receipt,raw,_signer,_bytes)=super::super::tests::deployment_fixture();
        let mut m:Manifest=serde_json::from_slice(&raw).unwrap();
        let identity=serde_json::json!({
            "schemaVersion":1,"channel":"refactor-preview","sourceSha":"a".repeat(40),"sourceTree":"b".repeat(40),
            "sourceVersion":env!("CARGO_PKG_VERSION"),"bundleVersion":pins.worker.bundle_version,"appIdentifier":pins.worker.app_identifier,
            "runNumber":1,"runAttempt":1,"platform":m.platform,"arch":m.arch,"appConfigSha256":"1".repeat(64),
            "appCargoManifestSha256":hex(&sha(APP_MANIFEST)),"appCargoLockSha256":hex(&sha(APP_LOCK)),
            "frontendPackageSha256":hex(&sha(FRONTEND_PACKAGE)),"frontendLockSha256":hex(&sha(FRONTEND_LOCK))
        });
        let id=serde_json::to_vec(&identity).unwrap();
        m.app_manifest_sha256=hex(&sha(&id));m.worker_lock_sha256=hex(&sha(WORKER_LOCK));
        fs::write(root.join(IDENTITY),id).unwrap();fs::write(root.join(WORKER_MANIFEST),serde_json::to_vec(&m).unwrap()).unwrap();
        (temp,root,m.app_identifier,m.bundle_version)
    }
    #[test]
    fn user_mode_stable_target_pins_never_fall_back_to_preview_or_other_arch(){
        let a="a".repeat(64);let b="b".repeat(64);let c="c".repeat(64);let d="d".repeat(64);let e="e".repeat(64);
        let pins=[Some(a.as_str()),Some(b.as_str()),Some(c.as_str()),Some(d.as_str()),Some(e.as_str())];
        let linux=Target{platform:Platform::Linux,arch:Arch::X86_64};let win=Target{platform:Platform::Windows,arch:Arch::X86_64};
        let intel=Target{platform:Platform::Macos,arch:Arch::X86_64};let arm=Target{platform:Platform::Macos,arch:Arch::Aarch64};
        assert_eq!(select_user_mode_worker_pin(true,false,arm,pins),Some(a.as_str()));
        assert_eq!(select_user_mode_worker_pin(false,true,linux,pins),Some(b.as_str()));
        assert_eq!(select_user_mode_worker_pin(false,true,win,pins),Some(c.as_str()));
        assert_eq!(select_user_mode_worker_pin(false,true,intel,pins),Some(d.as_str()));
        assert_eq!(select_user_mode_worker_pin(false,true,arm,pins),Some(e.as_str()));
        assert!(select_user_mode_worker_pin(false,true,arm,[Some(a.as_str()),None,None,Some(d.as_str()),None]).is_none());
        assert!(select_user_mode_worker_pin(true,true,arm,pins).is_none());
    }
    #[test]
    fn user_mode_worker_manifest_pin_is_exact_and_independent_of_packaged_metadata(){
        let raw=b"fixture manifest bytes";let pin=hex(&sha(raw));
        assert!(verify_user_mode_manifest_pin(raw,Some(&pin)).is_ok());
        assert!(verify_user_mode_manifest_pin(b"replacement",Some(&pin)).is_err());
        assert!(verify_user_mode_manifest_pin(raw,None).is_err());
        assert!(verify_user_mode_manifest_pin(raw,Some(&"0".repeat(64))).is_err());
    }
    #[test]
    fn installed_worker_channel_selection_requires_one_exact_fork_mode(){
        use crate::app_identity::{REFACTOR_PREVIEW_IDENTIFIER as PREVIEW,FORK_STABLE_IDENTIFIER as STABLE};
        assert_eq!(InstalledChannel::from_host(true,false,PREVIEW).unwrap(),InstalledChannel::RefactorPreview);
        assert_eq!(InstalledChannel::from_host(false,true,STABLE).unwrap(),InstalledChannel::ForkStable);
        for (preview,stable,identifier) in [(true,true,PREVIEW),(true,true,STABLE),
            (false,false,PREVIEW),(false,false,STABLE),(true,false,STABLE),(false,true,PREVIEW),
            (false,true,"com.thebguy.gitdesktop"),(true,false,"synthetic.app")]{
            assert!(InstalledChannel::from_host(preview,stable,identifier).is_err());
        }
    }
    #[test]
    fn installed_worker_stable_paths_are_exact_per_arch_with_no_preview_fallback(){
        let resources=Path::new("resources");let app_data=Path::new("app-data");
        for (platform,arch,key) in [(Platform::Linux,Arch::X86_64,"linux-x86_64"),
            (Platform::Windows,Arch::X86_64,"windows-x86_64"),(Platform::Macos,Arch::X86_64,"macos-x86_64"),
            (Platform::Macos,Arch::Aarch64,"macos-aarch64")]{
            let target=Target{platform,arch};
            let (root,trust)=InstalledChannel::ForkStable.installed_paths(target,resources,app_data).unwrap();
            assert_eq!(root,resources.join(STABLE_RESOURCE_DIRECTORY).join(key));
            assert_eq!(trust,app_data.join(TRUST_DIRECTORY).join(key));
            assert_eq!(InstalledChannel::RefactorPreview.installed_paths(target,resources,app_data).unwrap(),
                (resources.to_path_buf(),app_data.join(TRUST_DIRECTORY)));
        }
        for platform in [Platform::Linux,Platform::Windows]{
            assert_eq!(InstalledChannel::ForkStable.installed_paths(Target{platform,arch:Arch::Aarch64},resources,app_data).err(),
                Some(ProvenanceError::UnsupportedTarget));
        }
    }
    #[test]
    fn installed_worker_stable_candidate_is_distinct_from_preview_and_not_authority(){
        use crate::app_identity::{REFACTOR_PREVIEW_IDENTIFIER as PREVIEW,FORK_STABLE_IDENTIFIER as STABLE};
        let (_temp,root,_fixture_id,bundle)=fixture();
        let trust=root.join(TRUST_DIRECTORY);
        let id=root.join(IDENTITY);let manifest_path=root.join(WORKER_MANIFEST);
        let mut identity:serde_json::Value=serde_json::from_slice(&fs::read(&id).unwrap()).unwrap();
        identity["channel"]=serde_json::json!("fork-stable");
        identity["appIdentifier"]=serde_json::json!(STABLE);
        let raw=serde_json::to_vec(&identity).unwrap();
        let mut m:Manifest=serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();
        m.app_identifier=STABLE.into();m.app_manifest_sha256=hex(&sha(&raw));
        fs::write(&id,raw).unwrap();
        fs::write(&manifest_path,serde_json::to_vec(&m).unwrap()).unwrap();
        let stable=InstalledChannel::from_host(false,true,STABLE).unwrap();
        let preview=InstalledChannel::from_host(true,false,PREVIEW).unwrap();
        let mut v=UntrustedInstalledResources::read_for_channel(&root,&trust,&bundle,stable).unwrap();
        assert_eq!(v.observation().unwrap().app_identifier,STABLE);
        assert!(matches!(&v.detached,DetachedStatus::Missing));
        assert_eq!(require_installed_worker_provenance(),Err(ProvenanceError::SigningMetadataUnavailable));
        assert!(UntrustedInstalledResources::read_for_channel(&root,&trust,&bundle,preview).is_err());
        drop(v); // Windows keeps held metadata handles read-only until dropped.
        // Even a recomputed manifest identity digest cannot override the
        // independently host-selected channel; no signature evaluation here.
        identity["channel"]=serde_json::json!("refactor-preview");
        let raw=serde_json::to_vec(&identity).unwrap();m.app_manifest_sha256=hex(&sha(&raw));
        fs::write(&id,raw).unwrap();fs::write(&manifest_path,serde_json::to_vec(&m).unwrap()).unwrap();
        assert!(UntrustedInstalledResources::read_for_channel(&root,&trust,&bundle,stable).is_err());
        assert!(UntrustedInstalledResources::read_for_channel(&root,&trust,&bundle,preview).is_err());
        // Also deny the converse: Preview identity with stable channel.
        identity["channel"]=serde_json::json!("fork-stable");identity["appIdentifier"]=serde_json::json!(PREVIEW);
        let raw=serde_json::to_vec(&identity).unwrap();m.app_identifier=PREVIEW.into();m.app_manifest_sha256=hex(&sha(&raw));
        fs::write(&id,raw).unwrap();fs::write(&manifest_path,serde_json::to_vec(&m).unwrap()).unwrap();
        assert!(UntrustedInstalledResources::read_for_channel(&root,&trust,&bundle,stable).is_err());
        assert!(UntrustedInstalledResources::read_for_channel(&root,&trust,&bundle,preview).is_err());
    }
    #[test]
    fn installed_worker_inputs_only_fixed_candidate_bytes_and_no_detached_authority(){
        let (_temp,root,identifier,bundle)=fixture();
        let trust=root.join(TRUST_DIRECTORY);
        let mut v=UntrustedInstalledResources::read(&root,&trust,&identifier,&bundle).unwrap();
        assert!(matches!(&v.detached,DetachedStatus::Missing));
        assert!(!v.raw_identity().is_empty());assert!(!v.raw_manifest().is_empty());
        assert!(!trust.exists());v.recheck().unwrap();
        assert!(UntrustedInstalledResources::read(&root,&trust,"wrong.application",&bundle).is_err());
        assert!(UntrustedInstalledResources::read(&root,&trust,&identifier,"9.9.9").is_err());
    }
    #[test]
    fn installed_worker_inputs_detached_partial_and_unverified_signatures(){
        let (_temp,root,identifier,bundle)=fixture();let trust=root.join(TRUST_DIRECTORY);fs::create_dir(&trust).unwrap();
        fs::write(trust.join(SIGNED_NAMES[0]),b"{}").unwrap();
        assert!(UntrustedInstalledResources::read(&root,&trust,&identifier,&bundle).is_err());
        fs::write(trust.join(SIGNED_NAMES[1]),[0;64]).unwrap();
        fs::write(trust.join(SIGNED_NAMES[2]),b"{}").unwrap();fs::write(trust.join(SIGNED_NAMES[3]),[0;63]).unwrap();
        assert!(UntrustedInstalledResources::read(&root,&trust,&identifier,&bundle).is_err());
        fs::write(trust.join(SIGNED_NAMES[3]),[0;64]).unwrap();
        let mut input=UntrustedInstalledResources::read(&root,&trust,&identifier,&bundle).unwrap();
        // All-zero signatures remain unverified bytes, never a proof.
        let DetachedStatus::Present(signed)=&mut input.detached else{panic!("missing detached input")};
        signed.recheck().unwrap();assert_eq!(signed.raw().1,&[0;64]);
        assert_eq!(require_installed_worker_provenance(),Err(ProvenanceError::SigningMetadataUnavailable));
    }
    #[cfg(unix)]
    #[test]
    fn installed_worker_inputs_reject_metadata_link_and_same_bytes_replacement(){
        let (_temp,root,identifier,bundle)=fixture();let trust=root.join(TRUST_DIRECTORY);
        let mut input=UntrustedInstalledResources::read(&root,&trust,&identifier,&bundle).unwrap();
        let path=root.join(IDENTITY);let old=fs::read(&path).unwrap();
        fs::rename(&path,root.join("old-identity")).unwrap();fs::write(&path,old).unwrap();
        assert!(input.recheck().is_err());
        fs::remove_file(&path).unwrap();std::os::unix::fs::symlink(root.join("old-identity"),&path).unwrap();
        assert!(UntrustedInstalledResources::read(&root,&trust,&identifier,&bundle).is_err());
    }
}
