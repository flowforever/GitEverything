use super::*;
use crate::extensions::acquisition::executable::{Kind,Material};
use base64::{engine::general_purpose::STANDARD,Engine};
use crate::extensions::{invalid,Result as HostResult};
use crate::extensions::broker::worker_activation::user_mode_host::manifest::UserModeHostManifest;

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
/// Verified immutable material metadata only. Never raw package bytes,
/// acquisition paths, credential, publisher trust, capability grant or execution.
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct PackageInspection{
    pub(crate) identity:Identity,
    source_kind:&'static str,
    schema_version:u32,
    plugin_api_version:String,
    runtime_kind:String,
    abi:String,
    world:String,
    component_entry:String,
    manifest_bytes:usize,
    component_bytes:usize,
    manifest_sha256:String,
    component_sha256:String,
    declared_imports:Vec<String>,
    declared_exports:Vec<String>,
    declared_permissions:Vec<String>,
    declared_activation_events:Vec<String>,
    app_version_matches:bool,
    material_verified:bool,
    component_validation:&'static str,
    publisher_verified:bool,
    execution_enabled:bool,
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
    for(i,pair)in s.as_bytes().as_chunks::<2>().0.iter().enumerate(){out[i]=u8::from_str_radix(std::str::from_utf8(pair).map_err(|_|denied())?,16).map_err(|_|denied())?;}
    if out==[0;32]{return Err(denied());}Ok(out)
}
type ValidatedMaterial = (Identity, Expected, Vec<u8>, Vec<u8>, Vec<u8>);
type TypedMaterial = (Identity,UserModeHostManifest,Vec<u8>,Vec<u8>,SourceKind);
/// Separate local user-mode executable types; neither is a protected permit.
pub(in crate::extensions::broker) enum UserModeMaterial{
    Abi1(Vec<u8>),
    Typed{profile:Box<UserModeHostManifest>,component:Vec<u8>},
}
fn is_typed_manifest(raw:&[u8])->bool{
    serde_json::from_slice::<serde_json::Value>(raw).ok().and_then(|value|value.get("schemaVersion").and_then(|n|n.as_u64()))==Some(5)
}

impl DisabledPackage{
    pub(crate) fn from_material(mut input:Material,bundle:&str)->HostResult<Self>{
        if input.files.len()!=2{return Err(denied());}
        let manifest=input.files.remove(MANIFEST_NAME).ok_or_else(denied)?;
        let component=input.files.remove(COMPONENT_NAME).ok_or_else(denied)?;
        if manifest.is_empty()||manifest.len()>MAX_MANIFEST_BYTES||component.is_empty()||component.len()>MAX_COMPONENT_BYTES{return Err(denied());}
        let (schema,id,publisher,version,package)=if is_typed_manifest(&manifest){
            let profile=UserModeHostManifest::parse(&manifest,&component).map_err(|_|denied())?;
            (5,profile.id().to_owned(),profile.publisher().to_owned(),profile.version().to_owned(),hex(&profile.package_digest()))
        }else{
            let m:ExecutableManifest=serde_json::from_slice(&manifest).map_err(|_|denied())?;
            (SCHEMA,m.id,m.publisher,m.version,hex(&package_digest(&manifest,&component)))
        };
        if input.version.as_ref().is_some_and(|v|*v!=version){return Err(denied());}
        let kind=match input.kind{Kind::Github=>SourceKind::Github,Kind::Npm=>SourceKind::Npm,Kind::LocalDirectory=>SourceKind::LocalDirectory};
        let lock=ExecutableSourceLock{schema_version:schema,source_kind:kind,source_locator_sha256:hex(&input.locator),
            resolved_material_sha256:hex(&input.resolved),plugin_id:id,publisher,plugin_version:version,
            plugin_api_version:PLUGIN_API.into(),app_source_version:env!("CARGO_PKG_VERSION").into(),app_bundle_version:bundle.into(),
            manifest_sha256:hex(&sha(&manifest)),component_sha256:hex(&sha(&component)),package_sha256:package};
        let raw=serde_json::to_vec(&lock).map_err(|_|denied())?;
        let origin_sha256=hex(&input.origin);
        let envelope_sha256=envelope(&origin_sha256,&manifest,&component,&raw);
        let p=Self{origin_sha256,envelope_sha256,manifest_b64:STANDARD.encode(manifest),component_b64:STANDARD.encode(component),source_lock_b64:STANDARD.encode(raw)};
        p.identity()?;Ok(p)
    }
    /// Persisted historical packages remain disabled on a newer app. Validate
    /// all material but do not manufacture current execution compatibility.
    pub(crate) fn identity(&self)->HostResult<Identity>{
        let manifest=decode(&self.manifest_b64,MAX_MANIFEST_BYTES)?;
        if is_typed_manifest(&manifest){return self.typed_material().map(|(identity,_,_,_,_)|identity);}
        self.validated_material().map(|(identity,_,_,_,_)|identity)
    }
    fn typed_material(&self)->HostResult<TypedMaterial>{
        parse_sha(&self.origin_sha256)?;
        let manifest=decode(&self.manifest_b64,MAX_MANIFEST_BYTES)?;
        let component=decode(&self.component_b64,MAX_COMPONENT_BYTES)?;
        let raw=decode(&self.source_lock_b64,MAX_LOCK_BYTES)?;
        if self.envelope_sha256!=envelope(&self.origin_sha256,&manifest,&component,&raw){return Err(denied());}
        let profile=UserModeHostManifest::parse(&manifest,&component).map_err(|_|denied())?;
        let lock:ExecutableSourceLock=serde_json::from_slice(&raw).map_err(|_|denied())?;
        parse_sha(&lock.source_locator_sha256)?;parse_sha(&lock.resolved_material_sha256)?;
        if lock.schema_version!=5||lock.plugin_id!=profile.id()||lock.publisher!=profile.publisher()||
            lock.plugin_version!=profile.version()||lock.plugin_api_version!=PLUGIN_API||
            !stable_version(&lock.app_source_version)||!bundle_version(&lock.app_bundle_version)||
            lock.manifest_sha256!=hex(&sha(&manifest))||lock.component_sha256!=hex(&sha(&component))||
            lock.package_sha256!=hex(&profile.package_digest())||
            serde_json::to_vec(&lock).map_err(|_|denied())?!=raw{return Err(denied());}
        let identity=Identity{id:lock.plugin_id,publisher:lock.publisher,version:lock.plugin_version,
            package_sha256:lock.package_sha256,source_lock_sha256:hex(&sha(&raw)),origin_sha256:self.origin_sha256.clone(),
            app_source_version:lock.app_source_version,app_bundle_version:lock.app_bundle_version,enabled:false};
        Ok((identity,profile,manifest,component,lock.source_kind))
    }
    fn validated_material(&self)->HostResult<ValidatedMaterial>{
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
    /// Bounded read-only inspection from the exact validated persisted material.
    /// Header sanity does not establish Component types or Wasmtime compatibility.
    pub(in crate::extensions) fn inspect(&self,bundle:&str)->HostResult<PackageInspection>{
        let raw_manifest=decode(&self.manifest_b64,MAX_MANIFEST_BYTES)?;
        if is_typed_manifest(&raw_manifest){
            let (identity,profile,manifest,component,kind)=self.typed_material()?;
            let source_kind=match kind{SourceKind::Github=>"github",SourceKind::Npm=>"npm",SourceKind::LocalDirectory=>"local-directory"};
            let app_version_matches=identity.app_source_version==env!("CARGO_PKG_VERSION")&&identity.app_bundle_version==bundle;
            return Ok(PackageInspection{identity,source_kind,schema_version:5,plugin_api_version:PLUGIN_API.into(),
                runtime_kind:"user-mode-wasm".into(),abi:"user-mode-host-v1".into(),
                world:"giteverything:extension/user-mode-host@1.0.0".into(),component_entry:COMPONENT_NAME.into(),
                manifest_bytes:manifest.len(),component_bytes:component.len(),manifest_sha256:hex(&sha(&manifest)),
                component_sha256:hex(&sha(&component)),declared_imports:vec!["giteverything:extension/host-operations@1.0.0".into()],
                declared_exports:vec!["abi-version".into(),"run".into()],
                declared_permissions:profile.permissions().iter().map(|permission|permission.label().to_owned()).collect(),
                declared_activation_events:vec![],app_version_matches,material_verified:true,
                component_validation:"header-only",publisher_verified:false,execution_enabled:false});
        }
        let (identity,p,manifest,component,_)=self.validated_material()?;
        let m:ExecutableManifest=serde_json::from_slice(&manifest).map_err(|_|denied())?;
        let source_kind=match p.source_kind{SourceKind::Github=>"github",SourceKind::Npm=>"npm",SourceKind::LocalDirectory=>"local-directory"};
        let app_version_matches=p.app_source_version==env!("CARGO_PKG_VERSION")&&p.app_bundle_version==bundle;
        Ok(PackageInspection{identity,source_kind,schema_version:m.schema_version,plugin_api_version:m.plugin_api_version,
            runtime_kind:m.runtime.kind,abi:m.runtime.abi,world:m.runtime.world,component_entry:m.runtime.entry,
            manifest_bytes:manifest.len(),component_bytes:component.len(),manifest_sha256:hex(&p.manifest_digest),
            component_sha256:hex(&p.component_digest),declared_imports:m.runtime.imports,declared_exports:m.runtime.exports,
            declared_permissions:m.permissions,declared_activation_events:m.activation_events,app_version_matches,
            material_verified:true,component_validation:"header-only",publisher_verified:false,execution_enabled:false})
    }

    /// Native byte-validation only. Never runs a Component or grants
    /// enrollment. Reuse original exact persisted lock; no current-version
    /// relock, new origin, editable source path or synthetic validation.
    pub(in crate::extensions) fn user_mode_role(&self)->HostResult<&'static str>{
        let manifest=decode(&self.manifest_b64,MAX_MANIFEST_BYTES)?;
        if !is_typed_manifest(&manifest){self.validated_material()?;return Ok("pure-transform");}
        let (_,profile,_,_,_)=self.typed_material()?;
        if profile.provides().is_empty(){return Ok(if profile.permissions().is_empty(){"action-only"}else{"typed-consumer"});}
        use crate::extensions::broker::worker_activation::user_mode_host::manifest::UserModeHostPermission;
        if profile.consumes().is_empty()&&profile.permissions()==&std::collections::BTreeSet::from([UserModeHostPermission::PlatformCapability]){
            Ok("provider-only")
        }else{Ok("unsupported-mixed")}
    }
    pub(in crate::extensions) fn user_mode_requires_developer(&self)->HostResult<bool>{
        let manifest=decode(&self.manifest_b64,MAX_MANIFEST_BYTES)?;
        let kind=if is_typed_manifest(&manifest){self.typed_material()?.4}else{self.validated_material()?.1.source_kind};
        Ok(matches!(kind,SourceKind::LocalDirectory))
    }
    // Local user-mode enable validates the same exact immutable ABI1 package,
    // not a compiled component, protected deployment or execution permit.
    pub(in crate::extensions) fn verified_user_mode_current(&self,bundle:&str)->HostResult<()>{
        self.user_mode_material(bundle).map(|_|())
    }
    pub(in crate::extensions::broker) fn user_mode_material(&self,bundle:&str)->HostResult<UserModeMaterial>{
        let manifest=decode(&self.manifest_b64,MAX_MANIFEST_BYTES)?;
        if is_typed_manifest(&manifest){
            let (identity,profile,_,component,_)=self.typed_material()?;
            if identity.app_source_version!=env!("CARGO_PKG_VERSION")||identity.app_bundle_version!=bundle{return Err(denied());}
            return Ok(UserModeMaterial::Typed{profile:Box::new(profile),component});
        }
        let snapshot=self.verified_current(bundle)?;
        snapshot.revalidate().map_err(|_|denied())?;
        Ok(UserModeMaterial::Abi1(snapshot.component().to_vec()))
    }
    pub(in crate::extensions::broker) fn verified_current(&self,bundle:&str)->HostResult<VerifiedExecutable>{
        let (_,expected,manifest,component,raw)=self.validated_material()?;
        if expected.app_source_version!=env!("CARGO_PKG_VERSION")||expected.app_bundle_version!=bundle{return Err(denied());}
        let entries=vec![Entry{name:MANIFEST_NAME.into(),kind:EntryKind::Regular,bytes:manifest},
            Entry{name:COMPONENT_NAME.into(),kind:EntryKind::Regular,bytes:component}];
        let snapshot=verify_candidate(entries,raw,&expected).map_err(|_|denied())?;
        Ok(VerifiedExecutable{expected,snapshot})
    }

}

#[cfg(test)]
mod user_mode_package_tests{
    use super::*;
    #[test]
    fn schema5_user_mode_material_never_becomes_strict_abi1_and_exact_remote_scope(){
        let component=b"\0asm\x0d\0\x01\0".to_vec();
        let manifest=serde_json::json!({
            "schemaVersion":5,"id":"example.typed","publisher":"example","displayName":"Typed status",
            "version":"1.0.0","pluginApiVersion":"1.0.0",
            "runtime":{"kind":"user-mode-wasm","abi":"user-mode-host-v1",
                "world":"giteverything:extension/user-mode-host@1.0.0","entry":"component.wasm",
                "componentBytes":component.len(),"componentSha256":hex(&sha(&component)),
                "imports":["giteverything:extension/host-operations@1.0.0"],"exports":["abi-version","run"]},
            "permissions":[{"capability":"storage.own","scope":"own-install-provenance"}],
            "activationEvents":[]
        });
        let raw=serde_json::to_vec(&manifest).unwrap();
        let make=|kind|DisabledPackage::from_material(Material{kind,origin:[1;32],locator:[2;32],resolved:[3;32],
            files:[("manifest.json".into(),raw.clone()),("component.wasm".into(),component.clone())].into_iter().collect(),
            version:Some("1.0.0".into())},"3.44.1").unwrap();
        let remote=make(Kind::Npm);
        assert!(!remote.user_mode_requires_developer().unwrap());
        assert!(!remote.identity().unwrap().enabled);
        assert!(remote.verified_current("3.44.1").is_err());
        assert!(matches!(remote.user_mode_material("3.44.1").unwrap(),UserModeMaterial::Typed{..}));
        assert!(remote.user_mode_material("3.44.2").is_err());
        assert!(make(Kind::LocalDirectory).user_mode_requires_developer().unwrap());
        let mut tamper=remote;tamper.component_b64=STANDARD.encode(b"\0asm\x0d\0\x01\0x");
        assert!(tamper.identity().is_err());
    }
}
