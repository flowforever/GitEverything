//! Fixed Core catalog, separate from manifest-controlled installed extensions.
//! A status is never an executable capability. The signed version-specific
//! profile and native consent/transport authorities do not exist in this build.
use serde::Serialize;

use super::broker::{
    harness_selection::{external_adapter_readiness, ExternalReadiness},
    native_run::Provider,
};

const OPENCODE_ID: &str = "giteverything.opencode";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CuratedHarnessStatus {
    id: &'static str,
    provider: &'static str,
    source: &'static str,
    existing_integration: &'static str,
    readiness: &'static str,
    grant: &'static str,
    execution_authorized: bool,
}

#[derive(Debug, PartialEq, Eq)]
enum Denial {
    UnknownContribution,
    NativeSelectionUnavailable,
    SignedProfileUnverified,
}

// No public or renderer-created permit; no current executable dispatch.
// A future dispatcher must consume a native-owned, generation-scoped permit
// from the verified grant/transport transaction, never from this status DTO.
#[derive(Debug)]
enum DispatchPermit {}

fn authorize_dispatch(id: &str) -> Result<DispatchPermit, Denial> {
    if id != OPENCODE_ID {
        return Err(Denial::UnknownContribution);
    }
    match external_adapter_readiness(Provider::OpenCode) {
        ExternalReadiness::NativeSelectionUnavailable => Err(Denial::NativeSelectionUnavailable),
        ExternalReadiness::ExistingBuiltinUnaffected | ExternalReadiness::VersionProfileUnverified => {
            // Even if selection becomes available, an ordinary built-in
            // provider or a file/version observation is not a signed grant.
            Err(Denial::SignedProfileUnverified)
        }
    }
}

pub(super) fn opencode_status() -> CuratedHarnessStatus {
    let denial = match authorize_dispatch(OPENCODE_ID) {
        Ok(impossible) => match impossible {},
        Err(denial) => denial,
    };
    let readiness = match denial {
        Denial::NativeSelectionUnavailable => "native-selection-unavailable",
        Denial::SignedProfileUnverified | Denial::UnknownContribution => "signed-profile-unverified",
    };
    CuratedHarnessStatus {
        id: OPENCODE_ID,
        provider: "opencode",
        source: "host-catalog",
        existing_integration: "unchanged",
        readiness,
        grant: "unavailable",
        execution_authorized: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn curated_dispatch_refuses_every_non_host_identity_and_unverified_host_profile() {
        for id in ["", "opencode", "ge.agent-providers", "example.opencode", "giteverything.opencode ", "GITEVERYTHING.OPENCODE"] {
            assert!(matches!(authorize_dispatch(id),Err(Denial::UnknownContribution)));
        }
        assert!(matches!(authorize_dispatch(OPENCODE_ID),Err(Denial::NativeSelectionUnavailable)));
        let status=serde_json::to_value(opencode_status()).unwrap();
        assert_eq!(status["source"],"host-catalog");
        assert_eq!(status["existingIntegration"],"unchanged");
        assert_eq!(status["readiness"],"native-selection-unavailable");
        assert_eq!(status["grant"],"unavailable");
        assert_eq!(status["executionAuthorized"],false);
    }
}
