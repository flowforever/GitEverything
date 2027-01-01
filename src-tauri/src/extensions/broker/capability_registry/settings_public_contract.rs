//! Private contract qualification, not a runtime Settings provider.
//! VerifiedContext, NativeAgentRunOwner and LocalAgentRunScope are currently
//! repository-bound. Do not register this contract in a Git context or invent
//! a Settings Principal. A separately verified Settings surface/run issuer
//! is required before these operations may be discovered or invoked.
use super::*;

const ID: &str = "giteverything.settings-public-preferences";
const DIGEST: &str = "f7b6a8443ad689aa453cf3154bcc51dc8057c9ea6ff4b80426078806a4a41446";

#[cfg(test)]
#[test]
fn settings_public_contract_is_exact_and_only_core_can_register_it() {
    let service: Service = serde_json::from_str(include_str!("settings_public_contract.json")).unwrap();
    assert_eq!(service.capability_id, ID);
    assert_eq!(service.version, "1.0.0");
    assert_eq!(service.schema_digest, DIGEST);
    assert_eq!(capability_contract_digest(&service).unwrap(), DIGEST);
    assert_eq!(service.operations.len(), 10);
    let keys = [
        "close-to-tray", "create-prs-as-draft", "show-selection-hint",
        "show-board-selection-hint", "show-line-stage-hint",
    ];
    let mut risks = BTreeMap::new();
    for key in keys {
        let read = service.operations.iter().find(|op| op.name == format!("read-{key}")).unwrap();
        let propose = service.operations.iter().find(|op| op.name == format!("propose-{key}")).unwrap();
        assert_eq!(read.kind, Kind::Request);
        assert_eq!(propose.kind, Kind::Request);
        let revision = "42".repeat(32);
        assert!(checked_payload(read, &Value::Null, false).is_ok());
        assert!(checked_payload(read, &serde_json::json!({"key":"mcpServers"}), false).is_err());
        assert!(checked_payload(read, &serde_json::json!({"saved":true,"draft":false,"revision":revision}), true).is_ok());
        assert!(checked_payload(propose, &serde_json::json!({"value": true, "expectedRevision": revision}), false).is_ok());
        assert!(checked_payload(propose, &serde_json::json!({"value":"true","expectedRevision": revision}), false).is_err());
        assert!(checked_payload(propose, &serde_json::json!({"value":true,"expectedRevision":revision,"key":"mcpServers"}), false).is_err());
        assert!(checked_payload(propose, &serde_json::json!({"proposed":true}), true).is_ok());
        assert!(checked_payload(propose, &serde_json::json!({"proposed":true,"saved":true}), true).is_err());
        risks.insert(read.name.clone(), OperationRisk::Read);
        risks.insert(propose.name.clone(), OperationRisk::Write);
    }
    let mut registry = CrossState::default();
    assert!(matches!(registry.register_contract_exact(service.clone(),risks.clone(),Origin::Publisher("giteverything".into())),Err(CrossDenied::Denied)));
    assert!(registry.register_contract_exact(service.clone(),risks.clone(),Origin::Core).is_ok());
    // Registration alone is not provider/consumer identity or permission.
    assert!(registry.participants.is_empty());
    assert!(registry.approvals.is_empty());
    // Existing repo-only providers must not recognize this Settings contract.
    assert!(!user_mode_core::known(ID));
    assert!(!user_mode_core::supported(ID,"1.0.0","read-close-to-tray",Kind::Request));
    assert!(!user_mode_core::supported(ID,"1.0.0","propose-close-to-tray",Kind::Request));
    assert!(!service.operations.iter().any(|op| op.name.starts_with("apply-") || op.name.starts_with("save-")));
}
