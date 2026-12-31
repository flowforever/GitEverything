//! Strict v1 declarative review/dashboard manifests and separate v2 inert
//! Harness descriptors. No executable runtime or authority is declared.
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

use super::{invalid, Result};

pub const MAX_MANIFEST: usize = 128 * 1024;
const API_VERSION: Version = Version(1, 0, 0);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub schema_version: u32,
    pub id: String,
    pub display_name: String,
    pub publisher: String,
    pub version: String,
    pub engines: Engines,
    pub runtime: Runtime,
    pub activation_events: Vec<String>,
    pub permissions: Vec<Permission>,
    pub contributes: Contributions,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Engines {
    pub git_everything: String,
    pub plugin_api: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Runtime {
    pub kind: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Permission {
    pub capability: String,
    pub scope: String,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Contributions {
    #[serde(default)]
    pub review_profiles: Vec<ReviewProfile>,
    #[serde(default)]
    pub views: Vec<View>,
    #[serde(default, deserialize_with = "optional_adapters", skip_serializing_if = "Option::is_none")]
    pub agent_adapters: Option<Vec<AgentAdapterDescriptor>>,
    #[serde(default, deserialize_with = "optional_items", skip_serializing_if = "Option::is_none")]
    pub themes: Option<Vec<ThemeResource>>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ThemeResource {
    pub resource_version: u32,
    pub id: String,
    pub title: String,
    pub mode: String,
    pub tokens: ThemeTokens,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ThemeTokens {
    pub primary: String,
    pub primary_foreground: String,
    pub accent: String,
    pub ring: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AgentAdapterDescriptor {
    pub id: String,
    pub provider: String,
    pub provider_version: String,
    pub protocol_version: u32,
    pub transport: String,
    pub declared_profile_sha256: String,
    pub capabilities: Vec<String>,
}
fn optional_adapters<'de, D>(deserializer: D) -> std::result::Result<Option<Vec<AgentAdapterDescriptor>>, D::Error>
where D: serde::Deserializer<'de> {
    Vec::<AgentAdapterDescriptor>::deserialize(deserializer).map(Some)
}
impl Manifest {
    pub fn is_harness_descriptor(&self) -> bool { self.schema_version == 2 }
    /// Old Preview validators accept only repo.tab/myWork.queue views.
    /// Any package with a new slot must never enter their v1 registry.
    pub(super) fn uses_new_passive_slots(&self)->bool{
        self.contributes.views.iter().any(|v|matches!(v.location.as_str(),
            "repo.changes"|"repo.history"|"repo.worktrees"|"mr.conversation"|"mr.diff"|"mr.review"|"myWork.issues"))
    }
}
pub const HARNESS_CAPABILITIES: &[&str] = &[
    "discoverExternalSessions","startSession","openExistingSession","readExistingSession",
    "reconnectSession","subscribeEvents","editActivity","sendMessage","steerActiveRun",
    "queueFollowUp","cancelRun","review","skills","usage","subAgentUsage",
];
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ReviewProfile {
    pub id: String,
    pub title: String,
    pub prompt: String,
    #[serde(default, deserialize_with = "optional_text", skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct View {
    pub id: String,
    pub title: String,
    pub location: String,
    pub kind: String,
    #[serde(default, deserialize_with = "optional_text", skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, deserialize_with = "optional_items", skip_serializing_if = "Option::is_none")]
    pub sections: Option<Vec<Section>>,
    #[serde(default, deserialize_with = "optional_items", skip_serializing_if = "Option::is_none")]
    pub nodes: Option<Vec<ViewNode>>,
}
fn optional_items<'de,D:serde::Deserializer<'de>,T:Deserialize<'de>>(d:D)->std::result::Result<Option<Vec<T>>,D::Error>{
    Vec::<T>::deserialize(d).map(Some)
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag="type", rename_all="camelCase", deny_unknown_fields)]
pub enum ViewNode {
    Table { id:String, label:String, columns:Vec<ViewColumn>, rows:Vec<ViewRow> },
    Progress { id:String, label:String, #[serde(deserialize_with="progress_value")] value:u8 },
    Button { id:String, label:String, #[serde(rename="commandId")] command_id:String, enabled:bool },
    Markdown { id:String, label:String, content:String },
    Checklist { id:String, label:String, items:Vec<ChecklistItem> },
    Stack { id:String, label:String, children:Vec<ViewNode> },
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ViewColumn { pub id:String, pub label:String }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ChecklistItem { pub id:String, pub label:String, pub checked:bool }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ViewRow { pub id:String, pub cells:Vec<String> }
fn progress_value<'de,D:serde::Deserializer<'de>>(d:D)->std::result::Result<u8,D::Error>{
    let value=f64::deserialize(d)?;
    if !value.is_finite()||value.fract()!=0.0||!(0.0..=100.0).contains(&value){
        return Err(serde::de::Error::custom("Expected integer progress from zero to one hundred."));
    }
    Ok(value as u8)
}
fn route_allowed(location:&str,command:&str)->bool{
    match location {
        "repo.tab"=>matches!(command,"repo.changes"|"repo.history"|"repo.worktrees"),
        "myWork.queue"=>matches!(command,"myWork.mine"|"myWork.mentioned"|"myWork.watched"|"myWork.issues"|"myWork.todos"),
        _=>false,
    }
}
fn validate_nodes(nodes:&[ViewNode],location:&str)->Result<()>{
    fn visit<'a>(node:&'a ViewNode,location:&str,child:bool,ids:&mut HashSet<&'a String>)->Result<()>{
        let (id,label)=match node {
            ViewNode::Table{id,label,columns,rows}=>{
                if columns.is_empty()||columns.len()>8||rows.len()>64 {
                    return Err(invalid("Invalid structured table size."));
                }
                let mut columns_seen=HashSet::new();
                let mut rows_seen=HashSet::new();
                if columns.iter().any(|c|!segment(&c.id)||!columns_seen.insert(&c.id)||!text(&c.label,120,false))
                    ||rows.iter().any(|r|!segment(&r.id)||!rows_seen.insert(&r.id)||r.cells.len()!=columns.len()||
                      r.cells.iter().any(|cell|!text(cell,512,false))) {
                    return Err(invalid("Invalid structured table cell or identity."));
                }
                (id,label)
            }
            ViewNode::Progress{id,label,..}=>(id,label),
            ViewNode::Button{id,label,command_id,..}=>{
                if child||!route_allowed(location,command_id){return Err(invalid("Unsupported structured view action."));}
                (id,label)
            }
            ViewNode::Checklist{id,label,items}=>{
                let mut seen=HashSet::new();
                if child||!matches!(location,"repo.tab"|"myWork.queue")||items.is_empty()||items.len()>16||
                    items.iter().any(|item|!segment(&item.id)||!seen.insert(&item.id)||!text(&item.label,120,false)){
                    return Err(invalid("Invalid local checklist."));
                }
                (id,label)
            }
            ViewNode::Markdown{id,label,content}=>{
                if !text(content,4096,true)||(content.contains('\r')||content.contains('\t')||content.chars().any(|c|matches!(c,'\u{feff}'|'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{2028}'|'\u{2029}')))||content.split('\n').count()>64||content.split('\n').any(|line|line.len()>512) {
                    return Err(invalid("Invalid bounded Markdown content."));
                }
                (id,label)
            }
            ViewNode::Stack{id,label,children}=>{
                if child||children.is_empty()||children.len()>8{return Err(invalid("Invalid read-only view stack."));}
                (id,label)
            }
        };
        if !segment(id)||!ids.insert(id)||ids.len()>16||!text(label,120,false){return Err(invalid("Invalid structured view node."));}
        if let ViewNode::Stack{children,..}=node {
            for child_node in children {visit(child_node,location,true,ids)?;}
        }
        Ok(())
    }
    if nodes.is_empty()||nodes.len()>16{return Err(invalid("Invalid structured view size."));}
    let mut ids=HashSet::new();
    for node in nodes {visit(node,location,false,&mut ids)?;}
    Ok(())
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Section {
    pub title: String,
    pub items: Vec<Item>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Item {
    pub label: String,
    pub value: String,
}

// An optional field is absent or a string; explicit null is not a v1 value.
fn optional_text<'de, D>(deserializer: D) -> std::result::Result<Option<String>, D::Error>
where D: serde::Deserializer<'de> {
    String::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Version(u32, u32, u32);
fn version(s: &str) -> Result<Version> {
    let parts: Vec<_> = s.split('.').collect();
    if parts.len() != 3 || parts.iter().any(|part| {
        part.is_empty() || (part.len() > 1 && part.starts_with('0'))
            || !part.bytes().all(|b| b.is_ascii_digit())
    }) { return Err(invalid("Expected a stable numeric version (x.y.z).")); }
    let parsed: Vec<u32> = parts.iter().map(|p| p.parse::<u32>())
        .collect::<std::result::Result<_,_>>()
        .map_err(|_| invalid("Version component exceeds limit."))?;
    Ok(Version(parsed[0], parsed[1], parsed[2]))
}
/// An update may never silently reinstall or downgrade a snapshot.
pub(super) fn strictly_newer(current:&str,target:&str)->Result<bool>{
    Ok(version(target)? > version(current)?)
}
#[derive(Debug, Clone, Copy)]
enum Range {
    Exact(Version),
    Bounded(Version, Version),
}
fn range(s: &str) -> Result<Range> {
    if s.len() > 64 { return Err(invalid("Version range exceeds limit.")); }
    if let Some(tail) = s.strip_prefix('^') {
        let v = version(tail)?;
        let upper = if v.0 > 0 {
            v.0.checked_add(1).map(|n| Version(n, 0, 0))
        } else if v.1 > 0 {
            v.1.checked_add(1).map(|n| Version(0, n, 0))
        } else {
            v.2.checked_add(1).map(|n| Version(0, 0, n))
        }.ok_or_else(|| invalid("Version range overflow."))?;
        return Ok(Range::Bounded(v, upper));
    }
    if let Some(rest) = s.strip_prefix(">=") {
        let (min, max) = rest.split_once(" <")
            .ok_or_else(|| invalid("Use >=x.y.z <x.y.z for a bounded range."))?;
        let (lo, hi) = (version(min)?, version(max)?);
        if lo >= hi { return Err(invalid("Invalid version range bounds.")); }
        return Ok(Range::Bounded(lo, hi));
    }
    Ok(Range::Exact(version(s)?))
}
fn includes(r: Range, current: Version) -> bool {
    match r {
        Range::Exact(v) => v == current,
        Range::Bounded(lo, hi) => lo <= current && current < hi,
    }
}
pub fn compatible(manifest: &Manifest, app_version: &str) -> Result<()> {
    // An isolated preview's app version may carry a pre-release/build tag.
    // Compatibility is based on its declared numeric core; manifest ranges
    // themselves remain deliberately restricted and unambiguous.
    let current = version(app_version.split(['-', '+']).next().unwrap_or_default())?;
    if !includes(range(&manifest.engines.git_everything)?, current) {
        return Err(invalid("This extension does not support this GitEverything version."));
    }
    if !includes(range(&manifest.engines.plugin_api)?, API_VERSION) {
        return Err(invalid("This extension needs a different Plugin API version."));
    }
    Ok(())
}

fn segment(s: &str) -> bool {
    !s.is_empty() && s.len() <= 63
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !matches!(s, "con" | "prn" | "aux" | "nul")
        && !(s.len()==4 && (s.starts_with("com")||s.starts_with("lpt"))
             && s.as_bytes()[3].is_ascii_digit())
}
pub fn valid_id(id: &str) -> bool {
    id.split_once('.').is_some_and(|(publisher,name)| segment(publisher) && segment(name))
}
fn text(s: &str, max: usize, multiline: bool) -> bool {
    !s.trim().is_empty() && s.len() <= max
        && s.chars().all(|c| !c.is_control() || (multiline && matches!(c, '\n' | '\t' | '\r')))
        && !s.chars().any(|c| matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
}
fn description(s: Option<&str>) -> bool {
    s.is_none_or(|s| s.is_empty() || text(s, 512, false))
}
fn valid_scope(s: &str) -> bool {
    !s.is_empty() && s.len() <= 128 && s.bytes().all(|b|
        b.is_ascii_alphanumeric() || matches!(b,b'.'|b'_'|b':'|b'-'))
}
const CAPABILITIES: &[&str] = &[
    "ui.contribute", "command.register", "snapshot.read", "diff.read", "worktree.read",
    "repo.crossRead", "forge.read", "checks.read", "draft.create", "findings.createDraft",
    "forge.comment", "forge.approve", "forge.merge", "git.stage", "git.commit",
    "git.destructive", "ai.run", "ai.sendContext", "http.request", "process.launch",
    "native.adapter", "background.events", "notification", "storage.own",
];

pub fn parse(input: &str) -> Result<Manifest> { parse_inner(input,false) }
// Existing immutable snapshots may load the exact retired inert descriptor
// ONLY for listing, collision detection and exact uninstall. No new preview.
pub(super) fn parse_stored(input:&str)->Result<Manifest>{parse_inner(input,true)}
pub(super) fn retired_descriptor(m:&Manifest)->bool{
    m.is_harness_descriptor()&&m.contributes.agent_adapters.as_deref().is_some_and(|a|a.len()==1&&a[0].provider=="python")
}
fn parse_inner(input: &str, stored:bool) -> Result<Manifest> {
    if input.len() > MAX_MANIFEST { return Err(invalid("Manifest exceeds 128 KiB.")); }
    // serde's struct deserializer rejects duplicated known keys and unknown
    // fields; do not deserialize through Value, which silently overwrites keys.
    let m: Manifest = serde_json::from_str(input)
        .map_err(|_| invalid("Malformed or unsupported manifest fields."))?;
    if !matches!(m.schema_version,1|2) { return Err(invalid("Unsupported manifest schema version.")); }
    if !valid_id(&m.id) || !segment(&m.publisher)
        || m.id.split_once('.').map(|(p,_)|p) != Some(m.publisher.as_str())
        || !text(&m.display_name,120,false) || m.publisher == "giteverything"
    { return Err(invalid("Invalid or reserved extension publisher, ID, or display name.")); }
    version(&m.version)?;
    range(&m.engines.git_everything)?;
    range(&m.engines.plugin_api)?;
    if m.runtime.kind != "declarative" {
        return Err(invalid("This preview supports only declarative extensions without executable entries."));
    }
    if !m.activation_events.is_empty() {
        return Err(invalid("Activation events are not supported in this preview."));
    }
    if m.permissions.len()>32 { return Err(invalid("Too many requested permissions.")); }
    let mut permissions=HashSet::new();
    for p in &m.permissions {
        if !CAPABILITIES.contains(&p.capability.as_str()) || !valid_scope(&p.scope)
            || !permissions.insert((&p.capability,&p.scope)) {
            return Err(invalid("Unknown, invalid, or duplicate permission request."));
        }
    }
    let c=&m.contributes;
    if m.is_harness_descriptor() {
        // Dedicated schema; never mixed with executable permissions, review
        // prompts or dashboards. A declared profile digest is NOT a verified
        // signer, paired endpoint or authorization.
        if !m.permissions.is_empty()||!c.review_profiles.is_empty()||!c.views.is_empty()||c.themes.is_some() {
            return Err(invalid("Harness descriptor packages cannot declare permissions or other contributions."));
        }
        let [adapter]=c.agent_adapters.as_deref().unwrap_or_default() else {
            return Err(invalid("Declare exactly one Harness adapter."));
        };
        let mut capabilities=HashSet::new();
        if !segment(&adapter.id)||!(matches!(adapter.provider.as_str(),"opencode"|"pi")||(stored&&adapter.provider=="python"))
            ||version(&adapter.provider_version).is_err()||adapter.protocol_version!=1
            ||adapter.transport!="local-companion"||adapter.declared_profile_sha256.len()!=64
            ||!adapter.declared_profile_sha256.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
            ||adapter.capabilities.is_empty()||adapter.capabilities.len()>HARNESS_CAPABILITIES.len()
            ||adapter.capabilities.iter().any(|cap|!HARNESS_CAPABILITIES.contains(&cap.as_str())||!capabilities.insert(cap)) {
            return Err(invalid("Invalid inert Harness adapter descriptor."));
        }
        return Ok(m);
    }
    if c.agent_adapters.is_some() { return Err(invalid("Harness descriptors require manifest schema version 2.")); }
    if let Some(themes)=&c.themes {
        // Resource-only, zero-authority packages cannot hide a different
        // contribution or permission behind appearance customization.
        if themes.is_empty()||themes.len()>8||!m.permissions.is_empty()||!c.review_profiles.is_empty()||!c.views.is_empty(){
            return Err(invalid("Theme resources require a resource-only declarative package."));
        }
        let mut theme_ids=HashSet::new();
        for theme in themes {
            let t=&theme.tokens;
            if theme.resource_version!=1||!segment(&theme.id)||!theme_ids.insert(&theme.id)||!text(&theme.title,120,false)
                ||!super::theme_tokens::valid_palette(&theme.mode,&t.primary,&t.primary_foreground,&t.accent,&t.ring) {
                return Err(invalid("Invalid theme resource version, identity, tokens, or contrast."));
            }
        }
        return Ok(m);
    }
    if c.review_profiles.len()>16 || c.views.len()>16 {
        return Err(invalid("Too many declarative contributions."));
    }
    let mut ids=HashSet::new();
    for p in &c.review_profiles {
        if !segment(&p.id) || !ids.insert(("reviewProfile",p.id.as_str()))
            || !text(&p.title,120,false) || !description(p.description.as_deref())
            || !text(&p.prompt,16*1024,true) {
            return Err(invalid("Invalid or duplicate review profile."));
        }
    }
    for v in &c.views {
        if !segment(&v.id) || !ids.insert(("view",v.id.as_str()))
            || !text(&v.title,120,false) || !description(v.description.as_deref())
            || !matches!(v.location.as_str(),"repo.tab"|"myWork.queue"|"repo.changes"|"repo.history"|"repo.worktrees"|"mr.conversation"|"mr.diff"|"mr.review"|"myWork.issues") {
            return Err(invalid("Invalid or unsupported declarative view."));
        }
        match (v.kind.as_str(),&v.sections,&v.nodes) {
            ("dashboard",Some(sections),None) if !sections.is_empty()&&sections.len()<=8=>{
                for section in sections {
                    if !text(&section.title,120,false)||section.items.is_empty()||section.items.len()>16
                       ||section.items.iter().any(|item|!text(&item.label,120,false)||!text(&item.value,512,false)){
                        return Err(invalid("Invalid dashboard text or size."));
                    }
                }
            }
            ("structured",None,Some(nodes))=>validate_nodes(nodes,&v.location)?,
            _=>return Err(invalid("Invalid or unsupported declarative view fields.")),
        }
    }
    if c.review_profiles.is_empty() && c.views.is_empty() {
        return Err(invalid("Add at least one supported declarative contribution."));
    }
    Ok(m)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use serde_json::{json, Value};

    pub(crate) fn valid_manifest() -> serde_json::Value {
        json!({
            "schemaVersion":1,"id":"example.preview","publisher":"example","displayName":"Preview",
            "version":"1.0.0","engines":{"gitEverything":">=0.14.0 <1.0.0","pluginApi":"^1.0.0"},
            "runtime":{"kind":"declarative"},"activationEvents":[],"permissions":[],
            "contributes":{"reviewProfiles":[{"id":"review","title":"Review","prompt":"Read only."}],
            "views":[{"id":"dashboard","title":"Dashboard","location":"repo.tab","kind":"dashboard",
                "sections":[{"title":"Status","items":[{"label":"Proof","value":"Synthetic"}]}]}]}
        })
    }
    pub(crate) fn theme_manifest() -> Value {
        let mut m=valid_manifest();
        m["contributes"]=json!({"themes":[{"resourceVersion":1,"id":"ocean","title":"Neutral ocean",
            "mode":"light","tokens":{"primary":"#24518B","primaryForeground":"#FFFFFF","accent":"#E4EFFA","ring":"#376DA1"}}]});
        m
    }
    #[test]
    fn theme_resources_are_versioned_bounded_resource_only_no_authority(){
        let valid=theme_manifest();
        let parsed=parse(&valid.to_string()).unwrap();
        assert_eq!(parsed.contributes.themes.unwrap()[0].id,"ocean");
        assert!(parse(&valid_manifest().to_string()).unwrap().contributes.themes.is_none());
        for (field,value) in [
            ("resourceVersion",json!(2)),("mode",json!("system")),("title",json!("\u{202e}hidden")),
            ("tokens",json!({"primary":"url(https://invalid)","primaryForeground":"#FFFFFF","accent":"#E4EFFA","ring":"#376DA1"})),
            ("tokens",json!({"primary":"#FFFFFF","primaryForeground":"#FFFFFF","accent":"#E4EFFA","ring":"#376DA1"})),
            ("css",json!("body{display:none}")),
        ]{
            let mut m=valid.clone();m["contributes"]["themes"][0][field]=value;
            assert!(parse(&m.to_string()).is_err());
        }
        for value in [json!(null),json!([]),json!([valid["contributes"]["themes"][0].clone(),valid["contributes"]["themes"][0].clone()])]{
            let mut m=valid.clone();m["contributes"]["themes"]=value;
            assert!(parse(&m.to_string()).is_err());
        }
        let mut mix=valid.clone();mix["contributes"]["views"]=valid_manifest()["contributes"]["views"].clone();
        assert!(parse(&mix.to_string()).is_err());
        let mut permission=valid.clone();permission["permissions"]=json!([{"capability":"snapshot.read","scope":"activeRepo"}]);
        assert!(parse(&permission.to_string()).is_err());
        let mut v2=descriptor_manifest();v2["contributes"]["themes"]=valid["contributes"]["themes"].clone();
        assert!(parse(&v2.to_string()).is_err());
    }
    pub(crate) fn descriptor_manifest() -> Value {
        serde_json::from_str(include_str!("../../../examples/plugins/harness-descriptor/manifest.json")).unwrap()
    }
    #[test] fn versioned_harness_descriptor_is_inert_and_strict() {
        let m=descriptor_manifest();
        let parsed=parse(&m.to_string()).unwrap();
        assert!(parsed.is_harness_descriptor());
        assert_eq!(parsed.contributes.agent_adapters.unwrap()[0].provider,"opencode");
        {
            let provider="pi";
            let mut p=m.clone();p["contributes"]["agentAdapters"][0]["provider"]=json!(provider);
            assert!(parse(&p.to_string()).is_ok());
        }
        let mut retired=m.clone();retired["contributes"]["agentAdapters"][0]["provider"]=json!("python");
        assert!(parse(&retired.to_string()).is_err());
        assert!(retired_descriptor(&parse_stored(&retired.to_string()).unwrap()));
        let mut unsafe_retired=retired.clone();unsafe_retired["contributes"]["agentAdapters"][0]["endpoint"]=json!("local");
        assert!(parse_stored(&unsafe_retired.to_string()).is_err());
        let mut bad=m.clone();bad["schemaVersion"]=json!(1);assert!(parse(&bad.to_string()).is_err());
        let mut bad=m.clone();bad["contributes"]["agentAdapters"]=Value::Null;assert!(parse(&bad.to_string()).is_err());
        let mut bad=m.clone();bad["contributes"]["agentAdapters"]=json!([]);assert!(parse(&bad.to_string()).is_err());
        let mut bad=m.clone();bad["contributes"]["views"]=valid_manifest()["contributes"]["views"].clone();assert!(parse(&bad.to_string()).is_err());
        let mut bad=m.clone();bad["permissions"]=json!([{"capability":"ai.run","scope":"activeRepo"}]);assert!(parse(&bad.to_string()).is_err());
        for (key,value) in [
            ("provider",json!("codex")),("providerVersion",json!("latest")),("protocolVersion",json!(2)),
            ("transport",json!("http")),("declaredProfileSha256",json!("A".repeat(64))),
            ("capabilities",json!(["sendMessage","sendMessage"])),("capabilities",json!(["process.launch"])),
            ("capabilities",json!([])),("endpoint",json!("http://localhost:1234")),("binPath",json!("/bin/sh")),
            ("credentials",json!("fake")),("enabled",json!(true))] {
            let mut bad=m.clone();bad["contributes"]["agentAdapters"][0][key]=value;
            assert!(parse(&bad.to_string()).is_err(),"{key}");
        }
        let mut v1=valid_manifest();v1["contributes"]["agentAdapters"]=json!([]);assert!(parse(&v1.to_string()).is_err());
    }
    #[test] fn mywork_static_dashboard_location_is_exact_and_inert() {
        let sample=include_str!("../../../examples/plugins/mywork-dashboard/manifest.json");
        let parsed=parse(sample).unwrap();
        assert_eq!(parsed.schema_version,1);
        assert_eq!(parsed.contributes.views.len(),1);
        assert_eq!(parsed.contributes.views[0].location,"myWork.queue");
        assert_eq!(parsed.contributes.views[0].kind,"dashboard");
        assert!(parsed.permissions.is_empty()&&parsed.activation_events.is_empty());
        assert!(compatible(&parsed,"0.14.0").is_ok());
        let mut both=valid_manifest();
        let work=serde_json::from_str::<Value>(sample).unwrap()["contributes"]["views"][0].clone();
        both["contributes"]["views"].as_array_mut().unwrap().push(work.clone());
        assert_eq!(parse(&both.to_string()).unwrap().contributes.views.len(),2);
        for location in ["mywork.queue","myWork.tab","mr.tab","repo.toolbar","commandPalette"] {
            let mut bad=both.clone();bad["contributes"]["views"][1]["location"]=json!(location);
            assert!(parse(&bad.to_string()).is_err(),"{location}");
        }
        for (key,value) in [("kind",json!("queue-provider")),("handler",json!("run")),("url",json!("https://example.invalid")),("query",json!({"account":"all"}))] {
            let mut bad=both.clone();bad["contributes"]["views"][1][key]=value;
            assert!(parse(&bad.to_string()).is_err(),"{key}");
        }
        let mut duplicate=both.clone();duplicate["contributes"]["views"][1]["id"]=json!("dashboard");
        assert!(parse(&duplicate.to_string()).is_err());
        let mut descriptor=descriptor_manifest();descriptor["contributes"]["views"]=json!([work]);
        assert!(parse(&descriptor.to_string()).is_err());
    }
    #[test] fn structured_view_nodes_and_routes_are_exact_and_bounded() {
        let source=include_str!("../../../examples/plugins/structured-dashboard/manifest.json");
        let m:Value=serde_json::from_str(source).unwrap();
        let parsed=parse(source).unwrap();
        assert!(parsed.permissions.is_empty()&&parsed.activation_events.is_empty());
        assert_eq!(parsed.contributes.views.len(),2);
        assert_eq!(parsed.contributes.views[0].nodes.as_ref().unwrap().len(),4);
        assert!(parsed.contributes.views[0].sections.is_none());
        assert!(parse(&valid_manifest().to_string()).is_ok());
        let original=serde_json::to_value(parse(&valid_manifest().to_string()).unwrap()).unwrap();
        assert!(original["contributes"]["views"][0].get("nodes").is_none());
        for (path,value) in [
            ("/contributes/views/0/nodes/0/type",json!("html")),
            ("/contributes/views/0/nodes/0/rows/0/cells",json!(["wrong"])),
            ("/contributes/views/0/nodes/0/rows/0/cells/0",json!("é".repeat(257))),
            ("/contributes/views/0/nodes/1/value",json!(101)),
            ("/contributes/views/0/nodes/1/value",json!(0.5)),
            ("/contributes/views/0/nodes/1/value",json!("50")),
            ("/contributes/views/0/nodes/2/enabled",json!("true")),
            ("/contributes/views/0/nodes/2/commandId",json!("myWork.mine")),
            ("/contributes/views/0/nodes/2/commandId",json!("https://example.invalid")),
            ("/contributes/views/1/nodes/1/commandId",json!("repo.history"))]{
            let mut bad=m.clone();*bad.pointer_mut(path).unwrap()=value;
            assert!(parse(&bad.to_string()).is_err(),"{path}");
        }
        let mut bad=m.clone();bad["contributes"]["views"][0]["nodes"][2]["handler"]=json!("execute");
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=m.clone();bad["contributes"]["views"][0]["sections"]=Value::Null;
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=m.clone();bad["contributes"]["views"][0]["sections"]=json!([]);
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=m.clone();bad["contributes"]["views"][0]["nodes"][1]["id"]=json!("steps");
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=m.clone();let row=bad["contributes"]["views"][0]["nodes"][0]["rows"][0].clone();
        bad["contributes"]["views"][0]["nodes"][0]["rows"].as_array_mut().unwrap().push(row);
        assert!(parse(&bad.to_string()).is_err());
        assert!(compatible(&parsed,"0.14.0").is_ok());
    }
    #[test] fn checklist_is_bounded_strict_and_active_only() {
        let source=include_str!("../../../examples/plugins/local-checklist/manifest.json");
        assert!(parse(source).is_ok());
        let original:Value=serde_json::from_str(source).unwrap();
        for items in [json!([]),json!([{"id":"a","label":"A","checked":"true"}]),
            json!([{"id":"a","label":"A","checked":false,"handler":"run"}]),
            json!([{"id":"a","label":"A","checked":false},{"id":"a","label":"B","checked":true}]),
            json!((0..17).map(|i|json!({"id":format!("i{i}"),"label":"Item","checked":false})).collect::<Vec<_>>())] {
            let mut bad=original.clone();
            bad["contributes"]["views"][0]["nodes"][0]["items"]=items;
            assert!(parse(&bad.to_string()).is_err());
        }
        let mut passive=original.clone();
        passive["contributes"]["views"][0]["location"]=json!("mr.review");
        assert!(parse(&passive.to_string()).is_err());
        let mut nested=original;
        let item=nested["contributes"]["views"][0]["nodes"][0].clone();
        nested["contributes"]["views"][0]["nodes"]=json!([{"type":"stack","id":"group","label":"Group","children":[item]}]);
        assert!(parse(&nested.to_string()).is_err());
    }
    #[test] fn markdown_and_stack_are_read_only_bounded_and_shared_fixture_parity() {
        let source=include_str!("../../../examples/plugins/markdown-stack-guide/manifest.json");
        let m:Value=serde_json::from_str(source).unwrap();
        let parsed=parse(source).unwrap();
        assert!(parsed.permissions.is_empty()&&parsed.activation_events.is_empty());
        assert_eq!(parsed.contributes.views.len(),3);
        let serialized=serde_json::to_value(&parsed).unwrap();
        assert_eq!(serialized["contributes"]["views"],m["contributes"]["views"]);
        assert!(parse(include_str!("../../../examples/plugins/structured-dashboard/manifest.json")).is_ok());
        fn progress(id:&str)->Value{json!({"type":"progress","id":id,"label":"Progress","value":50})}
        fn stack(id:&str,children:Vec<Value>)->Value{json!({"type":"stack","id":id,"label":"Group","children":children})}
        fn markdown(content:&str)->Value{json!({"type":"markdown","id":"notes","label":"Notes","content":content})}
        let button=json!({"type":"button","id":"action","label":"Open","commandId":"repo.history","enabled":true});
        let mut literal=m.clone();literal["contributes"]["views"][0]["nodes"]=json!([markdown("<script src=x></script> [link](https://example.invalid) ![img](https://example.invalid/x)")]);
        assert!(parse(&literal.to_string()).is_ok());
        let mut legacy=m.clone();legacy["contributes"]["views"][0]["nodes"]=json!([{"type":"progress","id":"p","label":"a\u{feff}b","value":50},{"type":"table","id":"t","label":"a\u{feff}b","columns":[{"id":"c","label":"a\u{feff}b"}],"rows":[{"id":"r","cells":["a\u{feff}b"]}]}]);
        assert!(parse(&legacy.to_string()).is_ok());
        let mut invalid_nodes=vec![
            vec![markdown("")],vec![markdown(" \n ")],vec![markdown("a\u{0000}b")],vec![markdown("a\tb")],
            vec![markdown("a\rb")],vec![markdown("a\u{202e}b")],vec![markdown("a\u{feff}b")],vec![markdown("a\u{061c}b")],vec![markdown("a\u{200e}b")],vec![markdown("a\u{200f}b")],vec![markdown("a\u{2028}b")],vec![markdown("a\u{2029}b")],vec![markdown(&"é".repeat(257))],
            vec![markdown(&vec!["x";65].join("\n"))],vec![markdown(&vec!["x".repeat(512);10].join("\n"))],
            vec![stack("group",vec![])],vec![stack("group",vec![button.clone()])],
            vec![stack("group",vec![stack("nested",vec![progress("p")])])],
            vec![stack("group",(0..9).map(|i|progress(&format!("p{i}"))).collect())],
            vec![stack("same",vec![progress("same")])],vec![stack("g",vec![progress("p")]),progress("p")],
            vec![stack("g1",(0..8).map(|i|progress(&format!("a{i}"))).collect()),stack("g2",(0..8).map(|i|progress(&format!("b{i}"))).collect())]
        ];
        let mut unknown=markdown("x");unknown["url"]=json!("https://example.invalid");invalid_nodes.push(vec![unknown]);
        for nodes in invalid_nodes {
            let mut bad=m.clone();bad["contributes"]["views"][0]["nodes"]=json!(nodes);
            assert!(parse(&bad.to_string()).is_err());
        }
        let mut passive=m;passive["contributes"]["views"][2]["nodes"]=json!([stack("g",vec![button])]);
        assert!(parse(&passive.to_string()).is_err());
    }
    #[test] fn manifest_v1_support_and_bounds() {
        let v=valid_manifest(); let m=parse(&v.to_string()).unwrap();
        assert!(compatible(&m,"0.15.111-preview.1").is_ok());
        assert!(compatible(&m,"1.0.0").is_err());
        assert!(compatible(&m,"0.13.9").is_err());
        for path in ["example../x","example.foo.bar","other.foo","giteverything.foo"] {
            let mut bad=v.clone(); bad["id"]=json!(path);
            assert!(parse(&bad.to_string()).is_err());
        }
        for k in ["wasm-component","trusted-native","node"] {
            let mut bad=v.clone(); bad["runtime"]["kind"]=json!(k);
            assert!(parse(&bad.to_string()).is_err());
        }
        let mut bad=v.clone(); bad["runtime"]["entry"]=json!("../evil.sh");
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=v.clone(); bad["runtime"]["entry"]=Value::Null;
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=v.clone(); bad["contributes"]["reviewProfiles"][0]["description"]=Value::Null;
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=v.clone(); bad["contributes"]["commands"]=json!([]);
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=v.clone(); bad["permissions"]=json!([{"capability":"secret.read","scope":"global"}]);
        assert!(parse(&bad.to_string()).is_err());
        let mut bad=v.clone(); bad["engines"]["pluginApi"]=json!("*");
        assert!(parse(&bad.to_string()).is_err());
        let duplicate=v.to_string().replacen("\"schemaVersion\":1", "\"schemaVersion\":1,\"schemaVersion\":1",1);
        assert!(parse(&duplicate).is_err());
        let mut bad=v.clone(); bad["contributes"]["reviewProfiles"][0]["prompt"]=json!("x".repeat(16*1024+1));
        assert!(parse(&bad.to_string()).is_err());
    }
    #[test]
    fn passive_view_slots_accept_only_typed_read_only_controls(){
        for location in ["repo.changes","repo.history","repo.worktrees","mr.conversation","mr.diff","mr.review","myWork.issues"]{
            let mut m=valid_manifest();m["contributes"]["views"][0]["location"]=json!(location);
            assert!(parse(&m.to_string()).is_ok());
            let view=&mut m["contributes"]["views"][0];view["kind"]=json!("structured");
            view.as_object_mut().unwrap().remove("sections");
            view["nodes"]=json!([{"id":"progress","type":"progress","label":"Fixture","value":50}]);
            assert!(parse(&m.to_string()).is_ok());
            m["contributes"]["views"][0]["nodes"]=json!([{"id":"action","type":"button","label":"Navigate","enabled":true,"commandId":"repo.changes"}]);
            assert!(parse(&m.to_string()).is_err());
            m["contributes"]["views"][0]["nodes"][0]["commandId"]=json!("myWork.mine");
            assert!(parse(&m.to_string()).is_err());
        }
        let mut m=valid_manifest();m["contributes"]["views"][0]["location"]=json!("arbitrary.panel");assert!(parse(&m.to_string()).is_err());
    }

}
