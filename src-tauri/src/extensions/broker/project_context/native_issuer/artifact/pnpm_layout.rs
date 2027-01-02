//! Compatibility mapping for verified pnpm isolated-store metadata only.
//! Maps an already exact registry package locator to a single expected
//! directory name. No file open, package execution or approximate matching.
use super::{sha,version,Result};

#[derive(Clone,Copy)]
pub(super) enum HashFormat{V9,V10}
pub(super) fn format(manager:&str)->Result<HashFormat>{
    let v=manager.strip_prefix("pnpm@").ok_or("installed pnpm version unavailable")?;
    if !version(v){return Err("installed pnpm version invalid");}
    match v.split('.').next().unwrap_or(""){
        "9"=>Ok(HashFormat::V9),
        "10"=>Ok(HashFormat::V10),
        // Actual bundled pnpm 11.25.0 source was inspected; do not
        // extrapolate filename scheme to other future versions.
        "11" if v=="11.25.0"=>Ok(HashFormat::V10),
        _=>Err("unsupported installed pnpm layout version"),
    }
}
pub(super) fn valid_ref(reference:&str,base_version:&str)->bool{
    let Some(suffix)=reference.strip_prefix(base_version)else{return false};
    if suffix.is_empty(){return true;}
    if !suffix.starts_with('(')||!suffix.ends_with(')')||suffix.len()>4096{return false;}
    let mut depth=0usize;let mut content=false;
    for byte in suffix.bytes(){
        match byte{
            b'('=>{depth+=1;if depth>24{return false;}content=false;}
            b')'=>{if depth==0||!content{return false;}depth-=1;content=true;}
            b'a'..=b'z'|b'A'..=b'Z'|b'0'..=b'9'|b'@'|b'/'|b'.'|b'_'|b'+'|b'-'=>{if depth==0{return false;}content=true;}
            _=>return false,
        }
    }
    depth==0
}
pub(super) fn filename(locator:&str,max:usize,format:HashFormat)->Result<String>{
    if locator.len()>4096||!locator.is_ascii()||
        !locator.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'@'|b'/'|b'.'|b'_'|b'+'|b'-'|b'('|b')')){
        return Err("unsupported pnpm package filename locator");
    }
    let reserve=match format{HashFormat::V9=>27,HashFormat::V10=>33};
    if !(reserve..=255).contains(&max){return Err("invalid pnpm virtual-store maximum length");}
    // Registry locators: slash is the only escaped path separator. Adjacent
    // closing/opening peer parentheses map to one underscore (not two).
    let encoded=locator.replace('/',"+");
    let encoded=encoded.strip_suffix(')').unwrap_or(&encoded);
    let encoded=encoded.replace(")(","_").replace(['(',')'],"_");
    if encoded.len()>max||encoded!=encoded.to_ascii_lowercase(){
        let short=match format{
            HashFormat::V9=>base32(&md5(encoded.as_bytes())),
            HashFormat::V10=>sha(encoded.as_bytes())[..32].to_owned(),
        };
        Ok(format!("{}_{}",&encoded[..(max-reserve).min(encoded.len())],short))
    }else{Ok(encoded)}
}
fn base32(bytes:&[u8])->String{
    const ALPHABET:&[u8]=b"abcdefghijklmnopqrstuvwxyz234567";
    let (mut acc,mut bits)=(0u32,0u32);let mut out=String::new();
    for byte in bytes{
        acc=(acc<<8)|u32::from(*byte);bits+=8;
        while bits>=5{bits-=5;out.push(ALPHABET[((acc>>bits)&31) as usize] as char);}
    }
    if bits>0{out.push(ALPHABET[((acc<<(5-bits))&31)as usize] as char);}
    out
}
// RFC1321 MD5 used by pnpm v9 filename compatibility only. Actual content
// identity uses SHA-256; MD5 is never trust evidence.
fn md5(input:&[u8])->[u8;16]{
    const S:[u32;64]=[
        7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
        5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
        4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
        6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21,
    ];
    const K:[u32;64]=[
        0xd76aa478,0xe8c7b756,0x242070db,0xc1bdceee,0xf57c0faf,0x4787c62a,0xa8304613,0xfd469501,
        0x698098d8,0x8b44f7af,0xffff5bb1,0x895cd7be,0x6b901122,0xfd987193,0xa679438e,0x49b40821,
        0xf61e2562,0xc040b340,0x265e5a51,0xe9b6c7aa,0xd62f105d,0x02441453,0xd8a1e681,0xe7d3fbc8,
        0x21e1cde6,0xc33707d6,0xf4d50d87,0x455a14ed,0xa9e3e905,0xfcefa3f8,0x676f02d9,0x8d2a4c8a,
        0xfffa3942,0x8771f681,0x6d9d6122,0xfde5380c,0xa4beea44,0x4bdecfa9,0xf6bb4b60,0xbebfbc70,
        0x289b7ec6,0xeaa127fa,0xd4ef3085,0x04881d05,0xd9d4d039,0xe6db99e5,0x1fa27cf8,0xc4ac5665,
        0xf4292244,0x432aff97,0xab9423a7,0xfc93a039,0x655b59c3,0x8f0ccc92,0xffeff47d,0x85845dd1,
        0x6fa87e4f,0xfe2ce6e0,0xa3014314,0x4e0811a1,0xf7537e82,0xbd3af235,0x2ad7d2bb,0xeb86d391,
    ];
    let mut data=input.to_vec();data.push(0x80);while data.len()%64!=56{data.push(0);}
    data.extend((input.len() as u64*8).to_le_bytes());
    let mut h=[0x67452301u32,0xefcdab89,0x98badcfe,0x10325476];
    for chunk in data.chunks_exact(64){
        let mut m=[0u32;16];for (i,v) in chunk.chunks_exact(4).enumerate(){m[i]=u32::from_le_bytes([v[0],v[1],v[2],v[3]]);}
        let(mut a,mut b,mut c,mut d)=(h[0],h[1],h[2],h[3]);
        for i in 0..64{
            let (f,g)=match i{
                0..=15=>((b&c)|(!b&d),i),
                16..=31=>((d&b)|(!d&c),(5*i+1)%16),
                32..=47=>(b^c^d,(3*i+5)%16),
                _=>(c^(b|!d),(7*i)%16),
            };
            let next=b.wrapping_add(a.wrapping_add(f).wrapping_add(K[i]).wrapping_add(m[g]).rotate_left(S[i]));
            a=d;d=c;c=b;b=next;
        }
        for (i,v) in [a,b,c,d].into_iter().enumerate(){h[i]=h[i].wrapping_add(v);}
    }
    let mut bytes=[0u8;16];for (i,v) in h.into_iter().enumerate(){bytes[i*4..i*4+4].copy_from_slice(&v.to_le_bytes());}bytes
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn manager_specific_exact_short_and_hashed_filename_vectors(){
        let locator="@scope/demo@1.2.3(@scope/peer@2.3.4)(react@19.3.1)";
        assert_eq!(filename(locator,120,HashFormat::V9).unwrap(),"@scope+demo@1.2.3_@scope+peer@2.3.4_react@19.3.1");
        assert_eq!(filename(locator,40,HashFormat::V9).unwrap(),"@scope+demo@1_6zp3vr6ztijmifkfs6ezhufcli");
        assert_eq!(filename(locator,40,HashFormat::V10).unwrap(),"@scope+_4e4c2316f513882e16970877f6cf5ba9");
        assert_eq!(md5(b"abc"),[0x90,0x01,0x50,0x98,0x3c,0xd2,0x4f,0xb0,0xd6,0x96,0x3f,0x7d,0x28,0xe1,0x7f,0x72]);
        assert!(valid_ref("1.2.3(react@19.3.1(@scope/peer@2.3.4))(zod@4.0.0)","1.2.3"));
        assert!(!valid_ref("1.2.3(patch_hash=abcd)","1.2.3"));
        assert!(!valid_ref("1.2.31(react@1.0.0)","1.2.3"));
        assert!(format("pnpm@11.25.0").is_ok());assert!(format("pnpm@11.99.0").is_err());
    }
}
