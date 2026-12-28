//! Fixed first-party status reference Component encoder. Uses the exact
//! existing WIT and locked wasm-tools dev dependencies from #222 only.
use ge_plugin_host::{digest,MAX_COMPONENT};
use std::{io::{self,Read,Write},path::PathBuf};
fn main()->io::Result<()>{
    if std::env::args_os().count()!=1||std::env::var("GITHUB_ACTIONS").ok().as_deref()!=Some("true")||std::env::var("RUNNER_ENVIRONMENT").ok().as_deref()!=Some("github-hosted"){return Err(io::Error::other("fixed hosted reference only"));}
    let target=PathBuf::from(std::env::var_os("RUNNER_TEMP").ok_or_else(||io::Error::other("no fixture temp"))?).canonicalize()?.join("ge-worktree-reference-guest/wasm32-unknown-unknown/release/ge_worktree_status_guest.wasm");
    if target.canonicalize()?!=target||!target.is_file(){return Err(io::Error::other("wrong exact core fixture"));}
    let file=std::fs::File::open(target)?;let size=file.metadata()?.len();
    if size<8||size>MAX_COMPONENT as u64{return Err(io::Error::other("bad core bytes"));}
    let mut core=Vec::new();file.take(MAX_COMPONENT as u64+1).read_to_end(&mut core)?;
    let expected=std::env::var("GE_FIXED_WORKTREE_CORE_SHA256").map_err(|_|io::Error::other("no independent core pin"))?;
    let actual=digest(&core).iter().fold(String::new(),|mut s,b|{use std::fmt::Write as _;write!(&mut s,"{b:02x}").expect("string format");s});
    if size!=core.len() as u64||expected!=actual||!core.starts_with(b"\0asm\x01\0\0\0"){return Err(io::Error::other("wrong actual compiled core"));}
    for payload in wasmparser::Parser::new(0).parse_all(&core){
        match payload.map_err(|_|io::Error::other("invalid core"))?{
            wasmparser::Payload::ImportSection(section) if section.count()!=0=>return Err(io::Error::other("guest core imports")),
            _=>{}
        }
    }
    let mut resolve=wit_parser::Resolve::default();
    let package=resolve.push_source("isolated-transform.wit",include_str!("../wit/isolated-transform.wit")).map_err(|_|io::Error::other("invalid fixed WIT"))?;
    let world=resolve.select_world(&[package],Some("isolated-transform")).map_err(|_|io::Error::other("invalid WIT world"))?;
    wit_component::embed_component_metadata(&mut core,&resolve,world,wit_component::StringEncoding::UTF8,false).map_err(|_|io::Error::other("metadata failed"))?;
    let compiled=wit_component::ComponentEncoder::default().module(&core).map_err(|_|io::Error::other("module binding failed"))?.validate(true).encode().map_err(|_|io::Error::other("Component failed"))?;
    if compiled.len()>MAX_COMPONENT{return Err(io::Error::other("oversize component"));}
    io::stdout().lock().write_all(&compiled)
}
