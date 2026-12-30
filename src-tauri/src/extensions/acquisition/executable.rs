//! Exact, inert executable package acquisition. Never constructs an execution lease.
use super::*;
#[derive(Clone,Copy,Debug,serde::Serialize,serde::Deserialize,PartialEq,Eq)]
#[serde(rename_all="kebab-case")]
pub(crate) enum Kind{Github,Npm,LocalDirectory}
pub(crate) struct Material{
    pub(crate) kind:Kind,
    pub(crate) origin:[u8;32],
    pub(crate) locator:[u8;32],
    pub(crate) resolved:[u8;32],
    pub(crate) files:BTreeMap<String,Vec<u8>>,
    pub(crate) version:Option<String>,
}
fn hash(bytes:&[u8])->[u8;32]{digest::digest(&digest::SHA256,bytes).as_ref().try_into().expect("SHA256")}
impl Material{
    fn new(kind:Kind,origin:&[u8],locator:&[u8],resolved:&[u8],files:BTreeMap<String,Vec<u8>>,version:Option<String>)->Self{
        Self{kind,origin:hash(origin),locator:hash(locator),resolved:hash(resolved),files,version}
    }
}
pub(crate) fn local(path:&std::path::Path)->Result<Material>{
    let(root,files)=package::executable_directory(path,16*1024,1024*1024)?;
    let path=root.as_os_str().as_encoded_bytes();
    let mut framed=Vec::new();
    for(name,bytes)in &files{framed.extend_from_slice(&(name.len()as u64).to_be_bytes());framed.extend_from_slice(name.as_bytes());framed.extend_from_slice(&(bytes.len()as u64).to_be_bytes());framed.extend_from_slice(bytes);}
    Ok(Material::new(Kind::LocalDirectory,path,path,&framed,files,None))
}
async fn github_directory<T:Transport>(transport:&T,owner:&str,repo:&str,reference:Option<&str>,directory:&str)->Result<Material>{
    let (commit,mut tree_sha)=resolve_commit(transport,owner,repo,reference).await?;
    let mut tree=verify_tree(&meta(transport,github_url(owner,repo,&["git","trees",&tree_sha])?).await?,&tree_sha)?;
    if !directory.is_empty(){
        for part in directory.split('/'){
            tree_sha=tree.iter().find(|e|e.path==part&&e.kind=="tree"&&e.mode=="040000")
                .ok_or_else(||invalid("GitHub package directory is missing or redirected."))?.sha.clone();
            tree=verify_tree(&meta(transport,github_url(owner,repo,&["git","trees",&tree_sha])?).await?,&tree_sha)?;
        }
    }
    if tree.len()!=2{return Err(invalid("Invalid GitHub package layout."));}
    let mut files=BTreeMap::new();
    for entry in tree{
        let limit=if entry.path=="manifest.json"{16*1024}else{1024*1024};
        if !["manifest.json","component.wasm"].contains(&entry.path.as_str())||entry.kind!="blob"||entry.mode!="100644"||entry.size.is_none_or(|n|n>limit){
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
    let origin=format!("github-directory:{owner}/{repo}/{directory}");
    let locator=format!("github-directory:{owner}/{repo}/{commit}/{tree_sha}/{directory}");
    Ok(Material::new(Kind::Github,origin.as_bytes(),locator.as_bytes(),&tree_sha.as_bytes(),files,None))
}
async fn npm<T:Transport>(transport:&T,name:&str,selector:&str)->Result<Material>{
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
    let files=executable_fixture::npm_tgz(&bytes,expected.as_slice().try_into().map_err(|_|invalid("Invalid npm integrity digest."))?,name,version)?;
    Ok(Material::new(Kind::Npm,name.as_bytes(),url.as_bytes(),&bytes,files,Some(version.to_owned())))
}
async fn github_asset<T:Transport>(transport:&T,owner:&str,repo:&str,tag:&str,asset:&str)->Result<Material>{
    let release=meta(transport,github_url(owner,repo,&["releases","tags",tag])?).await?;
    if field(&release,"tag_name")?!=tag{return Err(invalid("GitHub release tag mismatch."));}
    let release_id=safe_id(&release,"id")?;
    let assets=release["assets"].as_array().filter(|a|a.len()<=512).ok_or_else(||invalid("Invalid GitHub release asset list."))?;
    let matching:Vec<_>=assets.iter().filter(|v|v["name"].as_str()==Some(asset)).collect();
    if matching.len()!=1{return Err(invalid("Missing or ambiguous release asset."));}
    let asset_name=asset;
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
    let expected_bytes=digest::digest(&digest::SHA256,&bytes).as_ref().try_into().map_err(|_|invalid("Invalid GitHub asset digest."))?;
    let files=executable_fixture::github_zip(&bytes,expected_bytes)?;
    let origin=format!("github-asset:{owner}/{repo}/{asset_name}");
    let locator=format!("{url}#{release_id}/{id}/{observed}");
    Ok(Material::new(Kind::Github,origin.as_bytes(),locator.as_bytes(),&bytes,files,None))
}
pub(super) async fn acquire_with<T:Transport>(input:&str,transport:&T)->Result<Material>{
    let source=parse_source(input)?;
    // Bound the complete resolution, not only each individual network hop.
    tokio::time::timeout(Duration::from_secs(60),async{
        match source{
            Source::GithubDirectory{owner,repo,reference,directory}=>github_directory(transport,&owner,&repo,reference.as_deref(),&directory).await,
            Source::GithubAsset{owner,repo,tag,asset}=>github_asset(transport,&owner,&repo,&tag,&asset).await,
            Source::Npm{name,selector}=>npm(transport,&name,&selector).await,
        }
    }).await.map_err(|_|invalid("Plugin source acquisition timed out."))?
}
/// Native-only host entry, not Tauri IPC. Explicit approval for the network
/// acquisition itself is separate from the later immutable install approval.
pub(crate) async fn acquire(input:&str,network_approved:bool)->Result<Material>{
    if !network_approved{return Err(invalid("Approve public extension source acquisition first."));}
    acquire_with(input,&HttpTransport).await
}
