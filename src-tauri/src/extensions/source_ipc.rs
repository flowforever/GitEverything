//! One in-memory host preview per app. Only the trusted main Settings window
//! may request acquisition; no plugin receives this API. No persistence or
//! re-download of preview tokens. Cancellation, expiry, window destruction,
//! and Developer Mode changes invalidate unconsumed previews.
use super::{acquisition, invalid, mutation, operation, registry::{DeclarativeSnapshotIdentity, ExtensionSummary, RegistryState}, Result};
use serde::Serialize;
use std::{sync::Mutex, time::{Duration, Instant}};
use tauri::{AppHandle, Manager, State, WebviewWindow};

const TTL: Duration = Duration::from_secs(120);
const ACTION: &str = "install-source";
struct Pending {
    token: String,
    window: String,
    action: &'static str,
    candidate: Option<acquisition::Preview>,
    expires: Option<Instant>,
    _cancel: tokio::sync::oneshot::Sender<()>,
}
#[derive(Default)]
pub(crate) struct SourcePreviews(Mutex<Option<Pending>>);
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourcePreview {
    token: String,
    expires_in_seconds: u64,
    summary: ExtensionSummary,
}
impl SourcePreviews {
    pub(super) fn reserve(&self, window: &str, now: Instant) -> Result<(String, tokio::sync::oneshot::Receiver<()>)> {
        main_window(window)?;
        let mut slot = self.0.lock().map_err(|_| invalid("Extension preview state unavailable."))?;
        if slot.as_ref().is_some_and(|p| p.expires.is_none_or(|expiry| expiry > now)) {
            return Err(invalid("Cancel the existing source preview before requesting another."));
        }
        let token = uuid::Uuid::new_v4().to_string();
        let (cancel, cancelled) = tokio::sync::oneshot::channel();
        *slot = Some(Pending { token: token.clone(), window: window.into(), action: ACTION, candidate: None, expires: None, _cancel: cancel });
        Ok((token, cancelled))
    }
    pub(super) fn finish(&self, window: &str, token: &str, candidate: acquisition::Preview, now: Instant) -> Result<SourcePreview> {
        let summary = candidate.summary()?;
        let mut slot = self.0.lock().map_err(|_| invalid("Extension preview state unavailable."))?;
        let pending = slot.as_mut().filter(|p| p.window == window && p.token == token && p.action == ACTION && p.candidate.is_none())
            .ok_or_else(|| invalid("Extension source preview was cancelled."))?;
        pending.candidate = Some(candidate);
        pending.expires = Some(now + TTL);
        Ok(SourcePreview { token: token.into(), expires_in_seconds: TTL.as_secs(), summary })
    }
    pub(super) fn take(&self, window: &str, token: &str, now: Instant) -> Result<acquisition::Preview> {
        main_window(window)?;
        let mut slot = self.0.lock().map_err(|_| invalid("Extension preview state unavailable."))?;
        if !slot.as_ref().is_some_and(|p| p.window == window && p.token == token && p.action == ACTION && p.candidate.is_some()) {
            return Err(invalid("Source preview is invalid or already used."));
        }
        let pending = slot.take().ok_or_else(|| invalid("Source preview is invalid."))?;
        if pending.expires.is_none_or(|expiry| expiry <= now) {
            return Err(invalid("Source preview expired. Preview the source again."));
        }
        pending.candidate.ok_or_else(|| invalid("Source preview unavailable."))
    }
    pub(super) fn cancel(&self, window: &str, token: &str) -> Result<()> {
        main_window(window)?;
        let mut slot = self.0.lock().map_err(|_| invalid("Extension preview state unavailable."))?;
        if slot.as_ref().is_some_and(|p| p.window == window && p.token == token && p.action == ACTION) { *slot = None; }
        Ok(())
    }
    pub(crate) fn clear(&self) {
        if let Ok(mut slot) = self.0.lock() { *slot = None; }
    }
}
fn main_window(label: &str) -> Result<()> {
    if label != "main" { return Err(invalid("Source acquisition is only available in main Settings.")); }
    Ok(())
}
// This guard also releases an in-flight reservation if the async command is
// dropped. A completed preview stays in memory only until use/cancel/expiry.
struct Reservation { app: AppHandle, window: String, token: String, committed: bool }
impl Drop for Reservation {
    fn drop(&mut self) {
        if !self.committed { let _ = self.app.state::<SourcePreviews>().cancel(&self.window, &self.token); }
    }
}
#[tauri::command]
pub async fn extension_preview_source(app: AppHandle, window: WebviewWindow, source: String, network_approved: bool) -> Result<SourcePreview> {
    main_window(window.label())?;
    if !network_approved { return Err(invalid("Approve public extension source acquisition first.")); }
    // No request until persisted Developer Mode and source grammar are checked.
    operation(app.clone(), |store| store.require_developer_mode()).await?;
    let state = app.state::<SourcePreviews>();
    let (token, cancelled) = state.reserve(window.label(), Instant::now())?;
    let mut reservation = Reservation { app: app.clone(), window: window.label().into(), token: token.clone(), committed: false };
    let candidate = tokio::select! {
        biased;
        _ = cancelled => return Err(invalid("Extension source acquisition cancelled.")),
        result = acquisition::acquire(&source, true, env!("CARGO_PKG_VERSION")) => result?,
    };
    // Developer Mode may have changed or main may have closed while fetching.
    operation(app.clone(), |store| store.require_developer_mode()).await?;
    let preview = state.finish(window.label(), &token, candidate, Instant::now())?;
    reservation.committed = true;
    Ok(preview)
}
#[tauri::command]
pub async fn extension_install_source(app: AppHandle, window: WebviewWindow, token: String, expected_digest: String, expected_lock_digest: String, replace_identity: Option<DeclarativeSnapshotIdentity>) -> Result<RegistryState> {
    main_window(window.label())?;
    // Consume before verifying approval; neither mismatched digests nor a
    // failed store transaction can replay this token. Store rechecks dev mode
    // and compatibility under its existing cross-process mutation lock.
    let candidate = app.state::<SourcePreviews>().take(window.label(), &token, Instant::now())?;
    let approved = candidate.approve(true, &expected_lock_digest, &expected_digest)?;
    mutation(app, move |store| match replace_identity {
        Some(previous)=>store.update_acquired(approved,&previous),
        None=>store.install_acquired(approved),
    }).await
}
#[tauri::command]
pub async fn extension_cancel_source(window: WebviewWindow, state: State<'_, SourcePreviews>, token: String) -> Result<()> {
    state.cancel(window.label(), &token)
}
