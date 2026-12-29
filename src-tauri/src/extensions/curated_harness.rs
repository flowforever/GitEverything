//! Fixed Core catalog, separate from manifest-controlled installed extensions.
//! A status is never an executable capability. The signed version-specific
//! profile and native consent/transport authorities do not exist in this build.
use serde::Serialize;

use super::broker::{
    harness_selection::{external_adapter_readiness, ExternalReadiness},
    native_run::Provider,
};

const OPENCODE_ID: &str = "giteverything.opencode";
const PI_ID: &str = "giteverything.pi";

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
    native_session: NativeSessionAvailability,
}

/// Presentation only; every operation remains disabled until the actual
/// signed release profile, current native account/owner and bounded peer
/// issuer are present. This is not a permit or a renderer command.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeSessionAvailability {
    state: &'static str,
    attach: bool,
    send: bool,
    cancel: bool,
    resume: bool,
    stream: bool,
}
impl NativeSessionAvailability {
    fn unavailable() -> Self {
        Self { state: "native-authority-unavailable", attach: false, send: false,
            cancel: false, resume: false, stream: false }
    }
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
    let provider = match id {
        OPENCODE_ID => Provider::OpenCode,
        PI_ID => Provider::Pi,
        _ => return Err(Denial::UnknownContribution),
    };
    match external_adapter_readiness(provider) {
        ExternalReadiness::NativeSelectionUnavailable => Err(Denial::NativeSelectionUnavailable),
        ExternalReadiness::ExistingBuiltinUnaffected | ExternalReadiness::VersionProfileUnverified => {
            // Even if selection becomes available, an ordinary built-in
            // provider or a file/version observation is not a signed grant.
            Err(Denial::SignedProfileUnverified)
        }
    }
}

fn status(id: &'static str, provider: &'static str, existing_integration: &'static str) -> CuratedHarnessStatus {
    let denial = match authorize_dispatch(id) {
        Ok(impossible) => match impossible {},
        Err(denial) => denial,
    };
    let readiness = match denial {
        Denial::NativeSelectionUnavailable => "native-selection-unavailable",
        Denial::SignedProfileUnverified | Denial::UnknownContribution => "signed-profile-unverified",
    };
    CuratedHarnessStatus {
        id,
        provider,
        source: "host-catalog",
        existing_integration,
        readiness,
        grant: "unavailable",
        execution_authorized: false,
        native_session: NativeSessionAvailability::unavailable(),
    }
}

/// Fixed ordering and identity; Pi has no legacy built-in execution route.
/// Neither row represents an installable extension or a dispatch permit.
pub(super) fn statuses() -> [CuratedHarnessStatus; 2] {
    [
        status(OPENCODE_ID, "opencode", "unchanged"),
        status(PI_ID, "pi", "not-integrated"),
    ]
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
        assert!(matches!(authorize_dispatch(PI_ID),Err(Denial::NativeSelectionUnavailable)));
        let status=serde_json::to_value(statuses()).unwrap();
        let pi=&status[1];
        let status=&status[0];
        assert_eq!(status["source"],"host-catalog");
        assert_eq!(status["existingIntegration"],"unchanged");
        assert_eq!(status["readiness"],"native-selection-unavailable");
        assert_eq!(status["grant"],"unavailable");
        assert_eq!(status["executionAuthorized"],false);
        assert_eq!(pi["id"],PI_ID);
        assert_eq!(pi["provider"],"pi");
        assert_eq!(pi["existingIntegration"],"not-integrated");
        assert_eq!(pi["readiness"],"native-selection-unavailable");
        assert_eq!(pi["grant"],"unavailable");
        assert_eq!(pi["executionAuthorized"],false);
        for row in [status,pi]{assert_eq!(row["nativeSession"],serde_json::json!({"state":"native-authority-unavailable","attach":false,"send":false,"cancel":false,"resume":false,"stream":false}));}
        for id in ["pi","example.pi","giteverything.pi ","GITEVERYTHING.PI"] {
            assert!(matches!(authorize_dispatch(id),Err(Denial::UnknownContribution)));
        }
    }
}
