//! User-level typed-host executable declaration, deliberately NOT the
//! strict protected executable or inert descriptor/declarative schemas.
//! The parsed manifest supplies only identity/declared capability metadata;
//! no permission is granted and no Worker is invoked by validating bytes.
use crate::extensions::{capability_manifest as platform,manifest};
use serde::{Deserialize,Serialize};
use ring::digest;
use std::collections::BTreeSet;
pub(crate) mod actions;

pub(crate) const SCHEMA:u32=5;
pub(crate) const WORLD:&str="giteverything:extension/user-mode-host@1.0.0";
pub(crate) const IMPORT:&str="giteverything:extension/host-operations@1.0.0";
pub(crate) const ABI:&str="user-mode-host-v1";
const MAX_MANIFEST:usize=16*1024;
const MAX_COMPONENT:usize=1024*1024;
const MAGIC:&[u8;8]=b"\0asm\x0d\0\x01\0";
const PACKAGE_DOMAIN:&[u8]=b"GitEverything user-mode executable package v1\0";
pub(crate) type ManifestResult<T>=Result<T,&'static str>;

#[derive(Debug,Clone,Copy,PartialEq,Eq,PartialOrd,Ord,Serialize,Deserialize)]
#[serde(rename_all="kebab-case")]
pub(crate) enum UserModeHostPermission{SnapshotRead,DiffRead,StorageOwn,PlatformCapability}
impl UserModeHostPermission{
    pub(crate) fn capability(self)->&'static str{match self{
        Self::SnapshotRead=>"snapshot.read",Self::DiffRead=>"diff.read",
        Self::StorageOwn=>"storage.own",Self::PlatformCapability=>"platform.capability",
    }}
    pub(crate) fn scope(self)->&'static str{match self{
        Self::SnapshotRead=>"selected-immutable-files",Self::DiffRead=>"selected-immutable-comparison",
        Self::StorageOwn=>"own-install-provenance",Self::PlatformCapability=>"approved-platform-contracts",
    }}
    pub(crate) fn label(self)->&'static str{match self{
        Self::SnapshotRead=>"Read only explicitly selected immutable Git files",
        Self::DiffRead=>"Read only explicitly selected immutable Git comparison sides",
        Self::StorageOwn=>"Read/write/delete only this exact installed package's private storage",
        Self::PlatformCapability=>"Request only explicitly approved typed platform contracts",
    }}
}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Permission{capability:String,scope:String}
#[derive(Debug,Clone,PartialEq,Eq,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct RuntimeDeclaration{
    kind:String,abi:String,world:String,entry:String,component_bytes:usize,component_sha256:String,
    imports:Vec<String>,exports:Vec<String>,
}
fn optional_items<'de,D:serde::Deserializer<'de>,T:Deserialize<'de>>(d:D)->std::result::Result<Option<Vec<T>>,D::Error>{Vec::<T>::deserialize(d).map(Some)}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct RawManifest{
    schema_version:u32,id:String,publisher:String,display_name:String,version:String,plugin_api_version:String,
    runtime:RuntimeDeclaration,permissions:Vec<Permission>,activation_events:Vec<String>,
    #[serde(default,deserialize_with="optional_items",skip_serializing_if="Option::is_none")]
    provides:Option<Vec<platform::CapabilityServiceDeclaration>>,
    #[serde(default,deserialize_with="optional_items",skip_serializing_if="Option::is_none")]
    consumes:Option<Vec<platform::CapabilityConsumerDeclaration>>,
    #[serde(default,deserialize_with="optional_items",skip_serializing_if="Option::is_none")]
    actions:Option<Vec<actions::ActionDeclaration>>,
}
#[derive(Debug,Clone,PartialEq,Eq)]
pub(crate) struct UserModeHostManifest{
    raw:RawManifest,manifest_digest:[u8;32],component_digest:[u8;32],package_digest:[u8;32],
    permissions:BTreeSet<UserModeHostPermission>,
}
fn sha(bytes:&[u8])->[u8;32]{digest::digest(&digest::SHA256,bytes).as_ref().try_into().expect("SHA256")}
fn hex(bytes:&[u8])->String{bytes.iter().map(|v|format!("{v:02x}")).collect()}
fn text(s:&str,max:usize)->bool{
    !s.trim().is_empty()&&s.len()<=max&&!s.chars().any(|c|c.is_control()||matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{feff}'|'\u{061c}'|'\u{200e}'|'\u{200f}'))
}
fn package_digest(manifest:&[u8],component:&[u8])->[u8;32]{
    let mut d=digest::Context::new(&digest::SHA256);d.update(PACKAGE_DOMAIN);
    for (name,bytes) in [("manifest.json",manifest),("component.wasm",component)]{
        d.update(&(name.len() as u64).to_be_bytes());d.update(name.as_bytes());
        d.update(&(bytes.len() as u64).to_be_bytes());d.update(bytes);
    }
    d.finish().as_ref().try_into().expect("SHA256")
}
impl UserModeHostManifest{
    /// Validates the already held exact two files. Caller must separately
    /// prove acquisition identity/custody, native consent, install and run.
    pub(crate) fn parse(source:&[u8],component:&[u8])->ManifestResult<Self>{
        if source.is_empty()||source.len()>MAX_MANIFEST||component.len()>MAX_COMPONENT||!component.starts_with(MAGIC){return Err("invalid user-mode component bytes")}
        let raw:RawManifest=serde_json::from_slice(source).map_err(|_|"invalid user-mode manifest")?;
        let component_digest=sha(component);
        if raw.schema_version!=SCHEMA||!manifest::valid_id(&raw.id)||raw.id.split_once('.').map(|(p,_)|p)!=Some(raw.publisher.as_str())||
            raw.publisher=="giteverything"||!text(&raw.display_name,120)||!platform::capability_version_matches(&raw.version,&raw.version)||
            raw.plugin_api_version!="1.0.0"||!raw.activation_events.is_empty()||
            raw.runtime.kind!="user-mode-wasm"||raw.runtime.abi!=ABI||raw.runtime.world!=WORLD||raw.runtime.entry!="component.wasm"||
            raw.runtime.component_bytes!=component.len()||raw.runtime.component_sha256!=hex(&component_digest)||
            raw.runtime.imports.len()!=1||raw.runtime.imports[0]!=IMPORT||raw.runtime.exports.len()!=2||raw.runtime.exports[0]!="abi-version"||raw.runtime.exports[1]!="run"{return Err("user-mode manifest identity or ABI mismatch")}
        let mut permissions=BTreeSet::new();
        let known=[UserModeHostPermission::SnapshotRead,UserModeHostPermission::DiffRead,UserModeHostPermission::StorageOwn,UserModeHostPermission::PlatformCapability];
        for p in &raw.permissions{
            let k=known.into_iter().find(|kind|p.capability==kind.capability()&&p.scope==kind.scope()).ok_or("unsupported user-mode permission")?;
            if !permissions.insert(k){return Err("duplicate user-mode permission")}
        }
        let provides=raw.provides.as_deref().unwrap_or_default();let consumes=raw.consumes.as_deref().unwrap_or_default();
        let actions=raw.actions.as_deref().unwrap_or_default();actions::validate_actions(actions)?;
        if !actions.is_empty()&&!provides.is_empty(){return Err("provider cannot declare actions")}
        if permissions.is_empty()&&(actions.is_empty()||!provides.is_empty()||!consumes.is_empty()){return Err("typed host package requires explicit permission declarations")}
        if !provides.is_empty()||!consumes.is_empty(){
            if !permissions.contains(&UserModeHostPermission::PlatformCapability){return Err("platform declarations require platform capability permission")}
            platform::validate_capability_declarations(provides,consumes).map_err(|_|"invalid platform contract declaration")?;
            let namespace=format!("{}.",raw.publisher);
            if provides.iter().any(|p|!p.capability_id.starts_with(&namespace)){return Err("provider must use its own declared publisher namespace")}
        }else if permissions.contains(&UserModeHostPermission::PlatformCapability){return Err("platform permission requires declared provider or consumer")}
        Ok(Self{manifest_digest:sha(source),component_digest,package_digest:package_digest(source,component),raw,permissions})
    }
    pub(crate) fn id(&self)->&str{&self.raw.id}
    pub(crate) fn publisher(&self)->&str{&self.raw.publisher}
    pub(crate) fn display_name(&self)->&str{&self.raw.display_name}
    pub(crate) fn version(&self)->&str{&self.raw.version}
    pub(crate) fn manifest_digest(&self)->[u8;32]{self.manifest_digest}
    pub(crate) fn component_digest(&self)->[u8;32]{self.component_digest}
    pub(crate) fn package_digest(&self)->[u8;32]{self.package_digest}
    pub(crate) fn permissions(&self)->&BTreeSet<UserModeHostPermission>{&self.permissions}
    pub(crate) fn provides(&self)->&[platform::CapabilityServiceDeclaration]{self.raw.provides.as_deref().unwrap_or_default()}
    pub(crate) fn actions(&self)->&[actions::ActionDeclaration]{self.raw.actions.as_deref().unwrap_or_default()}
    pub(crate) fn consumes(&self)->&[platform::CapabilityConsumerDeclaration]{self.raw.consumes.as_deref().unwrap_or_default()}
}
#[cfg(test)]
mod tests{
    use super::*;
    use serde_json::{json,Value};
    fn sample()->Value{json!({"schemaVersion":5,"id":"example.host","publisher":"example","displayName":"Host example","version":"1.0.0","pluginApiVersion":"1.0.0",
        "runtime":{"kind":"user-mode-wasm","abi":ABI,"world":WORLD,"entry":"component.wasm","componentBytes":MAGIC.len(),"componentSha256":hex(&sha(MAGIC)),"imports":[IMPORT],"exports":["abi-version","run"]},
        "permissions":[{"capability":"snapshot.read","scope":"selected-immutable-files"}],"activationEvents":[]})}
    fn parse(v:&Value)->ManifestResult<UserModeHostManifest>{UserModeHostManifest::parse(v.to_string().as_bytes(),MAGIC)}
    #[test] fn schema5_action_only_is_explicit_and_no_ambient_permission(){
        let mut v=sample();v["permissions"]=json!([]);v["actions"]=json!([{"id":"inspect","title":"Inspect","surfaces":["repo","form"],"fields":[]}]);
        assert_eq!(parse(&v).unwrap().actions().len(),1);
        v["actions"]=json!([]);assert!(parse(&v).is_err());
        v["actions"]=json!([{"id":"inspect","title":"Inspect","surfaces":["repo","form"],"fields":[]}]);
        v["provides"]=json!([{}]);assert!(parse(&v).is_err());
    }
    #[test] fn user_mode_schema5_identity_digest_scope_and_distinct_abi(){
        let v=sample();let m=parse(&v).unwrap();assert_eq!(m.id(),"example.host");
        assert_eq!(m.permissions(),&BTreeSet::from([UserModeHostPermission::SnapshotRead]));
        assert_eq!(m.component_digest(),sha(MAGIC));assert_ne!(m.package_digest(),m.manifest_digest());
        for (name,value) in [("schemaVersion",json!(2)),("publisher",json!("other")),("version",json!("latest")),("activationEvents",json!(["startup"])),
            ("permissions",json!([])),("permissions",json!([{"capability":"process.launch","scope":"all"}])),
            ("permissions",json!([{"capability":"snapshot.read","scope":"all"}])),
            ("permissions",json!([{"capability":"platform.capability","scope":"approved-platform-contracts"}]))]{
            let mut bad=v.clone();bad[name]=value;assert!(parse(&bad).is_err());
        }
        for field in ["abi","world","entry","componentSha256","imports","exports"]{let mut bad=v.clone();bad["runtime"][field]=json!("wrong");assert!(parse(&bad).is_err());}
        let mut bad=v.clone();bad["permissions"].as_array_mut().unwrap().push(v["permissions"][0].clone());assert!(parse(&bad).is_err());
        let mut changed=MAGIC.to_vec();changed.push(0);assert!(UserModeHostManifest::parse(v.to_string().as_bytes(),&changed).is_err());
        let duplicate=v.to_string().replacen("\"schemaVersion\":5","\"schemaVersion\":5,\"schemaVersion\":5",1);
        assert!(UserModeHostManifest::parse(duplicate.as_bytes(),MAGIC).is_err());
    }
}
