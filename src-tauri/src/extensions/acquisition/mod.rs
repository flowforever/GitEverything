//! Host-side immutable GitHub/npm acquisition and inert snapshot approval.
//! The host-only source IPC wrapper must request acquisition consent (public metadata only) and display the exact
//! package/lock digests before invoking install. No remote code execution,
//! credentials, package manager, archive extraction, or capability grant.
mod archive;
mod transport;
pub(crate) mod executable;

use super::{invalid,manifest,package,Result};
use base64::{engine::general_purpose::STANDARD,Engine};
use ring::digest::{self,Context};
use serde::{Deserialize,Serialize,de::{self,MapAccess,SeqAccess,Visitor}};
use serde_json::{Map,Value};
use std::{collections::{BTreeMap,HashSet},fmt,time::Duration};
use tauri_plugin_http::reqwest::Url;
use transport::{HttpTransport,Request,Transport};

const MAX_METADATA:usize=2*1024*1024;
const MAX_ARCHIVE:usize=4*1024*1024;
const MAX_EXPANDED:usize=8*1024*1024;
const MAX_ENTRIES:usize=512;
const MAX_DOC:usize=64*1024;
const FILES:&[&str]=&["manifest.json","README.md","LICENSE","LICENSE.txt"];
const API_VERSION:&str="1.0.0";

#[derive(Debug,Clone,PartialEq,Eq)]
enum Source {
    GithubDirectory{owner:String,repo:String,reference:Option<String>,directory:String},
    GithubAsset{owner:String,repo:String,tag:String,asset:String},
    Npm{name:String,selector:String},
}
fn exact_hex(s:&str,n:usize)->bool{s.len()==n&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn allowed_segment(s:&str)->bool{
    !s.is_empty()&&s.len()<=128&&s.as_bytes()[0].is_ascii_alphanumeric()
        &&s.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'_'|b'-'))
        && !s.ends_with('.')
}
fn allowed_path(s:&str)->bool{!s.is_empty()&&s.len()<=512&&s.split('/').all(allowed_segment)}
fn github_owner(s:&str)->bool{
    !s.is_empty()&&s.len()<=39&&s.as_bytes()[0].is_ascii_alphanumeric()
        &&s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-')
}
fn github_repo(s:&str)->bool{s.len()<=100&&allowed_segment(s)}
fn npm_segment(s:&str)->bool{
    !s.is_empty()&&s.len()<=63&&(s.as_bytes()[0].is_ascii_lowercase()||s.as_bytes()[0].is_ascii_digit())
        &&s.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()||matches!(b,b'.'|b'_'|b'-'))
}
fn npm_name(s:&str)->bool{
    if let Some(rest)=s.strip_prefix('@'){
        rest.split_once('/').is_some_and(|(scope,name)|npm_segment(scope)&&npm_segment(name))
    }else{npm_segment(s)}
}
fn stable_version(s:&str)->bool{
    if s.len()>64{return false;}
    let parts:Vec<_>=s.split('.').collect();
    parts.len()==3&&parts.iter().all(|p|!p.is_empty()&&(p.len()==1||!p.starts_with('0'))
        &&p.bytes().all(|b|b.is_ascii_digit())&&p.parse::<u32>().is_ok())
}
fn parse_source(input:&str)->Result<Source>{
    if input.len()>1024||input.trim()!=input||input.bytes().any(|b|b<=32||b==127){
        return Err(invalid("Invalid extension source."));
    }
    if let Some(rest)=input.strip_prefix("https://github.com/"){
        let pieces:Vec<_>=rest.split('/').collect();
        if pieces.len()<2||!github_owner(pieces[0])||!github_repo(pieces[1]){
            return Err(invalid("Invalid GitHub extension source."));
        }
        let owner=pieces[0].to_ascii_lowercase();let repo=pieces[1].to_ascii_lowercase();
        return match &pieces[2..]{
            []=>Ok(Source::GithubDirectory{owner,repo,reference:None,directory:String::new()}),
            ["tree",reference,tail @ ..] if allowed_segment(reference)=>{
                let directory=tail.join("/");
                if !directory.is_empty()&&!allowed_path(&directory){return Err(invalid("Invalid GitHub package directory."));}
                Ok(Source::GithubDirectory{owner,repo,reference:Some((*reference).into()),directory})
            },
            ["commit",reference] if exact_hex(reference,40)=>Ok(Source::GithubDirectory{owner,repo,reference:Some((*reference).into()),directory:String::new()}),
            ["releases","tag",tag] if allowed_segment(tag)=>Ok(Source::GithubDirectory{owner,repo,reference:Some((*tag).into()),directory:String::new()}),
            ["releases","download",tag,asset] if allowed_segment(tag)&&allowed_segment(asset)&&asset.ends_with(".geplugin")=>
                Ok(Source::GithubAsset{owner,repo,tag:(*tag).into(),asset:(*asset).into()}),
            _=>Err(invalid("Unsupported GitHub extension source.")),
        };
    }
    let spec=input.strip_prefix("npm:").unwrap_or(input);
    let (name,selector)=match spec.rfind('@').filter(|&i|i>0){
        Some(at)=>(&spec[..at],&spec[at+1..]),
        None=>(spec,"latest"),
    };
    let tag=!selector.is_empty()&&selector.len()<=32&&selector.as_bytes()[0].is_ascii_lowercase()
        &&selector.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()||matches!(b,b'.'|b'_'|b'-'));
    if !npm_name(name)||!allowed_segment(selector)||(!stable_version(selector)&&!tag){
        return Err(invalid("Invalid npm extension package/version."));
    }
    Ok(Source::Npm{name:name.into(),selector:selector.into()})
}

// Parse API JSON without silently accepting duplicate keys. Typed metadata
// validation below still checks every identity, type, size, and hash.
struct Strict(Value);
impl<'de> Deserialize<'de> for Strict{
    fn deserialize<D:serde::Deserializer<'de>>(d:D)->std::result::Result<Self,D::Error>{
        struct V;
        impl<'de> Visitor<'de> for V{
            type Value=Strict;
            fn expecting(&self,f:&mut fmt::Formatter<'_>)->fmt::Result{f.write_str("JSON without duplicate keys")}
            fn visit_bool<E:de::Error>(self,v:bool)->std::result::Result<Strict,E>{Ok(Strict(Value::Bool(v)))}
            fn visit_i64<E:de::Error>(self,v:i64)->std::result::Result<Strict,E>{Ok(Strict(Value::Number(v.into())))}
            fn visit_u64<E:de::Error>(self,v:u64)->std::result::Result<Strict,E>{Ok(Strict(Value::Number(v.into())))}
            fn visit_f64<E:de::Error>(self,v:f64)->std::result::Result<Strict,E>{
                serde_json::Number::from_f64(v).map(|v|Strict(Value::Number(v))).ok_or_else(||E::custom("invalid number"))
            }
            fn visit_str<E:de::Error>(self,v:&str)->std::result::Result<Strict,E>{Ok(Strict(Value::String(v.into())))}
            fn visit_string<E:de::Error>(self,v:String)->std::result::Result<Strict,E>{Ok(Strict(Value::String(v)))}
            fn visit_unit<E:de::Error>(self)->std::result::Result<Strict,E>{Ok(Strict(Value::Null))}
            fn visit_seq<A:SeqAccess<'de>>(self,mut a:A)->std::result::Result<Strict,A::Error>{
                let mut out=Vec::new();
                while let Some(Strict(value))=a.next_element::<Strict>()?{out.push(value);}
                Ok(Strict(Value::Array(out)))
            }
            fn visit_map<A:MapAccess<'de>>(self,mut a:A)->std::result::Result<Strict,A::Error>{
                let mut out=Map::new();
                while let Some((name,Strict(value)))=a.next_entry::<String,Strict>()?{
                    if out.insert(name,value).is_some(){return Err(de::Error::custom("duplicate JSON key"));}
                }
                Ok(Strict(Value::Object(out)))
            }
        }
        d.deserialize_any(V)
    }
}
fn metadata_bytes(bytes:&[u8])->Result<Value>{
    if bytes.len()>MAX_METADATA{return Err(invalid("Source metadata exceeds size limit."));}
    serde_json::from_slice::<Strict>(bytes).map(|v|v.0).map_err(|_|invalid("Invalid source metadata."))
}
fn field<'a>(v:&'a Value,key:&str)->Result<&'a str>{
    v.get(key).and_then(Value::as_str).ok_or_else(||invalid("Missing or invalid source metadata field."))
}
fn safe_id(v:&Value,key:&str)->Result<u64>{
    v.get(key).and_then(Value::as_u64).filter(|n|*n>0&&*n<=9_007_199_254_740_991)
        .ok_or_else(||invalid("Invalid source metadata identifier."))
}
fn sha256(data:&[u8])->String{hex(digest::digest(&digest::SHA256,data).as_ref())}
fn hex(data:&[u8])->String{data.iter().map(|b|format!("{b:02x}")).collect()}
fn decode_hex(s:&str)->Result<Vec<u8>>{
    if !s.len().is_multiple_of(2)||!exact_hex(s,s.len()){return Err(invalid("Invalid source digest."));}
    (0..s.len()).step_by(2).map(|i|u8::from_str_radix(&s[i..i+2],16).map_err(|_|invalid("Invalid source digest."))).collect()
}
fn git_hash(kind:&str,bytes:&[u8])->String{
    let mut ctx=Context::new(&digest::SHA1_FOR_LEGACY_USE_ONLY);
    ctx.update(format!("{kind} {}\0",bytes.len()).as_bytes());ctx.update(bytes);
    hex(ctx.finish().as_ref())
}
fn base64_exact(s:&str)->Result<Vec<u8>>{
    let b=STANDARD.decode(s).map_err(|_|invalid("Invalid source integrity encoding."))?;
    if STANDARD.encode(&b)!=s{return Err(invalid("Noncanonical source integrity encoding."));}
    Ok(b)
}
fn url_segments(base:&str,segments:&[&str])->Result<Url>{
    let mut url=Url::parse(base).map_err(|_|invalid("Invalid source host."))?;
    {let mut path=url.path_segments_mut().map_err(|_|invalid("Invalid source URL."))?;
     path.pop_if_empty();for segment in segments{path.push(segment);}}
    Ok(url)
}
fn github_url(owner:&str,repo:&str,tail:&[&str])->Result<Url>{
    let mut segments=vec!["repos",owner,repo];segments.extend_from_slice(tail);
    url_segments("https://api.github.com/",&segments)
}
async fn get<T:Transport>(transport:&T,url:Url,accept:&'static str,max:usize,redirect:bool)->Result<Vec<u8>>{
    let bytes=transport.get(Request{url,accept,max_bytes:max,asset_redirect:redirect}).await?;
    if bytes.len()>max{return Err(invalid("Source response exceeds size limit."));}
    Ok(bytes)
}
async fn meta<T:Transport>(transport:&T,url:Url)->Result<Value>{
    let accept=if url.host_str()==Some("api.github.com"){"application/vnd.github+json"}else{"application/json"};
    metadata_bytes(&get(transport,url,accept,MAX_METADATA,false).await?)
}

#[derive(Debug)]
struct TreeEntry{path:String,mode:String,kind:String,sha:String,size:Option<usize>}
fn verify_tree(value:&Value,expected:&str)->Result<Vec<TreeEntry>>{
    if field(value,"sha")?!=expected||value.get("truncated").and_then(Value::as_bool)!=Some(false){
        return Err(invalid("GitHub tree identity or completeness check failed."));
    }
    let items=value.get("tree").and_then(Value::as_array).filter(|a|a.len()<=10_000)
        .ok_or_else(||invalid("Invalid GitHub tree entries."))?;
    let mut seen=HashSet::new();let mut entries=Vec::new();
    for row in items{
        let path=field(row,"path")?;
        if path.is_empty()||path.len()>4096||path=="."||path==".."||path.contains('/')||path.contains('\0')||!seen.insert(path){
            return Err(invalid("Invalid or duplicate GitHub tree entry."));
        }
        let mode=field(row,"mode")?;let kind=field(row,"type")?;let sha=field(row,"sha")?;
        if !matches!((mode,kind),("040000","tree")|("100644"|"100755"|"120000","blob")|("160000","commit"))
            ||!exact_hex(sha,40){return Err(invalid("Invalid GitHub tree record."));}
        let size=row.get("size").and_then(Value::as_u64).and_then(|n|usize::try_from(n).ok());
        entries.push(TreeEntry{path:path.into(),mode:mode.into(),kind:kind.into(),sha:sha.into(),size});
    }
    // Rebuild the exact raw Git tree object hash, not just trust a JSON sha
    // property. Git sorts a directory name as if it had a trailing slash.
    entries.sort_by_cached_key(|e|{let mut key=e.path.as_bytes().to_vec();if e.kind=="tree"{key.push(b'/');}key});
    let mut raw=Vec::new();
    for e in &entries{
        raw.extend_from_slice(e.mode.trim_start_matches('0').as_bytes());raw.push(b' ');
        raw.extend_from_slice(e.path.as_bytes());raw.push(0);raw.extend(decode_hex(&e.sha)?);
    }
    if git_hash("tree",&raw)!=expected{return Err(invalid("GitHub tree content hash mismatch."));}
    Ok(entries)
}
async fn resolve_commit<T:Transport>(transport:&T,owner:&str,repo:&str,reference:Option<&str>)->Result<(String,String)>{
    let reference=if let Some(r)=reference{r.to_owned()}else{
        let repository=meta(transport,github_url(owner,repo,&[])?).await?;
        if !field(&repository,"full_name")?.eq_ignore_ascii_case(&format!("{owner}/{repo}")){
            return Err(invalid("GitHub repository identity mismatch."));
        }
        let branch=field(&repository,"default_branch")?;
        if branch.len()>128||!allowed_path(branch){return Err(invalid("Invalid default branch metadata."));}
        branch.to_owned()
    };
    let commit=meta(transport,github_url(owner,repo,&["commits",&reference])?).await?;
    let sha=field(&commit,"sha")?;
    let tree=field(&commit["commit"]["tree"],"sha")?;
    if !exact_hex(sha,40)||!exact_hex(tree,40)||(exact_hex(&reference,40)&&sha!=reference){
        return Err(invalid("GitHub commit identity mismatch."));
    }
    Ok((sha.into(),tree.into()))
}

#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct SourceLock{
    schema_version:u32,
    kind:String,
    #[serde(rename="canonicalURL")]
    canonical_url:String,
    signature_state:String,
    plugin_id:String,
    publisher:String,
    plugin_version:String,
    plugin_api_version:String,
    package_digest:String,
    integrity:String,
    integrity_algorithm:String,
    #[serde(default,skip_serializing_if="Option::is_none")]resolved_commit:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]observed_tag_commit:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]release_id:Option<u64>,
    #[serde(default,skip_serializing_if="Option::is_none")]asset_id:Option<u64>,
    #[serde(default,skip_serializing_if="Option::is_none")]archive_sha256:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]package_name:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]resolved_version:Option<String>,
}
impl SourceLock{
    fn new(kind:&str,url:String,algorithm:&str,integrity:String,m:&manifest::Manifest,digest:String)->Self{
        Self{schema_version:1,kind:kind.into(),canonical_url:url,signature_state:"unverified".into(),
            plugin_id:m.id.clone(),publisher:m.publisher.clone(),plugin_version:m.version.clone(),plugin_api_version:API_VERSION.into(),
            package_digest:digest,integrity,integrity_algorithm:algorithm.into(),resolved_commit:None,observed_tag_commit:None,
            release_id:None,asset_id:None,archive_sha256:None,package_name:None,resolved_version:None}
    }
    pub(crate) fn kind(&self)->&str{&self.kind}
    /// Both locks separately validate against their own immutable snapshots.
    /// Compare source family/name, not the per-version commit or asset ID.
    pub(super) fn same_update_origin(&self,target:&Self)->Result<bool>{
        if self.kind!=target.kind{return Ok(false);}
        match self.kind.as_str(){
            "npm"=>Ok(self.package_name.is_some()&&self.package_name==target.package_name),
            "github-directory"=>{
                Ok(matches!((parse_source(&self.canonical_url)?,parse_source(&target.canonical_url)?),
                    (Source::GithubDirectory{owner:a,repo:b,directory:c,..},Source::GithubDirectory{owner:x,repo:y,directory:z,..})
                    if a==x&&b==y&&c==z))
            },
            "github-asset"=>{
                // Existing v1 lock retains repository and immutable asset ID,
                // not release-series name. Require explicit new asset approval
                // from the same repository, never auto-select replacement.
                fn repo(url:&str)->Result<(String,String)>{
                    let u=Url::parse(url).map_err(|_|invalid("Invalid source lock URL."))?;
                    let p:Vec<_>=u.path_segments().map(|p|p.collect()).unwrap_or_default();
                    match p.as_slice(){
                        ["repos",owner,repo,"releases","assets",_]=>Ok(((*owner).into(),(*repo).into())),
                        _=>Err(invalid("Invalid asset source origin.")),
                    }
                }
                Ok(repo(&self.canonical_url)?==repo(&target.canonical_url)?)
            },
            _=>Ok(false)
        }
    }

    pub(crate) fn digest(&self)->Result<String>{
        let value=serde_json::to_value(self).map_err(|_|invalid("Cannot encode source lock."))?;
        let fields:BTreeMap<&str,&Value>=value.as_object().ok_or_else(||invalid("Invalid source lock."))?.iter()
            .map(|(k,v)|(k.as_str(),v)).collect();
        let bytes=serde_json::to_vec(&fields).map_err(|_|invalid("Cannot encode source lock."))?;
        Ok(sha256(&bytes))
    }
    pub(super) fn validate_snapshot(&self,snapshot:&package::Snapshot)->Result<()>{
        self.validate_snapshot_inner(snapshot,false)
    }
    pub(super) fn validate_stored_snapshot(&self,snapshot:&package::Snapshot)->Result<()>{
        self.validate_snapshot_inner(snapshot,true)
    }
    fn validate_snapshot_inner(&self,snapshot:&package::Snapshot,stored:bool)->Result<()>{
        let m=if stored{snapshot.validate_stored()?}else{snapshot.validate()?};
        if self.schema_version!=1||self.signature_state!="unverified"||self.plugin_api_version!=API_VERSION
            ||self.plugin_id!=m.id||self.publisher!=m.publisher||self.plugin_version!=m.version
            ||self.package_digest!=snapshot.digest||!exact_hex(&self.package_digest,64){
            return Err(invalid("Source lock identity does not match acquired package."));
        }
        let valid=match self.kind.as_str(){
            "github-directory"=>{
                let source=parse_source(&self.canonical_url)?;
                matches!(source,Source::GithubDirectory{reference:Some(ref r),..} if exact_hex(r,40)&&self.resolved_commit.as_deref()==Some(r.as_str()))
                    &&self.integrity_algorithm=="sha256-package"&&self.integrity==self.package_digest
                    &&self.observed_tag_commit.is_none()&&self.asset_id.is_none()&&self.release_id.is_none()&&self.archive_sha256.is_none()
                    &&self.package_name.is_none()&&self.resolved_version.is_none()
            },
            "github-asset"=>{
                let url=Url::parse(&self.canonical_url).map_err(|_|invalid("Invalid source lock URL."))?;
                let segments:Vec<_>=url.path_segments().map(|segments|segments.collect::<Vec<_>>()).unwrap_or_default();
                let canonical=match segments.as_slice(){
                    ["repos",owner,repo,"releases","assets",id] if github_owner(owner)&&github_repo(repo)&&owner.to_ascii_lowercase()==*owner&&repo.to_ascii_lowercase()==*repo=>{
                        self.asset_id.is_some_and(|asset|asset>0&&asset<=9_007_199_254_740_991&&*id==asset.to_string()
                            &&self.canonical_url==format!("https://api.github.com/repos/{owner}/{repo}/releases/assets/{asset}"))
                    },_=>false
                };
                canonical&&self.integrity_algorithm=="sha256-asset"&&self.integrity.strip_prefix("sha256:").is_some_and(|sha|exact_hex(sha,64)&&self.archive_sha256.as_deref()==Some(sha))
                    &&self.observed_tag_commit.as_ref().is_some_and(|c|exact_hex(c,40))&&self.release_id.is_some_and(|id|id>0&&id<=9_007_199_254_740_991)
                    &&self.resolved_commit.is_none()&&self.package_name.is_none()&&self.resolved_version.is_none()
            },
            "npm"=>{
                let (Some(name),Some(version))=(&self.package_name,&self.resolved_version)else{return Err(invalid("Invalid npm source lock."));};
                npm_name(name)&&stable_version(version)&&version==&self.plugin_version&&self.canonical_url==tarball_url(name,version)
                    &&self.integrity_algorithm=="sha512-tarball"&&self.integrity.strip_prefix("sha512-").is_some_and(|s|base64_exact(s).is_ok_and(|b|b.len()==64))
                    &&self.archive_sha256.as_ref().is_some_and(|s|exact_hex(s,64))&&self.resolved_commit.is_none()
                    &&self.observed_tag_commit.is_none()&&self.asset_id.is_none()&&self.release_id.is_none()
            },_=>false
        };
        if !valid{return Err(invalid("Invalid or inconsistent source lock provenance."));}
        Ok(())
    }
}

#[cfg(test)]
pub(super) fn retired_source_fixture(snapshot:&package::Snapshot)->Result<SourceLock>{
    let m=snapshot.validate_stored()?;
    if !manifest::retired_descriptor(&m){return Err(invalid("Retired descriptor fixture required."));}
    let commit="a".repeat(40);
    let mut lock=SourceLock::new("github-directory",format!("https://github.com/example/fixture/tree/{commit}"),
        "sha256-package",snapshot.digest.clone(),&m,snapshot.digest.clone());
    lock.resolved_commit=Some(commit);
    lock.validate_stored_snapshot(snapshot)?;
    Ok(lock)
}

/// In-memory package candidate, never deserializable from a plugin/renderer.
/// A future host acquisition dialog gets a metadata receipt, not mutable files.
pub(crate) struct Preview{
    snapshot:package::Snapshot,
    source_lock:SourceLock,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Receipt{
    pub source_lock:SourceLock,
    pub lock_digest:String,
    pub manifest:manifest::Manifest,
    pub enable_eligible:bool,
}
pub(crate) struct Approved{
    source_lock:SourceLock,
    snapshot:package::Snapshot,
}
impl Approved{
    pub(super) fn into_parts(self)->(SourceLock,package::Snapshot){(self.source_lock,self.snapshot)}
}
impl Preview{
    pub(super) fn summary(&self)->Result<super::registry::ExtensionSummary>{
        super::registry::Store::acquired_summary(self.snapshot.clone(),self.source_lock.clone())
    }
    pub(crate) fn receipt(&self)->Result<Receipt>{
        self.source_lock.validate_snapshot(&self.snapshot)?;
        let m=self.snapshot.validate()?;
        let eligible=!m.is_harness_descriptor()&&m.permissions.is_empty();
        Ok(Receipt{source_lock:self.source_lock.clone(),lock_digest:self.source_lock.digest()?,manifest:m,enable_eligible:eligible})
    }
    /// Only trusted host calls following explicit source+digest approval.
    /// No re-download after approval: the exact immutable bytes move into the
    /// registry atomically, with a persisted unverified source lock.
    pub(crate) fn approve(self,approved:bool,expected_lock_digest:&str,expected_package_digest:&str)->Result<Approved>{
        if !approved||!exact_hex(expected_lock_digest,64)||!exact_hex(expected_package_digest,64){
            return Err(invalid("Explicit source preview approval is required."));
        }
        self.source_lock.validate_snapshot(&self.snapshot)?;
        if self.source_lock.digest()?!=expected_lock_digest||self.snapshot.digest!=expected_package_digest{
            return Err(invalid("Source or package changed since preview."));
        }
        Ok(Approved{source_lock:self.source_lock,snapshot:self.snapshot})
    }
}
fn finish(snapshot:package::Snapshot,lock:SourceLock)->Result<Preview>{
    lock.validate_snapshot(&snapshot)?;
    Ok(Preview{snapshot,source_lock:lock})
}
async fn github_directory<T:Transport>(transport:&T,owner:&str,repo:&str,reference:Option<&str>,directory:&str,app_version:&str)->Result<Preview>{
    let (commit,mut tree_sha)=resolve_commit(transport,owner,repo,reference).await?;
    let mut tree=verify_tree(&meta(transport,github_url(owner,repo,&["git","trees",&tree_sha])?).await?,&tree_sha)?;
    if !directory.is_empty(){
        for part in directory.split('/'){
            tree_sha=tree.iter().find(|e|e.path==part&&e.kind=="tree"&&e.mode=="040000")
                .ok_or_else(||invalid("GitHub package directory is missing or redirected."))?.sha.clone();
            tree=verify_tree(&meta(transport,github_url(owner,repo,&["git","trees",&tree_sha])?).await?,&tree_sha)?;
        }
    }
    if tree.is_empty()||tree.len()>FILES.len(){return Err(invalid("Invalid GitHub package layout."));}
    let mut files=BTreeMap::new();
    for entry in tree{
        let limit=if entry.path=="manifest.json"{manifest::MAX_MANIFEST}else{MAX_DOC};
        if !FILES.contains(&entry.path.as_str())||entry.kind!="blob"||entry.mode!="100644"||entry.size.is_none_or(|n|n>limit){
            return Err(invalid("Unsafe GitHub package file."));
        }
        let blob=meta(transport,github_url(owner,repo,&["git","blobs",&entry.sha])?).await?;
        if field(&blob,"encoding")?!="base64"||field(&blob,"sha")?!=entry.sha||blob["size"].as_u64()!=entry.size.map(|n|n as u64){
            return Err(invalid("GitHub blob metadata mismatch."));
        }
        let data=base64_exact(&field(&blob,"content")?.replace('\n',""))?;
        if Some(data.len())!=entry.size||git_hash("blob",&data)!=entry.sha{return Err(invalid("GitHub blob content hash mismatch."));}
        if files.insert(entry.path,data).is_some(){return Err(invalid("Duplicate GitHub package file."));}
    }
    let snapshot=package::Snapshot::from_files(files,app_version)?;
    let m=snapshot.validate()?;
    let canonical=format!("https://github.com/{owner}/{repo}/tree/{commit}{}",if directory.is_empty(){String::new()}else{format!("/{directory}")});
    let mut lock=SourceLock::new("github-directory",canonical,"sha256-package",snapshot.digest.clone(),&m,snapshot.digest.clone());
    lock.resolved_commit=Some(commit);
    finish(snapshot,lock)
}
fn tarball_url(name:&str,version:&str)->String{
    let bare=name.rsplit('/').next().unwrap_or_default();
    format!("https://registry.npmjs.org/{name}/-/{bare}-{version}.tgz")
}
async fn npm<T:Transport>(transport:&T,name:&str,selector:&str,app_version:&str)->Result<Preview>{
    let metadata=meta(transport,url_segments("https://registry.npmjs.org/",&[name,selector])?).await?;
    let version=field(&metadata,"version")?;
    if field(&metadata,"name")?!=name||!stable_version(version)||(stable_version(selector)&&version!=selector){
        return Err(invalid("npm package identity/version mismatch."));
    }
    let url=tarball_url(name,version);let dist=&metadata["dist"];
    if field(dist,"tarball")?!=url{return Err(invalid("npm tarball origin mismatch."));}
    let integrity=field(dist,"integrity")?;
    let expected=base64_exact(integrity.strip_prefix("sha512-").ok_or_else(||invalid("npm SHA512 integrity is required."))?)?;
    if expected.len()!=64{return Err(invalid("Invalid npm integrity digest."));}
    let bytes=get(transport,Url::parse(&url).map_err(|_|invalid("Invalid npm tarball path."))?,"application/octet-stream",MAX_ARCHIVE,false).await?;
    if digest::digest(&digest::SHA512,&bytes).as_ref()!=expected.as_slice(){return Err(invalid("npm tarball integrity mismatch."));}
    let entries=archive::read_tgz(&bytes)?;
    let pkg=entries.iter().find(|e|e.name=="package/package.json"&&!e.directory)
        .filter(|e|e.data.len()<=MAX_DOC).ok_or_else(||invalid("Missing npm package metadata."))?;
    let value=metadata_bytes(&pkg.data)?;
    if field(&value,"name")?!=name||field(&value,"version")?!=version{return Err(invalid("npm tarball package identity mismatch."));}
    let decl=match value.get("gitEverything"){
        None=>None,
        Some(Value::Object(obj))=>obj.get("manifest").map(|v|v.as_str().ok_or_else(||invalid("Invalid npm manifest path."))).transpose()?,
        Some(_)=>return Err(invalid("Invalid npm manifest declaration.")),
    }.unwrap_or("manifest.json");
    if !allowed_path(decl)||decl.rsplit('/').next()!=Some("manifest.json"){return Err(invalid("Invalid npm manifest path."));}
    let dir=decl.rsplit_once('/').map(|(dir,_)|dir).unwrap_or("");
    let root=if dir.is_empty(){"package".into()}else{format!("package/{dir}")};
    let files=archive::selected(entries,&root,Some("package/package.json"))?;
    let snapshot=package::Snapshot::from_files(files,app_version)?;
    let m=snapshot.validate()?;
    if m.version!=version{return Err(invalid("npm manifest version mismatch."));}
    let mut lock=SourceLock::new("npm",url,"sha512-tarball",integrity.into(),&m,snapshot.digest.clone());
    lock.archive_sha256=Some(sha256(&bytes));lock.package_name=Some(name.into());lock.resolved_version=Some(version.into());
    finish(snapshot,lock)
}
async fn github_asset<T:Transport>(transport:&T,owner:&str,repo:&str,tag:&str,asset:&str,app_version:&str)->Result<Preview>{
    let release=meta(transport,github_url(owner,repo,&["releases","tags",tag])?).await?;
    if field(&release,"tag_name")?!=tag{return Err(invalid("GitHub release tag mismatch."));}
    let release_id=safe_id(&release,"id")?;
    let assets=release["assets"].as_array().filter(|a|a.len()<=512).ok_or_else(||invalid("Invalid GitHub release asset list."))?;
    let matching:Vec<_>=assets.iter().filter(|v|v["name"].as_str()==Some(asset)).collect();
    if matching.len()!=1{return Err(invalid("Missing or ambiguous release asset."));}
    let asset=matching[0];
    let id=safe_id(asset,"id")?;
    let size=asset["size"].as_u64().filter(|n|*n>0&&*n<=MAX_ARCHIVE as u64).ok_or_else(||invalid("Release asset exceeds size limit."))?;
    if field(asset,"state")?!="uploaded"{return Err(invalid("Release asset is not uploaded."));}
    let integrity=field(asset,"digest")?;
    let expected=integrity.strip_prefix("sha256:").filter(|s|exact_hex(s,64)).ok_or_else(||invalid("GitHub asset SHA256 is required."))?;
    let (observed,_)=resolve_commit(transport,owner,repo,Some(tag)).await?;
    let url=github_url(owner,repo,&["releases","assets",&id.to_string()])?;
    let bytes=get(transport,url.clone(),"application/octet-stream",MAX_ARCHIVE,true).await?;
    let digest=sha256(&bytes);
    if bytes.len() as u64!=size||digest!=expected{return Err(invalid("GitHub asset integrity mismatch."));}
    let files=archive::selected(archive::read_zip(&bytes)?,"",None)?;
    let snapshot=package::Snapshot::from_files(files,app_version)?;
    let m=snapshot.validate()?;
    let mut lock=SourceLock::new("github-asset",url.to_string(),"sha256-asset",integrity.into(),&m,snapshot.digest.clone());
    lock.archive_sha256=Some(digest);lock.observed_tag_commit=Some(observed);lock.asset_id=Some(id);lock.release_id=Some(release_id);
    finish(snapshot,lock)
}
async fn acquire_with<T:Transport>(input:&str,app_version:&str,transport:&T)->Result<Preview>{
    let source=parse_source(input)?;
    // Bound the complete resolution, not only each individual network hop.
    tokio::time::timeout(Duration::from_secs(60),async{
        match source{
            Source::GithubDirectory{owner,repo,reference,directory}=>github_directory(transport,&owner,&repo,reference.as_deref(),&directory,app_version).await,
            Source::GithubAsset{owner,repo,tag,asset}=>github_asset(transport,&owner,&repo,&tag,&asset,app_version).await,
            Source::Npm{name,selector}=>npm(transport,&name,&selector,app_version).await,
        }
    }).await.map_err(|_|invalid("Plugin source acquisition timed out."))?
}
/// Native-only host entry, not Tauri IPC. Explicit approval for the network
/// acquisition itself is separate from the later immutable install approval.
pub(crate) async fn acquire(input:&str,network_approved:bool,app_version:&str)->Result<Preview>{
    if !network_approved{return Err(invalid("Approve public extension source acquisition first."));}
    acquire_with(input,app_version,&HttpTransport).await
}

#[cfg(test)]
mod tests;

// Reuse the strict v1 byte decoders, never its declarative Snapshot or
// registry. Strict executable material readers are shared with synthetic tests.
pub(crate) mod executable_fixture {
    use super::*;
    const NAMES: &[&str]=&["manifest.json","component.wasm"];
    pub(crate) fn github_zip(raw:&[u8],expected:[u8;32])->Result<BTreeMap<String,Vec<u8>>>{
        if digest::digest(&digest::SHA256,raw).as_ref()!=expected.as_slice(){return Err(invalid("Executable asset digest mismatch."));}
        selected(archive::read_zip(raw)?,"",false)
    }
    pub(crate) fn npm_tgz(raw:&[u8],expected:[u8;64],name:&str,version:&str)->Result<BTreeMap<String,Vec<u8>>>{
        if !npm_name(name)||!stable_version(version)||digest::digest(&digest::SHA512,raw).as_ref()!=expected.as_slice(){
            return Err(invalid("Executable npm integrity mismatch."));
        }
        let entries=archive::read_tgz(raw)?;
        let pkg=entries.iter().find(|e|e.name=="package/package.json"&&!e.directory)
            .filter(|e|e.data.len()<=MAX_DOC).ok_or_else(||invalid("Missing executable npm metadata."))?;
        let value=metadata_bytes(&pkg.data)?;
        // This closed package accepts only exact inert npm identity metadata.
        // Do not run lifecycle scripts, resolve dependencies or use npm CLI.
        if value.as_object().is_none_or(|m|m.len()!=2)||field(&value,"name")?!=name||field(&value,"version")?!=version{return Err(invalid("Executable npm identity mismatch."));}
        selected(entries,"package/",true)
    }
    fn selected(entries:Vec<archive::Entry>,prefix:&str,npm:bool)->Result<BTreeMap<String,Vec<u8>>>{
        let mut out=BTreeMap::new();
        for e in entries{
            if npm&&e.directory&&e.name=="package"{continue;}
            if npm&&!e.directory&&e.name=="package/package.json"{continue;}
            let name=e.name.strip_prefix(prefix).ok_or_else(||invalid("Foreign executable package path."))?;
            if e.directory||!NAMES.contains(&name)||out.insert(name.to_owned(),e.data).is_some(){return Err(invalid("Unsafe executable package entry."));}
        }
        if out.len()!=2{return Err(invalid("Missing executable package entry."));}
        Ok(out)
    }
    #[cfg(test)]
    pub(crate) fn zip(entries:&[(&str,&[u8],u32,bool)])->Vec<u8>{tests::zip(entries)}
    #[cfg(test)]
    pub(crate) fn tgz(entries:&[(&str,&[u8],u8,u32)])->Vec<u8>{tests::tgz(entries)}
}
