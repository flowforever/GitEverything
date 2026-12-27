//! Preview manifest: strict v1, inert review prompts and host-controlled
//! dashboard text only. Unsupported runtime/contribution fields fail closed.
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
}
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
    pub sections: Vec<Section>,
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

pub fn parse(input: &str) -> Result<Manifest> {
    if input.len() > MAX_MANIFEST { return Err(invalid("Manifest exceeds 128 KiB.")); }
    // serde's struct deserializer rejects duplicated known keys and unknown
    // fields; do not deserialize through Value, which silently overwrites keys.
    let m: Manifest = serde_json::from_str(input)
        .map_err(|_| invalid("Malformed or unsupported manifest fields."))?;
    if m.schema_version != 1 { return Err(invalid("Unsupported manifest schema version.")); }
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
            || v.location!="repo.tab" || v.kind!="dashboard"
            || v.sections.is_empty() || v.sections.len()>8 {
            return Err(invalid("Invalid or unsupported declarative dashboard."));
        }
        for section in &v.sections {
            if !text(&section.title,120,false) || section.items.is_empty() || section.items.len()>16
                || section.items.iter().any(|item| !text(&item.label,120,false) || !text(&item.value,512,false)) {
                return Err(invalid("Invalid dashboard text or size."));
            }
        }
    }
    if c.review_profiles.is_empty() && c.views.is_empty() {
        return Err(invalid("Add at least one supported declarative contribution."));
    }
    Ok(m)
}

#[cfg(test)]
mod tests {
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
}
