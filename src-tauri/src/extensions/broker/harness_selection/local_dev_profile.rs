//! Read-only native observation of a flat, explicitly pinned local developer
//! Pi profile bundle. A manifest is not a signed provider profile, dependency
//! execution proof, account, grant, sandbox or launch authorization.
use super::*;
use serde::Deserialize;
use std::{collections::BTreeSet,ffi::OsStr};

const NAME:&str="giteverything-local-profile.json";
const MAX_MANIFEST:u64=64*1024;
const MAX_FILES:usize=64;
const MAX_TOTAL:u64=512*1024*1024;
const VERSION:&str="1.12.0";
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct ProfileManifest{
    schema_version:u32,provider:String,provider_version:String,profile_kind:String,
    executable:Pin,entrypoint:Pin,dependencies:Vec<Pin>,permissions:Vec<String>,
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Pin{path:String,sha256:String,bytes:u64}
fn valid_name(p:&str)->bool{
    !p.is_empty()&&p.len()<=128&&!p.starts_with('.')&&!p.ends_with('.')&&
    p.bytes().all(|c|c.is_ascii_alphanumeric()||matches!(c,b'.'|b'_'|b'-'))&&
    p!=NAME
}
fn hex_digest(d:&[u8;32])->String{d.iter().map(|b|format!("{b:02x}")).collect()}
fn valid_pin(pin:&Pin)->bool{
    valid_name(&pin.path)&&pin.bytes>0&&pin.bytes<=MAX_BINARY&&pin.sha256.len()==64&&
    pin.sha256.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))
}
fn check_private_root(root:&ExactDirectory)->Result<()>{
    root.verify().map_err(|_|Error::IdentityChanged)?;
    #[cfg(unix)]{
        use std::os::unix::fs::MetadataExt;
        let meta=root.held_file().metadata().map_err(|_|Error::IdentityChanged)?;
        // SAFETY: geteuid has no arguments and returns the current native user.
        if !meta.is_dir()||meta.uid()!=unsafe{libc::geteuid()}||meta.mode()&0o7777!=0o700{return Err(Error::Denied)}
        Ok(())
    }
    // Do not claim Windows owner-only ACL until a concrete native verifier
    // for this selected profile directory exists. No alternate path.
    #[cfg(windows)]{Err(Error::Denied)}
}
fn check_owned_file(file:&File)->Result<()>{
    #[cfg(unix)]{
        use std::os::unix::fs::MetadataExt;
        let m=file.metadata().map_err(|_|Error::IdentityChanged)?;
        // Actual current native user, no group/other writable file or
        // special setuid/setgid/sticky mode. This is not confinement.
        if m.uid()!=unsafe{libc::geteuid()}||m.mode()&0o7022!=0{return Err(Error::Denied)}
        Ok(())
    }
    #[cfg(windows)]{let _=file;Err(Error::Denied)}
}
struct HeldFile{name:String,file:File,stamp:Stamp,sha:[u8;32],executable:bool}
impl HeldFile{
    fn capture(root:&ExactDirectory,name:&str,executable:bool,max:u64,deadline:Instant)->Result<Self>{
        let mut file=open_regular_for(root,OsStr::new(name),executable)?;
        check_owned_file(&file)?;
        let stamp=stamp_for(&file,executable)?;
        if stamp.bytes>max{return Err(Error::InvalidSelection)}
        let sha=hash_regular_for(&mut file,stamp,executable,Some(deadline))?;
        Ok(Self{name:name.into(),file,stamp,sha,executable})
    }
    fn verify(&mut self,root:&ExactDirectory,deadline:Instant)->Result<()>{
        let mut current=open_regular_for(root,OsStr::new(&self.name),self.executable)?;
        check_owned_file(&current)?;check_owned_file(&self.file)?;
        if stamp_for(&current,self.executable)?!=self.stamp||
            hash_regular_for(&mut current,self.stamp,self.executable,Some(deadline))?!=self.sha||
            hash_regular_for(&mut self.file,self.stamp,self.executable,Some(deadline))?!=self.sha{
            return Err(Error::ContentChanged)
        }
        if stamp_for(&open_regular_for(root,OsStr::new(&self.name),self.executable)?,self.executable)?!=self.stamp{return Err(Error::IdentityChanged)}
        Ok(())
    }
}
#[derive(Clone,Copy,PartialEq,Eq)]
pub(super) struct LocalProfileIdentity{nonce:Uuid,manifest_sha:[u8;32],bundle_sha:[u8;32]}
pub(super) struct ObservedLocalProfile{
    root:ExactDirectory,manifest:HeldFile,files:Vec<HeldFile>,identity:LocalProfileIdentity,retired:bool,
}
impl ObservedLocalProfile{
    pub(super) fn capture(path:&Path,deadline:Instant)->Result<Self>{
        if deadline<=Instant::now()||!path.is_absolute()||path.components().any(|p|matches!(p,Component::CurDir|Component::ParentDir)){return Err(Error::Denied)}
        let root=ExactDirectory::capture(path).map_err(|_|Error::InvalidSelection)?;
        check_private_root(&root)?;
        let mut manifest=HeldFile::capture(&root,NAME,false,MAX_MANIFEST,deadline)?;
        if manifest.stamp.bytes>MAX_MANIFEST{return Err(Error::InvalidSelection)}
        manifest.file.seek(SeekFrom::Start(0)).map_err(|_|Error::ContentChanged)?;
        let mut bytes=Vec::new();
        (&mut manifest.file).take(MAX_MANIFEST+1).read_to_end(&mut bytes).map_err(|_|Error::ContentChanged)?;
        if bytes.len() as u64!=manifest.stamp.bytes||digest::digest(&digest::SHA256,&bytes).as_ref()!=manifest.sha.as_slice(){return Err(Error::ContentChanged)}
        let m:ProfileManifest=serde_json::from_slice(&bytes).map_err(|_|Error::InvalidSelection)?;
        if m.schema_version!=1||m.provider!="pi"||m.provider_version!=VERSION||m.profile_kind!="isolated-local-dev"||
            !m.permissions.is_empty()||m.dependencies.len()>MAX_FILES-2{return Err(Error::Denied)}
        let mut names=BTreeSet::new();names.insert(NAME.to_ascii_lowercase());
        let mut total=manifest.stamp.bytes;
        let mut files=Vec::new();
        let pins=std::iter::once((&m.executable,true)).chain(std::iter::once((&m.entrypoint,false))).chain(m.dependencies.iter().map(|p|(p,false)));
        for (pin,exec) in pins{
            if deadline<=Instant::now()||!valid_pin(pin)||!names.insert(pin.path.to_ascii_lowercase()){return Err(Error::Denied)}
            total=total.checked_add(pin.bytes).filter(|n|*n<=MAX_TOTAL).ok_or(Error::Denied)?;
            let file=HeldFile::capture(&root,&pin.path,exec,pin.bytes,deadline)?;
            if file.stamp.bytes!=pin.bytes||hex_digest(&file.sha)!=pin.sha256{return Err(Error::ContentChanged)}
            files.push(file);
        }
        let mut hash=digest::Context::new(&digest::SHA256);
        hash.update(b"GitEverything Local Profile Observation V1\0");
        hash.update(&manifest.sha);
        for f in &files{hash.update(&(f.name.len() as u16).to_be_bytes());hash.update(f.name.as_bytes());hash.update(&f.sha)}
        let identity=LocalProfileIdentity{nonce:Uuid::new_v4(),manifest_sha:manifest.sha,bundle_sha:hash.finish().as_ref().try_into().expect("SHA256 length")};
        let mut observed=Self{root,manifest,files,identity,retired:false};
        observed.recheck(deadline)?;Ok(observed)
    }
    pub(super) fn identity(&self)->LocalProfileIdentity{self.identity}
    pub(super) fn recheck(&mut self,deadline:Instant)->Result<()>{
        if self.retired{return Err(Error::Closed)}
        let result=self.verify(deadline);if result.is_err(){self.retired=true}result
    }
    fn verify(&mut self,deadline:Instant)->Result<()>{
        if Instant::now()>=deadline{return Err(Error::Expired)}
        check_private_root(&self.root)?;
        let expected:BTreeSet<_>=std::iter::once(NAME.to_owned()).chain(self.files.iter().map(|f|f.name.clone())).collect();
        let mut actual=BTreeSet::new();
        for item in fs::read_dir(self.root.path()).map_err(|_|Error::IdentityChanged)?{
            let item=item.map_err(|_|Error::IdentityChanged)?;
            let name=item.file_name().into_string().map_err(|_|Error::InvalidSelection)?;
            if !expected.contains(&name)||!actual.insert(name)||actual.len()>MAX_FILES+1{return Err(Error::Denied)}
        }
        if expected!=actual{return Err(Error::ContentChanged)}
        self.manifest.verify(&self.root,deadline)?;
        for f in &mut self.files{if Instant::now()>=deadline{return Err(Error::Expired)}f.verify(&self.root,deadline)?}
        check_private_root(&self.root)?;
        if Instant::now()>=deadline{return Err(Error::Expired)}Ok(())
    }
    pub(super) fn native_confirmation(&self)->Result<String>{
        let root=self.root.path().to_str().filter(|s|!s.is_empty()&&s.len()<=1024&&s.chars().all(|c|!c.is_control()&&!matches!(c,'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))).ok_or(Error::InvalidSelection)?;
        Ok(format!("Observe this private local Pi developer profile only?\n\nFolder: {root}\nDeclared Pi version: {VERSION}\nManifest SHA-256: {}\nPinned bundle SHA-256: {}\nPinned files: {}\nHost permissions: none\n\nThis validates declared file identities and metadata only. It does not prove executable provider identity, runtime dependency closure, account, sandbox or permission. No process will be launched.",hex_digest(&self.identity.manifest_sha),hex_digest(&self.identity.bundle_sha),self.files.len()))
    }
}
#[cfg(all(test,unix))]
mod tests{
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    fn pin(name:&str,body:&[u8])->serde_json::Value{serde_json::json!({"path":name,"sha256":hex_digest(&digest::digest(&digest::SHA256,body).as_ref().try_into().unwrap()),"bytes":body.len()})}
    fn fixture()->tempfile::TempDir{
        let root=tempfile::tempdir().unwrap();fs::set_permissions(root.path(),fs::Permissions::from_mode(0o700)).unwrap();
        let binary=b"opaque executable fixture";let entry=b"opaque entrypoint fixture";let dep=b"opaque dependency fixture";
        fs::write(root.path().join("node"),binary).unwrap();fs::set_permissions(root.path().join("node"),fs::Permissions::from_mode(0o700)).unwrap();
        fs::write(root.path().join("entry.mjs"),entry).unwrap();fs::write(root.path().join("deps.bin"),dep).unwrap();
        fs::write(root.path().join(NAME),serde_json::to_vec(&serde_json::json!({"schemaVersion":1,"provider":"pi","providerVersion":"1.12.0","profileKind":"isolated-local-dev","executable":pin("node",binary),"entrypoint":pin("entry.mjs",entry),"dependencies":[pin("deps.bin",dep)],"permissions":[]})).unwrap()).unwrap();root
    }
    fn deadline()->Instant{Instant::now()+Duration::from_secs(30)}
    #[test]
    fn native_local_profile_pins_metadata_and_retires_on_drift(){
        let d=fixture();let p=fs::canonicalize(d.path()).unwrap();
        assert!(ObservedLocalProfile::capture(&p,Instant::now()).is_err());
        let mut expired=ObservedLocalProfile::capture(&p,deadline()).unwrap();
        assert!(expired.recheck(Instant::now()).is_err());assert_eq!(expired.recheck(deadline()),Err(Error::Closed));
        let mut row=ObservedLocalProfile::capture(&p,deadline()).unwrap();
        assert!(row.native_confirmation().unwrap().contains("No process will be launched"));
        assert!(row.recheck(deadline()).is_ok());fs::write(p.join("deps.bin"),b"changed").unwrap();
        assert!(row.recheck(deadline()).is_err());assert_eq!(row.recheck(deadline()),Err(Error::Closed));
    }
    #[test]
    fn native_local_profile_denies_unlisted_symlink_hardlink_and_foreign_mode(){
        let d=fixture();let p=fs::canonicalize(d.path()).unwrap();fs::write(p.join("unlisted"),b"unexpected").unwrap();
        assert!(ObservedLocalProfile::capture(&p,deadline()).is_err());fs::remove_file(p.join("unlisted")).unwrap();
        fs::hard_link(p.join("deps.bin"),p.join("alias")).unwrap();assert!(ObservedLocalProfile::capture(&p,deadline()).is_err());fs::remove_file(p.join("alias")).unwrap();
        fs::rename(p.join("deps.bin"),p.join("actual")).unwrap();std::os::unix::fs::symlink(p.join("actual"),p.join("deps.bin")).unwrap();
        assert!(ObservedLocalProfile::capture(&p,deadline()).is_err());fs::remove_file(p.join("deps.bin")).unwrap();fs::rename(p.join("actual"),p.join("deps.bin")).unwrap();
        fs::set_permissions(&p,fs::Permissions::from_mode(0o755)).unwrap();assert!(ObservedLocalProfile::capture(&p,deadline()).is_err());
    }
}
