//! Native executable-plugin readiness, not an execution or admission API.
//!
//! Standalone Wasmtime worker tests verify only a pure Component transform
//! and framed stdio. They cannot prove signed installed-worker identity,
//! process-launch TOCTOU protection, OS sandbox or host hard memory limits.
//! A successful diagnostic of the current declarative registry grants nothing.
//! Deliberately no callable runner, worker path, capability grant, dynamic
//! executable loading, guest bytes, IPC or readiness-success variant.

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(crate) enum Blocker {
    IdentityMismatch,
    RegistryInvalid,
    NotInstalled,
    IncompatibleApp,
    Disabled,
    CapabilityGrantUnavailable,
    ExecutableSnapshotUnavailable,
    InstalledWorkerProvenanceUnavailable,
    LaunchIdentityUnavailable,
    OsConfinementUnavailable,
    HardResourceLimitsUnavailable,
    ExecutionConsentUnavailable,
    LifecyclePublicationUnavailable,
}

#[derive(Debug,Clone,PartialEq,Eq)]
pub(crate) struct Readiness {
    blockers:Vec<Blocker>,
}

impl Readiness {
    pub(super) fn blocked(first:Blocker)->Self {
        let mut blockers=vec![first];
        blockers.extend(Self::platform_blockers());
        Self{blockers}
    }
    pub(super) fn installed_declarative()->Self {
        // No executable package exists in the current immutable registry.
        // These are missing production boundaries, not unrun booleans a
        // renderer/provider could assert or override.
        Self::blocked(Blocker::ExecutableSnapshotUnavailable)
    }
    fn platform_blockers()->[Blocker;6] {
        [
            Blocker::InstalledWorkerProvenanceUnavailable,
            Blocker::LaunchIdentityUnavailable,
            Blocker::OsConfinementUnavailable,
            Blocker::HardResourceLimitsUnavailable,
            Blocker::ExecutionConsentUnavailable,
            Blocker::LifecyclePublicationUnavailable,
        ]
    }
    pub(crate) fn blockers(&self)->&[Blocker] { &self.blockers }
}

/// Fixed worker ABI metadata for future host integration. Not a worker
/// discovery mechanism, trusted binary identity, installed digest or proof.
pub(crate) const WORKER_ABI:&str="1.0.0";
pub(crate) const REQUEST_MAGIC:[u8;8]=*b"GEWASM1Q";
pub(crate) const RESPONSE_MAGIC:[u8;8]=*b"GEWASM1R";
pub(crate) const MAX_COMPONENT_BYTES:usize=1024*1024;
pub(crate) const MAX_CONTEXT_BYTES:usize=64*1024;
pub(crate) const MAX_OUTPUT_BYTES:usize=64*1024;
pub(crate) const MAX_WALL_MILLIS:u64=10_000;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn worker_contract_metadata_never_conveys_runtime_authority() {
        assert_eq!(WORKER_ABI,"1.0.0");
        assert_eq!(REQUEST_MAGIC,*b"GEWASM1Q");
        assert_eq!(RESPONSE_MAGIC,*b"GEWASM1R");
        assert_eq!((MAX_COMPONENT_BYTES,MAX_CONTEXT_BYTES,MAX_OUTPUT_BYTES,MAX_WALL_MILLIS),
            (1_048_576,65_536,65_536,10_000));
        for first in [Blocker::IdentityMismatch,Blocker::RegistryInvalid,Blocker::NotInstalled,
            Blocker::IncompatibleApp,Blocker::Disabled,Blocker::CapabilityGrantUnavailable,
            Blocker::ExecutableSnapshotUnavailable] {
            let report=Readiness::blocked(first);
            assert_eq!(report.blockers()[0],first);
            for required in Readiness::platform_blockers() {
                assert!(report.blockers().contains(&required));
            }
            assert_eq!(report.blockers().len(),7);
        }
    }
}
