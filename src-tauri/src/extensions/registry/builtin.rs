//! Immutable compiled host features. No grants or executable paths are stored.
use super::*;

#[derive(Clone, Copy)]
struct Descriptor {
    id: &'static str,
    name: &'static str,
    capabilities: &'static [&'static str],
}
const BUILTINS: &[Descriptor] = &[
    Descriptor { id:"ge.code-navigation.typescript", name:"JavaScript / TypeScript Navigation",
        capabilities:&["diff.goToDefinition","diff.findReferences","diff.peekSymbols"] },
    Descriptor { id:"ge.repo-tasks", name:"Repository Tasks",
        capabilities:&["repo.tools.tasks","app.palette.runTask"] },
    Descriptor { id:"ge.project.node", name:"Node Project Tools",
        capabilities:&["project.node.discover"] },
    Descriptor { id:"ge.project.maven", name:"Maven Project Tools", capabilities:&["project.maven.discover"] },
    Descriptor { id:"ge.project.gradle", name:"Gradle Project Tools", capabilities:&["project.gradle.discover"] },
    Descriptor { id:"ge.project.cargo", name:"Rust / Cargo Project Tools", capabilities:&["project.cargo.discover"] },
    Descriptor { id:"ge.project.python", name:"Python Project Tools", capabilities:&["project.python.discover"] },
    Descriptor { id:"ge.project.go", name:"Go Project Tools", capabilities:&["project.go.discover"] },
    Descriptor { id:"ge.project.dotnet", name:".NET Project Tools", capabilities:&["project.dotnet.discover"] },
    Descriptor { id:"ge.project.swift", name:"Swift Project Tools", capabilities:&["project.swift.discover"] },
    Descriptor { id:"ge.project.composer", name:"PHP / Composer Project Tools", capabilities:&["project.composer.discover"] },
    Descriptor { id:"ge.project.ruby", name:"Ruby Project Tools", capabilities:&["project.ruby.discover"] },
    Descriptor { id:"ge.project.cmake", name:"CMake Project Tools", capabilities:&["project.cmake.discover"] },
    Descriptor { id:"ge.project.make", name:"Make Project Tools", capabilities:&["project.make.discover"] },
    Descriptor { id:"ge.repo-terminal", name:"Terminal", capabilities:&["repo.terminal.interactive"] },

];
fn descriptor(id:&str)->Option<Descriptor>{BUILTINS.iter().copied().find(|d|d.id==id)}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all="camelCase")]
pub struct BuiltinEntry {
    id:&'static str, display_name:&'static str, version:String, digest:String,
    source:&'static str, built_in:bool, enabled:bool, epoch:u64, capabilities:&'static [&'static str],
}
#[derive(Debug, Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct BuiltinToggle {
    id:String, version:String, expected_digest:String, expected_epoch:u64,
}
impl BuiltinToggle {
    pub(crate) fn is_terminal(&self)->bool{self.id=="ge.repo-terminal"}
}
fn entry(d:Descriptor,r:&Registry,version:&str)->BuiltinEntry {
    // Descriptor identity bound to release, not a binary signature or grant.
    let bytes=serde_json::to_vec(&(1,d.id,d.name,d.capabilities,version)).expect("fixed descriptor");
    let digest=ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref()
        .iter().map(|b|format!("{b:02x}")).collect::<String>();
    BuiltinEntry{id:d.id,display_name:d.name,version:version.into(),digest,source:"builtin",built_in:true,
        enabled:!r.builtin_disabled.iter().any(|id|id==d.id),epoch:r.builtin_epoch,capabilities:d.capabilities}
}
pub(super) fn validate_preferences(r:&Registry)->Result<()> {
    if r.developer_mode || !r.packages.is_empty() || r.builtin_disabled.len()>BUILTINS.len() ||
        r.builtin_epoch>9_007_199_254_740_991 || r.builtin_disabled.iter().any(|id|descriptor(id).is_none()) ||
        r.builtin_disabled.iter().collect::<HashSet<_>>().len()!=r.builtin_disabled.len() {
        return Err(invalid("Invalid built-in preferences."));
    }
    Ok(())
}
impl Store {
    fn builtin_store(&self)->Self{
        Self{app_data:self.app_data.clone(),app_version:self.app_version.clone(),
            compatibility_version:self.compatibility_version.clone(),namespace:Namespace::Builtin}
    }
    pub(super) fn with_builtins(&self,mut state:RegistryState)->RegistryState {
        // Unreadable preferences never imply defaults; external registry remains independent.
        state.built_ins=self.builtin_store().read().ok().map(|r|
            BUILTINS.iter().map(|d|entry(*d,&r,&self.app_version)).collect());
        state
    }
    pub(crate) fn builtin_enabled_epoch(&self,id:&str)->Result<u64>{
        let d=descriptor(id).ok_or_else(||invalid("Unknown built-in extension."))?;
        let r=self.builtin_store().read()?;
        let e=entry(d,&r,&self.app_version);
        if !e.enabled{return Err(invalid("Built-in extension is disabled."))}
        Ok(e.epoch)
    }
    /// Read once so a multi-provider activation cannot combine preferences
    /// from different epochs. The caller supplies a fixed native ID list.
    pub(crate) fn enabled_builtin_set(&self,ids:&'static [&'static str])->Result<(u64,Vec<&'static str>)>{
        let r=self.builtin_store().read()?;
        let mut enabled=Vec::new();
        for id in ids {let d=descriptor(id).ok_or_else(||invalid("Unknown built-in extension."))?;
            if entry(d,&r,&self.app_version).enabled{enabled.push(d.id);}}
        Ok((r.builtin_epoch,enabled))
    }
    pub fn set_builtin_enabled(&self,identity:BuiltinToggle,enabled:bool)->Result<RegistryState>{
        let d=descriptor(&identity.id).ok_or_else(||invalid("Unknown built-in extension."))?;
        self.builtin_store().mutate(|r|{
            let actual=entry(d,r,&self.app_version);
            if identity.version!=actual.version||identity.expected_digest!=actual.digest||
                identity.expected_epoch!=actual.epoch{
                return Err(invalid("Built-in extension changed; refresh before continuing."));
            }
            if actual.enabled!=enabled{
                r.builtin_epoch=r.builtin_epoch.checked_add(1).ok_or_else(||invalid("Built-in revision exhausted."))?;
                r.builtin_disabled.retain(|id|id!=d.id);
                if !enabled{r.builtin_disabled.push(d.id.into());}
            }
            Ok(())
        })?;
        self.list()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn identity(e:&BuiltinEntry)->BuiltinToggle{
        BuiltinToggle{id:e.id.into(),version:e.version.clone(),expected_digest:e.digest.clone(),expected_epoch:e.epoch}
    }
    #[test]
    fn default_exact_toggle_persists_without_developer_mode(){
        let dir=tempfile::tempdir().unwrap();
        let path=fs::canonicalize(dir.path()).unwrap();
        let store=Store::new(path.clone(),"0.15.0".into(),"0.15.0".into());
        let default=store.list().unwrap();assert!(!default.developer_mode);
        let rows=default.built_ins.unwrap();assert_eq!(rows.len(),15);
        assert!(rows.iter().all(|r|r.enabled));assert_eq!(rows[0].digest.len(),64);
        let disabled=store.set_builtin_enabled(identity(&rows[0]),false).unwrap().built_ins.unwrap();
        assert!(!disabled[0].enabled);assert!(disabled[1].enabled);
        assert!(disabled.iter().filter(|v|v.id.starts_with("ge.project.")).all(|v|v.enabled));
        assert!(store.set_builtin_enabled(identity(&rows[0]),true).is_err());
        let updated=Store::new(path,"0.15.1".into(),"0.15.1".into());
        let updated_rows=updated.list().unwrap().built_ins.unwrap();
        assert!(!updated_rows[0].enabled);assert_ne!(updated_rows[0].digest,disabled[0].digest);
        assert!(updated.set_builtin_enabled(identity(&disabled[0]),true).is_err());
        assert!(updated.set_builtin_enabled(identity(&updated_rows[0]),true).unwrap().built_ins.unwrap()[0].enabled);
    }
    #[test]
    fn malformed_preferences_fail_closed_independent_of_external_registry(){
        let dir=tempfile::tempdir().unwrap();
        let store=Store::new(fs::canonicalize(dir.path()).unwrap(),"0.15.0".into(),"0.15.0".into());
        let builtin=store.builtin_store();
        builtin.directory(true).unwrap();fs::write(builtin.path(),b"{}").unwrap();
        assert!(store.list().unwrap().built_ins.is_none());
    }
}
