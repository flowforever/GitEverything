//! Compiled Core user-mode request/event read contracts. Contracts are fixed
//! native catalog entries, not guest-defined schemas or arbitrary Git RPC.
use super::*;
use crate::extensions::broker::worker_activation::user_mode::UserModeInvocationContext;
use tauri::WebviewWindow;
pub(super) const STATUS:&str="giteverything.worktree-status";
pub(super) const HISTORY:&str="giteverything.commit-history";
pub(super) const REVIEW_NOTE:&str="giteverything.review-note";
pub(super) const READ_STATUS:&str="read-status";
pub(super) const STATUS_CHANGED:&str="status-changed";
pub(super) const READ_HISTORY:&str="read-first-parent-history";
pub(super) const READ_NOTE:&str="read-note";
pub(super) const PROPOSE_NOTE:&str="propose-create";
pub(super) fn known(id:&str)->bool{matches!(id,CORE_REPO_CONTEXT|STATUS|HISTORY|REVIEW_NOTE)}
fn status_shape()->Value{
    serde_json::json!({"type":"object","properties":{
        "revision":{"type":"string","maxBytes":64},
        "staged":{"type":"integer","minimum":0,"maximum":4096},
        "unstaged":{"type":"integer","minimum":0,"maximum":4096},
        "untracked":{"type":"integer","minimum":0,"maximum":4096},
        "conflicted":{"type":"integer","minimum":0,"maximum":4096}},
        "required":["revision","staged","unstaged","untracked","conflicted"]})
}
fn operation(name:&str,kind:&str,request:Value,response:Value,max_request:u32,max_response:u32,timeout:u32)->Value{
    serde_json::json!({"name":name,"kind":kind,"request":request,"response":response,"maxRequestBytes":max_request,
        "maxResponseBytes":max_response,"timeoutMs":timeout})
}
pub(super) fn service(id:&str)->Checked<Service>{
    if id==CORE_REPO_CONTEXT{return core_context_service();}
    let null=serde_json::json!({"type":"null"});
    let operations=match id{
        STATUS=>vec![operation(READ_STATUS,"request",null.clone(),status_shape(),16,1024,5000),
            operation(STATUS_CHANGED,"event",null,status_shape(),16,1024,10000)],
        HISTORY=>{
            let request=serde_json::json!({"type":"object","properties":{"limit":{"type":"integer","minimum":1,"maximum":8}},"required":["limit"]});
            // Root array keeps parent arrays inside the existing fixed
            // schema depth. First actual row is the verified HEAD.
            let response=serde_json::json!({"type":"array","maxItems":8,"items":{"type":"object","properties":{
                    "revision":{"type":"string","maxBytes":64},
                    "parents":{"type":"array","maxItems":16,"items":{"type":"string","maxBytes":64}},
                    "committerTime":{"type":"integer","minimum":0,"maximum":253402300799u64},
                    "subject":{"type":"string","maxBytes":256},"subjectTruncated":{"type":"boolean"}},
                    "required":["revision","parents","committerTime","subject","subjectTruncated"]}});
            vec![operation(READ_HISTORY,"request",request,response,64,32768,8000)]
        },
        REVIEW_NOTE=>vec![
            operation(READ_NOTE,"request",null.clone(),serde_json::json!({"type":"object","properties":{
                "present":{"type":"boolean"},"body":{"type":"string","maxBytes":4096}},"required":["present","body"]}),16,8192,5000),
            operation(PROPOSE_NOTE,"request",serde_json::json!({"type":"object","properties":{"body":{"type":"string","maxBytes":4096}},"required":["body"]}),
                serde_json::json!({"type":"object","properties":{"proposed":{"type":"boolean"}},"required":["proposed"]}),8192,128,5000)
        ],
        _=>return Err(CrossDenied::Missing),
    };
    let mut service:Service=serde_json::from_value(serde_json::json!({"capabilityId":id,"version":"1.0.0","schemaDigest":"0".repeat(64),"operations":operations}))
        .map_err(|_|CrossDenied::State)?;
    service.schema_digest=capability_contract_digest(&service).map_err(|_|CrossDenied::State)?;
    let expected=match id{STATUS=>"453aa9ef99ed2c47d0704b753150a8d54c15a1f1e359dd2fc4d039ca77bb519a",HISTORY=>"28a849ecbf93b1a3de9e4a9108d288ac15e1ec236db4e6419ca07fc06e90fd77",REVIEW_NOTE=>"cc90050049abc43aa6e51e6e5230048124ae487ee1779da15bbbc511ce38d490",_=>return Err(CrossDenied::Missing)};
    if service.schema_digest!=expected{return Err(CrossDenied::State);}Ok(service)
}
pub(super) fn supported(id:&str,range:&str,operation:&str,kind:Kind)->bool{
    if !capability_version_matches("1.0.0",range){return false;}
    matches!((id,operation,kind),(CORE_REPO_CONTEXT,"read-context",Kind::Request)|(STATUS,READ_STATUS,Kind::Request)|
        (STATUS,STATUS_CHANGED,Kind::Event)|(HISTORY,READ_HISTORY,Kind::Request)|
        (REVIEW_NOTE,READ_NOTE,Kind::Request)|(REVIEW_NOTE,PROPOSE_NOTE,Kind::Request))
}
pub(super) fn risk(id:&str,operation:&str)->OperationRisk{
    if id==REVIEW_NOTE&&operation==PROPOSE_NOTE{OperationRisk::Write}else{OperationRisk::Read}
}
pub(super) fn eligible(requirements:&[Requirement])->Checked<Vec<Service>>{
    let mut rows=Vec::new();
    for requirement in requirements.iter().filter(|r|known(&r.capability_id)){
        let valid=requirement.operations.iter().all(|o|supported(&requirement.capability_id,&requirement.version_range,&o.name,o.kind));
        if !valid{if requirement.optional{continue;}return Err(CrossDenied::Denied);}
        rows.push(service(&requirement.capability_id)?);
    }Ok(rows)
}
pub(super) async fn status(invocation:&UserModeInvocationContext<'_>,window:&WebviewWindow,deadline:Instant)->Checked<Value>{
    let counts=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
        invocation.target().capture_user_mode_status(window,invocation)).await.map_err(|_|CrossDenied::Expired)?
        .map_err(|_|CrossDenied::Inactive)?;
    if Instant::now()>=deadline||invocation.confirm_current().is_err(){return Err(CrossDenied::Inactive);}
    Ok(serde_json::json!({"revision":invocation.target().context().head(),"staged":counts[0],"unstaged":counts[1],
        "untracked":counts[2],"conflicted":counts[3]}))
}
pub(super) async fn invoke(id:&str,operation:&str,payload:&Value,binding:&VerifiedContext,
    invocation:&UserModeInvocationContext<'_>,window:&WebviewWindow,deadline:Instant)->Checked<Value>{
    if invocation.target().context().head()!=binding.head()||Instant::now()>=deadline{return Err(CrossDenied::Inactive);}
    match(id,operation){
        (CORE_REPO_CONTEXT,"read-context")if payload.is_null()=>core_context_value(binding),
        (STATUS,READ_STATUS)if payload.is_null()=>status(invocation,window,deadline).await,
        (HISTORY,READ_HISTORY)=>{
            let limit=payload.get("limit").and_then(Value::as_u64).filter(|n|(1..=8).contains(n)).ok_or(CrossDenied::InvalidPayload)? as usize;
            let rows=invocation.target().capture_user_mode_history(window,invocation,limit,deadline).await.map_err(|_|CrossDenied::Inactive)?;
            if Instant::now()>=deadline||invocation.confirm_current().is_err(){return Err(CrossDenied::Inactive);}
            serde_json::to_value(rows).map_err(|_|CrossDenied::State)
        },
        (REVIEW_NOTE,READ_NOTE)if payload.is_null()=>{
            let note=invocation.target().read_user_mode_review_note(window,invocation,deadline).await.map_err(|_|CrossDenied::Inactive)?;
            Ok(serde_json::json!({"present":note.is_some(),"body":note.unwrap_or_default()}))
        },
        (REVIEW_NOTE,PROPOSE_NOTE)=>{
            let body=payload.get("body").and_then(Value::as_str).ok_or(CrossDenied::InvalidPayload)?;
            invocation.propose_review_note(window,body,deadline).await.map_err(|_|CrossDenied::Denied)?;
            Ok(serde_json::json!({"proposed":true}))
        },
        _=>Err(CrossDenied::Denied)
    }
}
pub(super) fn summary(requirement:&Requirement)->Vec<String>{
    requirement.operations.iter().filter_map(|o|{
        if !supported(&requirement.capability_id,&requirement.version_range,&o.name,o.kind){return None;}
        let description=match(requirement.capability_id.as_str(),o.name.as_str(),o.kind){
            (CORE_REPO_CONTEXT,"read-context",Kind::Request)=>"opaque repository/worktree, exact revisions and generation only",
            (STATUS,READ_STATUS,Kind::Request)=>"current staged/unstaged/untracked/conflicted counts only; no file names/content",
            (STATUS,STATUS_CHANGED,Kind::Event)=>"scoped pull subscription: actual changed status counts only, until this run ends",
            (HISTORY,READ_HISTORY,Kind::Request)=>"up to eight verified first-parent commit IDs, parent IDs, committer time and bounded first-line subjects; no author email/body",
            (REVIEW_NOTE,READ_NOTE,Kind::Request)=>"bounded existing local Notes for reviewers body for the exact selected branch; no remote/account",
            (REVIEW_NOTE,PROPOSE_NOTE,Kind::Request)=>"propose plain local branch review note only; no write in Worker; a separate native exact confirmation after successful run is required to create if absent",
            _=>return None,
        };Some(format!("{} @ 1.0.0 / {}: {description}",requirement.capability_id,o.name))
    }).collect()
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn user_mode_compiled_core_catalog_exact_request_event_and_history_bounds(){
        let status=service(STATUS).unwrap();assert_eq!(status.operations.len(),2);
        assert_eq!(status.schema_digest,capability_contract_digest(&status).unwrap());
        assert!(supported(STATUS,"1.0.0",STATUS_CHANGED,Kind::Event));
        assert!(!supported(STATUS,"2.0.0",STATUS_CHANGED,Kind::Event));
        assert!(!supported(STATUS,"1.0.0",STATUS_CHANGED,Kind::Request));
        assert!(!supported("example.status","1.0.0",STATUS_CHANGED,Kind::Event));
        let history=service(HISTORY).unwrap();let op=&history.operations[0];
        assert!(checked_payload(op,&serde_json::json!({"limit":8}),false).is_ok());
        assert!(checked_payload(op,&serde_json::json!({"limit":9}),false).is_err());
        assert!(checked_payload(op,&serde_json::json!({"limit":1,"ref":"foreign"}),false).is_err());
        let response=serde_json::json!([{"revision":"a".repeat(40),"parents":["b".repeat(40)],"committerTime":2,"subject":"plain","subjectTruncated":false}]);
        assert!(checked_payload(op,&response,true).is_ok());
        let mut foreign=response;foreign[0]["author"]=serde_json::json!("email");assert!(checked_payload(op,&foreign,true).is_err());
    }
}
