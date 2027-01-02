//! Native read-only project artifact authority. Local held checkout and exact
//! issuer/lock/manifest bytes; never an arbitrary renderer filesystem path.
//! No PnP/Node/manager process, network, install, checkout, disk extraction.
mod zip;
mod pnpm_layout;
use crate::extensions::broker::{git_identity::ExactDirectory,project_manifest_snapshot as collector};
use ring::digest::{digest,SHA256};
use serde::{Deserialize,Serialize,de::{self,Deserializer,Visitor,MapAccess,SeqAccess}};
use serde_json::{Map,Number,Value};
use std::{collections::{BTreeMap,BTreeSet},io::Read,fmt,path::{Path,PathBuf,Component},time::{Instant,Duration}};
use uuid::Uuid;

type Result<T>=std::result::Result<T,&'static str>;
const LOCK_MAX:usize=8*1024*1024;
const SOURCE_MAX:usize=4*1024*1024;
const MANIFEST_MAX:usize=256*1024;
const ZIP_MAX:usize=64*1024*1024;
const TREE_MAX:usize=64*1024*1024;
const FILE_LIMIT:usize=4096;
const DIR_LIMIT:usize=512;
const BUDGET:Duration=Duration::from_secs(15);
fn sha(bytes:&[u8])->String{digest(&SHA256,bytes).as_ref().iter().map(|b|format!("{b:02x}")).collect()}
fn hash(v:&str)->bool{v.len()==64&&v.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn segment(v:&str)->bool{
    !v.is_empty()&&v.len()<=255&&v!="."&&v!=".."&&!v.eq_ignore_ascii_case(".git")&&
        !v.chars().any(|c|c.is_control()||matches!(c,'/'|'\\'|':'|'%'|'?'|'#'))
}
fn valid_relative(v:&str,empty:bool)->bool{
    (v.is_empty()&&empty)||(!v.is_empty()&&v.len()<=2048&&v.split('/').count()<=128&&v.split('/').all(segment))
}
fn path_under(root:&Path,path:&Path)->bool{
    #[cfg(windows)]{let root=dunce::simplified(root).to_string_lossy().to_uppercase();let path=dunce::simplified(path).to_string_lossy().to_uppercase();
        path==root||path.strip_prefix(&root).is_some_and(|s|s.starts_with('\\')||s.starts_with('/'))}
    #[cfg(not(windows))]{path.starts_with(root)}
}
fn relative(root:&Path,path:&Path)->Result<String>{
    #[cfg(windows)] let (root,path)=(dunce::simplified(root),dunce::simplified(path));
    let rel=path.strip_prefix(root).map_err(|_|"artifact path outside checked root")?;
    let text=rel.to_str().ok_or("invalid artifact path")?.replace('\\',"/");
    if !valid_relative(&text,true){return Err("invalid artifact path");}Ok(text)
}
fn parent(v:&str)->&str{v.rsplit_once('/').map_or("",|(p,_)|p)}
fn join(p:&str,v:&str)->String{if p.is_empty(){v.into()}else{format!("{p}/{v}")}}
fn ancestors(mut p:&str)->Vec<&str>{let mut list=vec![p];while !p.is_empty(){p=parent(p);list.push(p);}list}
fn name(v:&str)->bool{
    if v.len()>214{return false;}
    let parts:Vec<_>=v.split('/').collect();
    let valid=|p:&str|!p.is_empty()&&p.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()||matches!(b,b'_'|b'.'|b'-'))&&p!="."&&p!="..";
    match parts.as_slice(){[n]=>valid(n),[s,n]=>s.strip_prefix('@').is_some_and(valid)&&valid(n),_=>false}
}
fn version(v:&str)->bool{
    if v.len()>128{return false;}
    let base=v.split(['-','+']).next().unwrap_or("");
    base.split('.').count()==3&&base.split('.').all(|p|!p.is_empty()&&p.bytes().all(|b|b.is_ascii_digit()))&&
        v.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'+'|b'-'))
}
fn source_file(path:&str)->bool{
    if !valid_relative(path,false)||path.split('/').any(|p|p.eq_ignore_ascii_case("node_modules")||p.starts_with('.')){return false;}
    path.rsplit('/').next()==Some("package.json")||[".ts",".tsx",".mts",".cts",".js",".jsx",".mjs",".cjs",".map"].iter().any(|suffix|path.ends_with(suffix))
}
fn check(deadline:Instant,live:&mut impl FnMut()->bool)->Result<()>{
    if !live()||Instant::now()>=deadline{Err("artifact verification expired or cancelled")}else{Ok(())}
}
/// Strict duplicate-rejecting value parser for untrusted metadata. Bounded
/// JSON input, serde recursion limit and per-container count.
struct Unique(Value);
impl<'de> Deserialize<'de> for Unique{
    fn deserialize<D:Deserializer<'de>>(d:D)->std::result::Result<Self,D::Error>{
        struct V;
        impl<'de> Visitor<'de> for V{
            type Value=Unique;
            fn expecting(&self,f:&mut fmt::Formatter<'_>)->fmt::Result{f.write_str("bounded unique metadata")}
            fn visit_bool<E:de::Error>(self,v:bool)->std::result::Result<Unique,E>{Ok(Unique(Value::Bool(v)))}
            fn visit_i64<E:de::Error>(self,v:i64)->std::result::Result<Unique,E>{Ok(Unique(Value::Number(v.into())))}
            fn visit_u64<E:de::Error>(self,v:u64)->std::result::Result<Unique,E>{Ok(Unique(Value::Number(v.into())))}
            fn visit_f64<E:de::Error>(self,v:f64)->std::result::Result<Unique,E>{Number::from_f64(v).map(|n|Unique(Value::Number(n))).ok_or_else(||E::custom("number"))}
            fn visit_str<E:de::Error>(self,v:&str)->std::result::Result<Unique,E>{Ok(Unique(Value::String(v.into())))}
            fn visit_string<E:de::Error>(self,v:String)->std::result::Result<Unique,E>{Ok(Unique(Value::String(v)))}
            fn visit_unit<E:de::Error>(self)->std::result::Result<Unique,E>{Ok(Unique(Value::Null))}
            fn visit_none<E:de::Error>(self)->std::result::Result<Unique,E>{Ok(Unique(Value::Null))}
            fn visit_seq<A:SeqAccess<'de>>(self,mut a:A)->std::result::Result<Unique,A::Error>{
                let mut out=Vec::new();while let Some(Unique(v))=a.next_element::<Unique>()?{
                    if out.len()>=100_000{return Err(de::Error::custom("array budget"));}out.push(v);
                }Ok(Unique(Value::Array(out)))
            }
            fn visit_map<A:MapAccess<'de>>(self,mut a:A)->std::result::Result<Unique,A::Error>{
                let mut out=Map::new();while let Some((k,Unique(v)))=a.next_entry::<String,Unique>()?{
                    if out.len()>=100_000||k=="<<"||out.contains_key(&k){return Err(de::Error::custom("duplicate or merge key"));}
                    out.insert(k,v);
                }Ok(Unique(Value::Object(out)))
            }
        }d.deserialize_any(V)
    }
}
fn json(bytes:&[u8])->Result<Value>{
    let Unique(value)=serde_json::from_slice::<Unique>(bytes).map_err(|_|"invalid JSON artifact metadata")?;
    if !value.is_object(){return Err("invalid JSON artifact object");}Ok(value)
}
fn yaml(bytes:&[u8])->Result<Value>{
    use serde_saphyr::{DuplicateKeyPolicy,MergeKeyPolicy};
    let text=std::str::from_utf8(bytes).map_err(|_|"invalid lock encoding")?;
    let options=serde_saphyr::options!{
        budget:serde_saphyr::budget!{max_depth:32,max_nodes:150_000,max_events:400_000,max_aliases:0,max_documents:1,max_total_scalar_bytes:LOCK_MAX},
        alias_limits:serde_saphyr::alias_limits!{max_total_replayed_events:0,max_replay_stack_depth:0},
        strict_booleans:true,merge_keys:MergeKeyPolicy::AsOrdinary,duplicate_keys:DuplicateKeyPolicy::Error,
    };
    let Unique(value)=serde_saphyr::from_str_with_options::<Unique>(text,options).map_err(|_|"unsupported pnpm lock metadata")?;
    if !value.is_object(){return Err("invalid pnpm lock object");}Ok(value)
}

#[derive(Clone,Debug,PartialEq,Eq)]
struct FileStamp{digest:String,stamp:collector::Stamp}
fn read_leaf(dir:&ExactDirectory,leaf:&str,max:usize,deadline:Instant,live:&mut impl FnMut()->bool)->Result<(Vec<u8>,FileStamp)>{
    read_leaf_policy(dir,leaf,max,false,deadline,live)
}
fn read_leaf_policy(dir:&ExactDirectory,leaf:&str,max:usize,approved_pnpm:bool,deadline:Instant,live:&mut impl FnMut()->bool)->Result<(Vec<u8>,FileStamp)>{
    let stamp_file=|file:&std::fs::File|if approved_pnpm{collector::stamp_approved_pnpm_file(file)}else{collector::stamp(file,true)};
    check(deadline,live)?;
    if !segment(leaf){return Err("invalid artifact file");}
    dir.verify().map_err(|_|"artifact directory changed")?;
    let mut file=collector::open_regular(dir,leaf).map_err(|_|"artifact file unavailable")?;
    let before=stamp_file(&file).map_err(|_|"artifact nonregular, linked or invalid file")?;
    if before.length>max as u64{return Err("artifact file exceeds limit");}
    let mut output=Vec::with_capacity((before.length as usize).min(64*1024));let mut buf=[0u8;8192];
    loop{
        check(deadline,live)?;let n=file.read(&mut buf).map_err(|_|"artifact file unavailable")?;
        if n==0{break;}if output.len()+n>max{return Err("artifact file exceeds limit");}
        output.extend_from_slice(&buf[..n]);
    }
    let current=collector::open_regular(dir,leaf).map_err(|_|"artifact file changed")?;
    if output.len() as u64!=before.length||stamp_file(&file).map_err(|_|"artifact file changed")?!=before||
        stamp_file(&current).map_err(|_|"artifact file changed")?!=before{
        return Err("artifact file changed");
    }
    dir.verify().map_err(|_|"artifact directory changed")?;
    let digest=sha(&output);Ok((output,FileStamp{digest,stamp:before}))
}
fn read_relative(root:&ExactDirectory,path:&str,max:usize,deadline:Instant,live:&mut impl FnMut()->bool)->Result<(Vec<u8>,FileStamp)>{
    read_relative_policy(root,path,max,false,deadline,live)
}
fn read_relative_policy(root:&ExactDirectory,path:&str,max:usize,approved_pnpm:bool,deadline:Instant,live:&mut impl FnMut()->bool)->Result<(Vec<u8>,FileStamp)>{
    if !valid_relative(path,false){return Err("invalid artifact path");}
    let dir=ExactDirectory::capture(&root.path().join(parent(path))).map_err(|_|"artifact parent unavailable or redirected")?;
    if !path_under(root.path(),dir.path())||collector::stamp(dir.held_file(),false).map_err(|_|"artifact parent unavailable")?.identity.0!=
        collector::stamp(root.held_file(),false).map_err(|_|"artifact root unavailable")?.identity.0{return Err("artifact parent outside checked root");}
    let result=read_leaf_policy(&dir,path.rsplit('/').next().unwrap_or(""),max,approved_pnpm,deadline,live)?;
    if result.1.stamp.identity.0!=collector::stamp(root.held_file(),false).map_err(|_|"artifact root unavailable")?.identity.0{return Err("artifact file crosses volume");}
    root.verify().map_err(|_|"artifact root changed")?;Ok(result)
}
fn exists(root:&ExactDirectory,path:&str)->Result<bool>{
    if !valid_relative(path,false){return Err("invalid metadata path");}
    root.verify().map_err(|_|"artifact root changed")?;
    let dir=ExactDirectory::capture(&root.path().join(parent(path))).map_err(|_|"metadata parent redirected or unavailable")?;
    if !path_under(root.path(),dir.path()){return Err("metadata parent outside checkout");}
    let leaf=path.rsplit('/').next().ok_or("metadata file unavailable")?;
    let result=match std::fs::symlink_metadata(dir.path().join(leaf)){
        Ok(_)=>Ok(true),Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(false),_=>Err("artifact metadata unavailable"),
    };dir.verify().map_err(|_|"metadata parent changed")?;result
}

#[derive(Clone,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct ArtifactRequest{
    pub(super) revision:String,
    issuer_path:String,issuer_digest:String,manifest_path:String,manifest_digest:String,
    lock_path:String,lock_digest:String,package_name:String,locator:String,version:String,
}
impl ArtifactRequest{
    fn valid(&self)->bool{
        source_file(&self.issuer_path)&&self.issuer_path!="package.json"&&!self.issuer_path.ends_with(".map")&&
        valid_relative(&self.manifest_path,false)&&self.manifest_path.rsplit('/').next()==Some("package.json")&&
        valid_relative(&self.lock_path,false)&&[&self.issuer_digest,&self.manifest_digest,&self.lock_digest].iter().all(|v|hash(v))&&
        name(&self.package_name)&&version(&self.version)&&!self.locator.is_empty()&&self.locator.len()<=4096&&!self.locator.chars().any(char::is_control)
    }
}
#[derive(Clone,Debug,PartialEq,Eq)]
enum Kind{Directory{path:PathBuf,link:Option<(String,PathBuf)>},Archive{path:PathBuf,prefix:String}}
#[derive(Clone,Debug,PartialEq,Eq)]
struct Evidence{
    request:ArtifactRequestKey,kind:Kind,provider:&'static str,locator:String,name:String,version:String,
    source:FileStamp,manifest:FileStamp,lock:FileStamp,extra_lock:Option<FileStamp>,pnpm_installed:Option<PnpmInstalledProof>,
}
#[derive(Clone,Debug,PartialEq,Eq)]
struct ArtifactRequestKey{issuer:String,manifest:String,lock:String,revision:String}
fn declared(manifest:&Value,package:&str)->Result<String>{
    let mut values=BTreeSet::new();
    for field in ["dependencies","devDependencies","optionalDependencies","peerDependencies"]{
        if let Some(value)=manifest.get(field).and_then(|v|v.get(package)){
            values.insert(value.as_str().filter(|s|!s.is_empty()&&s.len()<=4096).ok_or("invalid dependency descriptor")?.to_owned());
        }
    }
    if values.len()!=1{return Err("dependency not uniquely declared by the importer");}
    Ok(values.into_iter().next().unwrap())
}
fn lexical(base:&Path,raw:&Path)->Result<PathBuf>{
    let mut out=if raw.is_absolute(){PathBuf::new()}else{base.to_owned()};
    for component in raw.components(){match component{
        Component::Prefix(p)=>{if !out.as_os_str().is_empty(){return Err("invalid external artifact prefix");}out.push(p.as_os_str());}
        Component::RootDir=>out.push(component.as_os_str()),
        Component::CurDir=>(),
        Component::ParentDir=>{if !out.pop(){return Err("invalid artifact traversal");}},
        Component::Normal(v)=>{if !segment(v.to_str().ok_or("invalid artifact location")?){return Err("invalid artifact location");}out.push(v);}
    }}
    if !out.is_absolute(){return Err("invalid artifact location");}Ok(out)
}
fn nearest(root:&ExactDirectory,issuer:&str)->Result<(String,&'static str)>{
    for dir in ancestors(parent(issuer)){
        let mut present=Vec::new();
        for (name,family) in [("npm-shrinkwrap.json","npm"),("package-lock.json","npm"),("pnpm-lock.yaml","pnpm"),
            (".pnp.data.json","yarn-pnp"),(".pnp.cjs","yarn-pnp"),(".pnp.js","yarn-pnp"),("yarn.lock","yarn-pnp")]{
            let p=join(dir,name);if exists(root,&p)?{present.push((p,name,family));}
        }
        if present.is_empty(){continue;}
        if present.iter().map(|p|p.2).collect::<BTreeSet<_>>().len()!=1{return Err("ambiguous package manager locks");}
        let family=present[0].2;
        let selected=match family{
            "npm"=>present.iter().find(|p|p.1=="npm-shrinkwrap.json").or_else(||present.iter().find(|p|p.1=="package-lock.json")),
            "pnpm"=>present.iter().find(|p|p.1=="pnpm-lock.yaml"),
            _=>present.iter().find(|p|p.1==".pnp.data.json"),
        }.ok_or("Yarn PnP executable-only or unsupported Yarn lock; native data-only locator required")?;
        return Ok((selected.0.clone(),family));
    }
    Err("package lock metadata unavailable")
}
fn npm(root:&ExactDirectory,request:&ArtifactRequest,lock:&Value,lock_dir:&str,manifest:&Value)->Result<Kind>{
    if !matches!(lock.get("lockfileVersion").and_then(Value::as_u64),Some(2|3)){return Err("unsupported npm lock version");}
    let rows=lock.get("packages").and_then(Value::as_object).ok_or("npm lock packages unavailable")?;
    let importer=parent(&request.manifest_path);
    let importer=if lock_dir.is_empty(){importer}else{importer.strip_prefix(lock_dir).and_then(|v|v.strip_prefix('/').or_else(||if v.is_empty(){Some("")}else{None})).ok_or("npm importer outside lock")?};
    let importer_row=rows.get(importer).ok_or("npm importer absent from lock")?;
    if declared(importer_row,&request.package_name)?!=declared(manifest,&request.package_name)?{return Err("npm importer descriptor changed");}
    let issuer_dir=parent(&request.issuer_path);
    let issuer_dir=if lock_dir.is_empty(){issuer_dir}else{issuer_dir.strip_prefix(lock_dir).and_then(|v|v.strip_prefix('/').or_else(||if v.is_empty(){Some("")}else{None})).ok_or("npm issuer outside lock")?};
    for dir in ancestors(issuer_dir){
        if dir.rsplit('/').next()==Some("node_modules"){continue;}
        let loc=join(dir,&format!("node_modules/{}",request.package_name));
        if let Some(row)=rows.get(&loc){
            if row.get("link").and_then(Value::as_bool)==Some(true)||row.get("name").and_then(Value::as_str).is_some_and(|v|v!=request.package_name)||
                row.get("version").and_then(Value::as_str)!=Some(request.version.as_str())||loc!=request.locator{
                return Err("npm package locator/version mismatch or unsupported link");
            }
            let path=root.path().join(join(lock_dir,&loc));
            return Ok(Kind::Directory{path,link:None});
        }
    }
    Err("npm exact package unavailable")
}
#[derive(Clone,Debug,PartialEq,Eq)]
struct PnpmInstalledProof{modules:FileStamp,installed_lock:FileStamp,store:PathBuf,expected:PathBuf}
fn pnpm_edge(lock:&Value,key:&str,dependency:&str,range:&str)->Result<String>{
    let lock_ver=lock.get("lockfileVersion").ok_or("pnpm version unavailable")?;
    if lock_ver.as_str()!=Some("9.0")&&lock_ver.as_str()!=Some("9")&&lock_ver.as_f64()!=Some(9.0){return Err("unsupported pnpm lock version");}
    let row=lock.get("importers").and_then(|v|v.get(if key.is_empty(){"."}else{key})).ok_or("pnpm importer unavailable")?;
    let mut refs=BTreeSet::new();
    for group in ["dependencies","devDependencies","optionalDependencies"]{
        if let Some(edge)=row.get(group).and_then(|v|v.get(dependency)){
            if edge.get("specifier").and_then(Value::as_str)!=Some(range){return Err("pnpm importer specifier changed");}
            refs.insert(edge.get("version").and_then(Value::as_str).ok_or("invalid pnpm reference")?);
        }
    }
    if refs.len()!=1{return Err("pnpm exact importer edge unavailable");}
    Ok(refs.into_iter().next().ok_or("pnpm dependency unavailable")?.to_owned())
}
fn pnpm_snapshot(lock:&Value,loc:&str,base:&str)->Result<()>{
    if !lock.get("snapshots").and_then(|v|v.get(loc)).is_some_and(Value::is_object)||
        !lock.get("packages").and_then(|v|v.get(base)).is_some_and(Value::is_object){
        return Err("pnpm exact package snapshot unavailable");
    }
    Ok(())
}
fn peer_install_proof(root:&ExactDirectory,request:&ArtifactRequest,lock_dir:&str,importer_key:&str,range:&str,reference:&str,base:&str,
    deadline:Instant,live:&mut impl FnMut()->bool)->Result<PnpmInstalledProof>{
    // Read only installed metadata already under the same exact checkout.
    // The native package picker never grants an entire external store.
    let modules_path=join(lock_dir,"node_modules/.modules.yaml");
    let (modules_bytes,modules_stamp)=read_relative(root,&modules_path,LOCK_MAX,deadline,live)?;
    let modules=if modules_bytes.iter().find(|b|!b.is_ascii_whitespace())==Some(&b'{'){json(&modules_bytes)?}else{yaml(&modules_bytes)?};
    if modules.get("layoutVersion").and_then(Value::as_u64)!=Some(5)||
        modules.get("nodeLinker").and_then(Value::as_str)!=Some("isolated"){
        return Err("pnpm peer proof requires isolated layout version 5");
    }
    let format=pnpm_layout::format(modules.get("packageManager").and_then(Value::as_str).ok_or("installed pnpm version unavailable")?)?;
    let max=modules.get("virtualStoreDirMaxLength").and_then(Value::as_u64).and_then(|v|usize::try_from(v).ok()).ok_or("installed pnpm virtual-store length unavailable")?;
    let raw=modules.get("virtualStoreDir").and_then(Value::as_str).filter(|v|!v.is_empty()&&v.len()<=4096).ok_or("installed pnpm virtual-store path unavailable")?;
    let store=lexical(&root.path().join(lock_dir).join("node_modules"),Path::new(raw))?;
    if !path_under(root.path(),&store){return Err("external pnpm peer store lock is outside approved checkout; exact peer proof unavailable");}
    let store_held=ExactDirectory::capture(&store).map_err(|_|"installed pnpm virtual store redirected or unavailable")?;
    if !same_path(store_held.path(),&store){return Err("installed pnpm virtual store changed");}
    let lock_path=relative(root.path(),&store_held.path().join("lock.yaml"))?;
    let (installed_bytes,installed_stamp)=read_relative(root,&lock_path,LOCK_MAX,deadline,live)?;
    let installed=yaml(&installed_bytes)?;
    if pnpm_edge(&installed,importer_key,&request.package_name,range)?!=reference{
        return Err("installed pnpm importer lock selects a different peer variant");
    }
    pnpm_snapshot(&installed,&request.locator,base)?;
    let filename=pnpm_layout::filename(&request.locator,max,format)?;
    let expected=store_held.path().join(filename).join("node_modules").join(&request.package_name);
    store_held.verify().map_err(|_|"installed pnpm virtual store changed")?;
    Ok(PnpmInstalledProof{modules:modules_stamp,installed_lock:installed_stamp,store:store_held.path().to_owned(),expected})
}
fn pnpm(root:&ExactDirectory,request:&ArtifactRequest,lock:&Value,lock_dir:&str,manifest:&Value,
    deadline:Instant,live:&mut impl FnMut()->bool)->Result<(Kind,Option<PnpmInstalledProof>)>{
    let importer=parent(&request.manifest_path);
    let key=if lock_dir.is_empty(){importer}else{importer.strip_prefix(lock_dir).and_then(|v|v.strip_prefix('/').or_else(||if v.is_empty(){Some("")}else{None})).ok_or("pnpm importer outside lock")?};
    let range=declared(manifest,&request.package_name)?;
    let reference=pnpm_edge(lock,key,&request.package_name,&range)?;
    if !pnpm_layout::valid_ref(&reference,&request.version){return Err("pnpm alias/link/patched/nonregistry locator unsupported");}
    let loc=format!("{}@{}",request.package_name,reference);
    let base=format!("{}@{}",request.package_name,request.version);
    if loc!=request.locator{return Err("pnpm exact package locator mismatch");}
    pnpm_snapshot(lock,&loc,&base)?;
    let peer=reference!=request.version;
    let installed=if peer{Some(peer_install_proof(root,request,lock_dir,key,&range,&reference,&base,deadline,live)?)}else{None};
    let logical=join(importer,&format!("node_modules/{}",request.package_name));
    let link_path=root.path().join(&logical);
    let held_parent=ExactDirectory::capture(link_path.parent().ok_or("pnpm package location unavailable")?).map_err(|_|"pnpm importer package parent redirected")?;
    let metadata=std::fs::symlink_metadata(&link_path).map_err(|_|"pnpm installed package link unavailable")?;
    #[cfg(windows)] let linked={use std::os::windows::fs::MetadataExt;metadata.file_type().is_symlink()||metadata.file_attributes()&0x400!=0};
    #[cfg(not(windows))] let linked=metadata.file_type().is_symlink();
    if metadata.is_dir()&&!linked{
        if peer{return Err("exact pnpm peer variant requires the installed isolated-store link");}
        return Ok((Kind::Directory{path:link_path,link:None},None));
    }
    if !linked{return Err("pnpm installed package is not an exact link or directory");}
    let raw=std::fs::read_link(&link_path).map_err(|_|"pnpm installed link unavailable")?;
    let target=lexical(held_parent.path(),&raw)?;
    if let Some(proof)=&installed{
        if !same_path(&target,&proof.expected){return Err("pnpm installed link selects a different peer variant");}
    }else{
        let encoded=request.package_name.replace('/',"+");
        let suffix=format!("node_modules/.pnpm/{encoded}@{}/node_modules/{}",request.version,request.package_name);
        let suffix:PathBuf=suffix.split('/').collect();
        if !target.ends_with(&suffix){return Err("pnpm store target does not prove exact package");}
    }
    held_parent.verify().map_err(|_|"pnpm package link parent changed")?;
    if std::fs::read_link(&link_path).ok().as_ref()!=Some(&raw){return Err("pnpm package link changed");}
    Ok((Kind::Directory{path:target,link:Some((logical,raw))},installed))
}
fn pnp(root:&ExactDirectory,request:&ArtifactRequest,body:&Value,lock_dir:&str,manifest:&Value)->Result<Kind>{
    if body.get("ignorePatternData").is_some_and(|v|!v.is_null()){return Err("PnP ignore pattern unsupported");}
    let mut records=BTreeMap::<(Option<String>,Option<String>),(&Value,String)>::new();
    for group in body.get("packageRegistryData").and_then(Value::as_array).ok_or("PnP registry unavailable")?{
        let pair=group.as_array().filter(|v|v.len()==2).ok_or("invalid PnP registry group")?;
        let package=if pair[0].is_null(){None}else{Some(pair[0].as_str().filter(|s|name(s)).ok_or("invalid PnP package name")?.to_owned())};
        for item in pair[1].as_array().ok_or("invalid PnP entries")?{
            let tuple=item.as_array().filter(|v|v.len()==2).ok_or("invalid PnP locator")?;
            let reference=if tuple[0].is_null(){None}else{Some(tuple[0].as_str().filter(|s|!s.is_empty()&&s.len()<=4096).ok_or("invalid PnP reference")?.to_owned())};
            if package.is_none()!=reference.is_none(){return Err("invalid PnP root locator");}
            let location=tuple[1].get("packageLocation").and_then(Value::as_str).filter(|s|s.len()<=4096).ok_or("invalid PnP location")?;
            if records.len()>=100_000||records.insert((package.clone(),reference),(&tuple[1],location.into())).is_some(){return Err("duplicate or oversized PnP registry");}
        }
    }
    let lock_root=root.path().join(lock_dir);
    let issuer=root.path().join(&request.issuer_path);
    let mut source=None;let mut longest=0usize;let mut tied=false;let mut exact_workspace=None;
    for ((package,reference),(row,location)) in &records{
        if row.get("discardFromLookup").and_then(Value::as_bool)==Some(true){continue;}
        let location=match lexical(&lock_root,Path::new(location)){Ok(v)=>v,Err(_)=>continue};
        if !path_under(root.path(),&location)||!path_under(&location,&issuer){continue;}
        let len=location.components().count();
        let exact=package.as_deref()==manifest.get("name").and_then(Value::as_str)&&
            reference.as_deref().is_some_and(|s|s.starts_with("workspace:"))&&location==root.path().join(parent(&request.manifest_path));
        if source.is_none()||len>longest{source=Some(*row);longest=len;tied=false;exact_workspace=if exact{Some(*row)}else{None};}
        else if len==longest{
            tied=true;
            if exact{if exact_workspace.is_some(){return Err("duplicate exact PnP workspace");}exact_workspace=Some(*row);}
        }
    }
    let source=(if tied{exact_workspace}else{source}).ok_or("ambiguous or unavailable PnP exact issuer")?;
    let mut edges=source.get("packageDependencies").and_then(Value::as_array).ok_or("PnP issuer edges unavailable")?.iter()
        .filter(|v|v.get(0).and_then(Value::as_str)==Some(request.package_name.as_str()));
    let edge=edges.next().and_then(Value::as_array).filter(|v|v.len()==2).ok_or("PnP dependency unavailable")?;
    if edges.next().is_some(){return Err("ambiguous PnP dependency");}
    let reference=edge[1].as_str().ok_or("PnP alias or unmet peer unsupported")?;
    let version_ref=reference.strip_prefix("npm:").or_else(||reference.strip_prefix("virtual:").and_then(|v|v.split_once("#npm:").map(|(_,s)|s))).ok_or("unsupported PnP artifact protocol")?;
    let locator=serde_json::to_string(&[request.package_name.as_str(),reference]).map_err(|_|"invalid PnP locator")?;
    if locator!=request.locator||version_ref!=request.version.as_str(){return Err("PnP locator/version mismatch");}
    let (row,location)=records.get(&(Some(request.package_name.clone()),Some(reference.into()))).ok_or("PnP target unavailable")?;
    if row.get("linkType").and_then(Value::as_str)!=Some("HARD"){return Err("PnP workspace or soft link unsupported");}
    // Normalize only the data-only virtual prefix/depth, then split exact ZIP
    // and node_modules package member prefix. No loader or guessed cache name.
    let mut parts:Vec<_>=location.split('/').filter(|s|!s.is_empty()&&*s!=".").collect();
    if let Some(at)=parts.iter().position(|p|*p=="__virtual__"){
        if parts.len()<at+4||parts[at+3..].iter().any(|p|*p=="__virtual__"){return Err("unsupported PnP virtual location");}
        let depth:usize=parts[at+2].parse().map_err(|_|"invalid PnP virtual depth")?;
        if depth>at{return Err("invalid PnP virtual depth");}
        let mut physical=parts[..at-depth].to_vec();physical.extend_from_slice(&parts[at+3..]);parts=physical;
    }
    if location.starts_with('/')||location.contains('\\'){return Err("absolute PnP cache location needs separate portable path proof");}
    let at=parts.iter().position(|p|p.ends_with(".zip")).ok_or("PnP ZIP package unavailable")?;
    let prefix=parts[at+1..].join("/");
    if prefix!=format!("node_modules/{}",request.package_name){return Err("PnP ZIP member prefix mismatch");}
    let path=lexical(&lock_root,Path::new(&parts[..=at].join("/")))?;
    Ok(Kind::Archive{path,prefix})
}
fn evidence(root:&ExactDirectory,request:&ArtifactRequest,deadline:Instant,live:&mut impl FnMut()->bool)->Result<Evidence>{
    if !request.valid(){return Err("invalid artifact selection");}
    let (lock_path,provider)=nearest(root,&request.issuer_path)?;
    if lock_path!=request.lock_path{return Err("nearest package lock changed");}
    let lock_dir=parent(&lock_path);
    let mut nearest_manifest=None;
    for dir in ancestors(parent(&request.issuer_path)){let p=join(dir,"package.json");if exists(root,&p)?{nearest_manifest=Some(p);break;}}
    let manifest_path=nearest_manifest.ok_or("artifact importer unavailable")?;
    if manifest_path!=request.manifest_path{return Err("nearest importer changed");}
    let (_,source)=read_relative(root,&request.issuer_path,SOURCE_MAX,deadline,live)?;
    let (manifest_bytes,manifest)=read_relative(root,&manifest_path,MANIFEST_MAX,deadline,live)?;
    let (lock_bytes,lock)=read_relative(root,&lock_path,LOCK_MAX,deadline,live)?;
    if source.digest!=request.issuer_digest||manifest.digest!=request.manifest_digest||lock.digest!=request.lock_digest{return Err("visible issuer/importer/lock source changed");}
    let manifest_body=json(&manifest_bytes)?;
    declared(&manifest_body,&request.package_name)?;
    let (kind,extra_lock,pnpm_installed)=match provider{
        "npm"=>(npm(root,request,&json(&lock_bytes)?,lock_dir,&manifest_body)?,None,None),
        "pnpm"=>{let (kind,installed)=pnpm(root,request,&yaml(&lock_bytes)?,lock_dir,&manifest_body,deadline,live)?;(kind,None,installed)},
        "yarn-pnp"=>{
            let (_,yarn_lock)=read_relative(root,&join(lock_dir,"yarn.lock"),LOCK_MAX,deadline,live)?;
            (pnp(root,request,&json(&lock_bytes)?,lock_dir,&manifest_body)?,Some(yarn_lock),None)
        }
        _=>return Err("unsupported installed source provider"),
    };
    check(deadline,live)?;
    Ok(Evidence{request:ArtifactRequestKey{issuer:request.issuer_path.clone(),manifest:manifest_path,lock:lock_path,revision:request.revision.clone()},
        kind,provider,locator:request.locator.clone(),name:request.package_name.clone(),version:request.version.clone(),source,manifest,lock,extra_lock,pnpm_installed})
}

fn same_path(a:&Path,b:&Path)->bool{
    #[cfg(windows)]{dunce::simplified(a).to_string_lossy().eq_ignore_ascii_case(&dunce::simplified(b).to_string_lossy())}
    #[cfg(not(windows))]{a==b}
}
fn target_path(kind:&Kind)->&Path{match kind{Kind::Directory{path,..}|Kind::Archive{path,..}=>path}}
fn package_manifest(bytes:&[u8],evidence:&Evidence)->Result<()>{
    let value=json(bytes)?;
    if value.get("name").and_then(Value::as_str)!=Some(evidence.name.as_str())||
        value.get("version").and_then(Value::as_str)!=Some(evidence.version.as_str()){
        return Err("installed package manifest name/version differs from lock");
    }Ok(())
}
#[derive(Debug)]
struct DirectorySnapshot{
    files:BTreeMap<String,FileStamp>,dirs:usize,bytes:usize,
}
impl DirectorySnapshot{
    fn capture(root:&ExactDirectory,approved_pnpm:bool,deadline:Instant,live:&mut impl FnMut()->bool)->Result<Self>{
        let mut out=Self{files:BTreeMap::new(),dirs:0,bytes:0};
        Self::walk(root,root,"",0,approved_pnpm,deadline,&mut out,live)?;
        root.verify().map_err(|_|"package root changed")?;Ok(out)
    }
    fn walk(root:&ExactDirectory,dir:&ExactDirectory,rel:&str,depth:usize,approved_pnpm:bool,deadline:Instant,out:&mut Self,live:&mut impl FnMut()->bool)->Result<()>{
        check(deadline,live)?;
        out.dirs+=1;if out.dirs>DIR_LIMIT||depth>32{return Err("package source directory limit exceeded");}
        let before=collector::stamp(dir.held_file(),false).map_err(|_|"package source directory changed")?;
        let root_stamp=collector::stamp(root.held_file(),false).map_err(|_|"package root unavailable")?;
        if before.identity.0!=root_stamp.identity.0{return Err("package source crosses volume");}
        let (names,complete)=collector::names(dir,FILE_LIMIT+DIR_LIMIT,&mut ||if live()&&Instant::now()<deadline{Ok(())}else{Err(collector::CollectError::Cancelled)})
            .map_err(|_|"package source inventory unavailable")?;
        if !complete{return Err("package source inventory incomplete");}
        for name in names{
            check(deadline,live)?;
            if !segment(&name)||name.starts_with('.')||name.eq_ignore_ascii_case("node_modules"){continue;}
            let path=dir.path().join(&name);let child=join(rel,&name);
            let metadata=std::fs::symlink_metadata(&path).map_err(|_|"package source changed")?;
            #[cfg(windows)] let linked={use std::os::windows::fs::MetadataExt;metadata.file_type().is_symlink()||metadata.file_attributes()&0x400!=0};
            #[cfg(not(windows))] let linked=metadata.file_type().is_symlink();
            if linked{if source_file(&child){return Err("package source link unsupported");}continue;}
            if metadata.is_dir(){
                let sub=ExactDirectory::capture(&path).map_err(|_|"package subdirectory unavailable")?;
                if !same_path(sub.path(),&path)||!path_under(root.path(),sub.path()){return Err("package directory escaped root");}
                Self::walk(root,&sub,&child,depth+1,approved_pnpm,deadline,out,live)?;
            }else if source_file(&child){
                if !metadata.is_file()||out.files.len()>=FILE_LIMIT{return Err("package source file inventory exceeded");}
                let max=if child=="package.json"{MANIFEST_MAX}else{SOURCE_MAX};
                let (bytes,stamp)=read_leaf_policy(dir,&name,max,approved_pnpm,deadline,live)?;
                out.bytes=out.bytes.checked_add(bytes.len()).filter(|v|*v<=TREE_MAX).ok_or("package source total exceeds limit")?;
                if stamp.stamp.identity.0!=root_stamp.identity.0{return Err("package source crosses volume");}
                out.files.insert(child,stamp);
            }
        }
        if collector::stamp(dir.held_file(),false).map_err(|_|"package source directory changed")?!=before{return Err("package source directory changed");}
        dir.verify().map_err(|_|"package source directory changed")?;
        Ok(())
    }
}
enum ArtifactData{
    Directory{root:ExactDirectory,tree:DirectorySnapshot,approved_pnpm:bool},
    Archive{parent:ExactDirectory,name:String,stamp:FileStamp,prefix:String},
}
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct ArtifactIdentity{
    checkout_id:String,worktree_id:String,generation:String,revision:String,locator:String,artifact_digest:String,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ArtifactOpened{
    grant_id:String,identity:ArtifactIdentity,manager:String,name:String,version:String,files:Vec<String>,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ArtifactText{
    identity:ArtifactIdentity,path:String,digest:String,text:String,
}
pub(super) struct Candidate{request:ArtifactRequest,evidence:Evidence}
pub(super) struct ArtifactGrant{
    pub(super) id:Uuid,pub(super) revision:String,
    request:ArtifactRequest,evidence:Evidence,identity:ArtifactIdentity,files:Vec<String>,data:ArtifactData,
}
impl Candidate{
    pub(super) fn prepare(root:&ExactDirectory,request:ArtifactRequest,live:&mut impl FnMut()->bool)->Result<Self>{
        let evidence=evidence(root,&request,Instant::now()+BUDGET,live)?;
        Ok(Self{request,evidence})
    }
    pub(super) fn external(&self,root:&ExactDirectory)->bool{!path_under(root.path(),target_path(&self.evidence.kind))}
    /// Any actual pnpm package folder must be explicitly selected once for
    /// this grant because regular files may be hardlinked to shared storage.
    pub(super) fn requires_consent(&self,root:&ExactDirectory)->bool{
        self.external(root)||self.evidence.provider=="pnpm"
    }
    pub(super) fn archive(&self)->bool{matches!(&self.evidence.kind,Kind::Archive{..})}
    pub(super) fn path(&self)->&Path{target_path(&self.evidence.kind)}
    pub(super) fn summary(&self)->String{
        format!("Read only the installed package {} {} from this explicitly selected artifact?\n\n{}\n\nFor pnpm, regular source files may be hardlinked to shared local package storage. Approval is only for this exact package folder, not its store, other packages, external links or arbitrary paths. No code execution, extraction, download or installation. Permission lasts only for this current checkout selection.",
            self.evidence.name,self.evidence.version,self.path().display())
    }
    pub(super) fn matches_path(&self,path:&Path)->bool{same_path(self.path(),path)}
    pub(super) fn grant(self,root:&ExactDirectory,checkout_id:Uuid,worktree_id:Uuid,generation:Uuid,external:Option<PathBuf>,live:&mut impl FnMut()->bool)->Result<ArtifactGrant>{
        let deadline=Instant::now()+BUDGET;
        if evidence(root,&self.request,deadline,live)?!=self.evidence{return Err("artifact binding changed");}
        let outside=self.external(root);
        let requires_consent=self.requires_consent(root);
        if requires_consent&&!external.as_ref().is_some_and(|p|self.matches_path(p)){return Err("artifact requires exact native selection");}
        if !requires_consent&&external.is_some(){return Err("unexpected artifact selection");}
        // Only exact pnpm folder approval authorizes regular hardlinked file
        // identities: no global store consent and no other provider bypass.
        let approved_pnpm=self.evidence.provider=="pnpm"&&external.as_ref().is_some_and(|p|self.matches_path(p));
        let path=self.path();
        let (data,files,artifact_digest)=match &self.evidence.kind{
            Kind::Directory{..}=>{
                let package=ExactDirectory::capture(path).map_err(|_|"installed package directory unavailable or redirected")?;
                if !same_path(package.path(),path){return Err("installed package directory changed");}
                if !outside&&!path_under(root.path(),package.path()){return Err("installed package directory escaped");}
                let tree=DirectorySnapshot::capture(&package,approved_pnpm,deadline,live)?;
                let (manifest,stamp)=read_relative_policy(&package,"package.json",MANIFEST_MAX,approved_pnpm,deadline,live)?;
                if tree.files.get("package.json")!=Some(&stamp){return Err("package manifest changed");}
                package_manifest(&manifest,&self.evidence)?;
                let mut bytes=Vec::new();let root_identity=collector::stamp(package.held_file(),false).map_err(|_|"package root unavailable")?.identity;
                bytes.extend_from_slice(&root_identity.0.to_le_bytes());bytes.extend_from_slice(&root_identity.1.to_le_bytes());
                for (path,stamp) in &tree.files{bytes.extend(path.as_bytes());bytes.push(0);bytes.extend(stamp.digest.as_bytes());bytes.push(0);}
                let artifact_digest=sha(&bytes);let files=tree.files.keys().cloned().collect();
                (ArtifactData::Directory{root:package,tree,approved_pnpm},files,artifact_digest)
            },
            Kind::Archive{prefix,..}=>{
                let parent=ExactDirectory::capture(path.parent().ok_or("ZIP parent unavailable")?).map_err(|_|"ZIP parent redirected")?;
                let name=path.file_name().and_then(|v|v.to_str()).filter(|s|segment(s)&&s.ends_with(".zip")).ok_or("invalid ZIP filename")?.to_owned();
                if !same_path(&parent.path().join(&name),path){return Err("ZIP path changed");}
                let (bytes,stamp)=read_leaf(&parent,&name,ZIP_MAX,deadline,live)?;
                let manifest=zip::read(&bytes,&format!("{prefix}/package.json"),&mut ||live()&&Instant::now()<deadline)?;
                if manifest.len()>MANIFEST_MAX{return Err("ZIP package manifest exceeds limit");}
                package_manifest(&manifest,&self.evidence)?;
                let files=zip::list(&bytes,prefix,&mut ||live()&&Instant::now()<deadline)?;
                let artifact_digest=stamp.digest.clone();
                (ArtifactData::Archive{parent,name,stamp,prefix:prefix.clone()},files,artifact_digest)
            },
        };
        // Source/lock/actual importer and selected link must still be current,
        // even after potentially expensive local source/ZIP verification.
        if evidence(root,&self.request,deadline,live)?!=self.evidence{return Err("artifact binding changed during inspection");}
        let identity=ArtifactIdentity{checkout_id:checkout_id.to_string(),worktree_id:worktree_id.to_string(),generation:generation.to_string(),
            revision:self.request.revision.clone(),locator:self.evidence.locator.clone(),artifact_digest};
        Ok(ArtifactGrant{id:Uuid::new_v4(),revision:self.request.revision.clone(),request:self.request,evidence:self.evidence,identity,files,data})
    }
}
impl ArtifactGrant{
    pub(super) fn opened(&self)->ArtifactOpened{
        ArtifactOpened{grant_id:self.id.to_string(),identity:self.identity.clone(),manager:self.evidence.provider.into(),name:self.evidence.name.clone(),version:self.evidence.version.clone(),files:self.files.clone()}
    }
    pub(super) fn read(&self,root:&ExactDirectory,path:&str,live:&mut impl FnMut()->bool)->Result<ArtifactText>{
        let deadline=Instant::now()+BUDGET;
        if !source_file(path)||!self.files.iter().any(|v|v==path){return Err("artifact member not granted");}
        if evidence(root,&self.request,deadline,live)?!=self.evidence{return Err("artifact source binding changed");}
        let bytes=match &self.data{
            ArtifactData::Directory{root:package,tree,approved_pnpm}=>{
                package.verify().map_err(|_|"installed package root changed")?;
                let (manifest,stamp)=read_relative_policy(package,"package.json",MANIFEST_MAX,*approved_pnpm,deadline,live)?;
                if tree.files.get("package.json")!=Some(&stamp){return Err("installed package manifest changed");}
                package_manifest(&manifest,&self.evidence)?;
                let (bytes,stamp)=read_relative_policy(package,path,SOURCE_MAX,*approved_pnpm,deadline,live)?;
                if tree.files.get(path)!=Some(&stamp){return Err("installed package source file changed");}
                bytes
            },
            ArtifactData::Archive{parent,name,stamp,prefix}=>{
                let (archive,current)=read_leaf(parent,name,ZIP_MAX,deadline,live)?;
                if *stamp!=current{return Err("installed ZIP artifact changed");}
                zip::read(&archive,&format!("{prefix}/{path}"),&mut ||live()&&Instant::now()<deadline)?
            }
        };
        if evidence(root,&self.request,deadline,live)?!=self.evidence{return Err("artifact binding changed during read");}
        let digest=sha(&bytes);
        let text=String::from_utf8(bytes).map_err(|_|"package source member is not UTF-8 text")?;
        if text.contains('\0'){return Err("package source contains NUL");}
        Ok(ArtifactText{identity:self.identity.clone(),path:path.into(),digest,text})
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    const MANIFEST:&[u8]=br#"{"name":"fixture","version":"1.0.0","dependencies":{"demo":"^1.0.0"}}"#;
    const PACKAGE:&[u8]=br#"{"name":"demo","version":"1.0.0","main":"index.js"}"#;
    const SOURCE:&[u8]=b"import { demo } from 'demo';";
    const BODY:&[u8]=b"export const demo = 1;";
    fn fixture(lock:&str,bytes:&[u8],locator:&str)->(tempfile::TempDir,ExactDirectory,ArtifactRequest){
        let dir=tempfile::tempdir().unwrap();let path=std::fs::canonicalize(dir.path()).unwrap();
        std::fs::create_dir(path.join("src")).unwrap();
        std::fs::write(path.join("src/main.ts"),SOURCE).unwrap();
        std::fs::write(path.join("package.json"),MANIFEST).unwrap();
        std::fs::write(path.join(lock),bytes).unwrap();
        let root=ExactDirectory::capture(&path).unwrap();
        let request=ArtifactRequest{revision:Uuid::new_v4().to_string(),issuer_path:"src/main.ts".into(),issuer_digest:sha(SOURCE),
            manifest_path:"package.json".into(),manifest_digest:sha(MANIFEST),lock_path:lock.into(),lock_digest:sha(bytes),
            package_name:"demo".into(),locator:locator.into(),version:"1.0.0".into()};
        (dir,root,request)
    }
    fn install(root:&ExactDirectory,path:&str){
        let path=root.path().join(path);std::fs::create_dir_all(&path).unwrap();
        std::fs::write(path.join("package.json"),PACKAGE).unwrap();std::fs::write(path.join("index.js"),BODY).unwrap();
    }
    const NPM:&[u8]=br#"{"lockfileVersion":3,"packages":{"":{"name":"fixture","dependencies":{"demo":"^1.0.0"}},"node_modules/demo":{"version":"1.0.0"}}}"#;
    #[test]
    fn exact_npm_package_read_and_stale_file_denied(){
        let (_dir,root,r)=fixture("package-lock.json",NPM,"node_modules/demo");
        install(&root,"node_modules/demo");
        let candidate=Candidate::prepare(&root,r,&mut ||true).unwrap();
        assert!(!candidate.external(&root));
        let grant=candidate.grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),None,&mut ||true).unwrap();
        assert_eq!(grant.read(&root,"index.js",&mut ||true).unwrap().text,std::str::from_utf8(BODY).unwrap());
        assert!(grant.read(&root,"../package.json",&mut ||true).is_err());
        std::fs::write(root.path().join("node_modules/demo/index.js"),b"changed").unwrap();
        assert!(grant.read(&root,"index.js",&mut ||true).is_err());
    }
    #[test]
    fn stale_or_wrong_importer_manifest_or_lock_denied(){
        let (_dir,root,mut r)=fixture("package-lock.json",NPM,"node_modules/demo");
        r.version="2.0.0".into();
        assert!(Candidate::prepare(&root,r,&mut ||true).is_err());
        let (_dir,root,r)=fixture("package-lock.json",NPM,"node_modules/demo");
        std::fs::write(root.path().join("src/main.ts"),b"different").unwrap();
        assert!(Candidate::prepare(&root,r,&mut ||true).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn pnpm_single_exact_installed_link_without_peer_guessing(){
        let lock=b"lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      demo:\n        specifier: ^1.0.0\n        version: 1.0.0\npackages:\n  demo@1.0.0: {}\nsnapshots:\n  demo@1.0.0: {}\n";
        let (_dir,root,r)=fixture("pnpm-lock.yaml",lock,"demo@1.0.0");
        install(&root,"node_modules/.pnpm/demo@1.0.0/node_modules/demo");
        std::os::unix::fs::symlink(".pnpm/demo@1.0.0/node_modules/demo",root.path().join("node_modules/demo")).unwrap();
        let candidate=Candidate::prepare(&root,r,&mut ||true).unwrap();
        let selected=candidate.path().to_owned();
        let grant=candidate.grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),Some(selected),&mut ||true).unwrap();
        assert_eq!(grant.read(&root,"index.js",&mut ||true).unwrap().digest,sha(BODY));
        std::fs::remove_file(root.path().join("node_modules/demo")).unwrap();
        std::os::unix::fs::symlink(".pnpm/demo@2.0.0/node_modules/demo",root.path().join("node_modules/demo")).unwrap();
        assert!(grant.read(&root,"index.js",&mut ||true).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn pnpm_hardlink_source_requires_exact_folder_approval_and_rechecks_content(){
        let lock=b"lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      demo:\n        specifier: ^1.0.0\n        version: 1.0.0\npackages:\n  demo@1.0.0: {}\nsnapshots:\n  demo@1.0.0: {}\n";
        let (_dir,root,r)=fixture("pnpm-lock.yaml",lock,"demo@1.0.0");
        install(&root,"node_modules/.pnpm/demo@1.0.0/node_modules/demo");
        let package=root.path().join("node_modules/.pnpm/demo@1.0.0/node_modules/demo");
        let store=tempfile::tempdir().unwrap();
        std::fs::hard_link(package.join("index.js"),store.path().join("linked.js")).unwrap();
        std::fs::hard_link(package.join("package.json"),store.path().join("linked.json")).unwrap();
        std::os::unix::fs::symlink(".pnpm/demo@1.0.0/node_modules/demo",root.path().join("node_modules/demo")).unwrap();
        let candidate=Candidate::prepare(&root,r.clone(),&mut ||true).unwrap();
        assert!(candidate.requires_consent(&root));
        assert!(candidate.grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),None,&mut ||true).is_err());
        let candidate=Candidate::prepare(&root,r.clone(),&mut ||true).unwrap();
        assert!(candidate.grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),Some(store.path().to_owned()),&mut ||true).is_err());
        let grant=Candidate::prepare(&root,r,&mut ||true).unwrap().grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),Some(package),&mut ||true).unwrap();
        assert_eq!(grant.read(&root,"index.js",&mut ||true).unwrap().digest,sha(BODY));
        assert!(grant.read(&root,"../linked.js",&mut ||true).is_err());
        std::fs::write(store.path().join("linked.js"),b"changed shared file").unwrap();
        assert!(grant.read(&root,"index.js",&mut ||true).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn pnpm_distinct_peer_variants_use_installed_lock_and_exact_store_link(){
        let lock=b"lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      demo:\n        specifier: ^1.0.0\n        version: 1.0.0(peer@2.0.0)\npackages:\n  demo@1.0.0: {}\nsnapshots:\n  demo@1.0.0(peer@2.0.0): {}\n  demo@1.0.0(peer@3.0.0): {}\n";
        let (_dir,root,r)=fixture("pnpm-lock.yaml",lock,"demo@1.0.0(peer@2.0.0)");
        install(&root,"node_modules/.pnpm/demo@1.0.0_peer@2.0.0/node_modules/demo");
        install(&root,"node_modules/.pnpm/demo@1.0.0_peer@3.0.0/node_modules/demo");
        let store=root.path().join("node_modules/.pnpm");
        std::fs::write(root.path().join("node_modules/.modules.yaml"),
            br#"{"packageManager":"pnpm@10.26.0","layoutVersion":5,"nodeLinker":"isolated","virtualStoreDir":".pnpm","virtualStoreDirMaxLength":120}"#).unwrap();
        std::fs::write(store.join("lock.yaml"),lock).unwrap();
        std::os::unix::fs::symlink(".pnpm/demo@1.0.0_peer@2.0.0/node_modules/demo",root.path().join("node_modules/demo")).unwrap();
        let candidate=Candidate::prepare(&root,r.clone(),&mut ||true).unwrap();
        let selected=candidate.path().to_owned();
        let grant=candidate.grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),Some(selected),&mut ||true).unwrap();
        assert_eq!(grant.read(&root,"index.js",&mut ||true).unwrap().digest,sha(BODY));
        std::fs::remove_file(root.path().join("node_modules/demo")).unwrap();
        std::os::unix::fs::symlink(".pnpm/demo@1.0.0_peer@3.0.0/node_modules/demo",root.path().join("node_modules/demo")).unwrap();
        assert!(Candidate::prepare(&root,r.clone(),&mut ||true).is_err());
        assert!(grant.read(&root,"index.js",&mut ||true).is_err());
        std::fs::remove_file(root.path().join("node_modules/demo")).unwrap();
        std::os::unix::fs::symlink(".pnpm/demo@1.0.0_peer@2.0.0/node_modules/demo",root.path().join("node_modules/demo")).unwrap();
        let altered=String::from_utf8(lock.to_vec()).unwrap().replacen("version: 1.0.0(peer@2.0.0)","version: 1.0.0(peer@3.0.0)",1);
        std::fs::write(store.join("lock.yaml"),altered).unwrap();
        assert!(Candidate::prepare(&root,r,&mut ||true).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn npm_hardlink_stays_closed_without_pnpm_folder_proof(){
        let (_dir,root,r)=fixture("package-lock.json",NPM,"node_modules/demo");
        install(&root,"node_modules/demo");
        let package=root.path().join("node_modules/demo");
        let outside=tempfile::tempdir().unwrap();
        std::fs::hard_link(package.join("index.js"),outside.path().join("linked.js")).unwrap();
        assert!(Candidate::prepare(&root,r,&mut ||true).unwrap().grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),None,&mut ||true).is_err());
    }
    fn pnp_data(location:&str)->Vec<u8>{
        serde_json::to_vec(&serde_json::json!({"ignorePatternData":null,"packageRegistryData":[
            [null,[[null,{"packageLocation":"./","linkType":"SOFT","packageDependencies":[["demo","npm:1.0.0"]]}]]],
            ["demo",[["npm:1.0.0",{"packageLocation":location,"linkType":"HARD","packageDependencies":[]}]]]
        ]})).unwrap()
    }
    #[test]
    fn pnp_exact_zip_local_read_and_archive_change_denied(){
        let data=pnp_data("./.yarn/cache/demo.zip/node_modules/demo/");
        let (_dir,root,r)=fixture(".pnp.data.json",&data,r#"["demo","npm:1.0.0"]"#);
        std::fs::write(root.path().join("yarn.lock"),b"fixture lock").unwrap();
        let cache=root.path().join(".yarn/cache");std::fs::create_dir_all(&cache).unwrap();
        let bytes=zip::fixture(&[("node_modules/demo/package.json",PACKAGE),("node_modules/demo/index.js",BODY)]);
        std::fs::write(cache.join("demo.zip"),&bytes).unwrap();
        let grant=Candidate::prepare(&root,r,&mut ||true).unwrap().grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),None,&mut ||true).unwrap();
        assert_eq!(grant.read(&root,"index.js",&mut ||true).unwrap().digest,sha(BODY));
        std::fs::write(cache.join("demo.zip"),b"changed archive").unwrap();
        assert!(grant.read(&root,"index.js",&mut ||true).is_err());
    }
    #[test]
    fn external_zip_requires_exact_native_selected_path(){
        let external=tempfile::tempdir().unwrap();
        let outside=std::fs::canonicalize(external.path()).unwrap().join("demo.zip");
        let relative=format!("../{}/demo.zip/node_modules/demo/",outside.parent().unwrap().file_name().unwrap().to_string_lossy());
        let data=pnp_data(&relative);
        let (_dir,root,r)=fixture(".pnp.data.json",&data,r#"["demo","npm:1.0.0"]"#);
        std::fs::write(root.path().join("yarn.lock"),b"fixture lock").unwrap();
        std::fs::write(&outside,zip::fixture(&[("node_modules/demo/package.json",PACKAGE),("node_modules/demo/index.js",BODY)])).unwrap();
        let candidate=Candidate::prepare(&root,r.clone(),&mut ||true).unwrap();
        assert!(candidate.external(&root));
        assert!(candidate.grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),None,&mut ||true).is_err());
        let grant=Candidate::prepare(&root,r,&mut ||true).unwrap().grant(&root,Uuid::new_v4(),Uuid::new_v4(),Uuid::new_v4(),Some(outside),&mut ||true).unwrap();
        assert_eq!(grant.read(&root,"index.js",&mut ||true).unwrap().digest,sha(BODY));
    }
}
