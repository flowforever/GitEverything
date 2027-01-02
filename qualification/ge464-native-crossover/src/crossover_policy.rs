//! Pure bounded policy used as an independent expectation of native receipts.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Pattern{Locality,RoundRobin,Idle}
pub fn target(pattern:Pattern,docs:u32,index:u32)->u32{
    match pattern{Pattern::Locality=>(index+1)%2,Pattern::RoundRobin=>(index+1)%docs,Pattern::Idle=>0}
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct Policy{pub active:u32,pub warm:Option<u32>,capacity:bool,pub creates:u32,pub destroys:u32,pub hits:u32}
impl Policy{
    pub fn new(capacity:bool)->Self{Self{active:0,warm:None,capacity,creates:1,destroys:0,hits:0}}
    pub fn step(&mut self,doc:u32)->bool{
        assert_ne!(doc,self.active);
        let hit=self.warm==Some(doc);
        if hit{assert!(self.capacity);self.hits+=1;self.warm=Some(self.active);}
        else{
            if self.warm.take().is_some(){self.destroys+=1}
            if self.capacity{self.warm=Some(self.active)}else{self.destroys+=1}
            self.creates+=1;
        }
        self.active=doc;hit
    }
    pub fn finish(&mut self){
        self.destroys+=1+self.warm.take().is_some() as u32;
        assert_eq!(self.creates,self.destroys);
    }
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn locality_actual_expected_hits_and_capacity(){
    for warm in [false,true]{
        let mut p=Policy::new(warm);
        for i in 0..100{let hit=p.step(target(Pattern::Locality,20,i));assert_eq!(hit,warm&&i>0)}
        assert_eq!(p.hits,if warm{99}else{0});
        assert_eq!(p.creates,if warm{2}else{101});
        p.finish();
    }
 }
 #[test]fn round_robin_never_hits_one_spare_for_twenty(){
    for warm in [false,true]{
        let mut p=Policy::new(warm);
        for i in 0..100{assert!(!p.step(target(Pattern::RoundRobin,20,i)))}
        assert_eq!(p.creates,101);
        p.finish();
    }
 }
 #[test]fn idle_has_one_native_content_not_one_per_logical_tab(){
    for warm in [false,true]{let mut p=Policy::new(warm);assert_eq!(p.creates,1);assert_eq!(p.warm,None);p.finish()}
 }
 #[test]fn warm_replacement_on_miss_then_hit(){
    let mut p=Policy::new(true);
    assert!(!p.step(1));assert!(!p.step(2));assert_eq!(p.warm,Some(1));
    assert!(p.step(1));assert_eq!(p.warm,Some(2));assert_eq!(p.creates,3);p.finish();
 }
}
