//! Fixed native installed-byte acquisition only. Neither the packaged app
//! identity nor the detached trust files establish trust. A provisioned
//! platform verifier, independently pinned release root, protected rollback
//! state and native owner issuer must authenticate them before use.
use super::*;
use tauri::{AppHandle,Manager};
const IDENTITY:&str="app-identity.json";
const WORKER_MANIFEST:&str="worker-manifest.json";
const TRUST_DIRECTORY:&str="worker-trust-input-v1";
const SIGNED_NAMES:[&str;4]=["release-policy.json","release-policy.sig","deployment-receipt.json","deployment-receipt.sig"];
const WORKER_LOCK:&[u8]=include_bytes!("../../../../../plugin-host/Cargo.lock");
const APP_MANIFEST:&[u8]=include_bytes!("../../../../Cargo.toml");
const APP_LOCK:&[u8]=include_bytes!("../../../../Cargo.lock");
const FRONTEND_PACKAGE:&[u8]=include_bytes!("../../../../../package.json");
const FRONTEND_LOCK:&[u8]=include_bytes!("../../../../../pnpm-lock.yaml");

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
        if !crate::app_identity::REFACTOR_PREVIEW||app.config().identifier!=crate::app_identity::REFACTOR_PREVIEW_IDENTIFIER{return Err(ProvenanceError::SigningMetadataUnavailable);}
        let resources=app.path().resource_dir().map_err(|_|file_error())?;
        let trust=app.path().app_data_dir().map_err(|_|file_error())?.join(TRUST_DIRECTORY);
        Self::read(&resources,&trust,&app.config().identifier,&app.package_info().version.to_string())
    }
    pub(super) fn read(resources:&Path,trust:&Path,identifier:&str,bundle:&str)->Result<Self>{
        let root=ExactDirectory::capture(resources).map_err(|_|file_error())?;
        let identity=HeldMetadata::acquire(&root,IDENTITY,MAX_MANIFEST)?.ok_or_else(file_error)?;
        let manifest=HeldMetadata::acquire(&root,WORKER_MANIFEST,MAX_MANIFEST)?.ok_or_else(file_error)?;
        let i:AppIdentity=serde_json::from_slice(&identity.bytes).map_err(|_|ProvenanceError::ManifestMismatch)?;
        let target=Target::current()?;
        if i.schema_version!=1||i.channel!="refactor-preview"||i.app_identifier!=identifier||i.bundle_version!=bundle||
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
        let detached=signed_inputs(trust)?;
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
