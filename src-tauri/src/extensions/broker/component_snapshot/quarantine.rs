use super::*;
use crate::extensions::acquisition::executable::{Kind,Material};
use base64::{engine::general_purpose::STANDARD,Engine};
use crate::extensions::{invalid,Result as HostResult};

#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct DisabledPackage{
    origin_sha256:String,
    envelope_sha256:String,
    manifest_b64:String,
    component_b64:String,
    source_lock_b64:String,
}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Identity{
    pub(crate) id:String,
    pub(crate) publisher:String,
    pub(crate) version:String,
    pub(crate) package_sha256:String,
    pub(crate) source_lock_sha256:String,
    pub(crate) origin_sha256:String,
    pub(crate) app_source_version:String,
    pub(crate) app_bundle_version:String,
    pub(crate) enabled:bool,
}
fn envelope(origin:&str,manifest:&[u8],component:&[u8],lock:&[u8])->String{
    let mut c=digest::Context::new(&digest::SHA256);
    c.update(b"GitEverything disabled component envelope v1\0");
    for value in [origin.as_bytes(),manifest,component,lock]{c.update(&(value.len()as u64).to_be_bytes());c.update(value);}
    hex(c.finish().as_ref())
}
fn denied()->String{invalid("Executable plugin material is invalid.")}
fn decode(s:&str,max:usize)->HostResult<Vec<u8>>{
    if s.len()>max.div_ceil(3)*4{return Err(denied());}
    let raw=STANDARD.decode(s).map_err(|_|denied())?;
    if raw.is_empty()||raw.len()>max||STANDARD.encode(&raw)!=s{return Err(denied());}
    Ok(raw)
}
fn parse_sha(s:&str)->HostResult<[u8;32]>{
    if s.len()!=64||!s.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f')){return Err(denied());}
    let mut out=[0;32];
    for(i,pair)in s.as_bytes().chunks_exact(2).enumerate(){out[i]=u8::from_str_radix(std::str::from_utf8(pair).map_err(|_|denied())?,16).map_err(|_|denied())?;}
    if out==[0;32]{return Err(denied());}Ok(out)
}
impl DisabledPackage{
    pub(crate) fn from_material(mut input:Material,bundle:&str)->HostResult<Self>{
        if input.files.len()!=2{return Err(denied());}
        let manifest=input.files.remove(MANIFEST_NAME).ok_or_else(denied)?;
        let component=input.files.remove(COMPONENT_NAME).ok_or_else(denied)?;
        if manifest.is_empty()||manifest.len()>MAX_MANIFEST_BYTES||component.is_empty()||component.len()>MAX_COMPONENT_BYTES{return Err(denied());}
        let m:ExecutableManifest=serde_json::from_slice(&manifest).map_err(|_|denied())?;
        if input.version.as_ref().is_some_and(|v|*v!=m.version){return Err(denied());}
        let kind=match input.kind{Kind::Github=>SourceKind::Github,Kind::Npm=>SourceKind::Npm,Kind::LocalDirectory=>SourceKind::LocalDirectory};
        let lock=ExecutableSourceLock{schema_version:SCHEMA,source_kind:kind,source_locator_sha256:hex(&input.locator),
            resolved_material_sha256:hex(&input.resolved),plugin_id:m.id.clone(),publisher:m.publisher.clone(),plugin_version:m.version.clone(),
            plugin_api_version:PLUGIN_API.into(),app_source_version:env!("CARGO_PKG_VERSION").into(),app_bundle_version:bundle.into(),
            manifest_sha256:hex(&sha(&manifest)),component_sha256:hex(&sha(&component)),package_sha256:hex(&package_digest(&manifest,&component))};
        let raw=serde_json::to_vec(&lock).map_err(|_|denied())?;
        let origin_sha256=hex(&input.origin);
        let envelope_sha256=envelope(&origin_sha256,&manifest,&component,&raw);
        let p=Self{origin_sha256,envelope_sha256,manifest_b64:STANDARD.encode(manifest),component_b64:STANDARD.encode(component),source_lock_b64:STANDARD.encode(raw)};
        p.identity()?;Ok(p)
    }
    /// Persisted historical packages remain disabled on a newer app. Validate
    /// all material but do not manufacture current execution compatibility.
    pub(crate) fn identity(&self)->HostResult<Identity>{self.validated_material().map(|(identity,_,_,_,_)|identity)}
    fn validated_material(&self)->HostResult<(Identity,Expected,Vec<u8>,Vec<u8>,Vec<u8>)>{
        parse_sha(&self.origin_sha256)?;
        let manifest=decode(&self.manifest_b64,MAX_MANIFEST_BYTES)?;
        let component=decode(&self.component_b64,MAX_COMPONENT_BYTES)?;
        let raw=decode(&self.source_lock_b64,MAX_LOCK_BYTES)?;
        if self.envelope_sha256!=envelope(&self.origin_sha256,&manifest,&component,&raw){return Err(denied());}
        let m:ExecutableManifest=serde_json::from_slice(&manifest).map_err(|_|denied())?;
        let lock:ExecutableSourceLock=serde_json::from_slice(&raw).map_err(|_|denied())?;
        let p=Expected{source_kind:lock.source_kind,source_locator:parse_sha(&lock.source_locator_sha256)?,
            resolved_material:parse_sha(&lock.resolved_material_sha256)?,id:m.id.clone(),publisher:m.publisher.clone(),version:m.version.clone(),
            app_source_version:lock.app_source_version.clone(),app_bundle_version:lock.app_bundle_version.clone(),
            manifest_digest:sha(&manifest),component_digest:sha(&component),package_digest:package_digest(&manifest,&component),source_lock_digest:sha(&raw)};
        if !crate::extensions::manifest::valid_id(&p.id)||p.publisher=="giteverything"||
            !p.id.split_once('.').is_some_and(|(publisher,_)|publisher==p.publisher)||
            !stable_version(&p.app_source_version)||!bundle_version(&p.app_bundle_version){return Err(denied());}
        verify_manifest(&m,&p,&component).map_err(|_|denied())?;
        verify_lock(&lock,&p).map_err(|_|denied())?;
        let identity=Identity{id:p.id.clone(),publisher:p.publisher.clone(),version:p.version.clone(),package_sha256:hex(&p.package_digest),
            source_lock_sha256:hex(&p.source_lock_digest),origin_sha256:self.origin_sha256.clone(),app_source_version:p.app_source_version.clone(),app_bundle_version:p.app_bundle_version.clone(),enabled:false};
        Ok((identity,p,manifest,component,raw))
    }
    /// Native byte-validation only. Never runs a Component or grants
    /// enrollment. Reuse original exact persisted lock; no current-version
    /// relock, new origin, editable source path or synthetic validation.
    pub(in crate::extensions::broker) fn verified_current(&self,bundle:&str)->HostResult<VerifiedExecutable>{
        let (_,expected,manifest,component,raw)=self.validated_material()?;
        if expected.app_source_version!=env!("CARGO_PKG_VERSION")||expected.app_bundle_version!=bundle{return Err(denied());}
        let entries=vec![Entry{name:MANIFEST_NAME.into(),kind:EntryKind::Regular,bytes:manifest},
            Entry{name:COMPONENT_NAME.into(),kind:EntryKind::Regular,bytes:component}];
        let snapshot=verify_candidate(entries,raw,&expected).map_err(|_|denied())?;
        Ok(VerifiedExecutable{expected,snapshot})
    }

}
