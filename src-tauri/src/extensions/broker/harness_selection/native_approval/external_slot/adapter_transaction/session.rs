//! Owner-scoped session discovery/resume contract, not transport authority.
//! OpenCode V2 session.list can return root sessions for a location/project,
//! but does not return a native account identity. Only prior locally verified
//! same-owner receipts can become candidates. Pi RPC exposes switch_session
//! but no list command; arbitrary sessionPath is never sent by this module.
use super::{AdapterError,Result,Protocol,Binding,sha,bounded_text,safe_session};
use super::provider_ingress::parse_session_list_json;
use std::collections::{BTreeMap,HashSet};
use uuid::Uuid;

#[derive(Clone,PartialEq,Eq)]
pub(super) struct OwnerKey{digest:[u8;32],protocol:Protocol,directory:String,project:Option<String>}
impl OwnerKey{
    pub(super) fn new(digest:[u8;32],protocol:Protocol,directory:String,project:Option<String>)->Result<Self>{
        if digest==[0;32]||!bounded_text(&directory,4096)||project.as_ref().is_some_and(|p|!bounded_text(p,128))||
            (protocol==Protocol::OpenCode232V2)!=project.is_some(){return Err(AdapterError::Denied)}
        Ok(Self{digest,protocol,directory,project})
    }
}
#[derive(Clone,PartialEq,Eq)]
pub(super) struct Candidate{owner:OwnerKey,session:String,prior_transport:Uuid,run:Uuid}
impl Candidate{
    pub(super) fn approval_digest(&self)->[u8;32]{
        let mut b=Vec::new();b.extend_from_slice(b"GE/harness-resume/v1\0");b.extend_from_slice(&self.owner.digest);
        for field in [self.owner.protocol.version(),self.owner.directory.as_str(),self.owner.project.as_deref().unwrap_or(""),self.session.as_str()]{
            b.extend_from_slice(&(field.len() as u64).to_be_bytes());b.extend_from_slice(field.as_bytes());
        }
        b.extend_from_slice(self.prior_transport.as_bytes());b.extend_from_slice(self.run.as_bytes());sha(&b)
    }
    pub(super) fn session(&self)->&str{&self.session}
    pub(super) fn accepts_fresh_binding(&self,owner:&OwnerKey,binding:&Binding)->bool{
        &self.owner==owner&&binding.valid()&&binding.protocol==owner.protocol&&binding.provider_session==self.session&&binding.transport!=self.prior_transport
    }
}
/// No serialization or constructor from renderer input. Register only from
/// exact current native successful terminal transaction, not provider list.
pub(super) struct OwnedSessions{owner:OwnerKey,rows:BTreeMap<String,Candidate>}
impl OwnedSessions{
    pub(super) fn new(owner:OwnerKey)->Self{Self{owner,rows:BTreeMap::new()}}
    pub(super) fn register(&mut self,owner:&OwnerKey,binding:&Binding,run:Uuid)->Result<()>{
        if &self.owner!=owner||!binding.valid()||binding.protocol!=owner.protocol||run.is_nil()||
            (!self.rows.contains_key(&binding.provider_session)&&self.rows.len()>=64){return Err(AdapterError::Denied)}
        let row=Candidate{owner:owner.clone(),session:binding.provider_session.clone(),prior_transport:binding.transport,run};
        self.rows.insert(row.session.clone(),row);Ok(())
    }
    pub(super) fn candidate(&self,owner:&OwnerKey,id:&str)->Result<Candidate>{
        if owner!=&self.owner{return Err(AdapterError::Stale)}
        self.rows.get(id).cloned().ok_or(AdapterError::Denied)
    }
    /// Source-pinned first-page route. No arbitrary URL, cursor, search text,
    /// child-session or archived expansion. This descriptor is not yet an
    /// outbound wire request; only a future separately authorized idle
    /// native transport may send it.
    pub(super) fn open_code_first_page(&self,owner:&OwnerKey)->Result<String>{
        if owner!=&self.owner||owner.protocol!=Protocol::OpenCode232V2{return Err(AdapterError::Denied)}
        fn encode(s:&str)->String{let mut out=String::new();for b in s.bytes(){
            if b.is_ascii_alphanumeric()||matches!(b,b'-'|b'_'|b'.'|b'~'){out.push(b as char)}else{out.push_str(&format!("%{b:02X}"))}
        }out}
        Ok(format!("/api/session?limit=50&order=desc&parentID=null&archived=false&directory={}&project={}",encode(&owner.directory),encode(owner.project.as_deref().ok_or(AdapterError::Denied)?)))
    }
    /// Provider list is not an ownership oracle. Exact own checkout/project
    /// required for all rows; only prior registered native IDs become
    /// candidates. Unknown same-location sessions are omitted, not enrolled.
    pub(super) fn open_code_page(&self,owner:&OwnerKey,status:u16,raw:&[u8])->Result<(Vec<Candidate>,bool)>{
        if owner!=&self.owner||owner.protocol!=Protocol::OpenCode232V2||status!=200{return Err(AdapterError::Denied)}
        let v=parse_session_list_json(raw)?;
        let rows=v["data"].as_array().ok_or(AdapterError::Protocol)?;
        let cursor=v["cursor"].as_object().ok_or(AdapterError::Protocol)?;
        if v.as_object().is_none_or(|m|m.len()!=2)||rows.len()>50||cursor.keys().any(|k|k!="next"&&k!="previous")||
            cursor.values().any(|v|v.as_str().is_none_or(|s|!bounded_text(s,8192))){return Err(AdapterError::Protocol)}
        let mut candidates=vec![];let mut seen=HashSet::new();
        for row in rows{
            let id=row["id"].as_str().ok_or(AdapterError::Protocol)?;
            let location=row["location"].as_object().ok_or(AdapterError::Protocol)?;
            let time=row["time"].as_object().ok_or(AdapterError::Protocol)?;
            let created=time.get("created").and_then(serde_json::Value::as_u64).ok_or(AdapterError::Protocol)?;
            let updated=time.get("updated").and_then(serde_json::Value::as_u64).ok_or(AdapterError::Protocol)?;
            if created>updated||!safe_session(id,owner.protocol)||!seen.insert(id)||row["projectID"].as_str()!=owner.project.as_deref()||
                location.len()!=1||row["location"]["directory"].as_str()!=Some(owner.directory.as_str())||
                row.get("parentID").is_some()||row["time"].get("archived").is_some(){return Err(AdapterError::Stale)}
            if let Some(candidate)=self.rows.get(id){candidates.push(candidate.clone())}
        }
        Ok((candidates,cursor.contains_key("next")))
    }
}

#[cfg(test)]
mod tests{
    use super::*;use serde_json::json;
    fn binding(id:&str)->Binding{Binding{consent:[5;32],transport:Uuid::new_v4(),provider_session:id.into(),protocol:Protocol::OpenCode232V2}}
    #[test]
    fn native_resume_list_filters_known_owner_and_requires_new_session_transport(){
        let owner=OwnerKey::new([7;32],Protocol::OpenCode232V2,"/fixture/repo one".into(),Some("project_fixture".into())).unwrap();
        let foreign=OwnerKey::new([8;32],Protocol::OpenCode232V2,"/fixture/repo one".into(),Some("project_fixture".into())).unwrap();
        let b=binding("ses_known");let mut index=OwnedSessions::new(owner.clone());index.register(&owner,&b,Uuid::new_v4()).unwrap();
        assert!(index.open_code_first_page(&owner).unwrap().contains("directory=%2Ffixture%2Frepo%20one&project=project_fixture"));
        let row=|id:&str|json!({"id":id,"projectID":"project_fixture","location":{"directory":"/fixture/repo one"},"time":{"created":1,"updated":2}});
        let page=json!({"data":[row("ses_known"),row("ses_unknown")],"cursor":{"next":"opaque"}});
        let raw=serde_json::to_vec(&page).unwrap();let (rows,more)=index.open_code_page(&owner,200,&raw).unwrap();
        assert!(more);assert_eq!(rows.len(),1);assert_eq!(rows[0].session(),"ses_known");
        assert!(index.candidate(&owner,"ses_unknown").is_err());assert!(index.open_code_page(&foreign,200,&raw).is_err());
        assert!(!rows[0].accepts_fresh_binding(&owner,&b));assert!(rows[0].accepts_fresh_binding(&owner,&binding("ses_known")));
        assert!(!rows[0].accepts_fresh_binding(&owner,&binding("ses_unknown")));assert!(!rows[0].accepts_fresh_binding(&foreign,&binding("ses_known")));
        for kind in 0..6{let mut bad=page.clone();match kind{
            0=>bad["data"][0]["location"]["directory"]=json!("/foreign"),1=>bad["data"][1]["id"]=json!("ses_known"),
            2=>bad["data"][0]["parentID"]=json!("ses_parent"),3=>bad["data"][0]["time"]["archived"]=json!(3),4=>bad["data"][0]["time"]=json!(null),_=>bad["data"][0]["time"]["updated"]=json!(0)}
            assert!(index.open_code_page(&owner,200,&serde_json::to_vec(&bad).unwrap()).is_err());
        }
    }
}
