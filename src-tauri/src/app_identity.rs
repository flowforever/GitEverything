/// Fork release builds opt into their own stores and credential namespace.
pub(crate) const FORK_STABLE_IDENTIFIER: &str = "io.github.flowforever.gitdesktop";
pub(crate) const REFACTOR_PREVIEW_IDENTIFIER: &str = "io.github.flowforever.giteverything.refactor-preview";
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
