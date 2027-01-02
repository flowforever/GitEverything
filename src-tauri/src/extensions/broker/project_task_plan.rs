//! Closed one-use Node project task plan. No IPC, command string, process
//! launch, PATH lookup, manager/version probe or generic renderer authority.
//! Native owner issues exact Run intent/grant; supervisor owns closed launch.
pub(super) mod installation;
pub(super) mod polyglot_plan;
pub(super) mod supervisor;
use super::{
    git_identity::ExactDirectory,
    project_manifest_snapshot::{self as manifest,ManifestSnapshot,SnapshotIdentity},
};
use ring::digest::{Context,SHA256};
use serde::de::{self,Deserialize,Deserializer,MapAccess,SeqAccess,Visitor};
use serde_json::{Map,Number,Value};
use std::{collections::BTreeSet,ffi::OsString,fmt,io::Read,path::{Path,PathBuf},
    time::{Duration,Instant}};
use uuid::Uuid;

const PLAN_TTL:Duration=Duration::from_secs(120);
const TOOL_BUDGET:Duration=Duration::from_secs(6);
const MAX_TOOL_BYTES:u64=256*1024*1024;
const MAX_MANIFEST:usize=256*1024;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum PlanError{Stale,Unavailable,InvalidSource,AmbiguousManager,UnsupportedConfig,ToolUnverified,Expired,GrantRequired}
type Result<T>=std::result::Result<T,PlanError>;

/// Strict duplicate-rejecting JSON. Never execute package manifests and don't
/// accept last-wins duplicate script/property names (including escaped keys).
struct Unique(Value);
impl<'de> Deserialize<'de> for Unique{
    fn deserialize<D:Deserializer<'de>>(d:D)->std::result::Result<Self,D::Error>{
        struct Strict;
        impl<'de> Visitor<'de> for Strict{
            type Value=Unique;
            fn expecting(&self,f:&mut fmt::Formatter<'_>)->fmt::Result{f.write_str("strict JSON")}
            fn visit_bool<E:de::Error>(self,v:bool)->std::result::Result<Unique,E>{Ok(Unique(Value::Bool(v)))}
            fn visit_i64<E:de::Error>(self,v:i64)->std::result::Result<Unique,E>{Ok(Unique(Value::Number(v.into())))}
            fn visit_u64<E:de::Error>(self,v:u64)->std::result::Result<Unique,E>{Ok(Unique(Value::Number(v.into())))}
            fn visit_f64<E:de::Error>(self,v:f64)->std::result::Result<Unique,E>{
                Number::from_f64(v).map(|n|Unique(Value::Number(n))).ok_or_else(||E::custom("invalid number"))
            }
            fn visit_str<E:de::Error>(self,v:&str)->std::result::Result<Unique,E>{Ok(Unique(Value::String(v.into())))}
            fn visit_string<E:de::Error>(self,v:String)->std::result::Result<Unique,E>{Ok(Unique(Value::String(v)))}
            fn visit_unit<E:de::Error>(self)->std::result::Result<Unique,E>{Ok(Unique(Value::Null))}
            fn visit_none<E:de::Error>(self)->std::result::Result<Unique,E>{Ok(Unique(Value::Null))}
            fn visit_seq<A:SeqAccess<'de>>(self,mut a:A)->std::result::Result<Unique,A::Error>{
                let mut values=Vec::new();while let Some(Unique(v))=a.next_element::<Unique>()?{
                    if values.len()>=16_384{return Err(de::Error::custom("array budget"));}
                    values.push(v);
                }Ok(Unique(Value::Array(values)))
            }
            fn visit_map<A:MapAccess<'de>>(self,mut a:A)->std::result::Result<Unique,A::Error>{
                let mut values=Map::new();
                while let Some((k,Unique(v)))=a.next_entry::<String,Unique>()?{
                    if values.contains_key(&k)||values.len()>=16_384{return Err(de::Error::custom("duplicate or budget"));}
                    values.insert(k,v);
                }Ok(Unique(Value::Object(values)))
            }
        }
        d.deserialize_any(Strict)
    }
}

#[derive(Clone,Copy,Debug,PartialEq,Eq,PartialOrd,Ord)]
pub(super) enum Manager{Npm,Pnpm,Yarn}
impl Manager{
    fn parse(value:&str)->Option<Self>{match value{"npm"=>Some(Self::Npm),"pnpm"=>Some(Self::Pnpm),"yarn"=>Some(Self::Yarn),_=>None}}
    pub(super) fn label(self)->&'static str{match self{Self::Npm=>"npm",Self::Pnpm=>"pnpm",Self::Yarn=>"yarn"}}
}
fn version(value:&str)->Result<u32>{
    // Stable exact vMAJOR.MINOR.PATCH only; ranges, tags, URLs and integrity
    // qualifiers require additional verified adapters, not silent fallback.
    let fields:Vec<_>=value.split('.').collect();
    if fields.len()!=3||fields.iter().any(|v|v.is_empty()||v.len()>8||
        !v.bytes().all(|b|b.is_ascii_digit())||(v.len()>1&&v.starts_with('0'))){return Err(PlanError::UnsupportedConfig);}
    fields[0].parse().map_err(|_|PlanError::UnsupportedConfig)
}
#[derive(Clone,Debug,PartialEq,Eq)]
struct ManagerEvidence{manager:Manager,declared_version:Option<String>,fingerprint:Vec<(String,String)>}

fn safe_component(value:&str)->bool{
    !value.is_empty()&&value!="."&&value!=".."&&value.len()<=255&&
        !value.chars().any(|c|c.is_control()||matches!(c,'/'|'\\'|':'))
}
fn manifest_parent(path:&str)->Result<&str>{
    if path.len()>1024||path.split('/').any(|c|!safe_component(c)){return Err(PlanError::InvalidSource);}
    let (root,name)=path.rsplit_once('/').unwrap_or(("",path));
    if name!="package.json"{return Err(PlanError::InvalidSource);}
    Ok(root)
}
fn valid_script(name:&str)->bool{
    !name.is_empty()&&name.len()<=256&&name.trim()==name&&
        !name.starts_with('-')&&!name.starts_with('/')&&!name.contains('\0')&&!name.chars().any(char::is_control)
}
fn sha(bytes:&[u8])->String{ring::digest::digest(&SHA256,bytes).as_ref().iter().map(|b|format!("{b:02x}")).collect()}
fn joined(root:&str,name:&str)->String{if root.is_empty(){name.into()}else{format!("{root}/{name}")}}
fn ancestors(root:&str)->Vec<&str>{
    let mut result=vec![root];let mut current=root;
    while !current.is_empty(){current=current.rsplit_once('/').map_or("",|(a,_)|a);result.push(current);}
    result
}
fn text_at<'a>(snapshot:&'a ManifestSnapshot,path:&str)->Result<Option<&'a str>>{
    let mut found=snapshot.files.iter().filter(|f|f.path==path);
    let Some(file)=found.next() else{return Ok(None)};
    if found.next().is_some(){return Err(PlanError::InvalidSource);}
    let text=file.text.as_deref().ok_or(PlanError::InvalidSource)?;
    if text.len()>MAX_MANIFEST||sha(text.as_bytes())!=file.digest{return Err(PlanError::InvalidSource);}
    Ok(Some(text))
}
fn json_at(snapshot:&ManifestSnapshot,path:&str)->Result<Option<Value>>{
    let Some(text)=text_at(snapshot,path)? else{return Ok(None)};
    let Unique(v)=serde_json::from_str::<Unique>(text).map_err(|_|PlanError::InvalidSource)?;
    if !v.is_object(){return Err(PlanError::InvalidSource);}
    Ok(Some(v))
}
fn present(snapshot:&ManifestSnapshot,path:&str)->bool{snapshot.files.iter().any(|f|f.path==path)}

/// Narrow native workspace proof: exact paths and whole-segment single '*'.
/// No renderer ownership claim or arbitrary glob/regex. Unsupported nested
/// patterns/flow configs remain unavailable until a native workspace adapter.
fn workspace_match(value:&Value,relative:&str)->Result<bool>{
    let items=value.as_array().or_else(||value.get("packages").and_then(Value::as_array)).ok_or(PlanError::UnsupportedConfig)?;
    if items.len()>128{return Err(PlanError::UnsupportedConfig);}
    let mut included=false;let mut excluded=false;
    for item in items{
        let raw=item.as_str().ok_or(PlanError::UnsupportedConfig)?;
        let exclude=raw.starts_with('!');
        let raw=raw.strip_prefix('!').unwrap_or(raw);
        let raw=raw.strip_prefix("./").unwrap_or(raw);
        let parts:Vec<_>=raw.trim_end_matches('/').split('/').collect();
        if parts.is_empty()||parts.len()>24||parts.iter().any(|p|*p!="*"&&
            (!safe_component(p)||p.contains('*')||p.contains('?')||p.contains('[')||p.contains('{'))){
            return Err(PlanError::UnsupportedConfig);
        }
        let actual:Vec<_>=relative.split('/').collect();
        if parts.len()==actual.len()&&parts.iter().zip(actual).all(|(p,a)|*p=="*"||*p==a){
            if exclude{excluded=true;}else{included=true;}
        }
    }
    Ok(included&&!excluded)
}
fn strict_workspace_yaml(text:&str)->Result<Value>{
    // Closed execution profile for common simple block list. Full read-only
    // YAML discovery uses the shared TS safe AST decoder. Unsupported YAML or
    // manager hooks are visible as discovered but not authorized to run here.
    let mut entries=Vec::new();let mut header=false;
    for raw in text.lines(){
        let raw=raw.trim_end();
        if raw.trim().is_empty()||raw.trim_start().starts_with('#'){continue;}
        if raw=="packages:"&&!header{header=true;continue;}
        if !header||!raw.starts_with("  - "){return Err(PlanError::UnsupportedConfig);}
        let token=raw.trim_start().strip_prefix("- ").ok_or(PlanError::UnsupportedConfig)?;
        let value=if token.starts_with('\'')&&token.ends_with('\'')&&token.len()>2{
            &token[1..token.len()-1]
        }else if token.starts_with('"')&&token.ends_with('"')&&token.len()>2{
            &token[1..token.len()-1]
        }else{token};
        if value.contains(['&','{','}','[',']','#','\\','\t','"','\''])||value.trim()!=value{
            return Err(PlanError::UnsupportedConfig);
        }
        entries.push(Value::String(value.into()));
    }
    if !header||entries.len()>128{return Err(PlanError::UnsupportedConfig);}
    Ok(Value::Array(entries))
}
fn yarn_rc_supported(text:&str)->bool{
    let mut mode=false;
    for line in text.lines(){
        let line=line.trim();
        if line.is_empty()||line.starts_with('#'){continue;}
        if mode{return false;}
        if matches!(line,"nodeLinker: pnp"|"nodeLinker: node-modules"|"nodeLinker: pnpm"|
            "nodeLinker: 'pnp'"|"nodeLinker: 'node-modules'"|"nodeLinker: \"pnp\""|"nodeLinker: \"node-modules\""){
            mode=true;continue;
        }
        // Refuse yarnPath, arbitrary plugins, tags and unknown config that can
        // redirect the trusted manager; no evaluation.
        return false;
    }
    true
}

fn resolve(snapshot:&ManifestSnapshot,manifest_path:&str,manifest_digest:&str,script:&str)->Result<ManagerEvidence>{
    if !snapshot.complete||!valid_script(script)||manifest_digest.len()!=64{return Err(PlanError::InvalidSource);}
    let root=manifest_parent(manifest_path)?;
    let text=text_at(snapshot,manifest_path)?.ok_or(PlanError::InvalidSource)?;
    if sha(text.as_bytes())!=manifest_digest{return Err(PlanError::Stale);}
    let project=json_at(snapshot,manifest_path)?.ok_or(PlanError::InvalidSource)?;
    let scripts=project.get("scripts").and_then(Value::as_object).ok_or(PlanError::InvalidSource)?;
    if scripts.get(script).and_then(Value::as_str).is_none(){return Err(PlanError::InvalidSource);}
    let mut managers=BTreeSet::new();let mut versions=BTreeSet::new();
    let mut evidence=BTreeSet::new();let mut owner_count=0;
    for ancestor in ancestors(root){
        let package=joined(ancestor,"package.json");
        if let Some(parent)=json_at(snapshot,&package)?{
            evidence.insert(package.clone());
            // pnpm can download/switch runtime from these manifest settings.
            // Keep the initial execution profiles closed to these settings,
            // even when discovery understands additional package metadata.
            if ["executionEnv","devEngines","pnpm","configDependencies"].iter().any(|key|parent.get(*key).is_some())||
                parent.get("engines").and_then(|v|v.get("runtime")).is_some(){
                return Err(PlanError::UnsupportedConfig);
            }
            // A nested package's manager/workspace proof must be derived from
            // the native ancestor manifests, never front-end grouping.
            if let Some(pm)=parent.get("packageManager"){
                let (name,ver)=pm.as_str().and_then(|s|s.split_once('@')).ok_or(PlanError::UnsupportedConfig)?;
                let manager=Manager::parse(name).ok_or(PlanError::UnsupportedConfig)?;
                version(ver)?;managers.insert(manager);versions.insert(ver.to_owned());
            }
            if ancestor!=root{
                if let Some(patterns)=parent.get("workspaces"){
                    let relative=if ancestor.is_empty(){root}else{root.strip_prefix(&format!("{ancestor}/")).ok_or(PlanError::InvalidSource)?};
                    if workspace_match(patterns,relative)?{owner_count+=1;}
                    else{return Err(PlanError::UnsupportedConfig);}
                }
            }
        }
        for (name,manager) in [("package-lock.json",Manager::Npm),("npm-shrinkwrap.json",Manager::Npm),
            ("pnpm-lock.yaml",Manager::Pnpm),("pnpm-workspace.yaml",Manager::Pnpm),("yarn.lock",Manager::Yarn),
            (".pnp.cjs",Manager::Yarn),(".pnp.js",Manager::Yarn)]{
            let path=joined(ancestor,name);
            if present(snapshot,&path){evidence.insert(path);managers.insert(manager);}
        }
        let pnpm=joined(ancestor,"pnpm-workspace.yaml");
        if let Some(text)=text_at(snapshot,&pnpm)?{
            let patterns=strict_workspace_yaml(text)?;
            if ancestor!=root {
                let relative=if ancestor.is_empty(){root}else{root.strip_prefix(&format!("{ancestor}/")).ok_or(PlanError::InvalidSource)?};
                if workspace_match(&patterns,relative)?{owner_count+=1;}
                else{return Err(PlanError::UnsupportedConfig);}
            }
        }
        let yarn=joined(ancestor,".yarnrc.yml");
        if let Some(text)=text_at(snapshot,&yarn)?{
            if !yarn_rc_supported(text){return Err(PlanError::UnsupportedConfig);}
            evidence.insert(yarn);
        }
    }
    if owner_count>1||managers.len()!=1||versions.len()>1{return Err(PlanError::AmbiguousManager);}
    let manager=*managers.iter().next().ok_or(PlanError::Unavailable)?;
    let fingerprint=snapshot.files.iter().filter(|f|evidence.contains(&f.path))
        .map(|f|(f.path.clone(),f.digest.clone())).collect::<BTreeSet<_>>().into_iter().collect();
    Ok(ManagerEvidence{manager,declared_version:versions.into_iter().next(),fingerprint})
}

struct VerifiedToolFile{
    parent:ExactDirectory,name:String,path:PathBuf,digest:String,stamp:manifest::Stamp,
    executable:bool,
}
fn tool_hash(file:&std::fs::File,deadline:Instant,live:&mut impl FnMut()->bool)->Result<String>{
    let expected=file.metadata().map_err(|_|PlanError::ToolUnverified)?.len();
    if expected>MAX_TOOL_BYTES{return Err(PlanError::ToolUnverified);}
    let mut h=Context::new(&SHA256);
    let mut reader=file.take(expected+1);
    let mut total=0u64;
    let mut buf=[0u8;64*1024];
    loop{
        if !live()||Instant::now()>=deadline{return Err(PlanError::Stale);}
        let n=reader.read(&mut buf).map_err(|_|PlanError::ToolUnverified)?;
        if n==0{break;}
        total+=n as u64;h.update(&buf[..n]);
    }
    if total!=expected{return Err(PlanError::ToolUnverified);}
    Ok(h.finish().as_ref().iter().map(|b|format!("{b:02x}")).collect())
}
fn tool_file_check(parent:&ExactDirectory,name:&str,executable:bool,deadline:Instant,
    live:&mut impl FnMut()->bool)->Result<(String,manifest::Stamp)>{
    parent.verify().map_err(|_|PlanError::ToolUnverified)?;
    let file=manifest::open_regular(parent,name).map_err(|_|PlanError::ToolUnverified)?;
    let stamp=manifest::stamp(&file,true).map_err(|_|PlanError::ToolUnverified)?;
    #[cfg(unix)]
    if executable{
        use std::os::unix::fs::PermissionsExt;
        if file.metadata().map_err(|_|PlanError::ToolUnverified)?.permissions().mode()&0o111==0{return Err(PlanError::ToolUnverified);}
    }
    #[cfg(windows)]
    if executable&&!matches!(name.to_ascii_lowercase().as_str(),"node.exe"|"cargo.exe"|"rustc.exe"|"rustdoc.exe"|"go.exe"|"python.exe"|"python3.exe"|"java.exe"|"javac.exe"){return Err(PlanError::ToolUnverified);}
    let hash=tool_hash(&file,deadline,live)?;
    if manifest::stamp(&file,true).map_err(|_|PlanError::ToolUnverified)?!=stamp||
        manifest::stamp(&manifest::open_regular(parent,name).map_err(|_|PlanError::ToolUnverified)?,true)
            .map_err(|_|PlanError::ToolUnverified)?!=stamp{return Err(PlanError::ToolUnverified);}
    parent.verify().map_err(|_|PlanError::ToolUnverified)?;
    Ok((hash,stamp))
}
impl VerifiedToolFile{
    fn capture(path:&Path,expected:&str,executable:bool,deadline:Instant,live:&mut impl FnMut()->bool)->Result<Self>{
        let name=path.file_name().and_then(|n|n.to_str()).filter(|n|safe_component(n)).ok_or(PlanError::ToolUnverified)?.to_owned();
        let parent=ExactDirectory::capture(path.parent().ok_or(PlanError::ToolUnverified)?).map_err(|_|PlanError::ToolUnverified)?;
        let (hash,stamp)=tool_file_check(&parent,&name,executable,deadline,live)?;
        if expected!=hash{return Err(PlanError::ToolUnverified);}
        let path=parent.path().join(&name);
        Ok(Self{parent,name,path,digest:hash,stamp,executable})
    }
    fn verify(&self,deadline:Instant,live:&mut impl FnMut()->bool)->Result<()>{
        let (hash,stamp)=tool_file_check(&self.parent,&self.name,self.executable,deadline,live)?;
        if hash!=self.digest||stamp!=self.stamp{return Err(PlanError::ToolUnverified);}
        Ok(())
    }
}

/// Private proof from explicit native installed-toolchain selection. SHA pins
/// and manager metadata come from the actual installed distribution, never
/// renderer strings, PATH/Corepack proxies or project-owned wrappers.
/// Production requires a live installed proof; test fixtures use None.
pub(super) struct TrustedInstallation{
    manager:Manager,version:String,node_path:PathBuf,node_sha:String,entry_path:PathBuf,entry_sha:String,
    proof:Option<std::sync::Arc<installation::InstalledProof>>,
}
struct TrustedToolchain{manager:Manager,version:String,node:VerifiedToolFile,entry:VerifiedToolFile,proof:Option<std::sync::Arc<installation::InstalledProof>>}
fn within(root:&Path,path:&Path)->bool{
    #[cfg(windows)]
    {let root=root.to_string_lossy().to_uppercase();let path=path.to_string_lossy().to_uppercase();
        path==root||path.strip_prefix(&root).is_some_and(|s|s.starts_with('\\')||s.starts_with('/'))}
    #[cfg(not(windows))]
    {path.starts_with(root)}
}
impl TrustedToolchain{
    fn capture(root:&ExactDirectory,record:TrustedInstallation,live:&mut impl FnMut()->bool)->Result<Self>{
        #[cfg(not(test))]
        if record.proof.is_none(){return Err(PlanError::ToolUnverified);}
        if let Some(proof)=&record.proof{proof.verify(live)?;}
        let major=version(&record.version)?;
        if !matches!((record.manager,major),(Manager::Npm,10|11)|(Manager::Pnpm,10)|(Manager::Yarn,1|4)){
            return Err(PlanError::ToolUnverified);
        }
        let node_name=record.node_path.file_name().and_then(|s|s.to_str()).ok_or(PlanError::ToolUnverified)?;
        #[cfg(windows)] if !node_name.eq_ignore_ascii_case("node.exe"){return Err(PlanError::ToolUnverified);}
        #[cfg(not(windows))] if node_name!="node"{return Err(PlanError::ToolUnverified);}
        let entry_name=record.entry_path.file_name().and_then(|s|s.to_str()).ok_or(PlanError::ToolUnverified)?;
        if !matches!((record.manager,entry_name),(Manager::Npm,"npm-cli.js")|
            (Manager::Pnpm,"pnpm.cjs")|(Manager::Yarn,"yarn.js"|"yarn.cjs")){
            return Err(PlanError::ToolUnverified);
        }
        let deadline=Instant::now()+TOOL_BUDGET;
        let node=VerifiedToolFile::capture(&record.node_path,&record.node_sha,true,deadline,live)?;
        let entry=VerifiedToolFile::capture(&record.entry_path,&record.entry_sha,false,deadline,live)?;
        // No project-owned executable or wrapper, even if its name looks right.
        if within(root.path(),&node.path)||within(root.path(),&entry.path){return Err(PlanError::ToolUnverified);}
        Ok(Self{manager:record.manager,version:record.version,node,entry,proof:record.proof})
    }
    fn verify(&self,live:&mut impl FnMut()->bool)->Result<()>{
        if let Some(proof)=&self.proof{proof.verify(live)?;}
        let deadline=Instant::now()+TOOL_BUDGET;
        self.node.verify(deadline,live)?;self.entry.verify(deadline,live)
    }
}

#[derive(Clone,Debug,PartialEq,Eq)]
pub(super) struct Selection{pub(super) identity:SnapshotIdentity,pub(super) builtin_epoch:u64,pub(super) manifest_path:String,pub(super) manifest_digest:String,pub(super) script:String}

/// Native clicked Run intent bound to the exact previous displayed source,
/// authoritative lease/account/window and enabled provider epoch. No generic
/// IPC exists; future native route owns this constructor.
pub(super) struct NativeClick{pub(super) selection:Selection}
/// Exact approval for the prepared plan. For a previously trusted unchanged
/// task this can come from the one explicit Run click. First-risk/new config
/// trust must be obtained natively, not asserted by renderer.
pub(super) struct NativeRunGrant{pub(super) id:Uuid}
struct Pending{
    id:Uuid,expires:Instant,selection:Selection,evidence:ManagerEvidence,
    cwd:ExactDirectory,tool:TrustedToolchain,argv:Vec<OsString>,env:Vec<(&'static str,&'static str)>,
}
#[derive(Debug,PartialEq,Eq)]
pub(super) struct Preview{pub(super) id:Uuid,pub(super) script:String,pub(super) project:String,pub(super) manager:&'static str,pub(super) version:String}
/// Only native supervisor may consume this closed argv. No shell text, no
/// arbitrary env or renderer path. It retains verified tool and CWD identity.
/// Ambient environment must be cleared and replaced by the supervisor's
/// separately authorized fixed profile; these are only manager guard flags.
pub(super) struct ReadyLaunch{
    root:ExactDirectory,cwd:ExactDirectory,selection:Selection,evidence:ManagerEvidence,
    tool:TrustedToolchain,argv:Vec<OsString>,guard_env:Vec<(&'static str,&'static str)>
}
impl ReadyLaunch{
    // Re-read exact native source at the last platform launch boundary:
    // after private environment construction, and on Windows after suspended
    // process/image/job verification, before code is allowed to execute.
    fn verify_source(&self,live:&mut impl FnMut()->bool)->Result<()>{
        if !live(){return Err(PlanError::Stale);}
        self.root.verify().map_err(|_|PlanError::Stale)?;
        let cwd=cwd_for(&self.root,&self.selection.manifest_path)?;
        self.cwd.verify().map_err(|_|PlanError::Stale)?;
        if cwd.path()!=self.cwd.path(){return Err(PlanError::Stale);}
        let snapshot=fresh(&self.root,&self.selection,live)?;
        if resolve(&snapshot,&self.selection.manifest_path,&self.selection.manifest_digest,&self.selection.script)?!=self.evidence{
            return Err(PlanError::Stale);
        }
        // Recheck absence of redirect config after reading the manifests.
        let final_cwd=cwd_for(&self.root,&self.selection.manifest_path)?;
        if final_cwd.path()!=self.cwd.path()||!live(){return Err(PlanError::Stale);}
        self.cwd.verify().map_err(|_|PlanError::Stale)?;
        self.root.verify().map_err(|_|PlanError::Stale)
    }
}
#[derive(Default)]
pub(super) struct Plans{pending:Option<Pending>}

fn cwd_for(root:&ExactDirectory,manifest:&str)->Result<ExactDirectory>{
    let rel=manifest_parent(manifest)?;
    let dir=ExactDirectory::capture(&root.path().join(rel)).map_err(|_|PlanError::Stale)?;
    root.verify().map_err(|_|PlanError::Stale)?;
    if !within(root.path(),dir.path()){return Err(PlanError::InvalidSource);}
    // Unknown project-specific config can redirect tooling or activate hooks.
    // No native config authority yet; refuse until exact profile is approved.
    for rel in ancestors(rel){
        let ancestor=ExactDirectory::capture(&root.path().join(rel)).map_err(|_|PlanError::Stale)?;
        for name in [".npmrc",".yarnrc",".pnpmfile.cjs",".pnpmfile.mjs","pnpmfile.cjs","pnpmfile.mjs",".env.yarn"]{
            match std::fs::symlink_metadata(ancestor.path().join(name)){
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>(),
                _=>return Err(PlanError::UnsupportedConfig),
            }
        }
        ancestor.verify().map_err(|_|PlanError::Stale)?;
    }
    // Managers may search parent directories above the checkout for a
    // workspace or rc. Do not read unrelated config, and don't execute with
    // a parent workspace/rc/environment file influencing this selected repo.
    for ancestor in root.path().ancestors().skip(1){
        for name in ["package.json","pnpm-workspace.yaml","pnpm-lock.yaml","yarn.lock",".npmrc",".yarnrc",".yarnrc.yml",".env.yarn",".pnpmfile.cjs",".pnpmfile.mjs","pnpmfile.cjs","pnpmfile.mjs"]{
            match std::fs::symlink_metadata(ancestor.join(name)){
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>(),
                _=>return Err(PlanError::UnsupportedConfig),
            }
        }
    }
    root.verify().map_err(|_|PlanError::Stale)?;
    Ok(dir)
}
fn fresh(root:&ExactDirectory,selection:&Selection,live:&mut impl FnMut()->bool)->Result<ManifestSnapshot>{
    manifest::collect(root,selection.identity.clone(),live).map_err(|e|match e{
        manifest::CollectError::Stale|manifest::CollectError::Cancelled=>PlanError::Stale,
        manifest::CollectError::Unavailable=>PlanError::Unavailable,
    })
}
fn command(tool:&TrustedToolchain,script:&str)->(Vec<OsString>,Vec<(&'static str,&'static str)>){
    let mut args=vec![tool.entry.path.as_os_str().to_owned()];
    if tool.manager==Manager::Yarn&&version(&tool.version)==Ok(1){
        args.extend([OsString::from("--no-default-rc"),OsString::from("--offline")]);
    }
    args.extend([OsString::from("run"),OsString::from(script)]);
    // Guard exact supported pinned manager profile against manager switching.
    // No auto-install/network prohibition claim for user-approved script code.
    let env=match tool.manager{
        Manager::Npm=>vec![],
        Manager::Pnpm=>vec![("npm_config_manage_package_manager_versions","false")],
        Manager::Yarn=>vec![("YARN_IGNORE_PATH","1")],
    };
    (args,env)
}
#[derive(Clone,Debug,PartialEq,Eq)]
pub(super) struct TaskTrust{
    manifest_path:String,manifest_digest:String,script:String,evidence:ManagerEvidence,
}
impl Plans{
    pub(super) fn trust_key(&self,id:Uuid)->Result<TaskTrust>{
        let p=self.pending.as_ref().filter(|p|p.id==id).ok_or(PlanError::Stale)?;
        Ok(TaskTrust{manifest_path:p.selection.manifest_path.clone(),manifest_digest:p.selection.manifest_digest.clone(),
            script:p.selection.script.clone(),evidence:p.evidence.clone()})
    }
    pub(super) fn prepare(&mut self,root:&ExactDirectory,current:&SnapshotIdentity,epoch:u64,
        click:NativeClick,installation:TrustedInstallation,mut live:impl FnMut()->bool)->Result<Preview>{
        self.pending=None; // new click supersedes any old pending plan.
        let selection=click.selection;
        if !live()||&selection.identity!=current||selection.builtin_epoch!=epoch{return Err(PlanError::Stale);}
        let cwd=cwd_for(root,&selection.manifest_path)?;
        let snapshot=fresh(root,&selection,&mut live)?;
        let evidence=resolve(&snapshot,&selection.manifest_path,&selection.manifest_digest,&selection.script)?;
        let tool=TrustedToolchain::capture(root,installation,&mut live)?;
        if tool.manager!=evidence.manager||evidence.declared_version.as_ref().is_some_and(|v|v!=&tool.version){
            return Err(PlanError::AmbiguousManager);
        }
        let (argv,env)=command(&tool,&selection.script);
        if !live(){return Err(PlanError::Stale);}
        let id=Uuid::new_v4();
        let preview=Preview{id,script:selection.script.clone(),project:manifest_parent(&selection.manifest_path)?.into(),
            manager:tool.manager.label(),version:tool.version.clone()};
        self.pending=Some(Pending{id,expires:Instant::now()+PLAN_TTL,selection,evidence,cwd,tool,argv,env});
        Ok(preview)
    }
    pub(super) fn consume(&mut self,root:&ExactDirectory,current:&SnapshotIdentity,epoch:u64,
        id:Uuid,grant:NativeRunGrant,mut live:impl FnMut()->bool)->Result<ReadyLaunch>{
        if !self.pending.as_ref().is_some_and(|p|p.id==id){return Err(PlanError::Stale);}
        // Remove exactly this pending token even on denial; never retry the old
        // click/plan after a config, permission or lease change.
        let p=self.pending.take().ok_or(PlanError::Stale)?;
        if grant.id!=id{return Err(PlanError::GrantRequired);}
        if Instant::now()>=p.expires{return Err(PlanError::Expired);}
        // Revision is the cached host observation identifier used by this plan;
        // native owner must verify exact active lease/window/account and epoch.
        if !live()||&p.selection.identity!=current||p.selection.builtin_epoch!=epoch{return Err(PlanError::Stale);}
        let cwd=cwd_for(root,&p.selection.manifest_path)?;
        p.cwd.verify().map_err(|_|PlanError::Stale)?;
        if cwd.path()!=p.cwd.path(){return Err(PlanError::Stale);}
        let snapshot=fresh(root,&p.selection,&mut live)?;
        let evidence=resolve(&snapshot,&p.selection.manifest_path,&p.selection.manifest_digest,&p.selection.script)?;
        if evidence!=p.evidence{return Err(PlanError::Stale);}
        p.tool.verify(&mut live)?;
        let final_snapshot=fresh(root,&p.selection,&mut live)?;
        if resolve(&final_snapshot,&p.selection.manifest_path,&p.selection.manifest_digest,&p.selection.script)?!=p.evidence{return Err(PlanError::Stale);}
        let final_cwd=cwd_for(root,&p.selection.manifest_path)?;
        p.cwd.verify().map_err(|_|PlanError::Stale)?;
        if final_cwd.path()!=p.cwd.path(){return Err(PlanError::Stale);}
        if Instant::now()>=p.expires||!live(){return Err(PlanError::Stale);}
        root.verify().map_err(|_|PlanError::Stale)?;
        let held_root=ExactDirectory::capture(root.path()).map_err(|_|PlanError::Stale)?;
        root.verify().map_err(|_|PlanError::Stale)?;
        Ok(ReadyLaunch{root:held_root,cwd:p.cwd,selection:p.selection,evidence:p.evidence,tool:p.tool,argv:p.argv,guard_env:p.env})
    }
    fn cancel(&mut self,id:Uuid){if self.pending.as_ref().is_some_and(|p|p.id==id){self.pending=None;}}
}

#[cfg(test)]
mod tests{
    use super::*;
    fn identity()->SnapshotIdentity{SnapshotIdentity{checkout_id:"repo".into(),worktree_id:"wt".into(),
        generation:"lease".into(),revision:"native-observation".into()}}
    fn root(dir:&tempfile::TempDir)->ExactDirectory{
        ExactDirectory::capture(&std::fs::canonicalize(dir.path()).unwrap()).unwrap()
    }
    fn setup(manager:Manager,ver:&str)->(tempfile::TempDir,ExactDirectory,Selection){
        let dir=tempfile::tempdir().unwrap();
        let raw=format!("{{\"packageManager\":\"{}@{}\",\"scripts\":{{\"test\":\"echo user script\"}}}}",manager.label(),ver);
        std::fs::write(dir.path().join("package.json"),&raw).unwrap();
        let selection=Selection{identity:identity(),builtin_epoch:3,manifest_path:"package.json".into(),
            manifest_digest:sha(raw.as_bytes()),script:"test".into()};
        let root=root(&dir);(dir,root,selection)
    }
    fn installation(manager:Manager,version:&str)->(tempfile::TempDir,TrustedInstallation){
        let dir=tempfile::tempdir().unwrap();
        #[cfg(unix)] let node="node";
        #[cfg(windows)] let node="node.exe";
        let entry=match manager{Manager::Npm=>"npm-cli.js",Manager::Pnpm=>"pnpm.cjs",Manager::Yarn=>"yarn.cjs"};
        let path=std::fs::canonicalize(dir.path()).unwrap();
        std::fs::write(path.join(node),b"synthetic never executed").unwrap();
        std::fs::write(path.join(entry),b"synthetic manager never executed").unwrap();
        #[cfg(unix)]{
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path.join(node),std::fs::Permissions::from_mode(0o700)).unwrap();
        }
        let record=TrustedInstallation{manager,version:version.into(),node_path:path.join(node),
            node_sha:sha(b"synthetic never executed"),entry_path:path.join(entry),
            entry_sha:sha(b"synthetic manager never executed"),proof:None};
        (dir,record)
    }
    fn click(selection:&Selection)->NativeClick{NativeClick{selection:selection.clone()}}
    #[test]
    fn exact_clicked_plan_argv_and_one_use(){
        let (_dir,root,selection)=setup(Manager::Npm,"11.0.0");
        let (_tools,record)=installation(Manager::Npm,"11.0.0");
        let mut plans=Plans::default();
        let preview=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap();
        let ready=plans.consume(&root,&identity(),3,preview.id,NativeRunGrant{id:preview.id},||true).unwrap();
        assert_eq!(ready.cwd.path(),root.path());
        assert_eq!(ready.argv[0].as_os_str(),ready.tool.entry.path.as_os_str());
        assert_eq!(&ready.argv[1..],&[OsString::from("run"),OsString::from("test")]);
        assert!(ready.guard_env.is_empty());
        assert!(matches!(plans.consume(&root,&identity(),3,preview.id,NativeRunGrant{id:preview.id},||true),Err(PlanError::Stale)));
    }
    #[test]
    fn rejects_changed_script_manifest_or_epoch_and_replay(){
        let (dir,root,selection)=setup(Manager::Npm,"11.0.0");
        let (_tools,record)=installation(Manager::Npm,"11.0.0");
        let mut plans=Plans::default();
        let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
        std::fs::write(dir.path().join("package.json"),"{\"scripts\":{\"test\":\"changed\"}}").unwrap();
        assert!(matches!(plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true),Err(PlanError::Stale)));
        assert!(matches!(plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true),Err(PlanError::Stale)));
        let (_dir,root,selection)=setup(Manager::Npm,"11.0.0");
        let (_tools,record)=installation(Manager::Npm,"11.0.0");
        let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
        assert!(matches!(plans.consume(&root,&identity(),4,id,NativeRunGrant{id},||true),Err(PlanError::Stale)));
    }
    #[test]
    fn ambiguous_locks_duplicate_script_wrong_version_unsafe_selector_denied(){
        let (dir,root,mut selection)=setup(Manager::Npm,"11.0.0");
        std::fs::write(dir.path().join("yarn.lock"),"lock").unwrap();
        assert_eq!(resolve(&fresh(&root,&selection,&mut ||true).unwrap(),"package.json",&selection.manifest_digest,"test"),Err(PlanError::AmbiguousManager));
        std::fs::remove_file(dir.path().join("yarn.lock")).unwrap();
        let (_tools,record)=installation(Manager::Npm,"10.0.0");
        assert!(matches!(Plans::default().prepare(&root,&identity(),3,click(&selection),record,||true),Err(PlanError::AmbiguousManager)));
        selection.script="-x".into();
        assert_eq!(resolve(&fresh(&root,&selection,&mut ||true).unwrap(),"package.json",&selection.manifest_digest,"-x"),Err(PlanError::InvalidSource));
        let raw="{\"packageManager\":\"npm@11.0.0\",\"scripts\":{\"test\":\"ok\",\"te\\u0073t\":\"changed\"}}";
        std::fs::write(dir.path().join("package.json"),raw).unwrap();
        selection.manifest_digest=sha(raw.as_bytes());
        assert_eq!(resolve(&fresh(&root,&selection,&mut ||true).unwrap(),"package.json",&selection.manifest_digest,"test"),Err(PlanError::InvalidSource));
    }
    #[test]
    fn pinned_pnpm_and_yarn_profiles_no_raw_shell(){
        for (manager,ver) in [(Manager::Pnpm,"10.2.0"),(Manager::Yarn,"4.5.0")]{
            let (_dir,root,selection)=setup(manager,ver);
            let (_tools,record)=installation(manager,ver);
            let mut plans=Plans::default();
            let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
            let ready=plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true).unwrap();
            assert_eq!(ready.argv.len(),3);
            assert_eq!(ready.guard_env,if manager==Manager::Pnpm{
                vec![("npm_config_manage_package_manager_versions","false")]
            }else{vec![("YARN_IGNORE_PATH","1")]});
        }
    }
    #[test]
    fn nested_workspace_and_yarn_pnp_exact_local_selectors(){
        for (manager,ver) in [(Manager::Npm,"11.0.0"),(Manager::Pnpm,"10.2.0"),(Manager::Yarn,"4.5.0")]{
            let (dir,root,mut selection)=setup(manager,ver);
            let root_manifest=if manager==Manager::Pnpm{
                std::fs::write(dir.path().join("pnpm-workspace.yaml"),"packages:\n  - 'packages/*'\n").unwrap();
                format!("{{\"packageManager\":\"{}@{}\"}}",manager.label(),ver)
            }else{
                format!("{{\"packageManager\":\"{}@{}\",\"workspaces\":[\"packages/*\"]}}",manager.label(),ver)
            };
            std::fs::write(dir.path().join("package.json"),root_manifest).unwrap();
            if manager==Manager::Yarn{
                std::fs::write(dir.path().join(".yarnrc.yml"),"nodeLinker: pnp\n").unwrap();
                std::fs::write(dir.path().join(".pnp.cjs"),"never evaluated by broker").unwrap();
            }
            std::fs::create_dir_all(dir.path().join("packages/app")).unwrap();
            let raw="{\"scripts\":{\"test\":\"echo package\"}}";
            std::fs::write(dir.path().join("packages/app/package.json"),raw).unwrap();
            selection.manifest_path="packages/app/package.json".into();
            selection.manifest_digest=sha(raw.as_bytes());
            let (_tools,record)=installation(manager,ver);
            let mut plans=Plans::default();
            let preview=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap();
            assert_eq!(preview.project,"packages/app");
            let ready=plans.consume(&root,&identity(),3,preview.id,NativeRunGrant{id:preview.id},||true).unwrap();
            assert_eq!(ready.cwd.path(),root.path().join("packages/app"));
        }
    }
    #[test]
    fn lock_change_and_unapproved_plan_cannot_launch(){
        let (dir,root,selection)=setup(Manager::Npm,"11.0.0");
        std::fs::write(dir.path().join("package-lock.json"),"first").unwrap();
        let (_tools,record)=installation(Manager::Npm,"11.0.0");
        let mut plans=Plans::default();
        let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
        std::fs::write(dir.path().join("package-lock.json"),"updated lock content").unwrap();
        assert!(matches!(plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true),Err(PlanError::Stale)));
        let (_tools,record)=installation(Manager::Npm,"11.0.0");
        let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
        assert!(matches!(plans.consume(&root,&identity(),3,id,NativeRunGrant{id:Uuid::new_v4()},||true),Err(PlanError::GrantRequired)));
        assert!(matches!(plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true),Err(PlanError::Stale)));
    }
    #[test]
    fn manager_runtime_redirects_and_environment_injection_fail_closed(){
        let (dir,root,mut selection)=setup(Manager::Pnpm,"10.26.0");
        let raw=r#"{"packageManager":"pnpm@10.26.0","scripts":{"test":"echo fixture"},"executionEnv":{"nodeVersion":"18.0.0"}}"#;
        std::fs::write(dir.path().join("package.json"),raw).unwrap();selection.manifest_digest=sha(raw.as_bytes());
        assert_eq!(resolve(&fresh(&root,&selection,&mut ||true).unwrap(),"package.json",&selection.manifest_digest,"test"),Err(PlanError::UnsupportedConfig));
        let (dir,root,selection)=setup(Manager::Yarn,"4.5.0");
        std::fs::write(dir.path().join(".env.yarn"),"NODE_OPTIONS=--require evil.js").unwrap();
        let (_tools,record)=installation(Manager::Yarn,"4.5.0");
        assert!(matches!(Plans::default().prepare(&root,&identity(),3,click(&selection),record,||true),Err(PlanError::UnsupportedConfig)));
    }
    #[test]
    fn yarn_classic_uses_fixed_offline_no_rc_flags(){
        let (_dir,root,selection)=setup(Manager::Yarn,"1.22.22");
        let (_tools,record)=installation(Manager::Yarn,"1.22.22");
        let mut plans=Plans::default();let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
        let ready=plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true).unwrap();
        assert_eq!(&ready.argv[1..],&["--no-default-rc","--offline","run","test"].map(OsString::from));
    }
    #[test]
    fn consumed_plan_source_changes_before_spawn_are_rejected(){
        let (dir,root,selection)=setup(Manager::Npm,"11.0.0");
        let (_tools,record)=installation(Manager::Npm,"11.0.0");
        let mut plans=Plans::default();let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
        let ready=plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true).unwrap();
        ready.verify_source(&mut ||true).unwrap();
        std::fs::write(dir.path().join("package.json"),r#"{"scripts":{"test":"different"}}"#).unwrap();
        assert!(ready.verify_source(&mut ||true).is_err());
    }
    #[test]
    fn changed_tool_and_redirect_config_and_cancel_are_denied(){
        let (dir,root,selection)=setup(Manager::Yarn,"4.5.0");
        let (_tools,record)=installation(Manager::Yarn,"4.5.0");
        std::fs::write(dir.path().join(".yarnrc.yml"),"yarnPath: .yarn/releases/unchecked.cjs").unwrap();
        assert!(matches!(Plans::default().prepare(&root,&identity(),3,click(&selection),record,||true),Err(PlanError::UnsupportedConfig)));
        std::fs::remove_file(dir.path().join(".yarnrc.yml")).unwrap();
        let (_tools,record)=installation(Manager::Yarn,"4.5.0");
        let entry=record.entry_path.clone();
        let mut plans=Plans::default();
        let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
        std::fs::write(entry,b"changed").unwrap();
        assert!(matches!(plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true),Err(PlanError::ToolUnverified)));
        let (_tools,record)=installation(Manager::Yarn,"4.5.0");
        let id=plans.prepare(&root,&identity(),3,click(&selection),record,||true).unwrap().id;
        plans.cancel(id);
        assert!(matches!(plans.consume(&root,&identity(),3,id,NativeRunGrant{id},||true),Err(PlanError::Stale)));
    }
}

// Opt-in native fixture, in the test binary only; no production authority.
#[cfg(all(test,target_os="linux"))]
mod native_qualification;
