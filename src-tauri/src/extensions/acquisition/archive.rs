//! Strict contained archive decoder: bytes only, never filesystem extraction.
//! ZIP local/central records and TAR blocks are independently checked, with no
//! executable, symlink, hardlink, special member, traversal, or hidden record.
use super::{allowed_path, invalid, Result, FILES, MAX_ARCHIVE, MAX_EXPANDED, MAX_ENTRIES};
use flate2::bufread::{DeflateDecoder, GzDecoder};
use std::{collections::{BTreeMap, HashSet}, io::Read};

#[derive(Debug)]
pub(super) struct Entry {
    pub name:String,
    pub directory:bool,
    pub data:Vec<u8>,
}
fn malformed()->String{invalid("Invalid, unsupported, or unsafe extension archive.")}
fn member_name(raw:&str,dir:bool)->Result<String>{
    let name=if dir {raw.strip_suffix('/').unwrap_or(raw)}else{raw};
    if !allowed_path(name){return Err(malformed());}
    Ok(name.into())
}
fn add(entries:&mut Vec<Entry>,seen:&mut HashSet<String>,raw:&str,dir:bool,mode:u32,data:Vec<u8>)->Result<()>{
    let name=member_name(raw,dir)?;
    if entries.len()>=MAX_ENTRIES||!seen.insert(name.to_ascii_lowercase())||(!dir&&mode&0o111!=0)|| (dir&&!data.is_empty()){
        return Err(malformed());
    }
    entries.push(Entry{name,directory:dir,data});
    Ok(())
}
fn limited_read(reader:&mut impl Read,limit:usize)->Result<Vec<u8>>{
    let mut output=Vec::new();
    reader.take(limit as u64+1).read_to_end(&mut output).map_err(|_|malformed())?;
    if output.len()>limit{return Err(malformed());}
    Ok(output)
}
fn text_field(bytes:&[u8])->Result<&str>{
    let at=bytes.iter().position(|&b|b==0).unwrap_or(bytes.len());
    if bytes[at..].iter().any(|&b|b!=0){return Err(malformed());}
    std::str::from_utf8(&bytes[..at]).map_err(|_|malformed())
}
fn octal(bytes:&[u8])->Result<usize>{
    let s=std::str::from_utf8(bytes).map_err(|_|malformed())?.trim_matches(|c:char|c==' '||c=='\0');
    if s.is_empty()||!s.bytes().all(|b|(b'0'..=b'7').contains(&b)){return Err(malformed());}
    usize::from_str_radix(s,8).map_err(|_|malformed())
}
pub(super) fn read_tgz(input:&[u8])->Result<Vec<Entry>>{
    if input.is_empty()||input.len()>MAX_ARCHIVE{return Err(malformed());}
    let mut decoder=GzDecoder::new(input);
    let tar=limited_read(&mut decoder,MAX_EXPANDED)?;
    // One exact gzip stream; concatenated streams/trailing compressed bytes
    // are not accepted, even if the first stream contains a valid manifest.
    if !decoder.into_inner().is_empty()||!tar.len().is_multiple_of(512){return Err(malformed());}
    let mut offset=0usize;
    let mut entries=Vec::new();let mut seen=HashSet::new();let mut terminated=false;
    while let Some(header)=tar.get(offset..offset.saturating_add(512)){
        offset+=512;
        if header.iter().all(|&b|b==0){
            if offset+512>tar.len()||tar[offset..].iter().any(|&b|b!=0){return Err(malformed());}
            terminated=true;break;
        }
        if &header[257..263]!=b"ustar\0" && &header[257..263]!=b"ustar "{return Err(malformed());}
        let checksum=header.iter().enumerate().map(|(index,&b)|if (148..156).contains(&index){32}else{b as usize}).sum::<usize>();
        if checksum!=octal(&header[148..156])?{return Err(malformed());}
        let kind=header[156];let dir=kind==b'5';
        if !matches!(kind,0|b'0'|b'5'){return Err(malformed());}
        // Regular files and directories cannot carry link targets.
        if header[157..257].iter().any(|&b|b!=0){return Err(malformed());}
        let prefix=text_field(&header[345..500])?;
        let name=text_field(&header[..100])?;
        let raw=if prefix.is_empty(){name.to_owned()}else{format!("{prefix}/{name}")};
        let mode=octal(&header[100..108])?;
        let size=octal(&header[124..136])?;
        if mode>0o7777||size>MAX_EXPANDED||(dir&&size!=0){return Err(malformed());}
        let end=offset.checked_add(size).ok_or_else(malformed)?;
        let padded=offset.checked_add(size.div_ceil(512)*512).ok_or_else(malformed)?;
        let data=tar.get(offset..end).ok_or_else(malformed)?.to_vec();
        if tar.get(end..padded).ok_or_else(malformed)?.iter().any(|&b|b!=0){return Err(malformed());}
        add(&mut entries,&mut seen,&raw,dir,mode as u32,data)?;
        offset=padded;
    }
    if !terminated{return Err(malformed());}
    Ok(entries)
}

fn u16at(b:&[u8],at:usize)->Result<u16>{
    let data=b.get(at..at.checked_add(2).ok_or_else(malformed)?).ok_or_else(malformed)?;
    Ok(u16::from_le_bytes(data.try_into().map_err(|_|malformed())?))
}
fn u32at(b:&[u8],at:usize)->Result<u32>{
    let data=b.get(at..at.checked_add(4).ok_or_else(malformed)?).ok_or_else(malformed)?;
    Ok(u32::from_le_bytes(data.try_into().map_err(|_|malformed())?))
}
pub(super) fn crc32(data:&[u8])->u32{
    let mut crc=0xffffffff_u32;
    for &b in data{
        crc^=u32::from(b);
        for _ in 0..8{crc=(crc>>1)^if crc&1!=0{0xedb88320}else{0};}
    }
    !crc
}
pub(super) fn read_zip(input:&[u8])->Result<Vec<Entry>>{
    if input.len()<22||input.len()>MAX_ARCHIVE{return Err(malformed());}
    let e=input.len()-22;
    if u32at(input,e)?!=0x06054b50||u16at(input,e+4)?!=0||u16at(input,e+6)?!=0||u16at(input,e+20)?!=0{return Err(malformed());}
    let total=u16at(input,e+10)? as usize;
    let central_size=u32at(input,e+12)? as usize;
    let start=u32at(input,e+16)? as usize;
    if total==0||total>MAX_ENTRIES||u16at(input,e+8)? as usize!=total||start.checked_add(central_size)!=Some(e){return Err(malformed());}
    let mut offset=start;let mut expanded=0usize;
    let mut entries=Vec::new();let mut seen=HashSet::new();let mut ranges=Vec::new();
    for _ in 0..total{
        if offset.checked_add(46).is_none_or(|end|end>e)||u32at(input,offset)?!=0x02014b50{return Err(malformed());}
        let made=u16at(input,offset+4)?;
        let flags=u16at(input,offset+8)?;let method=u16at(input,offset+10)?;
        let crc=u32at(input,offset+16)?;
        let compressed=u32at(input,offset+20)? as usize;
        let size=u32at(input,offset+24)? as usize;
        let len=u16at(input,offset+28)? as usize;
        let extra=u16at(input,offset+30)?;let comment=u16at(input,offset+32)?;
        let disk=u16at(input,offset+34)?;let attrs=u32at(input,offset+38)?;
        let local=u32at(input,offset+42)? as usize;
        if !matches!(flags,0|0x800)||!matches!(method,0|8)||disk!=0||extra!=0||comment!=0||len==0
            ||offset.checked_add(46+len).is_none_or(|end|end>e)||local.checked_add(30).is_none_or(|end|end>start){return Err(malformed());}
        let name_bytes=&input[offset+46..offset+46+len];
        let raw=std::str::from_utf8(name_bytes).map_err(|_|malformed())?;
        let dir=raw.ends_with('/');
        let mode=(attrs>>16)&0xffff;
        let file_type=mode&0xf000;
        if !matches!(made>>8,0|3)||attrs&0x408!=0||(file_type!=0&&file_type!=(if dir{0x4000}else{0x8000})){
            return Err(malformed());
        }
        if u32at(input,local)?!=0x04034b50||u16at(input,local+6)?!=flags||u16at(input,local+8)?!=method
            ||u32at(input,local+14)?!=crc||u32at(input,local+18)? as usize!=compressed||u32at(input,local+22)? as usize!=size
            ||u16at(input,local+26)? as usize!=len||u16at(input,local+28)?!=0{return Err(malformed());}
        let data_start=local.checked_add(30+len).ok_or_else(malformed)?;
        let end=data_start.checked_add(compressed).ok_or_else(malformed)?;
        if end>start||input.get(local+30..data_start)!=Some(name_bytes)
            ||size>MAX_EXPANDED-expanded||(dir&&size!=0){return Err(malformed());}
        ranges.push((local,end));expanded+=size;
        let raw_data=&input[data_start..end];
        let data=if method==0{
            if compressed!=size{return Err(malformed());}
            raw_data.to_vec()
        }else{
            let mut decoder=DeflateDecoder::new(raw_data);
            let output=limited_read(&mut decoder,size)?;
            if !decoder.into_inner().is_empty(){return Err(malformed());}
            output
        };
        if data.len()!=size||crc32(&data)!=crc{return Err(malformed());}
        add(&mut entries,&mut seen,raw,dir,mode,data)?;
        offset+=46+len;
    }
    if offset!=e{return Err(malformed());}
    ranges.sort_unstable();
    let mut at=0;
    for (lo,hi) in ranges{if lo!=at||hi<=lo{return Err(malformed());}at=hi;}
    if at!=start{return Err(malformed());}
    Ok(entries)
}
pub(super) fn selected(entries:Vec<Entry>,root:&str,allowed_outside:Option<&str>)->Result<BTreeMap<String,Vec<u8>>>{
    let prefix=if root.is_empty(){String::new()}else{format!("{root}/")};
    let mut files=BTreeMap::new();
    for entry in entries{
        if entry.directory{
            if root.is_empty()||(root!=entry.name&&!root.starts_with(&format!("{}/",entry.name))){return Err(malformed());}
            continue;
        }
        if allowed_outside==Some(entry.name.as_str()){continue;}
        let name=entry.name.strip_prefix(prefix.as_str()).ok_or_else(malformed)?;
        if !FILES.contains(&name)||files.insert(name.to_owned(),entry.data).is_some(){return Err(malformed());}
    }
    Ok(files)
}
