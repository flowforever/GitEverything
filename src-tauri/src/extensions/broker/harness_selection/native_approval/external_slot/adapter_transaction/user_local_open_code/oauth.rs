//! Only the pinned public GitHub Copilot and OpenAI Codex device methods,
//! user initiated, independently validated; no browser callback listener.
//! The owned OpenCode child keeps credentials in its new in-memory database.
//! No token/key/credential API, arbitrary integration, enterprise URL, form,
//! external command or automatic browser authorization is exposed by the app.
use super::{failed,map,require,request,verify,LocalAdmission,WebviewWindow,Arc,LocalPeer,Secret,Method,Instant,Duration,UiResult,confirm_action};
use super::super::provider_ingress::parse_session_list_json;
use serde_json::{Value,json};
use std::time::{SystemTime,UNIX_EPOCH};
use zeroize::{Zeroize,Zeroizing};
use super::OpenCodeAuthInput;
impl OpenCodeAuthInput{
    pub(super) fn provider(self)->&'static str{match self{Self::GithubCopilot=>"github-copilot",Self::OpenAiCodex=>"openai"}}
    pub(super) fn model(self)->&'static str{match self{Self::GithubCopilot=>"auto",Self::OpenAiCodex=>"gpt-5.6-sol"}}
    pub(super) fn name(self)->&'static str{match self{Self::GithubCopilot=>"GitHub Copilot Auto",Self::OpenAiCodex=>"OpenAI ChatGPT/Codex GPT-5.6 Sol"}}
    fn method(self)->&'static str{match self{Self::GithubCopilot=>"device",Self::OpenAiCodex=>"chatgpt-headless"}}
    fn url(self)->&'static str{match self{Self::GithubCopilot=>"https://github.com/login/device",Self::OpenAiCodex=>"https://auth.openai.com/codex/device"}}
    fn body(self)->&'static [u8]{match self{
        Self::GithubCopilot=>br#"{"answer":{"deploymentType":"github.com"},"methodID":"device"}"#,
        Self::OpenAiCodex=>br#"{"methodID":"chatgpt-headless"}"#,
    }}
}
fn now_ms()->UiResult<u64>{u64::try_from(map(SystemTime::now().duration_since(UNIX_EPOCH))?.as_millis()).map_err(|_|failed())}
fn exact(v:&Value,keys:&[&str])->bool{v.as_object().is_some_and(|o|o.len()==keys.len()&&keys.iter().all(|k|o.contains_key(*k)))}
fn located(v:&Value,directory:&str)->UiResult<()>{
    require(exact(v,&["location","data"])&&exact(&v["location"],&["directory"])&&v["location"]["directory"]==directory)
}
pub(super) fn query(directory:&str)->UiResult<String>{
    require(!directory.is_empty()&&directory.len()<=4096&&!directory.chars().any(char::is_control))?;
    let mut value=String::from("?location%5Bdirectory%5D=");
    use std::fmt::Write as _;
    for byte in directory.bytes(){map(write!(&mut value,"%{byte:02X}"))?}
    Ok(value)
}
fn approved_method(v:&Value,directory:&str,auth:OpenCodeAuthInput)->UiResult<()>{
    located(v,directory)?;let data=&v["data"];
    require(data.as_object().is_some_and(|o|o.keys().all(|k|matches!(k.as_str(),"id"|"name"|"metadata"|"methods"|"connections")))&&
        data["id"]==auth.provider()&&data["name"].as_str().is_some_and(|n|!n.is_empty()&&n.len()<=128)&&
        data["connections"].as_array().is_some_and(Vec::is_empty)&&data["metadata"]["source"]!="mcp")?;
    let rows=data["methods"].as_array().ok_or_else(failed)?;
    require(rows.len()<=16)?;
    let methods=rows.iter().filter(|r|r["type"]=="oauth"&&r["id"]==auth.method()).collect::<Vec<_>>();
    require(methods.len()==1)?;
    // Exact official v2.3.2 method. Only the public choice is authorized,
    // even though upstream also offers an enterprise form.
    let expected=match auth{OpenCodeAuthInput::GithubCopilot=>json!({"id":"device","type":"oauth","label":"Login with GitHub Copilot","form":[
        {"type":"string","key":"deploymentType","title":"Select GitHub deployment type","required":true,
            "options":[{"label":"GitHub.com","value":"github.com","description":"Public"},{"label":"GitHub Enterprise","value":"enterprise","description":"Data residency or self-hosted"}]},
        {"type":"string","key":"enterpriseUrl","title":"Enter your GitHub Enterprise URL or domain","placeholder":"company.ghe.com or https://company.ghe.com","required":true,
            "when":[{"key":"deploymentType","op":"eq","value":"enterprise"}]}
    ]}),OpenCodeAuthInput::OpenAiCodex=>json!({"id":"chatgpt-headless","type":"oauth","label":"Codex device code (legacy)"})};
    require(methods.first().is_some_and(|m|*m==&expected))
}
#[derive(Clone,Copy,PartialEq,Eq)]
struct AttemptTime{created:u64,expires:u64}
fn read_time(v:&Value)->UiResult<AttemptTime>{
    require(exact(v,&["created","expires"]))?;
    let created=v["created"].as_u64().ok_or_else(failed)?;let expires=v["expires"].as_u64().ok_or_else(failed)?;
    require(created>0&&created.checked_add(600_000)==Some(expires))?;Ok(AttemptTime{created,expires})
}
fn safe_attempt_id(id:&str)->bool{id.starts_with("con_")&&id.len()>4&&id.len()<=128&&id.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))}
fn valid_user_code(code:&str,auth:OpenCodeAuthInput)->bool{
    let Some((a,b))=code.split_once('-')else{return false};
    let length=match auth{OpenCodeAuthInput::GithubCopilot=>a.len()==4&&b.len()==4,OpenCodeAuthInput::OpenAiCodex=>(3..=12).contains(&a.len())&&(3..=12).contains(&b.len())};
    length&&a.bytes().chain(b.bytes()).all(|c|c.is_ascii_uppercase()||c.is_ascii_digit())
}
struct Attempt{id:String,time:AttemptTime,code:Zeroizing<String>}
fn parse_attempt(raw:&[u8],directory:&str,now:u64,auth:OpenCodeAuthInput)->UiResult<Attempt>{
    let mut v=map(parse_session_list_json(raw))?;located(&v,directory)?;let d=&mut v["data"];
    require(exact(d,&["attemptID","url","instructions","mode","time"])&&d["url"]==auth.url()&&d["mode"]=="auto")?;
    let id=d["attemptID"].as_str().ok_or_else(failed)?.to_owned();require(safe_attempt_id(&id))?;
    let time=read_time(&d["time"])?;
    require(time.created<=now.saturating_add(5_000)&&now<=time.created.saturating_add(30_000)&&time.expires>now)?;
    let Value::String(instructions)=d["instructions"].take()else{return Err(failed())};
    let instructions=Zeroizing::new(instructions);
    let code=instructions.strip_prefix("Enter code: ").ok_or_else(failed)?;
    require(valid_user_code(code,auth))?;Ok(Attempt{id,time,code:Zeroizing::new(code.to_owned())})
}
#[derive(Clone,Copy,PartialEq,Eq)]
enum Status{Pending,Complete,Failed}
fn parse_status(raw:&[u8],directory:&str,attempt:&Attempt)->UiResult<Status>{
    let v=map(parse_session_list_json(raw))?;located(&v,directory)?;let d=&v["data"];
    require(read_time(&d["time"])?==attempt.time)?;
    match d["status"].as_str(){
        Some("pending") if exact(d,&["status","time"])=>Ok(Status::Pending),
        Some("complete") if exact(d,&["status","time"])=>Ok(Status::Complete),
        Some("expired") if exact(d,&["status","time"])=>Ok(Status::Failed),
        Some("failed") if exact(d,&["status","message","time"])&&d["message"].is_string()=>Ok(Status::Failed),
        _=>Err(failed()),
    }
}
pub(super) fn exact_session_model(v:&Value,auth:OpenCodeAuthInput)->bool{
    exact(&v["model"],&["id","providerID"])&&v["model"]["id"]==auth.model()&&v["model"]["providerID"]==auth.provider()
}
pub(super) async fn login(admission:&LocalAdmission,window:&WebviewWindow,peer:&Arc<LocalPeer>,token:&Secret,expires:Instant,auth:OpenCodeAuthInput)->UiResult<()>{
    verify(admission,window,peer,expires).await?;
    let directory=admission.checkout().to_str().ok_or_else(failed)?;
    let suffix=query(directory)?;
    let root=format!("/api/integration/{}",auth.provider());
    let connect=format!("{root}/connect/oauth");
    let ready=expires.min(Instant::now()+Duration::from_secs(20));
    loop{
        require(Instant::now()<ready)?;
        let (status,raw)=request(admission,window,peer,Some(token),Method::Get,format!("{root}{suffix}"),None,ready).await?;
        if status==200{approved_method(&map(parse_session_list_json(raw.as_slice()))?,directory,auth)?;break}
        require(status==404||status==503)?;
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    // This native consent is before the provider's device authorization
    // POST. It identifies the fixed real third party and ephemeral scope.
    map(confirm_action(admission,window,"Sign in to the selected OpenCode provider",
        format!("Start one device sign-in for {} through the selected local OpenCode process? You will enter a one-time code at {} in your own browser. GitEverything does not receive the account credential. This child uses a fresh in-memory session database and selects only {}/{}; sign-in and Session do not survive disconnect. Actual entitlement/model availability is decided by the provider and may incur usage.",auth.name(),auth.url(),auth.provider(),auth.model()),"Start sign-in").await)?;
    verify(admission,window,peer,expires).await?;
    let (status,raw)=request(admission,window,peer,Some(token),Method::Post,format!("{connect}{suffix}"),Some(auth.body().to_vec()),expires).await?;
    require(status==200)?;let mut attempt=parse_attempt(raw.as_slice(),directory,now_ms()?,auth)?;drop(raw);
    let path=format!("{connect}/{}{suffix}",attempt.id);
    let decision=confirm_action(admission,window,"Complete your device sign-in",
        format!("In your own browser, open {} and enter this one-time code: {}. Verify the provider account and authorization yourself. When finished, select Check sign-in. Cancel closes this temporary OpenCode connection.",auth.url(),attempt.code.as_str()),"Check sign-in").await;
    attempt.code.zeroize();
    let result=async{
        map(decision)?;
        loop{
            require(now_ms()?<attempt.time.expires&&Instant::now()<expires)?;
            let (status,raw)=request(admission,window,peer,Some(token),Method::Get,path.clone(),None,expires).await?;
            require(status==200)?;
            match parse_status(raw.as_slice(),directory,&attempt)?{
                Status::Complete=>break,
                Status::Failed=>return Err(failed()),
                Status::Pending=>tokio::time::sleep(Duration::from_secs(2)).await,
            }
        }Ok(())
    }.await;
    // Same fixed attempt only; terminal cancellation is a no-op in the
    // pinned provider. If either status/cancellation is uncertain, caller
    // retires the owned child and its in-memory database.
    let cleanup=request(admission,window,peer,Some(token),Method::Delete,path,None,expires).await;
    let (status,raw)=cleanup?;require(status==204&&raw.is_empty())?;result?;
    // No broad model/provider inventory read: Model.Info can contain
    // configured headers/body. The session explicitly selects the pinned
    // known model and the actual prompt/terminal readback establishes
    // availability or failure. No fallback and no account inference.
    Ok(())
}
#[cfg(test)]
mod tests{
    use super::*;
    fn fixture(now:u64,auth:OpenCodeAuthInput)->Value{json!({"location":{"directory":"/fixture/repo"},"data":{"attemptID":"con_fixture","url":auth.url(),"instructions":"Enter code: ABCD-1234","mode":"auto","time":{"created":now,"expires":now+600000}}})}
    #[test]fn exact_device_code_and_location(){
        let now=1_800_000_000_000;let auth=OpenCodeAuthInput::GithubCopilot;let value=fixture(now,auth);assert!(parse_attempt(&serde_json::to_vec(&value).unwrap(),"/fixture/repo",now,auth).is_ok());
        for(key,replacement)in [("url",json!("https://github.com.evil/login/device")),("instructions",json!("Other instructions ABCD-1234")),("mode",json!("code")),("attemptID",json!("con_../x")),("time",json!({"created":now,"expires":now+1}))]{
            let mut bad=value.clone();bad["data"][key]=replacement;assert!(parse_attempt(&serde_json::to_vec(&bad).unwrap(),"/fixture/repo",now,auth).is_err());
        }
        assert!(parse_attempt(&serde_json::to_vec(&value).unwrap(),"/other",now,auth).is_err());
        assert!(parse_attempt(&serde_json::to_vec(&value).unwrap(),"/fixture/repo",now+31_000,auth).is_err());
        assert_eq!(query("/fixture/repo").unwrap(),"?location%5Bdirectory%5D=%2F%66%69%78%74%75%72%65%2F%72%65%70%6F");
        assert!(query("/bad\npath").is_err());
    }
    #[test]fn terminal_status_and_model_do_not_infer_account_or_model(){
        let auth=OpenCodeAuthInput::GithubCopilot;let now=1_800_000_000_000;let a=parse_attempt(&serde_json::to_vec(&fixture(now,auth)).unwrap(),"/fixture/repo",now,auth).unwrap();
        let status=json!({"location":{"directory":"/fixture/repo"},"data":{"status":"complete","time":{"created":now,"expires":now+600000}}});
        assert!(parse_status(&serde_json::to_vec(&status).unwrap(),"/fixture/repo",&a).unwrap()==Status::Complete);
        let mut bad=status.clone();bad["data"]["time"]["created"]=json!(now+1);assert!(parse_status(&serde_json::to_vec(&bad).unwrap(),"/fixture/repo",&a).is_err());
        assert!(exact_session_model(&json!({"model":{"id":"auto","providerID":"github-copilot"}}),auth));
        assert!(!exact_session_model(&json!({"model":{"id":"auto","providerID":"other"}}),auth));
    }
    #[test]fn codex_method_is_only_official_headless_with_exact_model(){
        let auth=OpenCodeAuthInput::OpenAiCodex;let now=1_800_000_000_000;let mut value=fixture(now,auth);
        value["data"]["instructions"]=json!("Enter code: CODE-12345");
        assert!(parse_attempt(&serde_json::to_vec(&value).unwrap(),"/fixture/repo",now,auth).is_ok());
        assert!(parse_attempt(&serde_json::to_vec(&value).unwrap(),"/fixture/repo",now,OpenCodeAuthInput::GithubCopilot).is_err());
        value["data"]["url"]=json!("https://auth.openai.com/codex/device?other=1");
        assert!(parse_attempt(&serde_json::to_vec(&value).unwrap(),"/fixture/repo",now,auth).is_err());
        let info=json!({"location":{"directory":"/fixture/repo"},"data":{"id":"openai","name":"OpenAI","methods":[{"id":"chatgpt-headless","type":"oauth","label":"Codex device code (legacy)"}],"connections":[]}});
        assert!(approved_method(&info,"/fixture/repo",auth).is_ok());
        let mut bad=info.clone();bad["data"]["methods"][0]["id"]=json!("chatgpt-browser");assert!(approved_method(&bad,"/fixture/repo",auth).is_err());
        assert!(exact_session_model(&json!({"model":{"id":"gpt-5.6-sol","providerID":"openai"}}),auth));
        assert!(!exact_session_model(&json!({"model":{"id":"gpt-5.6","providerID":"openai"}}),auth));
    }
}
