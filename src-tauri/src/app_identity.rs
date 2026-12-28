/// Fork release builds opt into their own stores and credential namespace.
pub(crate) const FORK_STABLE_IDENTIFIER: &str = "io.github.flowforever.gitdesktop";
pub(crate) const REFACTOR_PREVIEW_V3_IDENTIFIER: &str = "io.github.flowforever.giteverything.refactor-preview";
pub(crate) const REFACTOR_PREVIEW_V4_IDENTIFIER: &str = "io.github.flowforever.giteverything.refactor-preview-v4";
pub(crate) const REFACTOR_PREVIEW_V4: bool = option_env!("GITDESKTOP_REFACTOR_PREVIEW_V4").is_some();
pub(crate) const REFACTOR_PREVIEW_IDENTIFIER: &str = if REFACTOR_PREVIEW_V4 {
    REFACTOR_PREVIEW_V4_IDENTIFIER
} else {
    REFACTOR_PREVIEW_V3_IDENTIFIER
};
pub(crate) fn preview_bundle_matches(identifier: &str) -> bool {
    preview_identity_matches(identifier, REFACTOR_PREVIEW, REFACTOR_PREVIEW_V4)
}
fn preview_identity_matches(identifier: &str, preview: bool, v4: bool) -> bool {
    if v4 && !preview {
        false
    } else if preview {
        identifier == if v4 { REFACTOR_PREVIEW_V4_IDENTIFIER } else { REFACTOR_PREVIEW_V3_IDENTIFIER }
    } else {
        identifier != REFACTOR_PREVIEW_V3_IDENTIFIER && identifier != REFACTOR_PREVIEW_V4_IDENTIFIER
    }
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
    fn preview_v4_profile_identity_never_accepts_v3_or_stable_and_wrong_flags_fail_closed() {
        for (preview, v4, accepted) in [
            (false, false, FORK_STABLE_IDENTIFIER),
            (true, false, REFACTOR_PREVIEW_V3_IDENTIFIER),
            (true, true, REFACTOR_PREVIEW_V4_IDENTIFIER),
        ] {
            for id in [FORK_STABLE_IDENTIFIER, REFACTOR_PREVIEW_V3_IDENTIFIER, REFACTOR_PREVIEW_V4_IDENTIFIER] {
                assert_eq!(preview_identity_matches(id, preview, v4), id == accepted);
            }
        }
        for id in [FORK_STABLE_IDENTIFIER, REFACTOR_PREVIEW_V3_IDENTIFIER, REFACTOR_PREVIEW_V4_IDENTIFIER] {
            assert!(!preview_identity_matches(id, false, true));
        }
        assert!(preview_identity_matches("com.thebguy.gitdesktop", false, false));
        assert!(!preview_identity_matches("com.thebguy.gitdesktop", true, true));
    }
}
