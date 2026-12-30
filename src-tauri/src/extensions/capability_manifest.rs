//! Versioned capability descriptor metadata. This is deliberately separate from
//! schema-1/2 declarative installation and schema-3 executable packages.
//! Parsing a descriptor does not install, register, bind, activate or authorize
//! any provider. The Core owns trusted catalog, installed identity and grants.
use super::{invalid, manifest, Result};
use serde::{de::{self, MapAccess, Visitor}, Deserialize, Serialize};
use serde_json::Value;
use ring::digest;
use std::{collections::{BTreeMap, HashSet}, fmt};

pub(crate) const CAPABILITY_MANIFEST_SCHEMA: u32 = 4;
const MAX_BYTES: u32 = 65_536;
const MAX_SAFE: i64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CapabilityManifest {
    #[serde(deserialize_with = "integer_u32")]
    pub(crate) schema_version: u32,
    pub(crate) id: String,
    pub(crate) display_name: String,
    pub(crate) publisher: String,
    pub(crate) version: String,
    pub(crate) engines: manifest::Engines,
    pub(crate) runtime: CapabilityRuntime,
    pub(crate) activation_events: Vec<String>,
    pub(crate) permissions: Vec<EmptyObject>,
    pub(crate) contributes: EmptyObject,
    #[serde(default, deserialize_with = "optional_declarations", skip_serializing_if = "Option::is_none")]
    pub(crate) provides: Option<Vec<CapabilityServiceDeclaration>>,
    #[serde(default, deserialize_with = "optional_declarations", skip_serializing_if = "Option::is_none")]
    pub(crate) consumes: Option<Vec<CapabilityConsumerDeclaration>>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CapabilityRuntime { pub(crate) kind: String }
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct EmptyObject {}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CapabilityServiceDeclaration {
    pub(crate) capability_id: String,
    pub(crate) version: String,
    pub(crate) schema_digest: String,
    pub(crate) operations: Vec<CapabilityOperationDeclaration>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CapabilityConsumerDeclaration {
    pub(crate) capability_id: String,
    pub(crate) version_range: String,
    pub(crate) optional: bool,
    pub(crate) operations: Vec<CapabilityOperationReference>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CapabilityOperationDeclaration {
    pub(crate) name: String,
    pub(crate) kind: CapabilityOperationKind,
    pub(crate) request: CapabilityPayloadSchema,
    pub(crate) response: CapabilityPayloadSchema,
    #[serde(deserialize_with = "integer_u32")]
    pub(crate) max_request_bytes: u32,
    #[serde(deserialize_with = "integer_u32")]
    pub(crate) max_response_bytes: u32,
    #[serde(deserialize_with = "integer_u32")]
    pub(crate) timeout_ms: u32,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CapabilityOperationReference {
    pub(crate) name: String,
    pub(crate) kind: CapabilityOperationKind,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum CapabilityOperationKind { Request, Event }

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum CapabilityPayloadSchema {
    Null {},
    Boolean {},
    Integer {
        #[serde(deserialize_with = "integer_i64")] minimum: i64,
        #[serde(deserialize_with = "integer_i64")] maximum: i64,
    },
    String {
        #[serde(rename = "maxBytes", deserialize_with = "integer_u32")] max_bytes: u32,
    },
    Array {
        items: Box<CapabilityPayloadSchema>,
        #[serde(rename = "maxItems", deserialize_with = "integer_u32")] max_items: u32,
    },
    Object {
        #[serde(deserialize_with = "unique_properties")]
        properties: BTreeMap<String, CapabilityPayloadSchema>,
        required: Vec<String>,
    },
}

fn optional_declarations<'de,D:serde::Deserializer<'de>,T:Deserialize<'de>>(d:D)->std::result::Result<Option<Vec<T>>,D::Error>{
    Vec::<T>::deserialize(d).map(Some)
}
fn integer_i64<'de,D:serde::Deserializer<'de>>(d:D)->std::result::Result<i64,D::Error>{
    let n=f64::deserialize(d)?;
    if !n.is_finite()||n.fract()!=0.0||n < -(MAX_SAFE as f64)||n > MAX_SAFE as f64 {
        return Err(de::Error::custom("Expected a safe integer."));
    }
    Ok(n as i64)
}
fn integer_u32<'de,D:serde::Deserializer<'de>>(d:D)->std::result::Result<u32,D::Error>{
    let n=integer_i64(d)?;
    u32::try_from(n).map_err(|_|de::Error::custom("Expected a bounded unsigned integer."))
}
fn unique_properties<'de,D:serde::Deserializer<'de>>(d:D)->std::result::Result<BTreeMap<String,CapabilityPayloadSchema>,D::Error>{
    struct Unique;
    impl<'de> Visitor<'de> for Unique {
        type Value=BTreeMap<String,CapabilityPayloadSchema>;
        fn expecting(&self,f:&mut fmt::Formatter<'_>)->fmt::Result{f.write_str("unique schema properties")}
        fn visit_map<A:MapAccess<'de>>(self,mut a:A)->std::result::Result<Self::Value,A::Error>{
            let mut out=BTreeMap::new();
            while let Some((key,value))=a.next_entry::<String,CapabilityPayloadSchema>()?{
                if out.insert(key,value).is_some()||out.len()>16{return Err(de::Error::custom("Duplicate or too many schema properties."));}
            }
            Ok(out)
        }
    }
    d.deserialize_map(Unique)
}
fn operation_name(s:&str)->bool{
    !s.is_empty()&&s.len()<=40&&s.as_bytes()[0].is_ascii_lowercase()
        &&s.split('-').all(|part|!part.is_empty()&&part.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()))
}
pub(crate) fn valid_capability_id(s:&str)->bool{
    s.split_once('.').is_some_and(|(publisher,name)|manifest::valid_id(&format!("{publisher}.contract"))&&operation_name(name))
}
fn key_name(s:&str)->bool{
    !matches!(s,"constructor"|"prototype"|"__proto__")&&!s.is_empty()&&s.len()<=64
        &&s.as_bytes()[0].is_ascii_lowercase()
        &&s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_')
}
fn version(s:&str)->Option<[u32;3]>{
    if s.len()>64{return None}
    let mut p=s.split('.');
    fn component(s:&str)->Option<u32>{
        if s.is_empty()||(s.len()>1&&s.starts_with('0'))||!s.bytes().all(|b|b.is_ascii_digit()){return None}
        s.parse().ok()
    }
    let out=[component(p.next()?)?,component(p.next()?)?,component(p.next()?)?];
    p.next().is_none().then_some(out)
}
fn version_range(s:&str)->Option<([u32;3],Option<[u32;3]>)>{
    if let Some(v)=s.strip_prefix('^'){
        let lo=version(v)?;
        let hi=if lo[0]>0{[lo[0].checked_add(1)?,0,0]}else if lo[1]>0{[0,lo[1].checked_add(1)?,0]}else{[0,0,lo[2].checked_add(1)?]};
        Some((lo,Some(hi)))
    }else{Some((version(s)?,None))}
}
pub(crate) fn capability_version_matches(current:&str,range:&str)->bool{
    let (Some(v),Some((lo,hi)))=(version(current),version_range(range))else{return false};
    hi.map_or(v==lo,|upper|v>=lo&&v<upper)
}
fn lower_digest(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}

impl CapabilityPayloadSchema {
    pub(crate) fn valid(&self)->bool{self.valid_at(1)}
    fn valid_at(&self,depth:usize)->bool{
        if depth>4{return false}
        match self{
            Self::Null{}|Self::Boolean{}=>true,
            Self::Integer{minimum,maximum}=>*minimum>=-MAX_SAFE&&*maximum<=MAX_SAFE&&minimum<=maximum,
            Self::String{max_bytes}=>*max_bytes<=MAX_BYTES,
            Self::Array{items,max_items}=>*max_items<=64&&items.valid_at(depth+1),
            Self::Object{properties,required}=>{
                let keys:HashSet<_>=required.iter().collect();
                properties.len()<=16&&required.len()==keys.len()&&required.len()<=16
                    &&required.iter().all(|k|properties.contains_key(k))
                    &&properties.iter().all(|(k,v)|key_name(k)&&v.valid_at(depth+1))
            }
        }
    }
    pub(crate) fn validate_value(&self,v:&Value)->bool{self.valid()&&self.value_at(v,1)}
    fn value_at(&self,v:&Value,depth:usize)->bool{
        if depth>4{return false}
        match self{
            Self::Null{}=>v.is_null(),
            Self::Boolean{}=>v.is_boolean(),
            Self::Integer{minimum,maximum}=>v.as_f64().is_some_and(|n|n.is_finite()&&n.fract()==0.0&&n>=*minimum as f64&&n<=*maximum as f64),
            Self::String{max_bytes}=>v.as_str().is_some_and(|s|s.len()<=*max_bytes as usize),
            Self::Array{items,max_items}=>v.as_array().is_some_and(|a|a.len()<=*max_items as usize&&a.iter().all(|x|items.value_at(x,depth+1))),
            Self::Object{properties,required}=>v.as_object().is_some_and(|o|required.iter().all(|k|o.contains_key(k))&&o.iter().all(|(k,x)|properties.get(k).is_some_and(|schema|schema.value_at(x,depth+1)))),
        }
    }
    fn normalized(&self)->Self{
        match self{
            Self::Array{items,max_items}=>Self::Array{items:Box::new(items.normalized()),max_items:*max_items},
            Self::Object{properties,required}=>{
                let mut required=required.clone();required.sort();
                Self::Object{properties:properties.iter().map(|(k,v)|(k.clone(),v.normalized())).collect(),required}
            }
            _=>self.clone(),
        }
    }
}
impl CapabilityOperationDeclaration {
    pub(crate) fn valid(&self)->bool{
        operation_name(&self.name)&&self.request.valid()&&self.response.valid()
            &&(1..=MAX_BYTES).contains(&self.max_request_bytes)
            &&(1..=MAX_BYTES).contains(&self.max_response_bytes)
            &&(1..=10_000).contains(&self.timeout_ms)
    }
    fn normalized(&self)->Self{
        Self{request:self.request.normalized(),response:self.response.normalized(),..self.clone()}
    }
}
fn canonical_json(v:&Value,out:&mut String)->Result<()>{
    match v {
        Value::Object(o)=>{
            let mut keys:Vec<_>=o.keys().collect();keys.sort();
            out.push('{');
            for (i,k) in keys.into_iter().enumerate(){
                if i>0{out.push(',')}
                out.push_str(&serde_json::to_string(k).map_err(|_|invalid("Capability canonical key."))?);
                out.push(':');canonical_json(&o[k],out)?;
            }
            out.push('}');
        }
        Value::Array(a)=>{
            out.push('[');for (i,v) in a.iter().enumerate(){if i>0{out.push(',')}canonical_json(v,out)?}out.push(']');
        }
        _=>out.push_str(&serde_json::to_string(v).map_err(|_|invalid("Capability canonical value."))?),
    }Ok(())
}
pub(crate) fn capability_contract_digest(p:&CapabilityServiceDeclaration)->Result<String>{
    if !valid_capability_id(&p.capability_id)||version(&p.version).is_none()||p.operations.is_empty()||p.operations.len()>16{
        return Err(invalid("Invalid capability contract identity."));
    }
    let mut seen=HashSet::new();
    if p.operations.iter().any(|op|!op.valid()||!seen.insert(&op.name)){
        return Err(invalid("Invalid or duplicate capability operation."));
    }
    let mut operations:Vec<_>=p.operations.iter().map(CapabilityOperationDeclaration::normalized).collect();
    operations.sort_by(|a,b|a.name.cmp(&b.name));
    let value=serde_json::json!({"capabilityId":p.capability_id,"version":p.version,"operations":operations});
    let mut canonical=String::new();canonical_json(&value,&mut canonical)?;
    let mut hash=digest::Context::new(&digest::SHA256);hash.update(b"giteverything.capability-contract.v1\0");hash.update(canonical.as_bytes());
    Ok(hash.finish().as_ref().iter().map(|byte|format!("{byte:02x}")).collect())
}
pub(crate) fn validate_capability_declarations(provides:&[CapabilityServiceDeclaration],consumes:&[CapabilityConsumerDeclaration])->Result<()>{
    if provides.len()>16||consumes.len()>16||(provides.is_empty()&&consumes.is_empty()){
        return Err(invalid("Declare at least one bounded capability provider or consumer."));
    }
    let mut provided=HashSet::new();let mut consumed=HashSet::new();
    for p in provides{
        if !provided.insert(&p.capability_id)||!lower_digest(&p.schema_digest)||capability_contract_digest(p)?!=p.schema_digest{
            return Err(invalid("Invalid or duplicate capability provider schema digest."));
        }
    }
    for c in consumes{
        if !valid_capability_id(&c.capability_id)||version_range(&c.version_range).is_none()||!consumed.insert(&c.capability_id)
            ||c.operations.is_empty()||c.operations.len()>16{return Err(invalid("Invalid or duplicate capability consumer."))}
        let mut names=HashSet::new();
        if c.operations.iter().any(|o|!operation_name(&o.name)||!names.insert(&o.name)){
            return Err(invalid("Invalid or duplicate consumed operation."));
        }
    }
    // Core resolves full dependency graphs and independently denies cycles.
    // A descriptor itself cannot request its own provided contract.
    if consumed.iter().any(|id|provided.contains(id)){return Err(invalid("A capability cannot consume its own contract."))}
    Ok(())
}
pub(crate) fn parse_capability_manifest(input:&str)->Result<CapabilityManifest>{
    if input.len()>manifest::MAX_MANIFEST{return Err(invalid("Capability descriptor exceeds 128 KiB."))}
    let m:CapabilityManifest=serde_json::from_str(input).map_err(|_|invalid("Malformed or unsupported capability manifest fields."))?;
    if m.schema_version!=CAPABILITY_MANIFEST_SCHEMA||m.runtime.kind!="capability-descriptor"
        ||!manifest::valid_id(&m.id)||m.id.split_once('.').map(|(p,_)|p)!=Some(m.publisher.as_str())||m.publisher=="giteverything"
        ||m.display_name.trim().is_empty()||m.display_name.len()>120||m.display_name.chars().any(|c|c.is_control()||matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
        ||version(&m.version).is_none()||version_range(&m.engines.git_everything).is_none()||!capability_version_matches("1.0.0",&m.engines.plugin_api)
        ||!m.activation_events.is_empty()||!m.permissions.is_empty(){
        return Err(invalid("Invalid inactive capability descriptor identity or compatibility."));
    }
    validate_capability_declarations(m.provides.as_deref().unwrap_or_default(),m.consumes.as_deref().unwrap_or_default())?;
    Ok(m)
}
pub(crate) fn capability_manifest_compatible(m:&CapabilityManifest,app_version:&str)->bool{
    capability_version_matches(app_version.split(['-','+']).next().unwrap_or_default(),&m.engines.git_everything)
        &&capability_version_matches("1.0.0",&m.engines.plugin_api)
}

#[cfg(test)]
mod tests{
    use super::*;
    fn provider()->CapabilityServiceDeclaration{
        let mut p=CapabilityServiceDeclaration{capability_id:"example.repo-summary".into(),version:"1.0.0".into(),schema_digest:String::new(),operations:vec![
            CapabilityOperationDeclaration{name:"read-summary".into(),kind:CapabilityOperationKind::Request,request:CapabilityPayloadSchema::Null {},response:CapabilityPayloadSchema::Object{
                properties:BTreeMap::from([("hasChanges".into(),CapabilityPayloadSchema::Boolean {}),("total".into(),CapabilityPayloadSchema::Integer{minimum:0,maximum:100})]),
                required:vec!["total".into(),"hasChanges".into()]},max_request_bytes:16,max_response_bytes:1024,timeout_ms:1000}]};
        p.schema_digest=capability_contract_digest(&p).unwrap();p
    }
    fn manifest_value(p:&CapabilityServiceDeclaration)->Value{
        serde_json::json!({"schemaVersion":4,"id":"example.provider","displayName":"Offline provider","publisher":"example","version":"1.0.0",
          "engines":{"gitEverything":"^3.44.0","pluginApi":"1.0.0"},"runtime":{"kind":"capability-descriptor"},"activationEvents":[],"permissions":[],"contributes":{},"provides":[p]})
    }
    #[test]
    fn capability_manifest_is_separate_and_digest_order_is_canonical(){
        let mut p=provider();let d=p.schema_digest.clone();
        assert_eq!(d,"aad6753d40e609e0c1a610fa683087db8b708c009da927eade6f7b07e1a4e1e5");
        if let CapabilityPayloadSchema::Object{required,..}=&mut p.operations[0].response{required.reverse()}
        assert_eq!(capability_contract_digest(&p).unwrap(),d);
        let source=manifest_value(&p).to_string();let parsed=parse_capability_manifest(&source).unwrap();
        assert!(manifest::parse(&source).is_err());
        assert!(capability_manifest_compatible(&parsed,"3.44.1-preview"));
        assert!(!capability_manifest_compatible(&parsed,"4.0.0"));
    }
    #[test]
    fn capability_manifest_rejects_duplicate_schema_and_digest_tamper(){
        let p=provider();let mut m=manifest_value(&p);m["provides"][0]["operations"][0]["response"]["properties"]["total"]["maximum"]=serde_json::json!(99);
        assert!(parse_capability_manifest(&m.to_string()).is_err());
        let original=manifest_value(&p).to_string();
        let duplicated=original.replace("\"hasChanges\":{\"type\":\"boolean\"}","\"hasChanges\":{\"type\":\"boolean\"},\"hasChanges\":{\"type\":\"boolean\"}");
        assert_ne!(original,duplicated);assert!(parse_capability_manifest(&duplicated).is_err());
        let mut denied=manifest_value(&p);denied["permissions"]=serde_json::json!([{}]);assert!(parse_capability_manifest(&denied.to_string()).is_err());
        let mut unknown=manifest_value(&p);unknown["provides"][0]["operations"][0]["request"]["extra"]=serde_json::json!(true);assert!(parse_capability_manifest(&unknown.to_string()).is_err());
    }
    #[test]
    fn capability_manifest_requires_closed_payloads_and_contract_not_provider_dependency(){
        let p=provider();let schema=&p.operations[0].response;
        assert!(schema.validate_value(&serde_json::json!({"hasChanges":true,"total":4})));
        assert!(!schema.validate_value(&serde_json::json!({"hasChanges":true,"total":4,"extra":false})));
        assert!(!schema.validate_value(&serde_json::json!({"total":4})));
        assert!(!schema.validate_value(&serde_json::json!({"hasChanges":true,"total":101})));
        let mut m=manifest_value(&p);m["provides"]=serde_json::json!([]);
        m["consumes"]=serde_json::json!([{"capabilityId":"example.repo-summary","versionRange":"^1.0.0","optional":true,"operations":[{"name":"read-summary","kind":"request"}]}]);
        assert!(parse_capability_manifest(&m.to_string()).is_ok());
        m["consumes"][0]["providerId"]=serde_json::json!("example.provider");
        assert!(parse_capability_manifest(&m.to_string()).is_err());
        assert!(capability_version_matches("1.9.0","^1.0.0"));assert!(!capability_version_matches("2.0.0","^1.0.0"));
    }
}
