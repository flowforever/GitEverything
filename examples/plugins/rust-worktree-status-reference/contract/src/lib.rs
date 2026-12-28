//! Dependency-free shared typed Worktree snapshot/result contract. The opaque
//! host call ID and generation correlate bytes; neither is a permission.
#![no_std]
#![forbid(unsafe_code)]
pub const REQUEST_SIZE:usize=81;
pub const RESPONSE_SIZE:usize=82;
pub const MAX_TOTAL:u32=4096;
pub const COMPUTE_STEPS:u32=5;
const Q:&[u8;8]=b"GEWTST1Q";
const R:&[u8;8]=b"GEWTST1R";
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Error{Format,Bounds,ComputeBudget,Foreign}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct Snapshot{
    pub call:[u8;16],pub head_len:u8,pub head:[u8;32],pub generation:u64,
    pub staged:u32,pub unstaged:u32,pub untracked:u32,pub conflicted:u32,
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
#[repr(u8)]
pub enum Status{Clean=0,Dirty=1,Conflicted=2}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct Summary{pub snapshot:Snapshot,pub status:Status}
pub struct Budget(u32);
impl Budget{
    pub fn new(steps:u32)->Self{Self(steps)}
    fn charge(&mut self)->Result<(),Error>{self.0=self.0.checked_sub(1).ok_or(Error::ComputeBudget)?;Ok(())}
}
impl Snapshot{
    pub fn validate(&self)->Result<(),Error>{
        let n=self.head_len as usize;
        if self.call==[0;16]||self.generation==0||!matches!(n,20|32)||self.head[..n].iter().all(|b|*b==0)||self.head[n..].iter().any(|b|*b!=0){return Err(Error::Format);}
        let total=[self.staged,self.unstaged,self.untracked,self.conflicted].into_iter().try_fold(0u32,|sum,x|sum.checked_add(x).ok_or(Error::Bounds))?;
        if total>MAX_TOTAL{return Err(Error::Bounds);}Ok(())
    }
    pub fn encode(&self)->Result<[u8;REQUEST_SIZE],Error>{
        self.validate()?;let mut out=[0;REQUEST_SIZE];out[..8].copy_from_slice(Q);out[8..24].copy_from_slice(&self.call);out[24]=self.head_len;
        out[25..57].copy_from_slice(&self.head);out[57..65].copy_from_slice(&self.generation.to_be_bytes());
        for (i,x) in [self.staged,self.unstaged,self.untracked,self.conflicted].into_iter().enumerate(){let base=65+i*4;out[base..base+4].copy_from_slice(&x.to_be_bytes());}
        Ok(out)
    }
    pub fn decode(raw:&[u8])->Result<Self,Error>{
        if raw.len()!=REQUEST_SIZE||&raw[..8]!=Q{return Err(Error::Format);}
        let u32_at=|i:usize|u32::from_be_bytes(raw[i..i+4].try_into().expect("fixed width"));
        let s=Self{call:raw[8..24].try_into().expect("fixed width"),head_len:raw[24],head:raw[25..57].try_into().expect("fixed width"),
            generation:u64::from_be_bytes(raw[57..65].try_into().expect("fixed width")),staged:u32_at(65),unstaged:u32_at(69),untracked:u32_at(73),conflicted:u32_at(77)};
        s.validate()?;Ok(s)
    }
}
pub fn compute(snapshot:Snapshot,budget:&mut Budget)->Result<Summary,Error>{
    budget.charge()?;snapshot.validate()?;
    let mut dirty=false;
    for count in [snapshot.staged,snapshot.unstaged,snapshot.untracked,snapshot.conflicted]{budget.charge()?;dirty|=count!=0;}
    let status=if snapshot.conflicted>0{Status::Conflicted}else if dirty{Status::Dirty}else{Status::Clean};
    Ok(Summary{snapshot,status})
}
impl Summary{
    pub fn encode(&self)->Result<[u8;RESPONSE_SIZE],Error>{
        let mut out=[0;RESPONSE_SIZE];out[..REQUEST_SIZE].copy_from_slice(&self.snapshot.encode()?);out[..8].copy_from_slice(R);out[REQUEST_SIZE]=self.status as u8;Ok(out)
    }
    /// Host validates returned bytes against its own immutable request and
    /// independent deterministic state derivation, not just guest assertions.
    pub fn verify(raw:&[u8],expected:&Snapshot)->Result<Self,Error>{
        if raw.len()!=RESPONSE_SIZE||&raw[..8]!=R{return Err(Error::Format);}
        let mut req=[0;REQUEST_SIZE];req.copy_from_slice(&raw[..REQUEST_SIZE]);req[..8].copy_from_slice(Q);
        let s=Snapshot::decode(&req)?;
        if &s!=expected{return Err(Error::Foreign);}
        let status=match raw[REQUEST_SIZE]{0=>Status::Clean,1=>Status::Dirty,2=>Status::Conflicted,_=>return Err(Error::Format)};
        let correct=if expected.conflicted!=0{Status::Conflicted}else if expected.staged!=0||expected.unstaged!=0||expected.untracked!=0{Status::Dirty}else{Status::Clean};
        if status!=correct{return Err(Error::Foreign);}Ok(Self{snapshot:s,status})
    }
}
pub fn transform(raw:&[u8],budget:&mut Budget)->Result<[u8;RESPONSE_SIZE],Error>{compute(Snapshot::decode(raw)?,budget)?.encode()}
/// Fixed deterministic authoring demo. No actual repository path or data.
pub fn synthetic_snapshot()->Snapshot{
    let mut head=[0;32];head[..20].fill(0x42);
    Snapshot{call:[0x17;16],head_len:20,head,generation:1,staged:2,unstaged:1,untracked:3,conflicted:0}
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn typed_roundtrip_clean_dirty_conflicted_and_sha256(){
        for (mut x,want) in [(synthetic_snapshot(),Status::Dirty),(Snapshot{staged:0,unstaged:0,untracked:0,..synthetic_snapshot()},Status::Clean),(Snapshot{conflicted:1,..synthetic_snapshot()},Status::Conflicted)]{
            assert_eq!(Snapshot::decode(&x.encode().unwrap()),Ok(x));
            assert_eq!(Summary::verify(&transform(&x.encode().unwrap(),&mut Budget::new(COMPUTE_STEPS)).unwrap(),&x).unwrap().status,want);
            x.head_len=32;x.head=[0x31;32];assert_eq!(Snapshot::decode(&x.encode().unwrap()),Ok(x));
        }
    }
    #[test]fn compute_budget_exhaustion_and_malformed_foreign_output(){
        let x=synthetic_snapshot();let q=x.encode().unwrap();
        assert_eq!(transform(&q,&mut Budget::new(COMPUTE_STEPS-1)),Err(Error::ComputeBudget));
        let mut r=transform(&q,&mut Budget::new(COMPUTE_STEPS)).unwrap();
        r[81]=0;assert_eq!(Summary::verify(&r,&x),Err(Error::Foreign));
        let mut r=transform(&q,&mut Budget::new(COMPUTE_STEPS)).unwrap();r[8]^=1;assert_eq!(Summary::verify(&r,&x),Err(Error::Foreign));
        assert!(Snapshot::decode(&q[..80]).is_err());
        assert_eq!(Snapshot{staged:u32::MAX,..x}.encode(),Err(Error::Bounds));
        assert!(Snapshot{head_len:21,..x}.encode().is_err());
    }
}
