//! Fixed synthetic fixture exporter, not part of the shipping worker or app.
//! No path, argument, environment, credential, or externally supplied code.
use ge_plugin_host::{digest, write_request, Request};
use std::{io::{self, Read, Write},path::PathBuf};
fn main() -> io::Result<()> {
    if std::env::args_os().count() != 1 { return Err(io::Error::other("fixed fixtures only")); }
    if std::env::var("GITHUB_ACTIONS").ok().as_deref()!=Some("true") || std::env::var("RUNNER_ENVIRONMENT").ok().as_deref()!=Some("github-hosted") {return Err(io::Error::other("hosted fixed fixture only"));}
    let target=PathBuf::from(std::env::var_os("RUNNER_TEMP").ok_or_else(||io::Error::other("fixture temp missing"))?).canonicalize()?.join("ge-confined-rust-guest-a/wasm32-unknown-unknown/release/ge_rust_transform_guest.wasm");
    if target.canonicalize()?!=target || !target.is_file(){return Err(io::Error::other("wrong fixed guest path"));}
    let file=std::fs::File::open(&target)?;
    let size=file.metadata()?.len();
    if size<8 || size>ge_plugin_host::MAX_COMPONENT as u64 {return Err(io::Error::other("wrong guest core size"));}
    let mut core=Vec::new();file.take(ge_plugin_host::MAX_COMPONENT as u64+1).read_to_end(&mut core)?;
    let expected=std::env::var("GE_FIXED_RUST_GUEST_SHA256").map_err(|_|io::Error::other("missing independent guest core digest"))?;
    let actual=digest(&core).iter().fold(String::new(),|mut s,b|{use std::fmt::Write as _;write!(&mut s,"{b:02x}").expect("string format");s});
    if core.len() as u64!=size || expected!=actual {return Err(io::Error::other("guest core changed after actual build"));}
    if core.len()>ge_plugin_host::MAX_COMPONENT || !core.starts_with(b"\0asm\x01\0\0\0"){return Err(io::Error::other("wrong guest core header/size"));}
    // Independently check actual Rust-produced module imports before adding
    // exact repository WIT metadata, then require valid Component encoding.
    for payload in wasmparser::Parser::new(0).parse_all(&core) {
        match payload.map_err(|_|io::Error::other("invalid guest core module"))? {
            wasmparser::Payload::ImportSection(section) if section.count()!=0=>return Err(io::Error::other("guest core imports")),
            _=>{}
        }
    }
    let mut module=core;
    let mut resolve=wit_parser::Resolve::default();
    let package=resolve.push_source("isolated-transform.wit",include_str!("../wit/isolated-transform.wit")).map_err(|_|io::Error::other("invalid fixed WIT"))?;
    let world=resolve.select_world(&[package],Some("isolated-transform")).map_err(|_|io::Error::other("invalid fixed world"))?;
    wit_component::embed_component_metadata(&mut module,&resolve,world,wit_component::StringEncoding::UTF8,false).map_err(|_|io::Error::other("metadata encoding failed"))?;
    let compiled=wit_component::ComponentEncoder::default().module(&module).map_err(|_|io::Error::other("core/module binding failed"))?.validate(true).encode().map_err(|_|io::Error::other("component encoding failed"))?;
    let examples = [
        ("echo", include_str!("../tests/fixtures/echo.wat"), b"immutable-confined-fixture".as_slice()),
        ("forbidden", include_str!("../tests/fixtures/forbidden-import.wat"), b"".as_slice()),
        ("loop", include_str!("../tests/fixtures/loop.wat"), b"".as_slice()),
    ];
    let mut out=io::stdout().lock();
    for (i,(name,source,input)) in examples.into_iter().enumerate() {
        let component=wat::parse_str(source).expect("checked-in fixture WAT");
        let request=Request::new([(i+1) as u8;16],[9;16],digest(&component),component,input.to_vec()).expect("bounded fixed fixture");
        let mut bytes=Vec::new();write_request(&mut bytes,&request)?;
        write!(out,"{name} ")?;
        for byte in bytes {write!(out,"{byte:02x}")?;}
        writeln!(out)?;
    }
    let input=b"Rust pure transform\0\xff".to_vec();
    let request=Request::new([4;16],[9;16],digest(&compiled),compiled,input).expect("actual Rust component fixture");
    let mut bytes=Vec::new();write_request(&mut bytes,&request)?;
    write!(out,"rust-transform ")?;
    for byte in bytes {write!(out,"{byte:02x}")?;}
    writeln!(out)?;
    Ok(())
}
