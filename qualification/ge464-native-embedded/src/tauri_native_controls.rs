//! HELD Tauri 2.12.2 fixture adapter. Not included in production Cargo targets.
//! The fixture root's native setup attaches this submenu to its own menu/tray.
//! No JS emit, no renderer IPC command registration, no direct process kill.
//! Native actor owns Registry and drains bounded controls off UI callback.

use crate::host_registry::{
    Denied, DocumentId, Lease, NativeControl, NativeControlInbox, NativeControlSender, NativeDecisionTarget,
    NativeDestroyed, NativeDestroyPermit, NativeNotice, Registry, RecoveryOffer, ShellSnapshot, TransitionKind, TransitionTicket,
};
use std::collections::{BTreeMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::TryRecvError;
use std::sync::Arc;
use tauri::menu::{MenuItem, Submenu};
use tauri::{AppHandle, Manager, Wry};

const NEXT: &str = "ge-held-workspace-next";
const INSPECT: &str = "ge-held-workspace-inspect-recovery";
const CLOSE: &str = "ge-held-workspace-request-close";

fn classify_native_id(id: &str) -> Option<NativeControl> {
    match id {
        NEXT => Some(NativeControl::NextTab),
        INSPECT => Some(NativeControl::InspectRecovery),
        CLOSE => Some(NativeControl::RequestClose),
        _ => None,
    }
}

pub struct HeldNativeControls {
    pub submenu: Submenu<Wry>,
    status: MenuItem<Wry>,
    rejected: Arc<AtomicU64>,
}

/// Mirrors the current app_menu.rs function shape (Submenu::with_items,
/// MenuItem::with_id, app.on_menu_event) but deliberately handles the
/// synthetic recovery IDs in the native actor, never app.emit().
pub fn make_fixture_controls(
    app: &AppHandle,
    sender: NativeControlSender,
) -> tauri::Result<HeldNativeControls> {
    let next = MenuItem::with_id(app, NEXT, "Next workspace tab (fixture)", true, None::<&str>)?;
    let inspect = MenuItem::with_id(app, INSPECT, "Inspect renderer recovery (fixture)", true, None::<&str>)?;
    let close = MenuItem::with_id(app, CLOSE, "Request safe tab close (fixture)", true, None::<&str>)?;
    let status = MenuItem::with_id(
        app, "ge-held-workspace-status", "Host control ready", false, None::<&str>,
    )?;
    let submenu = Submenu::with_items(
        app, "Workspace recovery fixture", true, &[&next, &inspect, &close, &status],
    )?;
    let rejected = Arc::new(AtomicU64::new(0));
    let counter = rejected.clone();
    app.on_menu_event(move |_app, event| {
        if let Some(control) = classify_native_id(event.id.as_ref()) {
            // A full/disconnected queue must not block AppKit/Win32/GTK.
            // The native actor can present bounded busy status on next tick.
            if sender.try_send(control).is_err() {
                let _ = counter.fetch_update(Ordering::Relaxed, Ordering::Relaxed,
                    |n| Some(n.saturating_add(1)));
            }
        }
    });
    Ok(HeldNativeControls { submenu, status, rejected })
}

impl HeldNativeControls {
    /// Called by native actor after Registry lock/borrow is released; menu
    /// operations may hop to the GUI thread. Never run while holding registry
    /// lock or waiting for a WebView response.
    pub fn publish_notice(&self, notice: &NativeNotice) -> tauri::Result<()> {
        let status = match notice {
            NativeNotice::Selection(_) => "Native selection changed",
            NativeNotice::Recovery { offer: RecoveryOffer::ReplaceAvailable, .. } =>
                "Recovery safety checks passed: native confirmation required",
            NativeNotice::Recovery { offer: RecoveryOffer::ReadOnlyPreview(_), .. } =>
                "Recovery blocked: read-only last acknowledged preview only",
            NativeNotice::Recovery { offer: RecoveryOffer::NoFailure, .. } =>
                "No failed content renderer",
            NativeNotice::CloseNeedsCheckpoint(_) => "Close needs quiescent draft checkpoint",
            NativeNotice::CloseBlocked { .. } => "Close blocked: preserve unfinished ownership",
            NativeNotice::CloseCanReserve(_) => "Close eligible: native confirmation required",
            NativeNotice::NoDocument => "No active workspace document",
        };
        self.status.set_text(status)
    }

    pub fn rejected_control_count(&self) -> u64 {
        self.rejected.load(Ordering::Relaxed)
    }
}

/// A native actor step outside the menu callback. State transition returns
/// metadata even if native status publication fails, so caller keeps latest
/// snapshot/notice and can republish. No renderer message is involved.
pub fn drain_one(
    registry: &mut Registry,
    inbox: &NativeControlInbox,
) -> std::result::Result<NativeNotice, TryRecvError> {
    inbox.try_next().map(|control| registry.native_control(control))
}

/// The fixture's native confirmation dialog calls this only after the user
/// accepts its exact captured NativeDecisionTarget. A stale generation or
/// changed resource/journal status fails closed. This returns a ticket only:
/// separate native host worker actually destroys/replaces and supplies proof.
pub fn reserve_from_explicit_native_confirmation(
    registry: &mut Registry,
    target: &NativeDecisionTarget,
    kind: TransitionKind,
    approved: bool,
) -> std::result::Result<Option<TransitionTicket>, Denied> {
    if !approved { return Ok(None); }
    registry.reserve_native_decision(target, kind).map(Some)
}


// Standalone synthetic native content seats only. No current product or main
// label can enter this fixture adapter. Existing detached ReviewWindows and
// RepoWindows remain untouched. Labels cannot be reused across generations,
// so a delayed native Destroyed event cannot be attributed to a replacement.
const FIXTURE_PREFIX: &str = "ge-held-content-";
const MAX_FIXTURE_LABELS: usize = 512;

#[derive(Default)]
pub struct FixtureSeats {
    live: BTreeMap<DocumentId, Lease>,
    used_labels: HashSet<String>,
}

impl FixtureSeats {
    /// Native fixture creator calls only after real WebviewWindow construction.
    /// Label comes from the verified native owner assigned for this generation.
    pub fn register(&mut self, app: &AppHandle, lease: Lease) -> std::result::Result<(), String> {
        let label = lease.source().label();
        if !label.starts_with(FIXTURE_PREFIX)
            || self.live.contains_key(&lease.document)
            || self.used_labels.contains(label)
            || self.used_labels.len() >= MAX_FIXTURE_LABELS
            || app.get_webview_window(label).is_none()
        {
            return Err("fixture seat registration refused".into());
        }
        self.used_labels.insert(label.into());
        self.live.insert(lease.document, lease);
        Ok(())
    }

    /// Map host selection to actual native window visibility/focus. Run on
    /// host worker outside Registry lock and menu callback, not via eval/emit.
    /// Failure keeps the host registry and the old view alive for inspection.
    pub fn apply_selection(
        &self, app: &AppHandle, snapshot: &ShellSnapshot,
    ) -> std::result::Result<(), String> {
        let Some(selected) = snapshot.selected else { return Ok(()); };
        let lease = self.live.get(&selected).ok_or("selected fixture renderer is unavailable")?;
        let target = app.get_webview_window(lease.source().label())
            .ok_or("selected fixture window is no longer available")?;
        // Confirm the new peer can be shown before hiding the previous view.
        // Do not await a JS acknowledgement to change native shell selection.
        target.show().map_err(|e| e.to_string())?;
        target.set_focus().map_err(|e| e.to_string())?;
        for (id, other) in &self.live {
            if *id == selected { continue; }
            if let Some(window) = app.get_webview_window(other.source().label()) {
                window.hide().map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    /// A separate native worker, after explicit user confirmation and registry
    /// transition ticket, can destroy only the exact synthetic fixture window.
    /// A successful destroy() request is NOT a completion receipt. Finish
    /// replacement/close only after actual native Destroyed event below.
    /// No product window, PTY, external process, Git or AI operation is touched.
    pub fn request_exact_fixture_destroy(
        &self, app: &AppHandle, permit: NativeDestroyPermit,
    ) -> std::result::Result<(), (NativeDestroyPermit, String)> {
        let Some(lease) = self.live.get(&permit.document()) else {
            return Err((permit, "fixture seat unavailable".into()));
        };
        if lease.generation != permit.generation() || lease.source() != permit.source()
            || !lease.source().label().starts_with(FIXTURE_PREFIX)
        {
            return Err((permit, "stale fixture destroy permit".into()));
        }
        let Some(window) = app.get_webview_window(lease.source().label()) else {
            return Err((permit, "fixture window already missing; native receipt required".into()));
        };
        match window.destroy() {
            Ok(()) => Ok(()), // await actual native Destroyed event; not proof
            Err(error) => Err((permit, error.to_string())),
        }
    }

    /// Call only from the actual native WindowEvent::Destroyed handler, not
    /// from renderer IPC. Never fabricate this receipt from a timeout/label.
    pub fn observe_native_destroyed(&mut self, label: &str) -> Option<NativeDestroyed> {
        let id = self.live.iter().find_map(|(id, lease)|
            (lease.source().label() == label).then_some(*id))?;
        let lease = self.live.remove(&id)?;
        Some(NativeDestroyed {
            document: id, generation: lease.generation, source: lease.source().clone(),
        })
    }
}
