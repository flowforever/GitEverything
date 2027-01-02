//! Bounded data-only ZIP member reader. No disk extraction, Zip64, symlink,
//! encryption, duplicate/unsafe names or executable loader.
use super::{valid_relative,Result};
use std::{collections::BTreeSet,io::Read};
const MAX_ENTRIES:usize=16_384;
const MAX_FILE:usize=4*1024*1024;

fn u16at(bytes:&[u8],at:usize)->Result<u16>{
    let end=at.checked_add(2).ok_or("invalid ZIP offset")?;
    Ok(u16::from_le_bytes(bytes.get(at..end).ok_or("invalid ZIP header")?.try_into().map_err(|_|"invalid ZIP header")?))
}
fn u32at(bytes:&[u8],at:usize)->Result<u32>{
    let end=at.checked_add(4).ok_or("invalid ZIP offset")?;
    Ok(u32::from_le_bytes(bytes.get(at..end).ok_or("invalid ZIP header")?.try_into().map_err(|_|"invalid ZIP header")?))
}
fn checked_end(start:usize,length:usize,end:usize)->Result<usize>{
    start.checked_add(length).filter(|at|*at<=end).ok_or("invalid ZIP length")
}
fn crc32(bytes:&[u8])->u32{
    let mut crc=0xffffffffu32;
    for byte in bytes{crc^=u32::from(*byte);for _ in 0..8{crc=(crc>>1)^(0xedb88320u32 & (0u32.wrapping_sub(crc&1)));}}
    !crc
}
struct Entry{at:usize,compressed:usize,size:usize,method:u16,flags:u16,crc:u32}
pub(super) fn read(bytes:&[u8],requested:&str,live:&mut impl FnMut()->bool)->Result<Vec<u8>>{
    if bytes.len()>64*1024*1024||bytes.len()<22||!valid_relative(requested,false){return Err("invalid ZIP archive or member");}
    let min=bytes.len().saturating_sub(22+65535);let mut end=None;
    for at in (min..=bytes.len()-22).rev(){
        if u32at(bytes,at)?==0x06054b50&&at+22+u16at(bytes,at+20)? as usize==bytes.len(){end=Some(at);break;}
    }
    let end=end.ok_or("ZIP end unavailable")?;
    let total=u16at(bytes,end+10)? as usize;
    let offset=u32at(bytes,end+16)? as usize;let length=u32at(bytes,end+12)? as usize;
    if u16at(bytes,end+4)?!=0||u16at(bytes,end+6)?!=0||u16at(bytes,end+8)? as usize!=total||
        total>MAX_ENTRIES||offset==0xffffffff||length==0xffffffff||checked_end(offset,length,end)?!=end{
        return Err("unsupported ZIP directory");
    }
    let mut seen=BTreeSet::new();let mut at=offset;let mut selected=None;
    for _ in 0..total{
        if !live(){return Err("artifact read cancelled");}
        checked_end(at,46,end)?;
        if u32at(bytes,at)?!=0x02014b50||u16at(bytes,at+34)?!=0{return Err("invalid ZIP central record");}
        let name_len=u16at(bytes,at+28)? as usize;
        let name_end=checked_end(at+46,name_len,end)?;
        let next=checked_end(name_end,u16at(bytes,at+30)? as usize+u16at(bytes,at+32)? as usize,end)?;
        let flags=u16at(bytes,at+8)?;
        let raw=&bytes[at+46..name_end];
        if flags&0x800==0&&raw.iter().any(|b|*b>=128){return Err("unsupported ZIP filename encoding");}
        let name=std::str::from_utf8(raw).map_err(|_|"invalid ZIP filename")?;
        let dir=name.ends_with('/');let canonical=name.strip_suffix('/').unwrap_or(name);
        if !valid_relative(canonical,false)||!seen.insert(canonical.to_owned()){return Err("unsafe or duplicate ZIP member");}
        if name==requested&&!dir{
            let os=u16at(bytes,at+4)?>>8;let attrs=u32at(bytes,at+38)?;let kind=(attrs>>16)&0xf000;
            if (os==3&&kind!=0&&kind!=0x8000)||(attrs&0x10!=0){return Err("nonregular ZIP member");}
            selected=Some(Entry{at:u32at(bytes,at+42)? as usize,compressed:u32at(bytes,at+20)? as usize,
                size:u32at(bytes,at+24)? as usize,method:u16at(bytes,at+10)?,flags,crc:u32at(bytes,at+16)?});
        }
        at=next;
    }
    if at!=end{return Err("invalid ZIP directory length");}
    let entry=selected.ok_or("ZIP member unavailable")?;
    if entry.size>MAX_FILE||entry.compressed>MAX_FILE||entry.flags&!(0x800|8|2|4)!=0||!matches!(entry.method,0|8){
        return Err("unsupported ZIP member size or method");
    }
    let at=entry.at;
    checked_end(at,30,offset)?;
    if u32at(bytes,at)?!=0x04034b50||u16at(bytes,at+6)?!=entry.flags||u16at(bytes,at+8)?!=entry.method{return Err("invalid ZIP local record");}
    let name_end=checked_end(at+30,u16at(bytes,at+26)? as usize,offset)?;
    if bytes.get(at+30..name_end)!=Some(requested.as_bytes()){return Err("ZIP local member mismatch");}
    let start=checked_end(name_end,u16at(bytes,at+28)? as usize,offset)?;
    let stop=checked_end(start,entry.compressed,offset)?;
    if entry.flags&8==0&&(u32at(bytes,at+14)?!=entry.crc||u32at(bytes,at+18)? as usize!=entry.compressed||u32at(bytes,at+22)? as usize!=entry.size){
        return Err("ZIP local size or CRC mismatch");
    }
    let input=&bytes[start..stop];
    let output=if entry.method==0{
        if entry.size!=entry.compressed{return Err("invalid stored ZIP size");}input.to_vec()
    }else{
        let mut decoder=flate2::bufread::DeflateDecoder::new(input);
        let mut output=Vec::with_capacity(entry.size.min(64*1024));let mut buffer=[0u8;8192];
        loop{
            if !live(){return Err("artifact read cancelled");}
            let n=decoder.read(&mut buffer).map_err(|_|"invalid ZIP compression")?;
            if n==0{break;}
            if output.len()+n>entry.size{return Err("ZIP expansion exceeded declared size");}
            output.extend_from_slice(&buffer[..n]);
        }
        if decoder.total_in()!=entry.compressed as u64{return Err("unexpected ZIP compressed trailing bytes");}
        output
    };
    if output.len()!=entry.size||crc32(&output)!=entry.crc||!live(){return Err("ZIP member CRC or size invalid");}
    Ok(output)
}
#[cfg(test)]
mod tests{
    use super::*;
    fn stored(name:&str,data:&[u8])->Vec<u8>{
        let mut b=Vec::new();let crc=crc32(data);let len=data.len() as u32;let n=name.len() as u16;
        for v in [0x04034b50u32]{b.extend(v.to_le_bytes());}
        for v in [20u16,0,0,0,0]{b.extend(v.to_le_bytes());}
        for v in [crc,len,len]{b.extend(v.to_le_bytes());}
        for v in [n,0]{b.extend(v.to_le_bytes());}
        b.extend(name.as_bytes());b.extend(data);let at=b.len() as u32;
        b.extend(0x02014b50u32.to_le_bytes());
        for v in [20u16,20,0,0,0,0]{b.extend(v.to_le_bytes());}
        for v in [crc,len,len]{b.extend(v.to_le_bytes());}
        for v in [n,0,0,0,0]{b.extend(v.to_le_bytes());}
        for v in [0u32,0]{b.extend(v.to_le_bytes());}
        b.extend(name.as_bytes());let size=b.len() as u32-at;
        b.extend(0x06054b50u32.to_le_bytes());for v in [0u16,0,1,1]{b.extend(v.to_le_bytes());}
        for v in [size,at]{b.extend(v.to_le_bytes());}b.extend(0u16.to_le_bytes());b
    }
    #[test]
    fn exact_stored_member_crc_and_traversal(){
        let mut b=stored("node_modules/demo/index.js",b"export const a=1");
        assert_eq!(read(&b,"node_modules/demo/index.js",&mut ||true).unwrap(),b"export const a=1");
        assert!(read(&b,"../index.js",&mut ||true).is_err());
        b[30+"node_modules/demo/index.js".len()]^=1;
        assert!(read(&b,"node_modules/demo/index.js",&mut ||true).is_err());
        assert!(read(&stored("../bad.js",b"no"),"../bad.js",&mut ||true).is_err());
    }
}

/// Inventory only source files within one exact package member prefix. This
/// does not decompress arbitrary entries; each selected read rechecks CRC.
pub(super) fn list(bytes:&[u8],prefix:&str,live:&mut impl FnMut()->bool)->Result<Vec<String>>{
    if bytes.len()>64*1024*1024||bytes.len()<22||!valid_relative(prefix,false){return Err("invalid ZIP inventory");}
    let min=bytes.len().saturating_sub(22+65535);
    let mut end=None;
    for at in (min..=bytes.len()-22).rev(){
        if u32at(bytes,at)?==0x06054b50&&at+22+u16at(bytes,at+20)? as usize==bytes.len(){end=Some(at);break;}
    }
    let end=end.ok_or("ZIP end unavailable")?;let count=u16at(bytes,end+10)? as usize;
    let offset=u32at(bytes,end+16)? as usize;let length=u32at(bytes,end+12)? as usize;
    if count>MAX_ENTRIES||u16at(bytes,end+4)?!=0||u16at(bytes,end+6)?!=0||
        u16at(bytes,end+8)? as usize!=count||checked_end(offset,length,end)?!=end{return Err("invalid ZIP directory");}
    let mut names=BTreeSet::new();let mut selected=Vec::new();let mut at=offset;
    let prefix=format!("{prefix}/");
    for _ in 0..count{
        if !live(){return Err("artifact read cancelled");}checked_end(at,46,end)?;
        if u32at(bytes,at)?!=0x02014b50||u16at(bytes,at+34)?!=0{return Err("invalid ZIP record");}
        let name_end=checked_end(at+46,u16at(bytes,at+28)? as usize,end)?;
        let next=checked_end(name_end,u16at(bytes,at+30)? as usize+u16at(bytes,at+32)? as usize,end)?;
        let raw=&bytes[at+46..name_end];let flags=u16at(bytes,at+8)?;
        if flags&0x800==0&&raw.iter().any(|b|*b>=128){return Err("unsupported ZIP filename encoding");}
        let name=std::str::from_utf8(raw).map_err(|_|"invalid ZIP filename")?;
        let canonical=name.strip_suffix('/').unwrap_or(name);
        if !valid_relative(canonical,false)||!names.insert(canonical.to_owned()){return Err("unsafe or duplicate ZIP member");}
        let attrs=u32at(bytes,at+38)?;let unix_kind=(attrs>>16)&0xf000;
        if let Some(rel)=name.strip_prefix(&prefix).filter(|p|super::source_file(p)){
            if name.ends_with('/')||(u16at(bytes,at+4)?>>8==3&&unix_kind!=0&&unix_kind!=0x8000)||attrs&0x10!=0||
                flags&!(0x800|8|2|4)!=0||!matches!(u16at(bytes,at+10)?,0|8)||u32at(bytes,at+24)? as usize>MAX_FILE{
                return Err("unsupported ZIP package source member");
            }
            if selected.len()>=super::FILE_LIMIT{return Err("ZIP package source inventory exceeds limit");}
            selected.push(rel.to_owned());
        }
        at=next;
    }
    if at!=end{return Err("invalid ZIP directory length");}
    selected.sort();Ok(selected)
}

#[cfg(test)]
pub(super) fn fixture(entries:&[(&str,&[u8])])->Vec<u8>{
    let mut b=Vec::new();let mut directory=Vec::new();
    for (name,data) in entries{
        let offset=b.len() as u32;let crc=crc32(data);let len=data.len() as u32;let n=name.len() as u16;
        b.extend(0x04034b50u32.to_le_bytes());
        for v in [20u16,0,0,0,0]{b.extend(v.to_le_bytes());}
        for v in [crc,len,len]{b.extend(v.to_le_bytes());}
        for v in [n,0]{b.extend(v.to_le_bytes());}
        b.extend(name.as_bytes());b.extend(*data);
        directory.extend(0x02014b50u32.to_le_bytes());
        for v in [20u16,20,0,0,0,0]{directory.extend(v.to_le_bytes());}
        for v in [crc,len,len]{directory.extend(v.to_le_bytes());}
        for v in [n,0,0,0,0]{directory.extend(v.to_le_bytes());}
        for v in [0u32,offset]{directory.extend(v.to_le_bytes());}
        directory.extend(name.as_bytes());
    }
    let offset=b.len() as u32;let size=directory.len() as u32;b.extend(directory);
    b.extend(0x06054b50u32.to_le_bytes());
    for v in [0u16,0,entries.len() as u16,entries.len() as u16]{b.extend(v.to_le_bytes());}
    for v in [size,offset]{b.extend(v.to_le_bytes());}b.extend(0u16.to_le_bytes());b
}
