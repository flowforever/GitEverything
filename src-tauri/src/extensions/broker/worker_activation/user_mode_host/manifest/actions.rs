//! Backwards-compatible schema-5 user action declarations. This is a closed
//! Host form/palette contract, never native command, global shortcut, raw DOM
//! or arbitrary code callback. Invoking still requires independent native consent.
use super::ManifestResult;
use serde::{Deserialize,Serialize};
use serde_json::Value;
use std::collections::{BTreeMap,BTreeSet};

const MAX_ACTIONS:usize=8;
const MAX_FIELDS:usize=8;
const MAX_INPUT_BYTES:usize=4096;
const MAX_RESULT_BYTES:usize=8192;
#[derive(Debug,Clone,Copy,PartialEq,Eq,PartialOrd,Ord,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub(crate) enum ActionSurface{Form,Palette,Repo,Mr,MyWork,Settings,ContextMenu}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(tag="kind",rename_all="lowercase",deny_unknown_fields)]
pub(crate) enum ActionField{
    Text{id:String,label:String,#[serde(rename="maxBytes")]max_bytes:u32},
    Textarea{id:String,label:String,#[serde(rename="maxBytes")]max_bytes:u32},
    Boolean{id:String,label:String},
    Integer{id:String,label:String,minimum:i64,maximum:i64},
    Choice{id:String,label:String,options:Vec<String>},
}
fn optional_string<'de,D:serde::Deserializer<'de>>(d:D)->std::result::Result<Option<String>,D::Error>{
    String::deserialize(d).map(Some)
}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct ActionDeclaration{
    pub(crate) id:String,pub(crate) title:String,pub(crate) surfaces:Vec<ActionSurface>,
    pub(crate) fields:Vec<ActionField>,
    #[serde(default,deserialize_with="optional_string",skip_serializing_if="Option::is_none")]
    pub(crate) shortcut:Option<String>,
}
pub(crate) fn id_valid(id:&str)->bool{
    !id.is_empty()&&id.len()<=40&&id.as_bytes()[0].is_ascii_lowercase()&&
        id.split('-').all(|part|!part.is_empty()&&part.bytes().all(|byte|byte.is_ascii_lowercase()||byte.is_ascii_digit()))
}
fn visible(value:&str,max:usize)->bool{
    !value.trim().is_empty()&&value.len()<=max&&!value.chars().any(|c|c.is_control()||
        matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{feff}'))
}
fn shortcut_valid(value:&str)->bool{
    let Some(key)=value.strip_prefix("alt+")else{return false;};
    key.len()==1&&matches!(key.as_bytes()[0],b'1'..=b'9')
}
impl ActionField{
    pub(crate) fn id(&self)->&str{match self{
        Self::Text{id,..}|Self::Textarea{id,..}|Self::Boolean{id,..}|Self::Integer{id,..}|Self::Choice{id,..}=>id,
    }}
    pub(crate) fn label(&self)->&str{match self{
        Self::Text{label,..}|Self::Textarea{label,..}|Self::Boolean{label,..}|Self::Integer{label,..}|Self::Choice{label,..}=>label,
    }}
    fn valid(&self)->bool{
        if !id_valid(self.id())||!visible(self.label(),80){return false;}
        match self{
            Self::Text{max_bytes,..}=>(1..=256).contains(max_bytes),
            Self::Textarea{max_bytes,..}=>(1..=1024).contains(max_bytes),
            Self::Boolean{..}=>true,
            Self::Integer{minimum,maximum,..}=>*minimum>=-1_000_000&&*maximum<=1_000_000&&minimum<=maximum,
            Self::Choice{options,..}=>(2..=8).contains(&options.len())&&
                options.iter().all(|v|visible(v,64))&&options.iter().collect::<BTreeSet<_>>().len()==options.len(),
        }
    }
    fn accepts(&self,value:&Value)->bool{match self{
        Self::Text{max_bytes,..}=>value.as_str().is_some_and(|v|visible(v,*max_bytes as usize)),
        Self::Textarea{max_bytes,..}=>value.as_str().is_some_and(|v|!v.trim().is_empty()&&v.len()<=*max_bytes as usize&&!v.chars().any(|c|(c.is_control()&&c!='\n')||matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{feff}'))),
        Self::Boolean{..}=>value.is_boolean(),
        Self::Integer{minimum,maximum,..}=>value.as_i64().is_some_and(|v|(*minimum..=*maximum).contains(&v)),
        Self::Choice{options,..}=>value.as_str().is_some_and(|v|options.iter().any(|o|o==v)),
    }}
}
pub(super) fn validate_actions(actions:&[ActionDeclaration])->ManifestResult<()>{
    if actions.len()>MAX_ACTIONS{return Err("too many user-mode action declarations")}
    let mut ids=BTreeSet::new();let mut shortcuts=BTreeSet::new();
    for action in actions{
        let surfaces=action.surfaces.iter().collect::<BTreeSet<_>>();
        if !id_valid(&action.id)||!ids.insert(&action.id)||!visible(&action.title,80)||
            action.surfaces.is_empty()||surfaces.len()!=action.surfaces.len()||action.fields.len()>MAX_FIELDS||
            (!action.fields.is_empty()&&!action.surfaces.contains(&ActionSurface::Form)){
            return Err("invalid user-mode action declaration")
        }
        if action.shortcut.as_ref().is_some_and(|shortcut|!shortcut_valid(shortcut)||
            !action.surfaces.contains(&ActionSurface::Form)||!shortcuts.insert(shortcut)){
            return Err("invalid or duplicate scoped action shortcut")
        }
        let mut fields=BTreeSet::new();
        if action.fields.iter().any(|field|!field.valid()||!fields.insert(field.id())){
            return Err("invalid or duplicate user-mode action field")
        }
    }
    Ok(())
}
#[derive(Debug,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct ActionSubmission{pub(crate) field_id:String,pub(crate) value:Value}

/// Exact native form data. No raw path, command, unknown field, nested
/// object, optional hidden default or caller-supplied context is accepted.
pub(crate) fn validate_submission(action:&ActionDeclaration,submitted:Vec<ActionSubmission>)->ManifestResult<BTreeMap<String,Value>>{
    if submitted.len()!=action.fields.len()||submitted.len()>MAX_FIELDS{return Err("incomplete user-mode action form")}
    let mut data=BTreeMap::new();
    for field in submitted{
        let declared=action.fields.iter().find(|declared|declared.id()==field.field_id).ok_or("unknown action form field")?;
        if !declared.accepts(&field.value)||data.insert(field.field_id,field.value).is_some(){return Err("invalid or duplicate action form field")}
    }
    if serde_json::to_vec(&data).map_err(|_|"invalid action input")?.len()>MAX_INPUT_BYTES{return Err("action input exceeds bound")}
    Ok(data)
}
#[derive(Debug,Clone,Copy,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="lowercase")]
pub(crate) enum ResultTone{Info,Success,Warning}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ResultRow{pub(crate) label:String,pub(crate) value:String}
#[derive(Debug,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct RawResult{schema_version:u32,action_id:String,revision:String,title:String,summary:String,tone:ResultTone,rows:Vec<ResultRow>,
    #[serde(default,deserialize_with="optional_table")] table:Option<ResultTable>}
fn optional_table<'de,D:serde::Deserializer<'de>>(d:D)->std::result::Result<Option<ResultTable>,D::Error>{ResultTable::deserialize(d).map(Some)}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ResultTable{pub(crate) columns:Vec<TableColumn>,pub(crate) rows:Vec<TableRow>}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct TableColumn{pub(crate) id:String,pub(crate) title:String}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct TableRow{pub(crate) id:String,pub(crate) cells:Vec<String>}
impl ResultTable{fn valid(&self)->bool{let mut ids=BTreeSet::new();let mut rows=BTreeSet::new();
    (1..=8).contains(&self.columns.len())&&self.rows.len()<=64&&self.columns.iter().all(|c|id_valid(&c.id)&&visible(&c.title,80)&&ids.insert(&c.id))&&self.rows.iter().all(|r|id_valid(&r.id)&&rows.insert(&r.id)&&r.cells.len()==self.columns.len()&&r.cells.iter().all(|c|c.is_empty()||visible(c,256)))}}
pub(crate) struct ActionOutput{
    pub(crate) title:String,pub(crate) summary:String,pub(crate) tone:ResultTone,pub(crate) rows:Vec<ResultRow>,pub(crate) table:Option<ResultTable>,
}
pub(crate) fn validate_result(bytes:&[u8],action:&ActionDeclaration,revision:&str)->ManifestResult<ActionOutput>{
    if bytes.is_empty()||bytes.len()>MAX_RESULT_BYTES{return Err("action output exceeds bound")}
    let raw:RawResult=serde_json::from_slice(bytes).map_err(|_|"invalid action output")?;
    if raw.schema_version!=1||raw.action_id!=action.id||raw.revision!=revision||!visible(&raw.title,80)||
        !visible(&raw.summary,512)||raw.rows.len()>8||raw.rows.iter().any(|row|!visible(&row.label,80)||!visible(&row.value,512))||raw.table.as_ref().is_some_and(|table|!table.valid()){
        return Err("action output identity or view schema mismatch")
    }
    Ok(ActionOutput{title:raw.title,summary:raw.summary,tone:raw.tone,rows:raw.rows,table:raw.table})
}
#[cfg(test)]
mod tests{
    use super::*;
    use serde_json::json;
    fn action()->ActionDeclaration{
        serde_json::from_value(json!({"id":"inspect","title":"Inspect","surfaces":["form","palette"],
            "fields":[{"id":"note","label":"Note","kind":"text","maxBytes":16},{"id":"count","label":"Count","kind":"integer","minimum":1,"maximum":4},
                {"id":"flag","label":"Include","kind":"boolean"},{"id":"mode","label":"Mode","kind":"choice","options":["quick","deep"]}],
            "shortcut":"alt+1"})).unwrap()
    }
    #[test]
    fn action_declarations_reject_unknown_global_and_duplicate_scope(){
        let a=action();assert!(validate_actions(std::slice::from_ref(&a)).is_ok());
        assert!(validate_actions(&[a.clone(),a.clone()]).is_err());
        let mut bad=a.clone();bad.shortcut=Some("mod+1".into());assert!(validate_actions(&[bad]).is_err());
        let mut bad=a.clone();bad.surfaces=vec![ActionSurface::Palette];assert!(validate_actions(&[bad]).is_err());
        let mut raw=serde_json::to_value(&a).unwrap();raw["command"]=json!("anything");assert!(serde_json::from_value::<ActionDeclaration>(raw).is_err());
        let mut raw=serde_json::to_value(&a).unwrap();raw["fields"][0]["path"]=json!("secret");assert!(serde_json::from_value::<ActionDeclaration>(raw).is_err());
    }
    #[test]
    fn native_action_form_is_exact_and_typed(){
        let a=action();let raw=json!([{"fieldId":"note","value":"hello"},{"fieldId":"count","value":2},
            {"fieldId":"flag","value":true},{"fieldId":"mode","value":"quick"}]);
        let parsed=validate_submission(&a,serde_json::from_value(raw.clone()).unwrap()).unwrap();
        assert_eq!(parsed["count"],2);
        for (i,value) in [(0,json!("\n")), (1,json!(5)), (1,json!(2.5)),(2,json!("true")),(3,json!("other"))]{
            let mut bad=raw.clone();bad[i]["value"]=value;
            assert!(validate_submission(&a,serde_json::from_value(bad).unwrap()).is_err());
        }
        let mut bad=raw.clone();bad[1]["fieldId"]=json!("note");assert!(validate_submission(&a,serde_json::from_value(bad).unwrap()).is_err());
        let mut bad=raw.clone();bad[0]["fieldId"]=json!("path");assert!(validate_submission(&a,serde_json::from_value(bad).unwrap()).is_err());
    }
    #[test]
    fn action_result_is_read_only_exact_identity_and_bounded(){
        let a=action();let head="a".repeat(40);
        let raw=json!({"schemaVersion":1,"actionId":"inspect","revision":head,"title":"Review","summary":"Local result",
            "tone":"info","rows":[{"label":"Changed","value":"3"}]});
        assert!(validate_result(&serde_json::to_vec(&raw).unwrap(),&a,&head).is_ok());
        let mut tabular=raw.clone();tabular["table"]=json!({"columns":[{"id":"file","title":"File"}],"rows":[{"id":"one","cells":["a.rs"]}]});
        assert!(validate_result(&serde_json::to_vec(&tabular).unwrap(),&a,&head).is_ok());
        tabular["table"]["rows"][0]["cells"]=json!(["one","extra"]);
        assert!(validate_result(&serde_json::to_vec(&tabular).unwrap(),&a,&head).is_err());
        for (key,value) in [("revision",json!("b".repeat(40))),("actionId",json!("foreign")),("tone",json!("execute")),("command",json!("run")),("summary",json!("\n"))]{
            let mut bad=raw.clone();bad[key]=value;assert!(validate_result(&serde_json::to_vec(&bad).unwrap(),&a,&head).is_err());
        }
    }
}
