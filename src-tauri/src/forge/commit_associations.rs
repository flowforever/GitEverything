//! Exact authenticated commit-associated review reads. Provider endpoints prove
//! membership; commit subjects/branch names/issue-like tokens never do.
use std::{collections::HashSet,path::Path,time::Duration};
use serde::Serialize;
use serde_json::Value;
use crate::error::{AppError,AppResult};
use crate::git::diff_history::{checked_commit,exact_oid,exact_root,native_read,NativeDiffRead};
use crate::github::{auth::gh_work_hosts,runner::{gh_auth_epoch,run_gh_on_host}};
use super::{encode_query_value,gitlab_work,glab::run_glab_api_for_host,remote_host,remote_path,validate_owner,validate_repo_name,web_authority};
const PAGE:usize=20;
const TIMEOUT:Duration=Duration::from_secs(15);
fn unavailable()->AppError{AppError::Command("Verified associated reviews are unavailable.".into())}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
enum Provider {Github,Gitlab}
impl Provider {fn name(self)->&'static str {match self{Self::Github=>"github",Self::Gitlab=>"gitlab"}}}
#[derive(Clone,Debug,PartialEq,Eq)]
struct Scope {host:String,project:String,provider:Provider}
async fn scope(root:&Path,remote:&str)->AppResult<Scope>{
    let raw=native_read(root,NativeDiffRead::RemoteUrl(remote),16384).await?;
    let raw=String::from_utf8(raw).map_err(|_|unavailable())?;
    let raw=raw.trim_end_matches(['\r','\n']);
    let host=remote_host(raw).ok_or_else(unavailable)?;
    // CLI host routing cannot prove nondefault web ports or ambiguous hosts.
    if web_authority(raw).as_deref()!=Some(host.as_str()) || host.is_empty() ||
       !host.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'.'||b==b'-') {return Err(unavailable());}
    let project=remote_path(raw).ok_or_else(unavailable)?;
    let (owner,name)=project.rsplit_once('/').ok_or_else(unavailable)?;
    validate_owner(owner).map_err(|_|unavailable())?;validate_repo_name(name).map_err(|_|unavailable())?;
    let gh=gh_work_hosts().await.contains(&host);
    let gl=gitlab_work::gitlab_work_hosts().await.contains(&host);
    let provider=match (host.as_str(),gh,gl) {
        ("github.com",true,false)=>Provider::Github,("gitlab.com",false,true)=>Provider::Gitlab,
        ("github.com"|"gitlab.com"|"bitbucket.org",_,_)=>return Err(unavailable()),
        (_,true,false)=>Provider::Github,(_,false,true)=>Provider::Gitlab,_=>return Err(unavailable()),
    };
    if provider==Provider::Github && owner.contains('/') {return Err(unavailable());}
    Ok(Scope{host,project,provider})
}
async fn json(scope:&Scope,endpoint:&str)->AppResult<Value>{
    let text=match scope.provider {
        Provider::Github=>run_gh_on_host(None,Some(&scope.host),&["api","--hostname",&scope.host,"--method","GET",endpoint],TIMEOUT).await.map_err(|_|unavailable())?.stdout_lossy(),
        Provider::Gitlab=>run_glab_api_for_host(&scope.host,&["--method","GET",endpoint],TIMEOUT).await.map_err(|_|unavailable())?.stdout_lossy(),
    };
    if text.len()>2*1024*1024 {return Err(unavailable());}
    serde_json::from_str(&text).map_err(|_|unavailable())
}
fn number(v:&Value,pointer:&str)->Option<u64>{v.pointer(pointer)?.as_u64().filter(|n|*n>0)}
fn string<'a>(v:&'a Value,pointer:&str)->Option<&'a str>{v.pointer(pointer)?.as_str().filter(|s|!s.is_empty())}
fn viewer(row:&Value, provider:Provider)->Option<(u64,String)>{
    let name=if provider==Provider::Github{"/login"}else{"/username"};
    Some((number(row,"/id")?,string(row,name)?.to_owned()))
}
fn project_equal(scope:&Scope,path:&str)->bool {
    if scope.provider==Provider::Github {scope.project.eq_ignore_ascii_case(path)} else {scope.project==path}
}
fn canonical_url(scope:&Scope,url:&str,number:Option<u64>)->bool {
    let Ok(parsed)=reqwest::Url::parse(url) else{return false;};
    if parsed.scheme()!="https"||parsed.host_str()!=Some(scope.host.as_str())||parsed.port().is_some()||
       !parsed.username().is_empty()||parsed.password().is_some()||parsed.query().is_some()||parsed.fragment().is_some(){return false;}
    let path=parsed.path().strip_prefix('/').unwrap_or("");
    let expected=match number {Some(n)=>format!("{}/{}{}",scope.project,if scope.provider==Provider::Github{"pull/"}else{"-/merge_requests/"},n),None=>scope.project.clone()};
    let matches=if scope.provider==Provider::Github{path.eq_ignore_ascii_case(&expected)}else{path==expected};
    // Reject parsed normalization of port, path traversal and userinfo. The
    // actual link is exactly the canonical host and project-relative route.
    matches && url==format!("https://{}/{}",scope.host,path)
}
fn project_id(scope:&Scope,row:&Value)->Option<u64>{
    let (name,url)=if scope.provider==Provider::Github{("/full_name","/html_url")}else{("/path_with_namespace","/web_url")};
    if !project_equal(scope,string(row,name)?)||!canonical_url(scope,string(row,url)?,None){return None;}
    number(row,"/id")
}
fn project_endpoint(scope:&Scope)->String{
    if scope.provider==Provider::Github{format!("repos/{}",scope.project)}else{format!("projects/{}",encode_query_value(&scope.project))}
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct AssociatedReview{
    provider:&'static str,number:u64,url:String,title:String,state:&'static str,sha:String,repo_path:String,host:String,project:String,head_sha:Option<String>,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct CommitAssociations {repo_path:String,sha:String,lens:String,status:&'static str,items:Vec<AssociatedReview>}
fn association(scope:&Scope,project_id:u64,sha:&str,repo_path:&str,row:&Value)->Option<AssociatedReview>{
    let (id,url,state,head)=match scope.provider{
        Provider::Github=>{
            if number(row,"/base/repo/id")!=Some(project_id)||!project_equal(scope,string(row,"/base/repo/full_name")?){return None;}
            let state=match string(row,"/state")?{"open"=>"OPEN","closed" if row.pointer("/merged_at").and_then(Value::as_str).is_some()=>"MERGED","closed" if row.pointer("/merged_at")==Some(&Value::Null)=>"CLOSED",_=>return None};
            (number(row,"/number")?,string(row,"/html_url")?,state,string(row,"/head/sha"))
        }
        Provider::Gitlab=>{
            // iid refers to the MR TARGET project, not its source fork.
            if number(row,"/target_project_id")!=Some(project_id)||number(row,"/project_id")!=Some(project_id){return None;}
            let state=match string(row,"/state")?{"opened"=>"OPEN","merged"=>"MERGED","closed"|"locked"=>"CLOSED",_=>return None};
            (number(row,"/iid")?,string(row,"/web_url")?,state,string(row,"/sha"))
        }
    };
    if !canonical_url(scope,url,Some(id)){return None;}
    let title=string(row,"/title")?;if title.len()>4096{return None;}
    Some(AssociatedReview{provider:scope.provider.name(),number:id,url:url.to_owned(),title:title.to_owned(),state,sha:sha.to_owned(),repo_path:repo_path.to_owned(),host:scope.host.clone(),project:scope.project.clone(),head_sha:head.filter(|v|exact_oid(v)).map(str::to_owned)})
}
fn rows(scope:&Scope,project_id:u64,sha:&str,repo_path:&str,value:Value)->AppResult<(Vec<AssociatedReview>,bool)>{
    let rows=value.as_array().ok_or_else(unavailable)?;
    let mut partial=rows.len()>=PAGE;
    let mut seen=HashSet::new();let mut items=Vec::new();
    for row in rows.iter().take(PAGE){
        if let Some(item)=association(scope,project_id,sha,repo_path,row){
            if seen.insert(item.number){items.push(item);}else{partial=true;}
        }else{partial=true;}
    }
    Ok((items,partial))
}
async fn read(root:&Path,repo_path:&str,sha:&str,lens:&str)->AppResult<(Vec<AssociatedReview>,bool)>{
    checked_commit(root,sha).await?;
    let before=scope(root,lens).await?;
    let epoch=gh_auth_epoch();
    let account=viewer(&json(&before,"user").await?,before.provider).ok_or_else(unavailable)?;
    let project=project_endpoint(&before);
    let id=project_id(&before,&json(&before,&project).await?).ok_or_else(unavailable)?;
    // Provider association endpoint establishes membership; a commit need not
    // be the latest PR/MR head. Only a bounded first page, no arbitrary cursor.
    let endpoint=match before.provider{
        Provider::Github=>format!("{project}/commits/{sha}/pulls?per_page={PAGE}&page=1"),
        Provider::Gitlab=>format!("projects/{id}/repository/commits/{sha}/merge_requests?per_page={PAGE}&page=1"),
    };
    let value=json(&before,&endpoint).await?;
    let current=scope(root,lens).await?;
    if current!=before {return Err(unavailable());}
    let after=viewer(&json(&current,"user").await?,current.provider).ok_or_else(unavailable)?;
    if after!=account||project_id(&current,&json(&current,&project).await?)!=Some(id)||
       (current.provider==Provider::Github&&epoch!=gh_auth_epoch())||scope(root,lens).await?!=before{return Err(unavailable());}
    rows(&before,id,sha,repo_path,value)
}
#[tauri::command]
pub async fn forge_commit_associations(repo_path:String,sha:String,lens:Option<String>)->AppResult<CommitAssociations>{
    let lens=lens.unwrap_or_else(||"origin".into());
    if !exact_oid(&sha)||!matches!(lens.as_str(),"origin"|"upstream"){return Err(unavailable());}
    let root=exact_root(&repo_path).await?;
    let (items,status)=match tokio::time::timeout(Duration::from_secs(25),read(&root,&repo_path,&sha,&lens)).await{
        Ok(Ok((items,partial)))=>(items,if partial{"partial"}else{"verified"}),
        _=>(Vec::new(),"unavailable"),
    };
    Ok(CommitAssociations{repo_path,sha,lens,status,items})
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn github_accepts_only_exact_base_and_canonical_url(){
        let scope=Scope{host:"github.com".into(),project:"Demo/Repo".into(),provider:Provider::Github};
        let sha="a".repeat(40);let head="b".repeat(40);
        let row=serde_json::json!({"number":42,"title":"Real association","html_url":"https://github.com/demo/repo/pull/42","state":"open","base":{"repo":{"id":7,"full_name":"Demo/Repo"}},"head":{"sha":head}});
        let item=association(&scope,7,&sha,"/fixture",&row).unwrap();assert_eq!(item.number,42);assert_eq!(item.sha,sha);assert_eq!(item.head_sha,Some("b".repeat(40)));
        for bad in ["https://evil.test/demo/repo/pull/42","https://github.com/demo/repo/pull/43","https://github.com:444/demo/repo/pull/42","https://u@github.com/demo/repo/pull/42","https://github.com/demo/repo/pull/42?x=1"]{
            let mut row=row.clone();row["html_url"]=bad.into();assert!(association(&scope,7,&sha,"/fixture",&row).is_none());
        }
        assert!(association(&scope,8,&sha,"/fixture",&row).is_none());
        let (items,partial)=rows(&scope,7,&sha,"/fixture",serde_json::json!([row.clone(),row])).unwrap();assert!(partial);assert_eq!(items.len(),1);
    }
    #[test]
    fn gitlab_fork_target_id_and_nested_project_are_required(){
        let scope=Scope{host:"gitlab.example.test".into(),project:"a/b/project".into(),provider:Provider::Gitlab};
        let sha="c".repeat(40);
        let mut row=serde_json::json!({"iid":7,"project_id":3,"target_project_id":3,"source_project_id":9,"web_url":"https://gitlab.example.test/a/b/project/-/merge_requests/7","title":"Feature","state":"merged","sha":"d".repeat(40)});
        assert!(association(&scope,3,&sha,"/fixture",&row).is_some());
        row["target_project_id"]=9.into();assert!(association(&scope,3,&sha,"/fixture",&row).is_none());
    }
}
