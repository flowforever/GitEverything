//! First-party synthetic executable package materialization, not production
//! fetching, authentication, installation, activation or renderer IPC.
use super::*;
use crate::extensions::acquisition::executable_fixture as archive;
use std::{collections::BTreeMap,time::{Duration,Instant}};
use uuid::Uuid;

const GITHUB_ASSET:&str="https://api.github.com/repos/example/fixture/releases/assets/42";
const NPM_TARBALL:&str="https://registry.npmjs.org/fixture-transform/-/fixture-transform-1.2.3.tgz";
const MAX_APPROVAL_AGE:Duration=Duration::from_secs(30);

#[derive(Debug,Clone,PartialEq,Eq)]
pub(in crate::extensions::broker) struct PreviewReceipt {
    pub(in crate::extensions::broker) id:InstalledComponentIdentity,
    pub(in crate::extensions::broker) registry_epoch:Uuid,
    // Component is portable; positive artifact proof is not permission to
    // instantiate on any host. All runtime restrictions are explicit.
    pub(in crate::extensions::broker) platform:(&'static str,&'static str),
    pub(in crate::extensions::broker) world:&'static str,
    pub(in crate::extensions::broker) abi:&'static str,
    pub(in crate::extensions::broker) permissions:Vec<String>,
}

pub(in crate::extensions::broker) struct FixtureApproval {
    pub(in crate::extensions::broker) snapshot:VerifiedExecutable,
    pub(in crate::extensions::broker) epoch:Uuid,
    pub(in crate::extensions::broker) expires:Instant,
}

pub(in crate::extensions::broker) struct FixturePreview{
    snapshot:VerifiedExecutable,
    receipt:PreviewReceipt,
    expires:Instant,
}
impl FixturePreview{
    pub(in crate::extensions::broker) fn receipt(&self)->PreviewReceipt{self.receipt.clone()}
    pub(in crate::extensions::broker) fn approve(self,approved:bool,observed:&PreviewReceipt,current_epoch:Uuid,now:Instant)->Result<FixtureApproval>{
        if !approved||now>=self.expires||current_epoch!=self.receipt.registry_epoch||observed!=&self.receipt||
            self.snapshot.revalidate()?!=self.receipt.id{return Err(SnapshotError::Scope);}
        Ok(FixtureApproval{snapshot:self.snapshot,epoch:self.receipt.registry_epoch,expires:self.expires})
    }
}

fn preview(files:BTreeMap<String,Vec<u8>>,raw_lock:Vec<u8>,p:Expected,epoch:Uuid,now:Instant)->Result<FixturePreview>{
    if epoch.is_nil()||!matches!(std::env::consts::OS,"linux"|"macos"|"windows")||
       !matches!(std::env::consts::ARCH,"x86_64"|"aarch64"){return Err(SnapshotError::Scope);}
    let entries=files.into_iter().map(|(name,bytes)|Entry{name,bytes,kind:EntryKind::Regular}).collect();
    let snapshot=verify_candidate(entries,raw_lock,&p)?;
    let snapshot=VerifiedExecutable{expected:p,snapshot};
    let receipt=PreviewReceipt{id:snapshot.revalidate()?,registry_epoch:epoch,
        platform:(std::env::consts::OS,std::env::consts::ARCH),world:WORLD,abi:WORKER_ABI,permissions:vec![]};
    if !receipt.permissions.is_empty(){return Err(SnapshotError::Scope);}
    Ok(FixturePreview{snapshot,receipt,expires:now.checked_add(MAX_APPROVAL_AGE).ok_or(SnapshotError::Scope)?})
}

fn github(raw:&[u8],raw_lock:Vec<u8>,p:Expected,epoch:Uuid,now:Instant)->Result<FixturePreview>{
    if p.source_kind!=SourceKind::Github||p.source_locator!=sha(GITHUB_ASSET.as_bytes()){return Err(SnapshotError::SourceLock);}
    let files=archive::github_zip(raw,p.resolved_material).map_err(|_|SnapshotError::EntrySet)?;
    preview(files,raw_lock,p,epoch,now)
}
fn npm(raw:&[u8],sha512:[u8;64],raw_lock:Vec<u8>,p:Expected,epoch:Uuid,now:Instant)->Result<FixturePreview>{
    if p.source_kind!=SourceKind::Npm||p.source_locator!=sha(NPM_TARBALL.as_bytes())||p.resolved_material!=sha(raw)||p.version!="1.2.3"{
        return Err(SnapshotError::SourceLock);}
    let files=archive::npm_tgz(raw,sha512,"fixture-transform","1.2.3").map_err(|_|SnapshotError::EntrySet)?;
    preview(files,raw_lock,p,epoch,now)
}
#[cfg(unix)]
fn local(path:&std::path::Path,raw_lock:Vec<u8>,p:Expected,epoch:Uuid,now:Instant)->Result<FixturePreview>{
    use std::os::unix::ffi::OsStrExt;
    if p.source_kind!=SourceKind::LocalDirectory{return Err(SnapshotError::SourceLock);}
    let(root,files)=crate::extensions::package::executable_directory_fixture(path,MAX_MANIFEST_BYTES,MAX_COMPONENT_BYTES)
        .map_err(|_|SnapshotError::EntrySet)?;
    if p.source_locator!=sha(root.as_os_str().as_bytes())||p.resolved_material!=p.package_digest{return Err(SnapshotError::SourceLock);}
    preview(files,raw_lock,p,epoch,now)
}

// An independent synthetic package producer supplies exact fixture pins. No
// trust key or renderer caller can use this to mint production authority.
fn fixture_material()->(Expected,ExecutableManifest,Vec<u8>){tests::fixture()}
fn fixture_seal(mut p:Expected,m:&ExecutableManifest,body:&[u8],kind:SourceKind,locator:[u8;32],material:[u8;32])->(Expected,Vec<u8>){
    p.source_kind=kind;p.source_locator=locator;p.resolved_material=material;
    let(_,lock)=tests::seal(&mut p,m,body);(p,lock)
}
fn raw_github(m:&ExecutableManifest,b:&[u8])->Vec<u8>{
    let raw=serde_json::to_vec(m).unwrap();
    archive::zip(&[("manifest.json",&raw,0o100644,true),("component.wasm",b,0o100644,false)])
}
pub(in crate::extensions::broker) fn github_fixture_preview(epoch:Uuid,now:Instant)->FixturePreview{
    let(p,m,b)=fixture_material();let raw=raw_github(&m,&b);
    let(p,lock)=fixture_seal(p,&m,&b,SourceKind::Github,sha(GITHUB_ASSET.as_bytes()),sha(&raw));
    github(&raw,lock,p,epoch,now).unwrap()
}

#[cfg(test)]
#[test]
fn executable_acquisition_github_exact_bytes_and_one_shot_approval(){
    let now=Instant::now();let epoch=Uuid::new_v4();
    let p=github_fixture_preview(epoch,now);let mut observed=p.receipt();observed.permissions.push("git.write".into());
    assert!(p.approve(true,&observed,epoch,now).is_err());
    let p=github_fixture_preview(epoch,now);let observed=p.receipt();assert!(p.approve(false,&observed,epoch,now).is_err());
    let p=github_fixture_preview(epoch,now);let observed=p.receipt();assert!(p.approve(true,&observed,Uuid::new_v4(),now).is_err());
    let p=github_fixture_preview(epoch,now);let observed=p.receipt();assert!(p.approve(true,&observed,epoch,now+MAX_APPROVAL_AGE).is_err());
    let p=github_fixture_preview(epoch,now);let mut observed=p.receipt();observed.platform=("foreign","x86_64");assert!(p.approve(true,&observed,epoch,now).is_err());
    let p=github_fixture_preview(epoch,now);let observed=p.receipt();let approved=p.approve(true,&observed,epoch,now).unwrap();
    assert_eq!(approved.snapshot.revalidate().unwrap(),observed.id);
    assert_eq!(approved.snapshot.component(),COMPONENT_MAGIC.as_slice());
    assert_eq!(require_executable_snapshot(),Err(SnapshotError::ExecutableSnapshotUnavailable));
}
#[cfg(test)]
#[test]
fn executable_acquisition_github_rejects_archive_mismatch_and_nonregular_entries(){
    let(p,m,b)=fixture_material();let raw=raw_github(&m,&b);
    let(p,lock)=fixture_seal(p,&m,&b,SourceKind::Github,sha(GITHUB_ASSET.as_bytes()),sha(&raw));
    let mut changed=raw;changed[0]^=1;
    assert!(github(&changed,lock,p,Uuid::new_v4(),Instant::now()).is_err());
    let manifest=serde_json::to_vec(&m).unwrap();
    for (name,mode) in [("../component.wasm",0o100644),("component.wasm",0o120777),("component.wasm",0o100755),("manifest.json",0o100644),("extra.exe",0o100644)]{
        let raw=archive::zip(&[("manifest.json",&manifest,0o100644,false),(name,&b,mode,false)]);
        let(p,_,_)=fixture_material();let(p,lock)=fixture_seal(p,&m,&b,SourceKind::Github,sha(GITHUB_ASSET.as_bytes()),sha(&raw));
        assert!(github(&raw,lock,p,Uuid::new_v4(),Instant::now()).is_err());
    }
}
#[cfg(test)]
#[test]
fn executable_acquisition_npm_integrity_identity_and_no_lifecycle(){
    let(_p,m,b)=fixture_material();let manifest=serde_json::to_vec(&m).unwrap();
    let good=br#"{"name":"fixture-transform","version":"1.2.3"}"#;
    for (metadata,accepted) in [(good.as_slice(),true),(br#"{"name":"foreign","version":"1.2.3"}"#.as_slice(),false),
        (br#"{"name":"fixture-transform","version":"1.2.3","scripts":{"postinstall":"denied"}}"#.as_slice(),false),
        (br#"{"name":"fixture-transform","name":"fixture-transform","version":"1.2.3"}"#.as_slice(),false)]{
        let raw=archive::tgz(&[("package/package.json",metadata,b'0',0o644),("package/manifest.json",&manifest,b'0',0o644),
            ("package/component.wasm",&b,b'0',0o644)]);
        let integrity=digest::digest(&digest::SHA512,&raw).as_ref().try_into().unwrap();
        let(p,_,_)=fixture_material();let(p,lock)=fixture_seal(p,&m,&b,SourceKind::Npm,sha(NPM_TARBALL.as_bytes()),sha(&raw));
        assert_eq!(npm(&raw,integrity,lock,p,Uuid::new_v4(),Instant::now()).is_ok(),accepted);
        let(p,_,_)=fixture_material();let(p,lock)=fixture_seal(p,&m,&b,SourceKind::Npm,sha(NPM_TARBALL.as_bytes()),sha(&raw));
        assert!(npm(&raw,[0;64],lock,p,Uuid::new_v4(),Instant::now()).is_err());
    }
}
#[cfg(unix)]
#[cfg(test)]
#[test]
fn executable_acquisition_local_owned_bytes_links_extra_and_no_live_reload(){
    use std::{fs,os::unix::{ffi::OsStrExt,fs::symlink}};
    let temp=tempfile::tempdir().unwrap();let root=fs::canonicalize(temp.path()).unwrap();
    let(_p,m,b)=fixture_material();let manifest=serde_json::to_vec(&m).unwrap();
    fs::write(root.join("manifest.json"),&manifest).unwrap();fs::write(root.join("component.wasm"),&b).unwrap();
    let make=||{let(p,_,_)=fixture_material();fixture_seal(p,&m,&b,SourceKind::LocalDirectory,sha(root.as_os_str().as_bytes()),package_digest(&manifest,&b))};
    let(p,lock)=make();let now=Instant::now();let epoch=Uuid::new_v4();
    let preview=local(&root,lock,p,epoch,now).unwrap();let observed=preview.receipt();
    // Approval consumes exact copied bytes, never rereads a mutable directory.
    fs::write(root.join("component.wasm"),b"changed").unwrap();
    assert_eq!(preview.approve(true,&observed,epoch,now).unwrap().snapshot.component(),b.as_slice());
    let(p,lock)=make();assert!(local(&root,lock,p,epoch,now).is_err());
    fs::write(root.join("component.wasm"),&b).unwrap();
    fs::hard_link(root.join("component.wasm"),root.join("other")).unwrap();
    let(p,lock)=make();assert!(local(&root,lock,p,epoch,now).is_err());
    fs::remove_file(root.join("other")).unwrap();
    fs::remove_file(root.join("component.wasm")).unwrap();symlink(root.join("manifest.json"),root.join("component.wasm")).unwrap();
    let(p,lock)=make();assert!(local(&root,lock,p,epoch,now).is_err());
}
