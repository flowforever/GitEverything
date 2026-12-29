/// Fork release builds opt into their own stores and credential namespace.
pub(crate) const FORK_STABLE_IDENTIFIER: &str = "io.github.flowforever.gitdesktop";
pub(crate) const REFACTOR_PREVIEW_V3_IDENTIFIER: &str = "io.github.flowforever.giteverything.refactor-preview";
pub(crate) const REFACTOR_PREVIEW_V4_IDENTIFIER: &str = "io.github.flowforever.giteverything.refactor-preview-v4";
pub(crate) const REFACTOR_PREVIEW_V5_IDENTIFIER: &str = "io.github.flowforever.giteverything.refactor-preview-v5";
pub(crate) const REFACTOR_PREVIEW_V5: bool = option_env!("GITDESKTOP_REFACTOR_PREVIEW_V5").is_some();
pub(crate) const REFACTOR_PREVIEW_IDENTIFIER: &str = if REFACTOR_PREVIEW_V5 {
    REFACTOR_PREVIEW_V5_IDENTIFIER
} else {
    REFACTOR_PREVIEW_V3_IDENTIFIER
};
fn preview_identity_matches(identifier: &str, preview: bool, v5: bool) -> bool {
    if v5 && !preview {
        false
    } else if preview {
        identifier == if v5 { REFACTOR_PREVIEW_V5_IDENTIFIER } else { REFACTOR_PREVIEW_V3_IDENTIFIER }
    } else {
        identifier != REFACTOR_PREVIEW_V3_IDENTIFIER
            && identifier != REFACTOR_PREVIEW_V4_IDENTIFIER
            && identifier != REFACTOR_PREVIEW_V5_IDENTIFIER
    }
}
pub(crate) fn preview_bundle_matches(identifier: &str) -> bool {
    preview_identity_matches(identifier, REFACTOR_PREVIEW, REFACTOR_PREVIEW_V5)
}
pub(crate) const REFACTOR_PREVIEW: bool = option_env!("GITDESKTOP_REFACTOR_PREVIEW").is_some();
pub(crate) const APP_IDENTIFIER: &str = if REFACTOR_PREVIEW {
    REFACTOR_PREVIEW_IDENTIFIER
} else if option_env!("GITDESKTOP_FORK_STABLE").is_some() {
    FORK_STABLE_IDENTIFIER
} else {
    "com.thebguy.gitdesktop"
};

/// Preview builds may exercise app-local features but never replace shared host integration.
pub(crate) fn require_external_registration() -> crate::error::AppResult<()> {
    if REFACTOR_PREVIEW {
        return Err(crate::error::AppError::Command(
            "External integration registrations are disabled in GitEverything Refactor Preview.".into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_v5_identity_uses_only_its_own_profile_and_no_mixed_flags() {
        let ids = [FORK_STABLE_IDENTIFIER, REFACTOR_PREVIEW_V3_IDENTIFIER,
            REFACTOR_PREVIEW_V4_IDENTIFIER, REFACTOR_PREVIEW_V5_IDENTIFIER];
        for (preview, v5, accepted) in [(false, false, FORK_STABLE_IDENTIFIER),
            (true, false, REFACTOR_PREVIEW_V3_IDENTIFIER), (true, true, REFACTOR_PREVIEW_V5_IDENTIFIER)] {
            for id in ids { assert_eq!(preview_identity_matches(id, preview, v5), id == accepted); }
        }
        for id in ids { assert!(!preview_identity_matches(id, false, true)); }
        assert!(preview_identity_matches("com.thebguy.gitdesktop", false, false));
        assert!(!preview_identity_matches("com.thebguy.gitdesktop", true, true));
    }
}
