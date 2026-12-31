//! Strict Linux ELF64 ET_EXEC static-entry layout candidate. Not a loader,
//! verifier of machine code, or sandbox. Reject all PT_INTERP/PT_DYNAMIC;
//! the actual dynamically-linked worker currently cannot fit this profile.
use super::*;
use std::io::{Read,Seek};

const MAX_HEADERS:u16=128;
const MAX_IMAGE_SPAN:u64=512*1024*1024;
const PT_LOAD:u32=1;
const GNU_STACK:u32=0x6474e551;
const PF_X:u32=1;
const PF_W:u32=2;
const PF_R:u32=4;

fn denied()->ProvenanceError{ProvenanceError::StaticImageProfileUnavailable}
fn u16at(b:&[u8],i:usize)->u16{u16::from_le_bytes(b[i..i+2].try_into().expect("fixed header"))}
fn u32at(b:&[u8],i:usize)->u32{u32::from_le_bytes(b[i..i+4].try_into().expect("fixed header"))}
fn u64at(b:&[u8],i:usize)->u64{u64::from_le_bytes(b[i..i+8].try_into().expect("fixed header"))}
fn end(start:u64,len:u64)->Result<u64>{start.checked_add(len).ok_or(denied())}

pub(super) fn inspect(image:&mut (impl Read+Seek),bytes:u64,arch:Arch,page:u64)->Result<()>{
    if !(4096..=65536).contains(&page)||!page.is_power_of_two()||!(64..=MAX_BINARY).contains(&bytes){return Err(denied());}
    image.seek(SeekFrom::Start(0)).map_err(|_|denied())?;
    let mut h=[0u8;64];image.read_exact(&mut h).map_err(|_|denied())?;
    let machine=match arch{Arch::X86_64=>62,Arch::Aarch64=>183};
    if h[..7]!=[0x7f,b'E',b'L',b'F',2,1,1]||!matches!(h[7],0|3)||
        h[8..16]!=[0;8]||u16at(&h,16)!=2||u16at(&h,18)!=machine||u32at(&h,20)!=1||
        u32at(&h,48)!=0||u16at(&h,52)!=64||u16at(&h,54)!=56{
        return Err(denied());
    }
    let entry=u64at(&h,24);let phoff=u64at(&h,32);let phnum=u16at(&h,56);
    if entry==0||phoff<64||!phoff.is_multiple_of(8)||phnum==0||phnum>MAX_HEADERS||
        end(phoff,u64::from(phnum)*56)?>bytes{return Err(denied());}
    image.seek(SeekFrom::Start(phoff)).map_err(|_|denied())?;
    let mut segments:Vec<(u64,u64)>=Vec::new();
    let mut file_pages:Vec<(u64,u64)>=Vec::new();
    let mut has_entry=false;let mut stack_seen=false;
    for _ in 0..phnum{
        let mut p=[0;56]; image.read_exact(&mut p).map_err(|_|denied())?;
        let kind=u32at(&p,0);let flags=u32at(&p,4);let offset=u64at(&p,8);
        let address=u64at(&p,16);let filesz=u64at(&p,32);let memsz=u64at(&p,40);
        let align=u64at(&p,48);
        if flags&!(PF_X|PF_W|PF_R)!=0||end(offset,filesz)?>bytes||
            align>1&&(!align.is_power_of_two()||offset%align!=address%align){
            return Err(denied());
        }
        match kind{
            // Fixed known metadata segments only (ELF and GNU UAPI).
            0|4|6|7|0x6474e550|0x6474e552|0x6474e553=>{},
            PT_LOAD=>{
                if filesz>memsz||memsz==0||memsz>MAX_IMAGE_SPAN||address<page||align<page||
                    address%page!=offset%page||flags&PF_R==0||flags&(PF_X|PF_W)==(PF_X|PF_W){
                    return Err(denied());
                }
                // Kernel maps pages, not just exact byte intervals. Reject
                // aliases even where differently-protected LOAD byte ranges
                // would appear disjoint but occupy the same virtual/file page.
                let lower=address&!(page-1);
                let limit=end(end(address,memsz)?,page-1)?&!(page-1);
                if segments.iter().any(|&(a,b)|lower<b&&a<limit){return Err(denied());}
                segments.push((lower,limit));
                if filesz>0{
                    let lower=offset&!(page-1);let limit=end(end(offset,filesz)?,page-1)?&!(page-1);
                    if file_pages.iter().any(|&(a,b)|lower<b&&a<limit){return Err(denied());}
                    file_pages.push((lower,limit));
                }
                if flags&PF_X!=0&&entry>=address&&entry<end(address,filesz)?{has_entry=true;}
            }
            GNU_STACK=>{
                if stack_seen||flags!=(PF_R|PF_W)||filesz!=0||memsz!=0{return Err(denied());}
                stack_seen=true;
            }
            // PT_DYNAMIC=2, PT_INTERP=3, PT_SHLIB=5 and every unknown
            // type fail closed. No dependent loader path or PIE relocation
            // contract is established here. Static PIE requires separate review.
            _=>return Err(denied()),
        }
    }
    if !has_entry||!stack_seen||segments.is_empty(){return Err(denied());}
    let first=segments.iter().map(|s|s.0).min().ok_or(denied())?;
    let last=segments.iter().map(|s|s.1).max().ok_or(denied())?;
    if last-first>MAX_IMAGE_SPAN{return Err(denied());}
    Ok(())
}

#[cfg(test)]
pub(super) mod tests{
    use super::*;
    use std::io::Cursor;
    fn put16(b:&mut[u8],i:usize,v:u16){b[i..i+2].copy_from_slice(&v.to_le_bytes());}
    fn put32(b:&mut[u8],i:usize,v:u32){b[i..i+4].copy_from_slice(&v.to_le_bytes());}
    fn put64(b:&mut[u8],i:usize,v:u64){b[i..i+8].copy_from_slice(&v.to_le_bytes());}
    // Structural fixtures never executed; no real runnable program bytes.
    pub(in crate::extensions::broker::worker_provenance::linux_image) fn fixture(arch:Arch)->Vec<u8>{
        let mut b=vec![0u8;512];b[..7].copy_from_slice(b"\x7fELF\x02\x01\x01");
        put16(&mut b,16,2);put16(&mut b,18,match arch{Arch::X86_64=>62,Arch::Aarch64=>183});put32(&mut b,20,1);
        put64(&mut b,24,0x400100);put64(&mut b,32,64);put16(&mut b,52,64);put16(&mut b,54,56);put16(&mut b,56,2);
        put32(&mut b,64,PT_LOAD);put32(&mut b,68,PF_R|PF_X);put64(&mut b,80,0x400000);
        put64(&mut b,96,512);put64(&mut b,104,512);put64(&mut b,112,4096);
        put32(&mut b,120,GNU_STACK);put32(&mut b,124,PF_R|PF_W);
        b
    }
    fn review(b:Vec<u8>,a:Arch)->Result<()>{let len=b.len() as u64;inspect(&mut Cursor::new(b),len,a,4096)}
    #[test]
    fn static_image_shape_exact_arch_and_no_loader(){
        for arch in [Arch::X86_64,Arch::Aarch64]{
            assert_eq!(review(fixture(arch),arch),Ok(()));
            let foreign=if arch==Arch::X86_64{Arch::Aarch64}else{Arch::X86_64};
            assert_eq!(review(fixture(arch),foreign),Err(denied()));
        }
    }
    #[test]
    fn static_image_shape_rejects_loader_dynamic_pie_wx_and_exec_stack(){
        for kind in [2,3,5,0xffffffff]{
            let mut b=fixture(Arch::X86_64);put32(&mut b,120,kind);assert_eq!(review(b,Arch::X86_64),Err(denied()));
        }
        let mut b=fixture(Arch::X86_64);put16(&mut b,16,3);assert_eq!(review(b,Arch::X86_64),Err(denied()));
        let mut b=fixture(Arch::X86_64);put32(&mut b,68,PF_R|PF_W|PF_X);assert_eq!(review(b,Arch::X86_64),Err(denied()));
        let mut b=fixture(Arch::X86_64);put32(&mut b,124,PF_R|PF_W|PF_X);assert_eq!(review(b,Arch::X86_64),Err(denied()));
    }
    #[test]
    fn static_image_shape_rejects_bounds_overflow_entry_and_missing_stack(){
        let base=fixture(Arch::X86_64);
        let mut b=base.clone();put64(&mut b,32,u64::MAX-7);assert_eq!(review(b,Arch::X86_64),Err(denied()));
        let mut b=base.clone();put64(&mut b,24,0x400200);assert_eq!(review(b,Arch::X86_64),Err(denied()));
        let mut b=base.clone();put64(&mut b,104,u64::MAX);assert_eq!(review(b,Arch::X86_64),Err(denied()));
        let mut b=base.clone();put16(&mut b,56,1);assert_eq!(review(b,Arch::X86_64),Err(denied()));
        let mut b=base.clone();put64(&mut b,112,3);assert_eq!(review(b,Arch::X86_64),Err(denied()));
        assert_eq!(review(base[..100].to_vec(),Arch::X86_64),Err(denied()));
        // Two disjoint byte intervals that alias the same kernel page
        // must not be mapped under distinct segment flags.
        let mut b=base.clone();b.resize(1024,0);put16(&mut b,56,3);
        put32(&mut b,176,PT_LOAD);put32(&mut b,180,PF_R|PF_W);
        put64(&mut b,184,0x300);put64(&mut b,192,0x400300);
        put64(&mut b,208,0);put64(&mut b,216,0x100);put64(&mut b,224,4096);
        assert_eq!(review(b.clone(),Arch::X86_64),Err(denied()));
        // Move the new segment to a distinct virtual page; its file bytes
        // still alias the original LOAD file page.
        put64(&mut b,192,0x401300);put64(&mut b,208,0x10);
        assert_eq!(review(b,Arch::X86_64),Err(denied()));
        let len=base.len() as u64;
        assert_eq!(inspect(&mut Cursor::new(base),len,Arch::X86_64,65536),Err(denied()));
    }
}
