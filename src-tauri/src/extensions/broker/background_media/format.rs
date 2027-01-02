//! Bounded media header validation. No decoder, external command, URL, or
//! codec installation. Header declarations are checked, not a claim that
//! every frame decodes or that a malicious codec bitstream is sandboxed.
pub(super) const MAX_IMAGE_BYTES:usize=8*1024*1024;
pub(super) const MAX_VIDEO_BYTES:usize=24*1024*1024;
const MAX_DURATION_MS:u64=120_000;
const MAX_VIDEO_WIDTH:u32=3840;
const MAX_VIDEO_HEIGHT:u32=3840;
const MAX_VIDEO_PIXELS:u64=3840*2160;
const MAX_NODES:usize=4096;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) struct Format{
    pub(super) mime:&'static str,
    pub(super) width:u32,
    pub(super) height:u32,
    pub(super) duration_ms:Option<u64>,
}
fn image(mime:&'static str,w:u32,h:u32,bytes:&[u8])->Option<Format>{
    if bytes.len()>MAX_IMAGE_BYTES||!crate::image_sniff::dimensions_within_caps(w,h){return None}
    // Background photos are static. Disallow animated WebP/APNG rather
    // than allowing an animation path whose frame caps we do not prove.
    let static_ok=match mime{
        "image/png"=>png_static(bytes),
        "image/jpeg"=>bytes.ends_with(&[0xff,0xd9]),
        "image/webp"=>webp_static(bytes),
        _=>false,
    };
    static_ok.then_some(Format{mime,width:w,height:h,duration_ms:None})
}
fn png_static(b:&[u8])->bool{
    let mut i=8usize;let mut seen_header=false;let mut seen_data=false;let mut n=0;
    while let Some(head)=b.get(i..i.saturating_add(8)){
        n+=1;if n>MAX_NODES{return false}
        let len=u32::from_be_bytes(head[..4].try_into().unwrap_or([0;4])) as usize;
        let kind=&head[4..8];
        let Some(end)=i.checked_add(12).and_then(|x|x.checked_add(len))else{return false};
        if end>b.len(){return false}
        if !seen_header{
            if kind!=b"IHDR"||len!=13||i!=8{return false}seen_header=true;
        }else if kind==b"IHDR"||kind==b"acTL"||kind==b"fcTL"||kind==b"fdAT"{return false}
        if kind==b"IDAT"{seen_data=true}
        if kind==b"IEND"{return len==0&&seen_data&&end==b.len()}
        i=end;
    }
    false
}
fn webp_static(b:&[u8])->bool{
    let Some(len)=b.get(4..8).and_then(|s|s.try_into().ok()).map(u32::from_le_bytes)else{return false};
    if (len as usize).checked_add(8)!=Some(b.len()){return false}
    let mut i=12usize;let mut image_count=0;let mut n=0;
    while i<b.len(){
        n+=1;if n>MAX_NODES{return false}
        let Some(h)=b.get(i..i.saturating_add(8))else{return false};
        let kind=&h[..4];let len=u32::from_le_bytes(h[4..8].try_into().unwrap_or([0;4])) as usize;
        let Some(end)=i.checked_add(8).and_then(|x|x.checked_add(len))else{return false};
        if end>b.len(){return false}
        if matches!(kind,b"ANIM"|b"ANMF"){return false}
        if kind==b"VP8X" && (len!=10||b.get(i+8).is_none_or(|flags|flags&0x02!=0)){
            return false
        }
        if matches!(kind,b"VP8 "|b"VP8L"){image_count+=1}
        let Some(next)=end.checked_add(len&1)else{return false};i=next;
    }
    i==b.len()&&image_count==1
}
fn video(mime:&'static str,w:u32,h:u32,d:u64,bytes:&[u8])->Option<Format>{
    if bytes.len()>MAX_VIDEO_BYTES||w==0||h==0||w>MAX_VIDEO_WIDTH||h>MAX_VIDEO_HEIGHT||
        u64::from(w)*u64::from(h)>MAX_VIDEO_PIXELS||d==0||d>MAX_DURATION_MS{return None}
    Some(Format{mime,width:w,height:h,duration_ms:Some(d)})
}
pub(super) fn validate(extension:&str,bytes:&[u8])->Option<Format>{
    if bytes.is_empty()||bytes.len()>MAX_VIDEO_BYTES{return None}
    match extension{
        "png"|"jpg"|"jpeg"|"webp"=>{
            let (mime,w,h)=crate::image_sniff::sniff_image(bytes)?;
            if !matches!((extension,mime),("png","image/png")|("jpg"|"jpeg","image/jpeg")|("webp","image/webp")){return None}
            image(mime,w,h,bytes)
        }
        "mp4"|"m4v"=>{let (w,h,d)=mp4(bytes)?;video("video/mp4",w,h,d,bytes)}
        "webm"=>{let (w,h,d)=webm(bytes)?;video("video/webm",w,h,d,bytes)}
        _=>None,
    }
}
fn u16be(b:&[u8],i:usize)->Option<u16>{Some(u16::from_be_bytes(b.get(i..i.checked_add(2)?)?.try_into().ok()?))}
fn u32be(b:&[u8],i:usize)->Option<u32>{Some(u32::from_be_bytes(b.get(i..i.checked_add(4)?)?.try_into().ok()?))}
fn u64be(b:&[u8],i:usize)->Option<u64>{Some(u64::from_be_bytes(b.get(i..i.checked_add(8)?)?.try_into().ok()?))}
struct BoxNode<'a>{kind:&'a [u8],body:&'a [u8]}
fn boxes<'a>(b:&'a [u8],budget:&mut usize)->Option<Vec<BoxNode<'a>>>{
    let mut offset=0usize;let mut out=Vec::new();
    while offset<b.len(){
        *budget=budget.checked_sub(1)?;
        let header=b.get(offset..offset.checked_add(8)?)?;
        let short=u32be(header,0)?;
        let (size,min)=match short{0=>return None,1=>(usize::try_from(u64be(b,offset.checked_add(8)?)?).ok()?,16),n=>(n as usize,8)};
        if size<min{return None}
        let end=offset.checked_add(size)?;
        let body=b.get(offset.checked_add(min)?..end)?;
        out.push(BoxNode{kind:&header[4..8],body});
        offset=end;
    }
    Some(out)
}
fn one<'a>(nodes:&[BoxNode<'a>],name:&[u8])->Option<&'a [u8]>{
    let mut matches=nodes.iter().filter(|n|n.kind==name);
    let body=matches.next()?.body;if matches.next().is_some(){return None}Some(body)
}
fn duration(timescale:u32,ticks:u64)->Option<u64>{
    if timescale==0||ticks==0{return None}
    let millis=ticks.checked_mul(1000)?.checked_add(u64::from(timescale)-1)?.checked_div(u64::from(timescale))?;
    (millis>0&&millis<=MAX_DURATION_MS).then_some(millis)
}
fn movie_duration(body:&[u8])->Option<u64>{
    match *body.first()?{0=>duration(u32be(body,12)?,u64::from(u32be(body,16)?)),
        1=>duration(u32be(body,20)?,u64be(body,24)?),_=>None}
}
fn tkhd_dims(body:&[u8])->Option<(u32,u32)>{
    let pos=match *body.first()?{0=>76,1=>88,_=>return None};
    let w=u32be(body,pos)?;let h=u32be(body,pos+4)?;
    if w&0xffff!=0||h&0xffff!=0{return None}
    Some((w>>16,h>>16))
}
fn avcc_valid(b:&[u8])->bool{
    // AVC decoder configuration record, at least one bounded SPS and PPS.
    if b.len()<7||b.len()>65536||b[0]!=1||!matches!(b[1],66|77|88|100){return false}
    if b[4]&0xfc!=0xfc||b[5]&0xe0!=0xe0{return false}
    let n=b[5]&31;if n==0{return false}
    let mut i=6usize;
    for _ in 0..n{
        let Some(len)=u16be(b,i).map(usize::from)else{return false};
        i+=2;let Some(s)=b.get(i..i.saturating_add(len))else{return false};
        if len<4||s[0]&0x1f!=7||s[1]!=b[1]||s[3]>b[3]{return false}i+=len;
    }
    let Some(&pps)=b.get(i)else{return false};if pps==0{return false}i+=1;
    for _ in 0..pps{
        let Some(len)=u16be(b,i).map(usize::from)else{return false};
        i+=2;let Some(s)=b.get(i..i.saturating_add(len))else{return false};
        if len==0||s[0]&0x1f!=8{return false}i+=len;
    }
    // High-profile optional trailing config is metadata, capped above.
    i<=b.len()
}
fn samples<'a>(mdia:&[BoxNode<'a>],budget:&mut usize)->Option<Vec<BoxNode<'a>>>{
    let minf=boxes(one(mdia,b"minf")?,budget)?;
    let stbl=boxes(one(&minf,b"stbl")?,budget)?;
    let stsd=one(&stbl,b"stsd")?;
    if stsd.get(..4)?!=[0,0,0,0]||u32be(stsd,4)?!=1{return None}
    let entries=boxes(stsd.get(8..)?,budget)?;
    (entries.len()==1).then_some(entries)
}
fn mp4(b:&[u8])->Option<(u32,u32,u64)>{
    let mut budget=MAX_NODES;let root=boxes(b,&mut budget)?;
    if root.first()?.kind!=b"ftyp"||!root.iter().any(|n|n.kind==b"mdat"&&!n.body.is_empty())||root.iter().any(|n|n.kind==b"moof"){return None}
    let ftyp=one(&root,b"ftyp")?;
    if ftyp.len()<8||ftyp.len()>256||ftyp.len()%4!=0||
        !matches!(ftyp.get(..4)?,b"isom"|b"iso2"|b"mp41"|b"mp42"|b"avc1"|b"M4V "){return None}
    let moov=boxes(one(&root,b"moov")?,&mut budget)?;
    if moov.iter().any(|x|x.kind==b"mvex"){return None}
    let d=movie_duration(one(&moov,b"mvhd")?)?;
    let mut dims=None;let mut audio=false;let mut track_count=0;
    for track in moov.iter().filter(|x|x.kind==b"trak"){
        track_count+=1;if track_count>2{return None}
        let t=boxes(track.body,&mut budget)?;
        let mdia=boxes(one(&t,b"mdia")?,&mut budget)?;
        let handler=one(&mdia,b"hdlr")?.get(8..12)?;
        let td=movie_duration(one(&mdia,b"mdhd")?)?;
        if td>MAX_DURATION_MS{return None}
        let e=samples(&mdia,&mut budget)?;let sample=e.first()?;
        match handler{
            b"vide"=>{
                if dims.is_some()||sample.kind!=b"avc1"{return None}
                let w=u32::from(u16be(sample.body,24)?);let h=u32::from(u16be(sample.body,26)?);
                if tkhd_dims(one(&t,b"tkhd")?)? != (w,h){return None}
                let children=boxes(sample.body.get(78..)?,&mut budget)?;
                if !avcc_valid(one(&children,b"avcC")?){return None}
                dims=Some((w,h));
            }
            b"soun"=>{
                if audio||sample.kind!=b"mp4a"||!matches!(u16be(sample.body,16)?,1..=8)||
                    !(8_000..=48_000).contains(&(u32be(sample.body,24)?>>16)){return None}
                audio=true;
            }
            _=>return None,
        }
    }
    let (w,h)=dims?;Some((w,h,d))
}

// EBML reads only bounded finite elements; streaming/unknown-size or
// externally referenced media is explicitly unsupported.
fn vint(b:&[u8],at:usize,id:bool)->Option<(u64,usize)>{
    let first=*b.get(at)?;if first==0{return None}
    let len=(first.leading_zeros()+1) as usize;
    if len>(if id{4}else{8}){return None}
    let raw=b.get(at..at.checked_add(len)?)?;
    let mut value=if id{u64::from(first)}else{u64::from(first&((1u8<<(8-len))-1))};
    for byte in &raw[1..]{value=value.checked_mul(256)?.checked_add(u64::from(*byte))?;}
    if !id&&value==(1u64<<(7*len))-1{return None}
    Some((value,len))
}
struct Element<'a>{id:u64,body:&'a[u8]}
fn elements<'a>(b:&'a[u8],budget:&mut usize)->Option<Vec<Element<'a>>>{
    let mut i=0usize;let mut out=Vec::new();
    while i<b.len(){
        *budget=budget.checked_sub(1)?;
        let (id,n)=vint(b,i,true)?;i=i.checked_add(n)?;
        let (len,n)=vint(b,i,false)?;i=i.checked_add(n)?;
        let end=i.checked_add(usize::try_from(len).ok()?)?;
        out.push(Element{id,body:b.get(i..end)?});i=end;
    }
    Some(out)
}
fn element<'a>(items:&[Element<'a>],id:u64)->Option<&'a[u8]>{
    let mut it=items.iter().filter(|e|e.id==id);
    let body=it.next()?.body;if it.next().is_some(){return None}Some(body)
}
fn uint(b:&[u8])->Option<u64>{
    if b.is_empty()||b.len()>8{return None}
    let mut n=0u64;for v in b{n=n.checked_mul(256)?.checked_add(u64::from(*v))?;}Some(n)
}
fn float(b:&[u8])->Option<f64>{
    let f=match b.len(){4=>f32::from_be_bytes(b.try_into().ok()?) as f64,8=>f64::from_be_bytes(b.try_into().ok()?),_=>return None};
    (f.is_finite()&&f>0.0).then_some(f)
}
fn webm(b:&[u8])->Option<(u32,u32,u64)>{
    let mut budget=MAX_NODES;let top=elements(b,&mut budget)?;
    if top.first()?.id!=0x1a45dfa3{return None}
    let ebml=elements(element(&top,0x1a45dfa3)?,&mut budget)?;
    if element(&ebml,0x4282)?!=b"webm"{return None}
    let segment=elements(element(&top,0x18538067)?,&mut budget)?;
    if !segment.iter().any(|e|e.id==0x1f43b675&&!e.body.is_empty()){return None}
    let info=elements(element(&segment,0x1549a966)?,&mut budget)?;
    let scale=match info.iter().filter(|e|e.id==0x2ad7b1).count(){0=>1_000_000,1=>uint(element(&info,0x2ad7b1)?)?,_=>return None};
    if scale==0||scale>1_000_000_000{return None}
    let millis=(float(element(&info,0x4489)?)?*scale as f64/1_000_000.0).ceil();
    if !millis.is_finite()||millis<1.0||millis>MAX_DURATION_MS as f64{return None}
    let tracks=elements(element(&segment,0x1654ae6b)?,&mut budget)?;
    let mut dims=None;let mut audio=false;let mut count=0;let mut numbers=std::collections::BTreeSet::new();
    for track in tracks.iter().filter(|e|e.id==0xae){
        count+=1;if count>2{return None}
        let t=elements(track.body,&mut budget)?;
        if t.iter().any(|e|matches!(e.id,0x6d80|0x6624)){return None} // encodings/overlays
        let number=uint(element(&t,0xd7)?)?;if number==0||!numbers.insert(number){return None}
        let kind=uint(element(&t,0x83)?)?;let codec=element(&t,0x86)?;
        match kind{
            1=>{
                if dims.is_some()||codec!=b"V_VP8"{return None}
                let v=elements(element(&t,0xe0)?,&mut budget)?;
                let w=u32::try_from(uint(element(&v,0xb0)?)?).ok()?;
                let h=u32::try_from(uint(element(&v,0xba)?)?).ok()?;
                if v.iter().any(|e|matches!(e.id,0x54b0|0x54ba)&&uint(e.body).is_none_or(|x|x==0||x>3840)){return None}
                dims=Some((w,h));
            }
            2=>{
                if audio||!matches!(codec,b"A_OPUS"|b"A_VORBIS"){return None}
                let a=elements(element(&t,0xe1)?,&mut budget)?;
                let channels=match a.iter().filter(|e|e.id==0x9f).count(){0=>1,1=>uint(element(&a,0x9f)?)?,_=>return None};
                let rate=match a.iter().filter(|e|e.id==0xb5).count(){0=>8000.0,1=>float(element(&a,0xb5)?)?,_=>return None};
                if !(1..=8).contains(&channels)||!(8000.0..=48000.0).contains(&rate){return None}
                audio=true;
            }
            _=>return None,
        }
    }
    let(w,h)=dims?;Some((w,h,millis as u64))
}

#[cfg(test)]
mod tests{
    use super::*;
    fn bx(kind:&[u8;4],body:&[u8])->Vec<u8>{
        let mut data=((body.len()+8) as u32).to_be_bytes().to_vec();
        data.extend_from_slice(kind);data.extend_from_slice(body);data
    }
    fn mp4_fixture(width:u16,height:u16,ticks:u32)->Vec<u8>{
        let mut duration=vec![0;20];duration[12..16].copy_from_slice(&1000u32.to_be_bytes());
        duration[16..20].copy_from_slice(&ticks.to_be_bytes());
        let mut tkhd=vec![0;84];tkhd[76..80].copy_from_slice(&(u32::from(width)<<16).to_be_bytes());
        tkhd[80..84].copy_from_slice(&(u32::from(height)<<16).to_be_bytes());
        let mut sample=vec![0;78];sample[24..26].copy_from_slice(&width.to_be_bytes());
        sample[26..28].copy_from_slice(&height.to_be_bytes());
        sample.extend(bx(b"avcC",&[1,66,0,30,0xff,0xe1,0,4,0x67,66,0,30,1,0,1,0x68]));
        let mut stsd=vec![0,0,0,0,0,0,0,1];stsd.extend(bx(b"avc1",&sample));
        let mut hdlr=vec![0;12];hdlr[8..12].copy_from_slice(b"vide");
        let mut mdia=bx(b"mdhd",&duration);mdia.extend(bx(b"hdlr",&hdlr));
        mdia.extend(bx(b"minf",&bx(b"stbl",&bx(b"stsd",&stsd))));
        let mut trak=bx(b"tkhd",&tkhd);trak.extend(bx(b"mdia",&mdia));
        let mut moov=bx(b"mvhd",&duration);moov.extend(bx(b"trak",&trak));
        let mut root=bx(b"ftyp",b"isom\0\0\0\0isom");root.extend(bx(b"moov",&moov));root.extend(bx(b"mdat",&[1]));root
    }
    fn ebml(id:&[u8],body:&[u8])->Vec<u8>{
        assert!(body.len()<127);let mut out=id.to_vec();out.push(0x80|body.len() as u8);out.extend_from_slice(body);out
    }
    fn webm_fixture(codec:&[u8],width:u16,duration:f64)->Vec<u8>{
        let mut video=ebml(&[0xb0],&width.to_be_bytes());video.extend(ebml(&[0xba],&[64]));
        let mut t=ebml(&[0xd7],&[1]);t.extend(ebml(&[0x83],&[1]));
        t.extend(ebml(&[0x86],codec));t.extend(ebml(&[0xe0],&video));
        let mut segment=ebml(&[0x15,0x49,0xa9,0x66],&ebml(&[0x44,0x89],&duration.to_be_bytes()));
        segment.extend(ebml(&[0x16,0x54,0xae,0x6b],&ebml(&[0xae],&t)));
        segment.extend(ebml(&[0x1f,0x43,0xb6,0x75],&[0]));
        let mut root=ebml(&[0x1a,0x45,0xdf,0xa3],&ebml(&[0x42,0x82],b"webm"));
        root.extend(ebml(&[0x18,0x53,0x80,0x67],&segment));root
    }
    #[test]
    fn mp4_metadata_limits_and_mime_are_closed(){
        let valid=mp4_fixture(64,48,1000);
        assert_eq!(validate("mp4",&valid),Some(Format{mime:"video/mp4",width:64,height:48,duration_ms:Some(1000)}));
        assert!(validate("webm",&valid).is_none());
        assert!(validate("mp4",&mp4_fixture(5000,48,1000)).is_none());
        assert!(validate("mp4",&mp4_fixture(64,48,121_000)).is_none());
        assert!(validate("mp4",&valid[..valid.len()-1]).is_none());
        let mut wrong=valid;let pos=wrong.windows(4).position(|w|w==b"avc1").unwrap_or(0);wrong[pos..pos+4].copy_from_slice(b"hev1");
        assert!(validate("mp4",&wrong).is_none())
    }
    #[test]
    fn webm_finite_dimensions_duration_and_codec(){
        let valid=webm_fixture(b"V_VP8",64,1000.0);
        assert_eq!(validate("webm",&valid),Some(Format{mime:"video/webm",width:64,height:64,duration_ms:Some(1000)}));
        assert!(validate("webm",&webm_fixture(b"V_VP9",64,1000.0)).is_none());
        assert!(validate("webm",&webm_fixture(b"V_AV1",64,1000.0)).is_none());
        assert!(validate("webm",&webm_fixture(b"V_VP8",5000,1000.0)).is_none());
        assert!(validate("webm",&webm_fixture(b"V_VP8",64,f64::NAN)).is_none());
        assert!(validate("webm",&webm_fixture(b"V_VP8",64,121_000.0)).is_none());
        assert!(validate("webm",&valid[..valid.len()-1]).is_none());
        assert!(vint(&[0xff],0,false).is_none()); // unknown size
    }
    #[test]
    fn svg_and_gif_are_not_admitted_as_local_photo(){
        assert!(validate("svg",b"<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>").is_none());
        assert!(validate("png",b"<svg/>").is_none());
        assert!(validate("gif",b"GIF89a").is_none());
    }
}

#[cfg(test)]
mod encoded_fixtures {
    use super::*;
    use base64::Engine;
    // Actual two-frame silent generated color videos, ffprobe 64x48 and 0.2s.
    #[test]
    fn actual_encoded_mp4_and_webm_headers(){
        let mp4=base64::engine::general_purpose::STANDARD.decode("AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAudtZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NCByMzEwOCAzMWUxOWY5IC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyMyAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTEwIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAG2WIhAA7//73Tr8CCcqA5JXCuqDugrYp08qbdwAAAApBmiFsQ3/+p+5AAAADMW1vb3YAAABsbXZoZAAAAAAAAAAAAAAAAAAAA+gAAADIAAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAJcdHJhawAAAFx0a2hkAAAAAwAAAAAAAAAAAAAAAQAAAAAAAADIAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAABAAAAAMAAAAAAAJGVkdHMAAAAcZWxzdAAAAAAAAAABAAAAyAAAAAAAAQAAAAAB1G1kaWEAAAAgbWRoZAAAAAAAAAAAAAAAAAAAKAAAAAgAVcQAAAAAAC1oZGxyAAAAAAAAAAB2aWRlAAAAAAAAAAAAAAAAVmlkZW9IYW5kbGVyAAAAAX9taW5mAAAAFHZtaGQAAAABAAAAAAAAAAAAAAAkZGluZgAAABxkcmVmAAAAAAAAAAEAAAAMdXJsIAAAAAEAAAE/c3RibAAAAL9zdHNkAAAAAAAAAAEAAACvYXZjMQAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAABAADAASAAAAEgAAAAAAAAAARVMYXZjNjEuMTkuMTAxIGxpYngyNjQAAAAAAAAAAAAAABj//wAAADVhdmNDAWQACv/hABhnZAAKrNlEewEQAAADABAAAAMBQPEiWWABAAZo6+PLIsD9+PgAAAAAEHBhc3AAAAABAAAAAQAAABRidHJ0AAAAAAAActgAAAAAAAAAGHN0dHMAAAAAAAAAAQAAAAIAAAQAAAAAFHN0c3MAAAAAAAAAAQAAAAEAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAIAAAABAAAAHHN0c3oAAAAAAAAAAAAAAAIAAALRAAAADgAAABRzdGNvAAAAAAAAAAEAAAAwAAAAYXVkdGEAAABZbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAsaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExhdmY2MS43LjEwMw==").unwrap();
        let webm=base64::engine::general_purpose::STANDARD.decode("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIBEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggHr7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuNy4xMDNXQYxMYXZmNjEuNy4xMDNEiYhAaQAAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WICk7+YVF2Dr2cgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QF9eEA4JCwgUC6gTCagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYxLjcuMTAzc3PWY8CLY8WICk7+YVF2Dr1nyKFFo4dFTkNPREVSRIeUTGF2YzYxLjE5LjEwMSBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjIwMDAwMDAwMAAfQ7Z1w+eBAKOmgQAAgLACAJ0BKkAAMAAARwiFhYiFhIgCAgAGjmITZ5mPLwD+aACjloEAZADRAQAFEKwAGAAYWC/0AAiMAAAcU7trkbuPs4EAt4r3gQHxggGj8IED").unwrap();
        assert_eq!(validate("mp4",&mp4),Some(Format{mime:"video/mp4",width:64,height:48,duration_ms:Some(200)}));
        assert_eq!(validate("webm",&webm),Some(Format{mime:"video/webm",width:64,height:48,duration_ms:Some(200)}));
    }
}
