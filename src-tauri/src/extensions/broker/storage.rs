//! Private persistent JSON storage for the exact immutable package namespace.
//! Only the broker derives namespace keys and calls these methods, after a
//! checked own-storage grant. No plugin-selected path, Core settings access,
//! cross-package read, migration, or implicit permission.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs::{self, Metadata, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};

use super::{exact_hex, fail, BrokerResult, ErrorCode};
use crate::extensions::package;

const DIR: &str = "extension-broker-storage-v1";
const MAX_BYTES: usize = 256 * 1024;
const MAX_VALUE: usize = 16 * 1024;
const MAX_KEYS: usize = 128;
const MAX_DEPTH: usize = 32;
const MAX_NODES: usize = 2048;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Document {
    schema_version: u32,
    values: BTreeMap<String, Value>,
}

fn invalid(message:&'static str)->super::BrokerError{
    fail(ErrorCode::InvalidInput,message)
}
fn internal()->super::BrokerError{
    fail(ErrorCode::Internal,"Private extension storage is unavailable.")
}
fn quota()->super::BrokerError{
    fail(ErrorCode::RateLimited,"Private extension storage quota exceeded.")
}
fn schema_conflict()->super::BrokerError{
    fail(ErrorCode::Conflict,"Stored schema version differs; an explicit migration is required.")
}
fn check_schema(schema:u32)->BrokerResult<()>{
    if schema==0||schema>1_000_000{return Err(invalid("Invalid storage schema version."));}
    Ok(())
}
fn check_key(key:&str)->BrokerResult<()>{
    if key.is_empty()||key.len()>128||key=="."||key==".."
        ||!key.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'_'|b'-')){
        return Err(invalid("Invalid private storage key."));
    }
    Ok(())
}
fn check_value(value:&Value)->BrokerResult<()>{
    // Preflight an in-memory value before serializing; a malicious caller
    // cannot trigger an unbounded traversal/serialization allocation.
    fn walk(value:&Value,depth:usize,nodes:&mut usize,bytes:&mut usize)->BrokerResult<()>{
        *nodes+=1;
        if depth>MAX_DEPTH||*nodes>MAX_NODES{return Err(quota());}
        *bytes=bytes.saturating_add(4);
        match value {
            Value::String(s)=>*bytes=bytes.saturating_add(s.len()),
            Value::Array(items)=>{for v in items{walk(v,depth+1,nodes,bytes)?;}},
            Value::Object(items)=>{
                for (k,v) in items{
                    *bytes=bytes.saturating_add(k.len());
                    if *bytes>MAX_VALUE{return Err(quota());}
                    walk(v,depth+1,nodes,bytes)?;
                }
            },
            Value::Number(_)=>*bytes=bytes.saturating_add(24),
            Value::Null|Value::Bool(_)=>{},
        }
        if *bytes>MAX_VALUE{return Err(quota());}
        Ok(())
    }
    let mut nodes=0;let mut bytes=0;
    walk(value,0,&mut nodes,&mut bytes)?;
    if serde_json::to_vec(value).map_err(|_|internal())?.len()>MAX_VALUE{return Err(quota());}
    Ok(())
}
fn validate(doc:&Document)->BrokerResult<()>{
    check_schema(doc.schema_version)?;
    if doc.values.len()>MAX_KEYS{return Err(quota());}
    for (key,value) in &doc.values{check_key(key)?;check_value(value)?;}
    Ok(())
}
fn private_dir(meta:&Metadata)->bool{
    if !package::plain_dir(meta){return false;}
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        // SAFETY: geteuid takes no arguments and returns the current process's
        // effective user id; no filesystem/permission side effect.
        if meta.mode()&0o077!=0||meta.uid()!=unsafe{libc::geteuid()}{return false;}
    }
    true
}
fn private_file(meta:&Metadata)->bool{
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        package::plain_file(meta)&&meta.mode()&0o077==0&&meta.uid()==unsafe{libc::geteuid()}
    }
    #[cfg(not(unix))]
    {package::plain_file(meta)}
}

pub(super) struct Storage{
    app_data:PathBuf,
}
impl Storage{
    pub(super) fn new(app_data:PathBuf)->Self{Self{app_data}}
    fn dir(&self)->PathBuf{self.app_data.join(DIR)}
    fn path(&self,namespace:&str)->BrokerResult<PathBuf>{
        if !exact_hex(namespace,64){return Err(invalid("Invalid private storage namespace."));}
        Ok(self.dir().join(format!("{namespace}.json")))
    }
    fn directory(&self,create:bool)->BrokerResult<bool>{
        if create{fs::create_dir_all(&self.app_data).map_err(|_|internal())?;}
        match fs::symlink_metadata(&self.app_data){
            Ok(meta) if package::plain_dir(&meta)=>{},
            Err(e) if e.kind()==std::io::ErrorKind::NotFound&&!create=>return Ok(false),
            _=>return Err(internal()),
        }
        let dir=self.dir();
        if create{
            #[cfg(unix)] let mut builder=fs::DirBuilder::new();
            #[cfg(not(unix))] let builder=fs::DirBuilder::new();
            #[cfg(unix)]
            {use std::os::unix::fs::DirBuilderExt;builder.mode(0o700);}
            match builder.create(&dir){
                Ok(())=>{},
                Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>{},
                Err(_)=>return Err(internal()),
            }
        }
        match fs::symlink_metadata(dir){
            Ok(meta) if private_dir(&meta)=>Ok(true),
            Err(e) if e.kind()==std::io::ErrorKind::NotFound&&!create=>Ok(false),
            _=>Err(internal()),
        }
    }
    fn load(&self,path:&Path)->BrokerResult<Option<Document>>{
        if !self.directory(false)?{return Ok(None);}
        let meta=match fs::symlink_metadata(path){
            Ok(m)=>m,
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),
            Err(_)=>return Err(internal()),
        };
        if !private_file(&meta)||meta.len()>MAX_BYTES as u64{return Err(internal());}
        let mut opts=OpenOptions::new();opts.read(true);
        #[cfg(unix)]
        {use std::os::unix::fs::OpenOptionsExt;opts.custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC);}
        #[cfg(windows)]
        {use std::os::windows::fs::OpenOptionsExt;opts.custom_flags(0x00200000);}
        let f=opts.open(path).map_err(|_|internal())?;
        let opened=f.metadata().map_err(|_|internal())?;
        if !private_file(&opened)||opened.len()>MAX_BYTES as u64{return Err(internal());}
        #[cfg(windows)]
        package::verify_registry_file(&f,path).map_err(|_|internal())?;
        let mut bytes=Vec::new();
        f.take(MAX_BYTES as u64+1).read_to_end(&mut bytes).map_err(|_|internal())?;
        if bytes.len()>MAX_BYTES{return Err(quota());}
        let document:Document=serde_json::from_slice(&bytes).map_err(|_|internal())?;
        validate(&document).map_err(|_|internal())?;
        Ok(Some(document))
    }
    fn save(&self,path:&Path,doc:&Document,check:impl Fn()->BrokerResult<()>)->BrokerResult<()>{
        validate(doc)?;
        if !self.directory(false)?{return Err(internal());}
        match fs::symlink_metadata(path){
            Ok(m) if !private_file(&m)=>return Err(internal()),
            Ok(_)=>{},
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},
            Err(_)=>return Err(internal()),
        }
        let bytes=serde_json::to_vec(doc).map_err(|_|internal())?;
        if bytes.len()>MAX_BYTES{return Err(quota());}
        let mut staged=tempfile::NamedTempFile::new_in(self.dir()).map_err(|_|internal())?;
        staged.write_all(&bytes).and_then(|_|staged.flush()).and_then(|_|staged.as_file().sync_all())
            .map_err(|_|internal())?;
        // Revalidate at the last reversible boundary after any lock wait and
        // temp-file flush. A timed-out operation never enters the commit.
        check()?;
        staged.persist(path).map_err(|_|internal())?;
        #[cfg(unix)]
        {let _=fs::File::open(self.dir()).and_then(|d|d.sync_all());}
        Ok(())
    }
    pub(super) fn get(&self,namespace:&str,schema:u32,key:&str)->BrokerResult<Option<Value>>{
        check_schema(schema)?;check_key(key)?;
        let Some(doc)=self.load(&self.path(namespace)?)?else{return Ok(None);};
        if doc.schema_version!=schema{return Err(schema_conflict());}
        Ok(doc.values.get(key).cloned())
    }
    pub(super) fn set(&self,namespace:&str,schema:u32,key:&str,value:Value,check:impl Fn()->BrokerResult<()>)->BrokerResult<()>{
        check_schema(schema)?;check_key(key)?;check_value(&value)?;check()?;
        let path=self.path(namespace)?;
        self.directory(true)?;
        // Reuse existing cross-process app-store locking protocol but
        // treat contention as a failure, never proceed without ownership.
        let guard=crate::store_lock::lock_store(&path);
        if !guard.acquired(){return Err(fail(ErrorCode::Conflict,"Private storage is busy."));}
        check()?;
        let mut doc=self.load(&path)?.unwrap_or(Document{schema_version:schema,values:BTreeMap::new()});
        if doc.schema_version!=schema{return Err(schema_conflict());}
        if !doc.values.contains_key(key)&&doc.values.len()>=MAX_KEYS{return Err(quota());}
        doc.values.insert(key.into(),value);
        self.save(&path,&doc,check)
    }
    pub(super) fn delete(&self,namespace:&str,schema:u32,key:&str,check:impl Fn()->BrokerResult<()>)->BrokerResult<()>{
        check_schema(schema)?;check_key(key)?;check()?;
        let path=self.path(namespace)?;
        if !self.directory(false)?{return Ok(());}
        let guard=crate::store_lock::lock_store(&path);
        if !guard.acquired(){return Err(fail(ErrorCode::Conflict,"Private storage is busy."));}
        check()?;
        let Some(mut doc)=self.load(&path)?else{return Ok(());};
        if doc.schema_version!=schema{return Err(schema_conflict());}
        if doc.values.remove(key).is_some(){self.save(&path,&doc,check)?;}
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn quota_bad_values_and_schema_do_not_modify_previous_bytes(){
        let tmp=tempfile::tempdir().unwrap();
        let root=fs::canonicalize(tmp.path()).unwrap();
        let s=Storage::new(root);
        let namespace="a".repeat(64);
        s.set(&namespace,1,"keep",json!("original"),||Ok(())).unwrap();
        let path=s.path(&namespace).unwrap();
        let before=fs::read(&path).unwrap();
        assert!(s.set(&namespace,2,"keep",json!("wrong schema"),||Ok(())).is_err());
        assert!(s.set(&namespace,1,"../outside",json!("wrong key"),||Ok(())).is_err());
        assert!(s.set(&namespace,1,"big",json!("x".repeat(MAX_VALUE)),||Ok(())).is_err());
        let deep=(0..=MAX_DEPTH).fold(Value::Null,|v,_|Value::Array(vec![v]));
        assert!(s.set(&namespace,1,"deep",deep,||Ok(())).is_err());
        assert_eq!(fs::read(&path).unwrap(),before);
        let checks=std::cell::Cell::new(0);
        assert!(s.set(&namespace,1,"keep",json!("must not commit"),||{
            checks.set(checks.get()+1);
            if checks.get()>=3 {Err(fail(ErrorCode::Timeout,"Expired before commit."))}else{Ok(())}
        }).is_err());
        assert_eq!(checks.get(),3);
        assert_eq!(fs::read(&path).unwrap(),before);
        assert!(s.get("not-a-digest",1,"keep").is_err());
        s.delete(&namespace,1,"keep",||Ok(())).unwrap();
        assert_eq!(s.get(&namespace,1,"keep").unwrap(),None);
        assert!(s.get(&namespace,2,"keep").is_err());
    }
    #[test]
    fn aggregate_quota_overflow_preserves_last_committed_document(){
        let tmp=tempfile::tempdir().unwrap();
        let root=fs::canonicalize(tmp.path()).unwrap();
        let storage=Storage::new(root);
        let namespace="c".repeat(64);
        for n in 0..16{
            storage.set(&namespace,1,&format!("key{n}"),json!("x".repeat(15_500)),||Ok(())).unwrap();
        }
        let path=storage.path(&namespace).unwrap();
        let before=fs::read(&path).unwrap();
        let result=storage.set(&namespace,1,"overflow",json!("x".repeat(15_500)),||Ok(()));
        assert!(matches!(result,Err(e) if e.code==ErrorCode::RateLimited));
        assert_eq!(fs::read(path).unwrap(),before);
        assert_eq!(storage.get(&namespace,1,"overflow").unwrap(),None);
    }
    #[cfg(unix)]
    #[test]
    fn private_storage_refuses_linked_store_without_touching_target(){
        use std::os::unix::fs::symlink;
        let tmp=tempfile::tempdir().unwrap();
        let root=fs::canonicalize(tmp.path()).unwrap();
        let s=Storage::new(root.clone());
        let namespace="b".repeat(64);
        s.set(&namespace,1,"keep",json!("original"),||Ok(())).unwrap();
        let path=s.path(&namespace).unwrap();
        fs::remove_file(&path).unwrap();
        let outside=root.join("outside");fs::write(&outside,"never touched").unwrap();
        symlink(&outside,&path).unwrap();
        assert!(s.get(&namespace,1,"keep").is_err());
        assert!(s.set(&namespace,1,"keep",json!("bad"),||Ok(())).is_err());
        assert_eq!(fs::read_to_string(&outside).unwrap(),"never touched");
        fs::remove_file(&path).unwrap();
        fs::hard_link(&outside,&path).unwrap();
        assert!(s.get(&namespace,1,"keep").is_err());
        assert!(s.delete(&namespace,1,"keep",||Ok(())).is_err());
        assert_eq!(fs::read_to_string(outside).unwrap(),"never touched");
    }
}
