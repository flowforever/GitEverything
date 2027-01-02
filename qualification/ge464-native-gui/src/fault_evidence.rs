//! Synthetic qualification only. Measure real native receive times separately
//! from the renderer's same-task monotonic sequence. IPC arrival is not JS
//! execution order. No renderer timestamp is trusted by production Registry.
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug)]
pub struct Stamp {
    pub epoch: u64,
    pub phase: u8,
    pub elapsed_ms: u64,
    pub sequence: u64,
}
#[derive(Debug)]
pub struct FaultEvidence {
    epoch: u64,
    begin: Instant,
    begin_sequence: u64,
    end: Option<(Instant, Stamp)>,
    // The smallest sequence/elapsed among independently observed late pulses
    // suffices to test that all were executed after the end report.
    min_post_sequence: Option<u64>,
    min_post_elapsed: Option<u64>,
}
impl FaultEvidence {
    pub fn new(epoch:u64, begin:Instant, stamp:Stamp) -> Result<Self,&'static str> {
        if epoch==0 || stamp.epoch!=epoch || stamp.phase!=1 || stamp.sequence==0
            || stamp.elapsed_ms>=100 { return Err("invalid same-task begin stamp"); }
        Ok(Self { epoch,begin,begin_sequence:stamp.sequence,end:None,
            min_post_sequence:None,min_post_elapsed:None })
    }
    pub fn begin(&self)->Instant { self.begin }
    pub fn end(&self)->Option<Instant> { self.end.map(|(at,_)|at) }
    pub fn observe_pulse(&mut self, at:Instant, stamp:Stamp)->Result<(),&'static str> {
        // Even if the end IPC arrives later, a pulse received before the
        // minimum real native interval is a genuine failure, never forgiven.
        if stamp.epoch!=self.epoch || stamp.phase!=2 || stamp.sequence<=self.begin_sequence
            || stamp.elapsed_ms<5000 || at.saturating_duration_since(self.begin)<Duration::from_millis(4900) {
            return Err("fault view responded before full synchronous loop");
        }
        if let Some((_,end))=self.end {
            if stamp.sequence<=end.sequence || stamp.elapsed_ms<end.elapsed_ms {
                return Err("fault pulse execution did not follow end report");
            }
        }
        self.min_post_sequence=Some(self.min_post_sequence.map_or(stamp.sequence,|x|x.min(stamp.sequence)));
        self.min_post_elapsed=Some(self.min_post_elapsed.map_or(stamp.elapsed_ms,|x|x.min(stamp.elapsed_ms)));
        Ok(())
    }
    pub fn observe_end(&mut self, at:Instant, stamp:Stamp)->Result<(),&'static str> {
        let wall=at.saturating_duration_since(self.begin);
        if self.end.is_some() || stamp.epoch!=self.epoch || stamp.phase!=2
            || stamp.sequence<=self.begin_sequence || stamp.elapsed_ms<5000
            || wall<Duration::from_millis(4900) || wall>Duration::from_secs(7) {
            return Err("invalid fault end receipt or native interval");
        }
        if self.min_post_sequence.is_some_and(|seq|seq<=stamp.sequence)
            || self.min_post_elapsed.is_some_and(|ms|ms<stamp.elapsed_ms) {
            return Err("out-of-order arrival was not post-end execution");
        }
        self.end=Some((at,stamp)); Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn s(phase:u8,ms:u64,seq:u64)->Stamp{Stamp{epoch:100,phase,elapsed_ms:ms,sequence:seq}}
    fn start()->FaultEvidence{FaultEvidence::new(100,Instant::now(),s(1,0,10)).unwrap()}
    #[test]
    fn post_end_pulse_may_arrive_before_end_ipc() {
        let mut p=start(); let t=p.begin();
        p.observe_pulse(t+Duration::from_millis(5001),s(2,5001,12)).unwrap();
        assert!(p.end().is_none());
        p.observe_end(t+Duration::from_millis(5010),s(2,5000,11)).unwrap();
        assert!(p.end().is_some());
    }
    #[test]
    fn genuine_early_pulse_is_rejected_even_with_a_false_complete_stamp() {
        let mut p=start(); let t=p.begin();
        assert!(p.observe_pulse(t+Duration::from_millis(4899),s(2,5000,12)).is_err());
        assert!(p.observe_pulse(t+Duration::from_millis(5001),s(1,5000,12)).is_err());
        assert!(p.observe_pulse(t+Duration::from_millis(5001),s(2,4999,12)).is_err());
    }
    #[test]
    fn wrong_epoch_or_pre_end_execution_never_qualifies() {
        let mut p=start(); let t=p.begin();
        assert!(p.observe_pulse(t+Duration::from_millis(5001),Stamp{epoch:99,..s(2,5000,12)}).is_err());
        p.observe_pulse(t+Duration::from_millis(5001),s(2,5000,12)).unwrap();
        assert!(p.observe_end(t+Duration::from_millis(5002),s(2,5000,13)).is_err());
    }
    #[test]
    fn missing_end_not_complete_and_bad_or_duplicate_end_refused() {
        let mut p=start();let t=p.begin();
        assert!(p.end().is_none());
        assert!(p.observe_end(t+Duration::from_millis(4899),s(2,5000,11)).is_err());
        assert!(p.observe_end(t+Duration::from_millis(5001),s(2,4999,11)).is_err());
        p.observe_end(t+Duration::from_millis(5001),s(2,5000,11)).unwrap();
        assert!(p.observe_end(t+Duration::from_millis(5002),s(2,5000,12)).is_err());
        assert!(p.observe_pulse(t+Duration::from_millis(5003),s(2,5000,10)).is_err());
        p.observe_pulse(t+Duration::from_millis(5003),s(2,5001,12)).unwrap();
    }
}
