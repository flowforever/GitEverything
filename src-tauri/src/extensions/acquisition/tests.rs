// Synthetic transport only: verifies exact native URLs and response bytes.
// No live GitHub/npm request, external package, real credentials or script.
use super::*;
use serde_json::json;
use std::{collections::VecDeque,io::Write,sync::Mutex};
use flate2::{write::{GzEncoder,DeflateEncoder},Compression};

const MANIFEST:&str=r#"{"schemaVersion":1,"id":"example.preview","publisher":"example","displayName":"Preview","version":"1.0.0","engines":{"gitEverything":">=0.14.0 <1.0.0","pluginApi":"^1.0.0"},"runtime":{"kind":"declarative"},"activationEvents":[],"permissions":[],"contributes":{"reviewProfiles":[{"id":"review","title":"Review","prompt":"Read only."}]}}"#;
const README:&[u8]=b"Native acquisition fixture\n";
// Independently computed from raw bytes and the Git/SHA framing, not a
// self-referential Rust resolver test oracle.
const MANIFEST_BLOB:&str="edf390b51f8c32c6b1c142fc4093c3b856ea0c06";
const README_BLOB:&str="f214491ba4b71f0775586b1d98d9ea80cc1e5a82";
const TREE:&str="c20b70ceff83274fe7cc1d43770276626e63eac2";
const PACKAGE_DIGEST:&str="bca6ac404db7ce9b5ed7ba9fe9356df2ff1b7930599345c2bf15dcc1dcbae865";
const LOCK_DIGEST:&str="6850f04b605d548bfe1fa93b0c7ab96f8052ac0fbb53f93f6c60066518817d2d";

struct Reply{url:String,accept:&'static str,redirect:bool,bytes:Vec<u8>}
struct Synthetic(Mutex<VecDeque<Reply>>);
impl Synthetic{
    fn new(replies:Vec<Reply>)->Self{Self(Mutex::new(replies.into()))}
    fn done(&self){assert!(self.0.lock().unwrap().is_empty(),"Unconsumed source fixture replies");}
}
impl Transport for Synthetic{
    async fn get(&self,request:Request)->Result<Vec<u8>>{
        let expected=self.0.lock().unwrap().pop_front().expect("Unexpected native source request");
        assert_eq!(request.url.as_str(),expected.url);
        assert_eq!(request.accept,expected.accept);
        assert_eq!(request.asset_redirect,expected.redirect);
        assert!(request.max_bytes<=MAX_ARCHIVE);
        Ok(expected.bytes)
    }
}
fn json_reply(url:impl Into<String>,value:Value)->Reply{
    let url=url.into();
    Reply{accept:if url.starts_with("https://api.github.com/"){"application/vnd.github+json"}else{"application/json"},
        url,redirect:false,bytes:serde_json::to_vec(&value).unwrap()}
}
fn binary(url:impl Into<String>,bytes:Vec<u8>,redirect:bool)->Reply{
    Reply{url:url.into(),accept:"application/octet-stream",redirect,bytes}
}
fn gh(tail:&str)->String{format!("https://api.github.com/repos/example/plugin{tail}")}
fn tree_value()->Value{
    json!({"sha":TREE,"truncated":false,"tree":[
        {"path":"manifest.json","mode":"100644","type":"blob","sha":MANIFEST_BLOB,"size":MANIFEST.len()},
        {"path":"README.md","mode":"100644","type":"blob","sha":README_BLOB,"size":README.len()}
    ]})
}
fn commit_value()->Value{json!({"sha":"a".repeat(40),"commit":{"tree":{"sha":TREE}}})}
fn github_replies()->Vec<Reply>{
    vec![
        json_reply(gh(""),json!({"full_name":"Example/Plugin","default_branch":"main"})),
        json_reply(gh("/commits/main"),commit_value()),
        json_reply(gh(&format!("/git/trees/{TREE}")),tree_value()),
        // Verified Git tree sort: README precedes lowercase manifest.
        json_reply(gh(&format!("/git/blobs/{README_BLOB}")),json!({"encoding":"base64","sha":README_BLOB,"size":README.len(),"content":STANDARD.encode(README)})),
        json_reply(gh(&format!("/git/blobs/{MANIFEST_BLOB}")),json!({"encoding":"base64","sha":MANIFEST_BLOB,"size":MANIFEST.len(),"content":STANDARD.encode(MANIFEST)})),
    ]
}
async fn github_preview()->Preview{
    let transport=Synthetic::new(github_replies());
    let preview=acquire_with("https://github.com/example/plugin","0.14.0",&transport).await.unwrap();
    transport.done();preview
}
#[cfg(test)]
#[tokio::test]
async fn github_exact_tree_blob_framing_and_source_lock_consent(){
    assert_eq!(git_hash("blob",MANIFEST.as_bytes()),MANIFEST_BLOB);
    assert_eq!(git_hash("blob",README),README_BLOB);
    assert_eq!(verify_tree(&tree_value(),TREE).unwrap().len(),2);
    let p=github_preview().await;
    let receipt=p.receipt().unwrap();
    assert_eq!(receipt.source_lock.package_digest,PACKAGE_DIGEST);
    assert_eq!(receipt.lock_digest,LOCK_DIGEST);
    assert!(receipt.enable_eligible);
    assert!(p.approve(false,LOCK_DIGEST,PACKAGE_DIGEST).is_err());
    assert!(github_preview().await.approve(true,&"0".repeat(64),PACKAGE_DIGEST).is_err());
    assert!(github_preview().await.approve(true,LOCK_DIGEST,&"0".repeat(64)).is_err());
    // Approved exact candidate installs atomically, disabled, with source
    // provenance persisted. There is no network re-download on approval.
    let tmp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(tmp.path()).unwrap().join("app-data");
    let store=crate::extensions::registry::Store::new(root.clone(),"0.14.0".into(),"1.0.0-preview".into());
    let candidate=github_preview().await.approve(true,LOCK_DIGEST,PACKAGE_DIGEST).unwrap();
    assert!(store.install_acquired(candidate).is_err());
    store.set_dev_mode(true).unwrap();
    let candidate=github_preview().await.approve(true,LOCK_DIGEST,PACKAGE_DIGEST).unwrap();
    let state=serde_json::to_value(store.install_acquired(candidate).unwrap()).unwrap();
    assert_eq!(state["plugins"][0]["enabled"],false);
    assert_eq!(state["plugins"][0]["source"],"github-directory");
    assert_eq!(state["plugins"][0]["lockDigest"],LOCK_DIGEST);
    assert_eq!(state["plugins"][0]["sourceLock"]["packageDigest"],PACKAGE_DIGEST);
    let duplicate=github_preview().await.approve(true,LOCK_DIGEST,PACKAGE_DIGEST).unwrap();
    assert!(store.install_acquired(duplicate).is_err());
    let restarted=crate::extensions::registry::Store::new(root.clone(),"0.14.0".into(),"1.0.0-preview".into());
    assert_eq!(serde_json::to_value(restarted.list().unwrap()).unwrap()["plugins"][0]["lockDigest"],LOCK_DIGEST);
    let registry=root.join("extensions-v1").join("registry.json");
    let mut data:Value=serde_json::from_slice(&std::fs::read(&registry).unwrap()).unwrap();
    data["packages"][0]["remoteOrigin"]["sourceLock"]["canonicalURL"]=json!(format!("https://github.com/other/plugin/tree/{}","a".repeat(40)));
    std::fs::write(registry,serde_json::to_vec(&data).unwrap()).unwrap();
    assert!(restarted.list().is_err(),"tampered provenance must fail closed");
}
#[cfg(test)]
#[tokio::test]
async fn remote_declarative_lifecycle_requires_exact_source_lock_not_local_or_other_origin(){
    use crate::extensions::registry::{DeclarativeSnapshotIdentity,Store};
    let tmp=tempfile::tempdir().unwrap();
    let root=std::fs::canonicalize(tmp.path()).unwrap().join("app-data");
    let store=Store::new(root.clone(),"0.14.0".into(),"1.0.0-preview".into());
    store.set_dev_mode(true).unwrap();
    let candidate=github_preview().await.approve(true,LOCK_DIGEST,PACKAGE_DIGEST).unwrap();
    let state=serde_json::to_value(store.install_acquired(candidate).unwrap()).unwrap();
    let installed=&state["plugins"][0];
    let exact=|lock:Value|serde_json::from_value::<DeclarativeSnapshotIdentity>(json!({
        "id":installed["id"],"version":installed["version"],"expectedDigest":installed["digest"],"expectedLockDigest":lock
    })).unwrap();
    let valid=exact(json!(LOCK_DIGEST));
    let local=exact(Value::Null);
    let wrong=exact(json!("f".repeat(64)));
    let path=root.join("extensions-v1").join("registry.json");
    let baseline=std::fs::read(&path).unwrap();
    for stale in [&local,&wrong]{
        assert!(store.set_enabled_exact(stale,true).is_err());
        assert!(store.set_enabled_exact(stale,false).is_err());
        assert!(store.uninstall_exact(stale).is_err());
    }
    assert_eq!(std::fs::read(&path).unwrap(),baseline);
    let enabled=serde_json::to_value(store.set_enabled_exact(&valid,true).unwrap()).unwrap();
    assert_eq!(enabled["plugins"][0]["enabled"],true);
    let after=std::fs::read(&path).unwrap();
    assert!(store.uninstall_exact(&local).is_err());
    assert!(store.set_enabled_exact(&wrong,false).is_err());
    assert_eq!(std::fs::read(&path).unwrap(),after);
    assert_eq!(serde_json::to_value(store.set_enabled_exact(&valid,false).unwrap()).unwrap()["plugins"][0]["enabled"],false);
    assert_eq!(serde_json::to_value(store.uninstall_exact(&valid).unwrap()).unwrap()["plugins"],json!([]));
    // The same package bytes and version from a different immutable commit
    // carry a different source lock. Acquire and approve that synthetic source
    // normally instead of fabricating registry contents.
    let mut replies=github_replies();
    replies[1]=json_reply(gh("/commits/main"),json!({"sha":"b".repeat(40),"commit":{"tree":{"sha":TREE}}}));
    let transport=Synthetic::new(replies);
    let new_preview=acquire_with("https://github.com/example/plugin","0.14.0",&transport).await.unwrap();
    transport.done();
    let new_receipt=new_preview.receipt().unwrap();
    assert_eq!(new_receipt.source_lock.package_digest,PACKAGE_DIGEST);
    assert_ne!(new_receipt.lock_digest,LOCK_DIGEST);
    let replacement_lock=new_receipt.lock_digest.clone();
    let replacement=new_preview.approve(true,&replacement_lock,PACKAGE_DIGEST).unwrap();
    let other=Store::new(root.clone(),"0.14.0".into(),"1.0.0-preview".into());
    let replacement_state=serde_json::to_value(other.install_acquired(replacement).unwrap()).unwrap();
    assert_eq!(replacement_state["plugins"][0]["version"],installed["version"]);
    assert_eq!(replacement_state["plugins"][0]["digest"],installed["digest"]);
    assert_eq!(replacement_state["plugins"][0]["lockDigest"],replacement_lock);
    let fresh=exact(json!(replacement_lock));
    let unchanged=std::fs::read(&path).unwrap();
    for enabled in [true,false]{assert!(store.set_enabled_exact(&valid,enabled).is_err());}
    assert!(store.uninstall_exact(&valid).is_err());
    assert_eq!(std::fs::read(&path).unwrap(),unchanged);
    assert_eq!(serde_json::to_value(other.set_enabled_exact(&fresh,true).unwrap()).unwrap()["plugins"][0]["enabled"],true);
    assert_eq!(serde_json::to_value(other.uninstall_exact(&fresh).unwrap()).unwrap()["plugins"],json!([]));
}
#[cfg(test)]
#[tokio::test]
async fn github_bad_tree_blob_and_unapproved_network_fail_before_install(){
    assert!(acquire("https://github.com/example/plugin",false,"0.14.0").await.is_err());
    let mut replies=github_replies();
    let mut tree=tree_value();tree["tree"][0]["sha"]=json!("b".repeat(40));
    replies[2]=json_reply(gh(&format!("/git/trees/{TREE}")),tree);
    replies.truncate(3);
    let synthetic=Synthetic::new(replies);
    assert!(acquire_with("https://github.com/example/plugin","0.14.0",&synthetic).await.is_err());
    synthetic.done();
    let mut replies=github_replies();
    replies[3]=json_reply(gh(&format!("/git/blobs/{README_BLOB}")),
        json!({"encoding":"base64","sha":README_BLOB,"size":README.len(),"content":STANDARD.encode(vec![0;README.len()])}));
    replies.truncate(4);
    let synthetic=Synthetic::new(replies);
    assert!(acquire_with("https://github.com/example/plugin","0.14.0",&synthetic).await.is_err());
    synthetic.done();
    assert!(metadata_bytes(br#"{"sha":"one","sha":"two"}"#).is_err());
    assert!(metadata_bytes(br#"{"outer":{"id":1,"id":2}}"#).is_err());
}
fn tar_member(output:&mut Vec<u8>,name:&str,data:&[u8],kind:u8,mode:u32){
    let mut header=[0_u8;512];
    header[..name.len()].copy_from_slice(name.as_bytes());
    header[100..108].copy_from_slice(format!("{mode:07o}\0").as_bytes());
    header[124..136].copy_from_slice(format!("{:011o}\0",data.len()).as_bytes());
    header[148..156].fill(b' ');header[156]=kind;
    header[257..263].copy_from_slice(b"ustar\0");
    header[263..265].copy_from_slice(b"00");
    let sum=header.iter().map(|&n|n as usize).sum::<usize>();
    header[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
    output.extend(header);output.extend_from_slice(data);
    output.resize(output.len().div_ceil(512)*512,0);
}
pub(super) fn tgz(entries:&[(&str,&[u8],u8,u32)])->Vec<u8>{
    let mut tar=Vec::new();
    for (name,data,kind,mode) in entries{tar_member(&mut tar,name,data,*kind,*mode);}
    tar.resize(tar.len()+1024,0);
    let mut encoder=GzEncoder::new(Vec::new(),Compression::fast());
    encoder.write_all(&tar).unwrap();encoder.finish().unwrap()
}
fn npm_bytes()->Vec<u8>{
    let package=br#"{"name":"fixture-plugin","version":"1.0.0","scripts":{"postinstall":"must never execute"}}"#;
    tgz(&[("package/package.json",package,b'0',0o644),("package/manifest.json",MANIFEST.as_bytes(),b'0',0o644),
        ("package/README.md",README,b'0',0o644)])
}
fn npm_replies(bytes:Vec<u8>,integrity:String)->Vec<Reply>{
    let url=tarball_url("fixture-plugin","1.0.0");
    vec![json_reply("https://registry.npmjs.org/fixture-plugin/latest",
        json!({"name":"fixture-plugin","version":"1.0.0","dist":{"tarball":url,"integrity":integrity}})),binary(url,bytes,false)]
}
// Model the immutable GitHub Git blob, not the platform's checkout EOL policy.
// This conversion belongs only to the synthetic test fixture. Live acquisition
// must hash the exact remote bytes, including CRLF and whitespace.
fn github_descriptor_fixture_lf()->String {
    include_str!("../../../../examples/plugins/harness-descriptor/manifest.json").replace("\r\n","\n")
}
fn github_descriptor_transport(manifest:&[u8])->Synthetic {
    let blob=git_hash("blob",manifest);
    let mut raw=b"100644 manifest.json\0".to_vec();raw.extend(decode_hex(&blob).unwrap());
    let tree=git_hash("tree",&raw);
    Synthetic::new(vec![
        json_reply(gh(""),json!({"full_name":"Example/Plugin","default_branch":"main"})),
        json_reply(gh("/commits/main"),json!({"sha":"a".repeat(40),"commit":{"tree":{"sha":tree}}})),
        json_reply(gh(&format!("/git/trees/{tree}")),json!({"sha":tree,"truncated":false,"tree":[
            {"path":"manifest.json","mode":"100644","type":"blob","sha":blob,"size":manifest.len()}
        ]})),
        json_reply(gh(&format!("/git/blobs/{blob}")),json!({"encoding":"base64","sha":blob,"size":manifest.len(),"content":STANDARD.encode(manifest)})),
    ])
}
#[cfg(test)]
#[tokio::test]
async fn github_harness_descriptor_exact_source_token_and_install() {
    let manifest=github_descriptor_fixture_lf();
    let transport=github_descriptor_transport(manifest.as_bytes());
    let p=acquire_with("https://github.com/example/plugin","0.14.0",&transport).await.unwrap();
    transport.done();
    let r=p.receipt().unwrap();assert!(!r.enable_eligible);
    assert_eq!(r.source_lock.package_digest,"c70282ed8dfedca4559551830b3f6109454ea9e91c4f49cfd9c6f5297a1387ff");
    let previews=crate::extensions::source_ipc::SourcePreviews::default();
    let now=std::time::Instant::now();let (token,_cancelled)=previews.reserve("main",now).unwrap();
    let preview=serde_json::to_value(previews.finish("main",&token,p,now).unwrap()).unwrap();
    assert_eq!(preview["summary"]["manifestSchemaVersion"],2);
    let approved=previews.take("main",&token,now).unwrap().approve(true,&r.lock_digest,&r.source_lock.package_digest).unwrap();
    assert!(previews.take("main",&token,now).is_err());
    let tmp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(tmp.path()).unwrap().join("app-data");
    let store=crate::extensions::registry::Store::new(root.clone(),"0.14.0".into(),"1.0.0-preview".into());
    store.set_dev_mode(true).unwrap();
    let legacy=root.join("extensions-v1").join("registry.json");let prior=std::fs::read(&legacy).unwrap();
    let result=serde_json::to_value(store.install_acquired(approved).unwrap()).unwrap();
    assert!(result["plugins"].as_array().unwrap().is_empty());
    assert_eq!(result["harnessDescriptors"][0]["lockDigest"],r.lock_digest);
    assert_eq!(result["harnessDescriptors"][0]["source"],"github-directory");
    assert_eq!(std::fs::read(&legacy).unwrap(),prior);
}
#[cfg(test)]
#[tokio::test]
async fn github_harness_descriptor_crlf_bytes_are_not_lf_approval() {
    let lf=github_descriptor_fixture_lf();
    let crlf=lf.replace('\n',"\r\n");
    assert_eq!(lf.len(),711);
    assert_eq!(crlf.len(),733);
    let lt=github_descriptor_transport(lf.as_bytes());
    let ct=github_descriptor_transport(crlf.as_bytes());
    let l=acquire_with("https://github.com/example/plugin","0.14.0",&lt).await.unwrap();
    let c=acquire_with("https://github.com/example/plugin","0.14.0",&ct).await.unwrap();
    lt.done();ct.done();
    let lr=l.receipt().unwrap();let cr=c.receipt().unwrap();
    assert_eq!(lr.source_lock.package_digest,"c70282ed8dfedca4559551830b3f6109454ea9e91c4f49cfd9c6f5297a1387ff");
    assert_eq!(cr.source_lock.package_digest,"24d31eaf179c92426dfca5978ea03a86d33a0ac4b873fc7408f495c1cf4457e0");
    assert_ne!(lr.lock_digest,cr.lock_digest);
    assert!(!lr.enable_eligible&&!cr.enable_eligible);
    // Real native Preview authorization rejects a different exact blob even when
    // JSON semantics match; no accepted token or installed snapshot is produced.
    assert!(c.approve(true,&lr.lock_digest,&lr.source_lock.package_digest).is_err());
    assert!(l.approve(true,&lr.lock_digest,&lr.source_lock.package_digest).is_ok());
}
#[cfg(test)]
#[tokio::test]
async fn npm_harness_descriptor_exact_preview_consent_and_separate_install() {
    let mut descriptor=manifest::tests::descriptor_manifest();
    descriptor["id"]=json!("example.companion");
    let manifest=descriptor.to_string();
    let package=br#"{"name":"fixture-plugin","version":"1.0.0","scripts":{"postinstall":"must never execute"}}"#;
    let bytes=tgz(&[("package/package.json",package,b'0',0o644),("package/manifest.json",manifest.as_bytes(),b'0',0o644)]);
    let integrity=format!("sha512-{}",STANDARD.encode(digest::digest(&digest::SHA512,&bytes).as_ref()));
    let synthetic=Synthetic::new(npm_replies(bytes,integrity));
    let p=acquire_with("npm:fixture-plugin","0.14.0",&synthetic).await.unwrap();synthetic.done();
    let receipt=p.receipt().unwrap();assert!(!receipt.enable_eligible);assert!(receipt.manifest.is_harness_descriptor());
    let summary=serde_json::to_value(p.summary().unwrap()).unwrap();
    assert_eq!(summary["manifestSchemaVersion"],2);assert_eq!(summary["enabled"],false);
    let tmp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(tmp.path()).unwrap().join("app-data");
    let store=crate::extensions::registry::Store::new(root.clone(),"0.14.0".into(),"1.0.0-preview".into());
    store.set_dev_mode(true).unwrap();
    let legacy=root.join("extensions-v1").join("registry.json");let prior=std::fs::read(&legacy).unwrap();
    let approved=p.approve(true,&receipt.lock_digest,&receipt.source_lock.package_digest).unwrap();
    let result=serde_json::to_value(store.install_acquired(approved).unwrap()).unwrap();
    assert!(result["plugins"].as_array().unwrap().is_empty());
    assert_eq!(result["harnessDescriptors"][0]["lockDigest"],receipt.lock_digest);
    assert_eq!(result["harnessDescriptors"][0]["source"],"npm");
    assert_eq!(result["harnessDescriptors"][0]["enabled"],false);
    assert_eq!(std::fs::read(&legacy).unwrap(),prior);
}

#[cfg(test)]
#[tokio::test]
async fn npm_pinned_tarball_sri_identity_and_no_lifecycle_execution(){
    let bytes=npm_bytes();
    let integrity=format!("sha512-{}",STANDARD.encode(digest::digest(&digest::SHA512,&bytes).as_ref()));
    let synthetic=Synthetic::new(npm_replies(bytes.clone(),integrity.clone()));
    let p=acquire_with("npm:fixture-plugin","0.14.0",&synthetic).await.unwrap();
    synthetic.done();let receipt=p.receipt().unwrap();
    assert_eq!(receipt.source_lock.kind(),"npm");assert_eq!(receipt.source_lock.package_digest,PACKAGE_DIGEST);
    assert_eq!(receipt.source_lock.integrity,integrity);
    assert_eq!(receipt.source_lock.archive_sha256,Some(sha256(&bytes)));
    assert_eq!(receipt.source_lock.resolved_version.as_deref(),Some("1.0.0"));
    assert!(p.approve(true,&receipt.lock_digest,PACKAGE_DIGEST).is_ok());
    let mut corrupt=bytes;corrupt[20]^=1;
    let synthetic=Synthetic::new(npm_replies(corrupt,integrity));
    assert!(acquire_with("npm:fixture-plugin","0.14.0",&synthetic).await.is_err());
    synthetic.done();
    let synthetic=Synthetic::new(vec![json_reply("https://registry.npmjs.org/fixture-plugin/latest",
        json!({"name":"fixture-plugin","version":"1.0.0","dist":{"tarball":"https://127.0.0.1/evil.tgz","integrity":"sha512-invalid"}}))]);
    assert!(acquire_with("npm:fixture-plugin","0.14.0",&synthetic).await.is_err());synthetic.done();
}
fn u16push(out:&mut Vec<u8>,n:u16){out.extend(n.to_le_bytes());}
fn u32push(out:&mut Vec<u8>,n:u32){out.extend(n.to_le_bytes());}
pub(super) fn zip(entries:&[(&str,&[u8],u32,bool)])->Vec<u8>{
    let mut out=Vec::new();let mut central=Vec::new();
    for (name,data,mode,deflated) in entries{
        let offset=out.len() as u32;let crc=archive::crc32(data);
        let method=if *deflated{8}else{0};
        let compressed=if *deflated{let mut e=DeflateEncoder::new(Vec::new(),Compression::fast());e.write_all(data).unwrap();e.finish().unwrap()}else{data.to_vec()};
        u32push(&mut out,0x04034b50);u16push(&mut out,20);u16push(&mut out,0x800);u16push(&mut out,method);
        u16push(&mut out,0);u16push(&mut out,0);u32push(&mut out,crc);u32push(&mut out,compressed.len() as u32);
        u32push(&mut out,data.len() as u32);u16push(&mut out,name.len() as u16);u16push(&mut out,0);
        out.extend(name.as_bytes());out.extend(&compressed);
        u32push(&mut central,0x02014b50);u16push(&mut central,0x314);u16push(&mut central,20);u16push(&mut central,0x800);
        u16push(&mut central,method);u16push(&mut central,0);u16push(&mut central,0);u32push(&mut central,crc);
        u32push(&mut central,compressed.len() as u32);u32push(&mut central,data.len() as u32);u16push(&mut central,name.len() as u16);
        for _ in 0..4{u16push(&mut central,0);}
        u32push(&mut central,*mode<<16);u32push(&mut central,offset);central.extend(name.as_bytes());
    }
    let central_start=out.len() as u32;let central_size=central.len() as u32;out.extend(central);
    u32push(&mut out,0x06054b50);u16push(&mut out,0);u16push(&mut out,0);
    u16push(&mut out,entries.len() as u16);u16push(&mut out,entries.len() as u16);
    u32push(&mut out,central_size);u32push(&mut out,central_start);u16push(&mut out,0);out
}
#[cfg(test)]
#[tokio::test]
async fn github_release_asset_exact_id_archive_integrity_and_lock(){
    let bytes=zip(&[("manifest.json",MANIFEST.as_bytes(),0o100644,true),("README.md",README,0o100644,false)]);
    let sha=sha256(&bytes);
    let metadata=json!({"tag_name":"v1","id":11,"assets":[{"name":"plugin.geplugin","id":22,"state":"uploaded","size":bytes.len(),"digest":format!("sha256:{sha}")}]});
    let synthetic=Synthetic::new(vec![
        json_reply(gh("/releases/tags/v1"),metadata.clone()),
        json_reply(gh("/commits/v1"),commit_value()),
        binary(gh("/releases/assets/22"),bytes.clone(),true)
    ]);
    let input="https://github.com/example/plugin/releases/download/v1/plugin.geplugin";
    let p=acquire_with(input,"0.14.0",&synthetic).await.unwrap();synthetic.done();
    let receipt=p.receipt().unwrap();
    assert_eq!(receipt.source_lock.kind(),"github-asset");
    assert_eq!(receipt.source_lock.package_digest,PACKAGE_DIGEST);
    assert_eq!(receipt.source_lock.archive_sha256,Some(sha));
    assert_eq!(receipt.source_lock.observed_tag_commit,Some("a".repeat(40)));
    assert!(p.approve(true,&receipt.lock_digest,PACKAGE_DIGEST).is_ok());
    let mut changed=bytes;changed[31]^=1;
    let synthetic=Synthetic::new(vec![json_reply(gh("/releases/tags/v1"),metadata),
        json_reply(gh("/commits/v1"),commit_value()),binary(gh("/releases/assets/22"),changed,true)]);
    assert!(acquire_with(input,"0.14.0",&synthetic).await.is_err());synthetic.done();
}
// Synthetic real resolver paths with distinct immutable version/metadata.
async fn update_preview(kind:&str,name:&str,version:&str)->Preview{
    let text=MANIFEST.replace("\"version\":\"1.0.0\"",&format!("\"version\":\"{version}\""));
    let commit=if version=="1.0.0"{"a".repeat(40)}else{"b".repeat(40)};
    match kind{
        "github-directory"=>{
            let blob=git_hash("blob",text.as_bytes());let mut raw=b"100644 manifest.json\0".to_vec();raw.extend(decode_hex(&blob).unwrap());let tree=git_hash("tree",&raw);let base=format!("https://api.github.com/repos/example/{name}");
            let transport=Synthetic::new(vec![
                json_reply(format!("{base}/commits/{commit}"),json!({"sha":commit,"commit":{"tree":{"sha":tree}}})),
                json_reply(format!("{base}/git/trees/{tree}"),json!({"sha":tree,"truncated":false,"tree":[{"path":"manifest.json","mode":"100644","type":"blob","sha":blob,"size":text.len()}]})),
                json_reply(format!("{base}/git/blobs/{blob}"),json!({"encoding":"base64","sha":blob,"size":text.len(),"content":STANDARD.encode(text.as_bytes())}))
            ]);
            let p=acquire_with(&format!("https://github.com/example/{name}/tree/{commit}"),"0.14.0",&transport).await.unwrap();transport.done();p
        },
        "npm"=>{
            let package=json!({"name":name,"version":version,"scripts":{"postinstall":"must never execute"}}).to_string();
            let bytes=tgz(&[("package/package.json",package.as_bytes(),b'0',0o644),("package/manifest.json",text.as_bytes(),b'0',0o644)]);
            let integrity=format!("sha512-{}",STANDARD.encode(digest::digest(&digest::SHA512,&bytes).as_ref()));let url=tarball_url(name,version);
            let transport=Synthetic::new(vec![json_reply(format!("https://registry.npmjs.org/{name}/{version}"),json!({"name":name,"version":version,"dist":{"tarball":url,"integrity":integrity}})),binary(url,bytes,false)]);
            let p=acquire_with(&format!("npm:{name}@{version}"),"0.14.0",&transport).await.unwrap();transport.done();p
        },
        "github-asset"=>{
            let bytes=zip(&[("manifest.json",text.as_bytes(),0o100644,true)]);let sha=sha256(&bytes);let asset=if version=="1.0.0"{22}else{23};let release=asset-11;let tag=format!("v{version}");let base=format!("https://api.github.com/repos/example/{name}");
            let transport=Synthetic::new(vec![
                json_reply(format!("{base}/releases/tags/{tag}"),json!({"tag_name":tag,"id":release,"assets":[{"name":"plugin.geplugin","id":asset,"state":"uploaded","size":bytes.len(),"digest":format!("sha256:{sha}")}]})),
                json_reply(format!("{base}/commits/{tag}"),json!({"sha":commit,"commit":{"tree":{"sha":TREE}}})),binary(format!("{base}/releases/assets/{asset}"),bytes,true)
            ]);
            let p=acquire_with(&format!("https://github.com/example/{name}/releases/download/{tag}/plugin.geplugin"),"0.14.0",&transport).await.unwrap();transport.done();p
        },_=>panic!("unknown fixture source")
    }
}
fn approved_update(p:Preview)->Approved{let r=p.receipt().unwrap();p.approve(true,&r.lock_digest,&r.source_lock.package_digest).unwrap()}
#[cfg(test)]
#[tokio::test]
async fn remote_declarative_atomic_update_requires_same_source_and_consumes_exact_target(){
    use crate::extensions::registry::{DeclarativeSnapshotIdentity,Store};
    for kind in ["github-directory","npm","github-asset"]{
        let tmp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(tmp.path()).unwrap().join("app");let store=Store::new(root.clone(),"0.14.0".into(),"1.0.0-preview".into());store.set_dev_mode(true).unwrap();
        let state=serde_json::to_value(store.install_acquired(approved_update(update_preview(kind,"fixture-plugin","1.0.0").await)).unwrap()).unwrap();let row=&state["plugins"][0];
        let previous=serde_json::from_value::<DeclarativeSnapshotIdentity>(json!({"id":row["id"],"version":row["version"],"expectedDigest":row["digest"],"expectedLockDigest":row["lockDigest"]})).unwrap();
        store.set_enabled_exact(&previous,true).unwrap();let path=root.join("extensions-v1").join("registry.json");let before=std::fs::read(&path).unwrap();
        assert!(store.update_acquired(approved_update(update_preview(kind,"other-plugin","2.0.0").await),&previous).is_err());
        let other=if kind=="npm"{"github-directory"}else{"npm"};assert!(store.update_acquired(approved_update(update_preview(other,"fixture-plugin","2.0.0").await),&previous).is_err());
        assert!(store.update_acquired(approved_update(update_preview(kind,"fixture-plugin","1.0.0").await),&previous).is_err());
        assert_eq!(std::fs::read(&path).unwrap(),before);
        let target=update_preview(kind,"fixture-plugin","2.0.0").await;let receipt=target.receipt().unwrap();
        // Pure origin predicate negative: a different directory in the same
        // repository is not a permitted update family. Never approve this lock.
        if kind=="github-directory"{
            let old=update_preview(kind,"fixture-plugin","1.0.0").await.receipt().unwrap().source_lock;
            let mut foreign=receipt.source_lock.clone();foreign.canonical_url.push_str("/other");
            assert!(!old.same_update_origin(&foreign).unwrap());
        }
        let next=serde_json::to_value(store.update_acquired(approved_update(target),&previous).unwrap()).unwrap();
        assert_eq!(next["plugins"].as_array().unwrap().len(),1);assert_eq!(next["plugins"][0]["version"],"2.0.0");assert_eq!(next["plugins"][0]["source"],kind);
        assert_eq!(next["plugins"][0]["digest"],receipt.source_lock.package_digest);assert_eq!(next["plugins"][0]["lockDigest"],receipt.lock_digest);assert_eq!(next["plugins"][0]["enabled"],false);
        let persisted=std::fs::read(&path).unwrap();assert!(store.update_acquired(approved_update(update_preview(kind,"fixture-plugin","2.0.0").await),&previous).is_err());
        assert!(store.uninstall_exact(&previous).is_err());assert!(store.set_enabled_exact(&previous,true).is_err());assert_eq!(std::fs::read(&path).unwrap(),persisted);
        let restarted=Store::new(root,"0.14.0".into(),"1.0.0-preview".into());assert_eq!(serde_json::to_value(restarted.list().unwrap()).unwrap(),next);
    }
}
#[cfg(test)]
#[test]
fn archives_fail_closed_on_traversal_executable_special_duplicate_tamper_and_trailing(){
    for name in ["../manifest.json","/manifest.json","package\\manifest.json"]{
        assert!(archive::read_zip(&zip(&[(name,b"x",0o100644,false)])).is_err());
        assert!(archive::read_tgz(&tgz(&[(name,b"x",b'0',0o644)])).is_err());
    }
    assert!(archive::read_zip(&zip(&[("manifest.json",b"x",0o120777,false)])).is_err());
    assert!(archive::read_zip(&zip(&[("manifest.json",b"x",0o100755,false)])).is_err());
    assert!(archive::read_tgz(&tgz(&[("package/manifest.json",b"x",b'2',0o644)])).is_err());
    assert!(archive::read_tgz(&tgz(&[("package/manifest.json",b"x",b'0',0o755)])).is_err());
    assert!(archive::read_zip(&zip(&[("manifest.json",b"x",0o100644,false),("Manifest.json",b"x",0o100644,false)])).is_err());
    assert!(archive::read_tgz(&tgz(&[("package/manifest.json",b"x",b'0',0o644),("package/Manifest.json",b"x",b'0',0o644)])).is_err());
    let mut trailing=npm_bytes();trailing.extend(b"hidden");
    assert!(archive::read_tgz(&trailing).is_err());
    let mut bytes=zip(&[("manifest.json",b"x",0o100644,false)]);bytes[30+13]^=1;
    assert!(archive::read_zip(&bytes).is_err());
    let bytes=zip(&[("manifest.json",b"x",0o100644,false),("script.js",b"evil",0o100644,false)]);
    assert!(archive::selected(archive::read_zip(&bytes).unwrap(),"",None).is_err());
}
#[cfg(test)]
#[test]
fn sources_reject_untrusted_hosts_ambiguous_refs_and_unsafe_names(){
    for bad in ["http://github.com/example/plugin","https://github.com.evil.invalid/example/plugin",
        "https://github.com/example/plugin/tree/main/../bad","https://github.com/example/plugin/tree/main/%2e%2e",
        "https://github.com/example/plugin?token=secret","npm:fixture-plugin@^1.0.0","npm:@scope/../bad","npm:../../path"]{
        assert!(parse_source(bad).is_err(),"{bad}");
    }
    assert!(matches!(parse_source("npm:@scope/name@1.0.0").unwrap(),Source::Npm{selector,..} if selector=="1.0.0"));
}

#[cfg(test)]
#[tokio::test]
async fn actual_host_preview_token_binds_exact_source_window_action_and_single_use() {
    use crate::extensions::source_ipc::SourcePreviews;
    use std::time::{Instant, Duration};
    let sessions=SourcePreviews::default(); let now=Instant::now();
    assert!(sessions.reserve("mr-review-1",now).is_err());
    let (token,_cancelled)=sessions.reserve("main",now).unwrap();
    assert!(sessions.reserve("main",now).is_err(),"one in-flight acquisition only");
    assert!(sessions.take("main",&token,now).is_err(),"not resolved");
    let summary=serde_json::to_value(sessions.finish("main",&token,github_preview().await,now).unwrap()).unwrap();
    assert_eq!(summary["token"],token);
    assert_eq!(summary["expiresInSeconds"],120);
    assert_eq!(summary["summary"]["lockDigest"],LOCK_DIGEST);
    assert_eq!(summary["summary"]["digest"],PACKAGE_DIGEST);
    assert_eq!(summary["summary"]["enabled"],false);
    assert_eq!(summary["summary"]["sourceLock"]["signatureState"],"unverified");
    assert!(sessions.take("other",&token,now).is_err());
    assert!(sessions.take("main", "forged-token",now).is_err());
    let approved=sessions.take("main",&token,now).unwrap().approve(true,LOCK_DIGEST,PACKAGE_DIGEST).unwrap();
    assert!(sessions.take("main",&token,now).is_err(),"replay rejected");
    let tmp=tempfile::tempdir().unwrap();
    let store=crate::extensions::registry::Store::new(std::fs::canonicalize(tmp.path()).unwrap().join("app-data"),"0.14.0".into(),"1.0.0-preview".into());
    store.set_dev_mode(true).unwrap();
    let installed=serde_json::to_value(store.install_acquired(approved).unwrap()).unwrap();
    assert_eq!(installed["plugins"][0]["enabled"],false);
    assert_eq!(installed["plugins"][0]["lockDigest"],LOCK_DIGEST);
    let (token,_cancelled)=sessions.reserve("main",now).unwrap();
    sessions.finish("main",&token,github_preview().await,now).unwrap();
    let candidate=sessions.take("main",&token,now).unwrap();
    assert!(candidate.approve(true,LOCK_DIGEST,&"0".repeat(64)).is_err());
    assert!(sessions.take("main",&token,now).is_err(),"tamper cannot retry token");
    let (token,_cancelled)=sessions.reserve("main",now).unwrap();
    sessions.finish("main",&token,github_preview().await,now).unwrap();
    assert!(sessions.take("main",&token,now+Duration::from_secs(120)).is_err(),"expiry exact boundary");
}
#[cfg(test)]
#[tokio::test]
async fn actual_host_preview_cancel_clear_and_late_result_are_isolated() {
    use crate::extensions::source_ipc::SourcePreviews;
    use std::time::Instant;
    let sessions=SourcePreviews::default();let now=Instant::now();
    let (old,cancelled)=sessions.reserve("main",now).unwrap();
    sessions.cancel("main",&old).unwrap();
    assert!(cancelled.await.is_err(),"cancellation stops outstanding acquisition");
    let (new,_cancelled)=sessions.reserve("main",now).unwrap();assert_ne!(old,new);
    assert!(sessions.finish("main",&old,github_preview().await,now).is_err());
    sessions.cancel("main",&old).unwrap(); // stale cancellation cannot clear new
    sessions.finish("main",&new,github_preview().await,now).unwrap();
    assert!(sessions.cancel("other",&new).is_err());
    sessions.clear(); // developer mode/window destruction
    assert!(sessions.take("main",&new,now).is_err());
    let (token,_cancelled)=sessions.reserve("main",now).unwrap();
    sessions.finish("main",&token,github_preview().await,now).unwrap();
    sessions.cancel("main",&token).unwrap();
    assert!(sessions.take("main",&token,now).is_err());
}

#[cfg(test)]
#[tokio::test]
async fn executable_real_resolver_npm_exact_tarball_and_no_scripts(){
    let package=br#"{"name":"fixture-plugin","version":"1.0.0"}"#;
    let component=b"\0asm\x0d\0\x01\0";
    let bytes=tgz(&[("package/package.json",package,b'0',0o644),("package/manifest.json",b"{}",b'0',0o644),("package/component.wasm",component,b'0',0o644)]);
    let integrity=format!("sha512-{}",STANDARD.encode(digest::digest(&digest::SHA512,&bytes).as_ref()));
    let mock=Synthetic::new(npm_replies(bytes.clone(),integrity.clone()));
    let material=executable::acquire_with("npm:fixture-plugin",&mock).await.unwrap();mock.done();
    assert_eq!(material.kind,executable::Kind::Npm);assert_eq!(material.files["component.wasm"].as_slice(),component);
    let mut bad=bytes;bad[20]^=1;
    let mock=Synthetic::new(npm_replies(bad,integrity));
    assert!(executable::acquire_with("npm:fixture-plugin",&mock).await.is_err());mock.done();
    let scripts=br#"{"name":"fixture-plugin","version":"1.0.0","scripts":{"install":"not allowed"}}"#;
    let bytes=tgz(&[("package/package.json",scripts,b'0',0o644),("package/manifest.json",b"{}",b'0',0o644),("package/component.wasm",component,b'0',0o644)]);
    let integrity=format!("sha512-{}",STANDARD.encode(digest::digest(&digest::SHA512,&bytes).as_ref()));
    let mock=Synthetic::new(npm_replies(bytes,integrity));
    assert!(executable::acquire_with("npm:fixture-plugin",&mock).await.is_err());mock.done();
}
#[cfg(test)]
#[tokio::test]
async fn executable_real_resolver_release_exact_asset_and_extra_member_denied(){
    let bytes=zip(&[("manifest.json",b"{}",0o100644,true),("component.wasm",b"\0asm\x0d\0\x01\0",0o100644,false)]);
    let replies=|bytes:Vec<u8>|vec![json_reply(gh("/releases/tags/v1"),json!({"tag_name":"v1","id":11,"assets":[{"name":"plugin.geplugin","id":22,"state":"uploaded","size":bytes.len(),"digest":format!("sha256:{}",sha256(&bytes))}]})),json_reply(gh("/commits/v1"),commit_value()),binary(gh("/releases/assets/22"),bytes,true)];
    let mock=Synthetic::new(replies(bytes));
    let material=executable::acquire_with("https://github.com/example/plugin/releases/download/v1/plugin.geplugin",&mock).await.unwrap();mock.done();
    assert_eq!(material.kind,executable::Kind::Github);assert_eq!(material.files.len(),2);
    let bytes=zip(&[("manifest.json",b"{}",0o100644,false),("component.wasm",b"\0asm\x0d\0\x01\0",0o100644,false),("extra.js",b"not allowed",0o100644,false)]);
    let mock=Synthetic::new(replies(bytes));
    assert!(executable::acquire_with("https://github.com/example/plugin/releases/download/v1/plugin.geplugin",&mock).await.is_err());mock.done();
}
#[cfg(unix)]
#[cfg(test)]
#[test]
fn executable_real_local_acquisition_exact_bytes_no_link(){
    let tmp=tempfile::tempdir().unwrap();let path=std::fs::canonicalize(tmp.path()).unwrap();
    std::fs::write(path.join("manifest.json"),b"{}").unwrap();std::fs::write(path.join("component.wasm"),b"\0asm\x0d\0\x01\0").unwrap();
    let material=executable::local(&path).unwrap();assert_eq!(material.files.len(),2);
    std::fs::remove_file(path.join("component.wasm")).unwrap();
    std::os::unix::fs::symlink(path.join("manifest.json"),path.join("component.wasm")).unwrap();
    assert!(executable::local(&path).is_err());
}


#[cfg(test)]
#[tokio::test]
async fn executable_real_resolver_github_exact_tree_and_blob_mode(){
    let component=b"\0asm\x0d\0\x01\0";
    let manifest=b"{}";
    let component_blob=git_hash("blob",component);let manifest_blob=git_hash("blob",manifest);
    let mut raw=b"100644 component.wasm\0".to_vec();raw.extend(decode_hex(&component_blob).unwrap());
    raw.extend(b"100644 manifest.json\0");raw.extend(decode_hex(&manifest_blob).unwrap());
    let tree=git_hash("tree",&raw);
    let metadata=json!({"sha":tree,"truncated":false,"tree":[
        {"path":"component.wasm","mode":"100644","type":"blob","sha":component_blob,"size":component.len()},
        {"path":"manifest.json","mode":"100644","type":"blob","sha":manifest_blob,"size":manifest.len()}]});
    let prefix=|meta:Value|vec![json_reply(gh(""),json!({"full_name":"Example/Plugin","default_branch":"main"})),
        json_reply(gh("/commits/main"),json!({"sha":"a".repeat(40),"commit":{"tree":{"sha":tree}}})),
        json_reply(gh(&format!("/git/trees/{tree}")),meta)];
    let mut replies=prefix(metadata.clone());
    replies.push(json_reply(gh(&format!("/git/blobs/{component_blob}")),json!({"encoding":"base64","sha":component_blob,"size":component.len(),"content":STANDARD.encode(component)})));
    replies.push(json_reply(gh(&format!("/git/blobs/{manifest_blob}")),json!({"encoding":"base64","sha":manifest_blob,"size":manifest.len(),"content":STANDARD.encode(manifest)})));
    let mock=Synthetic::new(replies);
    let material=executable::acquire_with("https://github.com/example/plugin",&mock).await.unwrap();mock.done();
    assert_eq!(material.files["component.wasm"].as_slice(),component);
    let mut bad=metadata;bad["tree"][0]["mode"]=json!("100755");
    let mock=Synthetic::new(prefix(bad));
    assert!(executable::acquire_with("https://github.com/example/plugin",&mock).await.is_err());mock.done();
}
