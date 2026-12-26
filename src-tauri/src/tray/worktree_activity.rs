use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::image::Image;
use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItem, Menu, MenuBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

use crate::agent_progress::{active_tray_worktrees, verify_tray_checkout, TrayWorktree};

use super::{app_display_name, request_quit, show_main_window};

const OPEN_WORKTREE: &str = "tray-open-worktree";
const ROW_LIMIT: usize = 10;

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MergeRequestGroups {
    mine: Vec<MergeRequestRow>,
    team: Vec<MergeRequestRow>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MergeRequestRow {
    url: String,
    title: String,
    project: String,
    author: Option<String>,
    number: u64,
    created_at: i64,
    #[serde(default)]
    is_draft: bool,
}

#[derive(Default)]
pub(super) struct TrayMergeRequests(Mutex<(u8, MergeRequestGroups)>);

fn clean_label(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect()
}

fn safe_mr_destination(raw: &str) -> bool {
    if raw.len() > 2048 {
        return false;
    }
    tauri::Url::parse(raw).is_ok_and(|url| {
        matches!(url.scheme(), "https" | "http")
            && url.username().is_empty()
            && url.password().is_none()
            && url.host().is_some()
            && url.query().is_none()
            && url.fragment().is_none()
            && url.path().rsplit_once("/-/merge_requests/").is_some_and(|(project, iid)| {
                project.trim_matches('/').contains('/') && iid.parse::<u64>().is_ok_and(|id| id > 0)
            })
    })
}

pub(super) fn replace_merge_requests(app: &AppHandle, days: u8, mut groups: MergeRequestGroups) -> Result<(), String> {
    if !matches!(days, 1 | 3 | 7) || groups.mine.len() > 5 || groups.team.len() > 5 {
        return Err("Invalid tray merge request snapshot.".into());
    }
    for items in [&mut groups.mine, &mut groups.team] {
        items.retain(|row| safe_mr_destination(&row.url) && row.number > 0);
        for row in items {
            row.title = clean_label(&row.title, 500);
            row.project = clean_label(&row.project, 55);
            row.author = row.author.as_deref().map(|author| clean_label(author, 32)).filter(|author| !author.is_empty());
        }
    }
    *app.state::<TrayMergeRequests>().0.lock().map_err(|_| "Tray activity unavailable.")? = (days, groups);
    Ok(())
}

#[derive(Default, PartialEq, Eq)]
struct MenuRows {
    worktrees: Vec<TrayWorktree>,
    mrs: MergeRequestGroups,
    days: u8,
}

impl MenuRows {
    fn active(&self) -> bool {
        self.worktrees.iter().any(|row| row.editing || chrono::Utc::now().timestamp_millis().saturating_sub(row.timestamp as i64) <= 15_000)
    }
}

fn recent_mrs(app: &AppHandle) -> (u8, MergeRequestGroups) {
    let (days, mut rows) = app.state::<TrayMergeRequests>().0.lock()
        .map(|state| state.clone()).unwrap_or_default();
    let days = days.max(1);
    let now = chrono::Utc::now().timestamp_millis();
    let oldest = now - i64::from(days) * 86_400_000;
    for group in [&mut rows.mine, &mut rows.team] {
        group.retain(|row| row.created_at > oldest && row.created_at <= now);
    }
    (days, rows)
}

fn menu(app: &AppHandle, rows: &MenuRows, generation: u64) -> tauri::Result<Menu<tauri::Wry>> {
    let mut menu = MenuBuilder::new(app);
    if rows.active() {
        menu = menu.item(&tauri::menu::MenuItem::new(app, "Agent worktree activity", false, None::<&str>)?);
    }
    for (index, row) in rows.worktrees.iter().enumerate().filter(|(_, row)| row.editing || chrono::Utc::now().timestamp_millis().saturating_sub(row.timestamp as i64) <= 15_000).take(ROW_LIMIT) {
        let count = row.file_count;
        let files = if count == 1 { "file" } else { "files" };
        menu = menu.text(
            format!("worktree-{generation}-{index}"),
            format!("{} · {} · {count} {files} · {}", row.project, row.worktree,
                if row.editing { "Editing" } else { "Recent activity" }),
        );
    }
    let range_label = match rows.days {
        3 => "3 days",
        7 => "1 week",
        _ => "24h",
    };
    let mut range = SubmenuBuilder::new(app, format!("Merge Requests · {range_label}"));
    for (days, label) in [(1, "24h"), (3, "3 days"), (7, "1 week")] {
        range = range.item(&CheckMenuItem::with_id(
            app, format!("range-{days}"), label, true, rows.days.max(1) == days, None::<&str>,
        )?);
    }
    menu = menu.separator().item(&range.build()?);

    for (id, heading, entries) in [
        ("mine", "My Merge Requests", &rows.mrs.mine),
        ("team", "Team Merge Requests", &rows.mrs.team),
    ] {
        if entries.is_empty() {
            continue;
        }
        menu = menu.item(&tauri::menu::MenuItem::new(app, heading, false, None::<&str>)?);
        for (index, row) in entries.iter().enumerate() {
            let author = row.author.as_deref().map(|author| format!(" · @{author}")).unwrap_or_default();
            menu = menu.text(
                format!("{id}-{generation}-{index}"),
                format!("!{} · {}    {}{author}", row.number, clean_label(&row.title, 80), row.project),
            );
        }
    }
    menu.separator()
        .text("open", format!("Open {}", app_display_name()))
        .separator()
        .text("quit", "Quit")
        .build()
}

pub(super) struct TrayMenuState(Arc<Mutex<(u64, MenuRows)>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EditWave {
    path: String,
    project: String,
    worktree: String,
    file_count: usize,
    wave: u64,
}

pub(super) fn snapshot(app: &AppHandle) -> Result<serde_json::Value, String> {
    let (days, latest_mrs) = recent_mrs(app);
    let state = app.state::<TrayMenuState>();
    let guard = state.0.lock().map_err(|_| "Tray activity unavailable.")?;
    let (generation, rows) = &*guard;
    // A login, range, or host change invalidates visible MR text immediately.
    let mrs_current = latest_mrs == rows.mrs && days == rows.days;
    let group = |entries: &[MergeRequestRow]| -> Vec<_> {
        entries.iter().map(|row| serde_json::json!({
            "title": row.title, "project": row.project, "author": row.author,
            "number": row.number, "createdAt": row.created_at, "isDraft": row.is_draft,
        })).collect()
    };
    Ok(serde_json::json!({
        "generation": generation, "days": days,
        "worktrees": rows.worktrees.iter().map(|row| serde_json::json!({
            "project": row.project, "worktree": row.worktree, "fileCount": row.file_count,
            "editing": row.editing, "timestamp": row.timestamp,
        })).collect::<Vec<_>>(),
        "mine": if mrs_current { group(&rows.mrs.mine) } else { Vec::new() },
        "team": if mrs_current { group(&rows.mrs.team) } else { Vec::new() },
        "historyHours": 72,
    }))
}

pub(super) async fn action(app: &AppHandle, action: &str, generation: Option<u64>, index: Option<usize>, days: Option<u8>) -> Result<(), String> {
    let close = || {
        if let Some(window) = app.get_webview_window("tray-popover") {
            let _ = window.hide();
        }
    };
    match action {
        "close" => close(),
        "open" => { close(); show_main_window(app); },
        "quit" => {
            close();
            let handle = app.clone();
            app.run_on_main_thread(move || { request_quit(&handle); }).map_err(|e| e.to_string())?;
        },
        "settings" | "view-mine" | "view-team" => {
            close();
            show_main_window(app);
            let _ = app.emit_to("main", "tray-navigation", action);
        },
        "refresh" => { let _ = app.emit_to("main", "tray-refresh", ()); },
        "range" => {
            let days = days.filter(|d| matches!(d, 1 | 3 | 7)).ok_or("Invalid MR range.")?;
            let state = app.state::<TrayMergeRequests>();
            if let Ok(mut current) = state.0.lock() {
                if current.0 != days { *current = (days, MergeRequestGroups::default()); }
            }
            let _ = app.emit_to("main", "tray-mr-range", days);
        },
        "worktree" | "mine" | "team" => {
            let index = index.ok_or("Missing tray row.")?;
            let state = app.state::<TrayMenuState>();
            let (destination, checkout) = {
                let guard = state.0.lock().map_err(|_| "Tray activity unavailable.")?;
                if Some(guard.0) != generation { return Err("Tray activity changed. Please try again.".into()); }
                let checkout = if action == "worktree" { guard.1.worktrees.get(index).cloned() } else { None };
                let destination = match action {
                    "worktree" => checkout.as_ref().map(|row| (OPEN_WORKTREE, row.path.clone())),
                    "mine" => guard.1.mrs.mine.get(index).map(|row| ("tray-open-merge-request", row.url.clone())),
                    "team" => guard.1.mrs.team.get(index).map(|row| ("tray-open-merge-request", row.url.clone())),
                    _ => None,
                }.ok_or("Tray row no longer available.")?;
                (destination, checkout)
            };
            if let Some(row) = checkout {
                if !verify_tray_checkout(&row).await { return Err("Worktree no longer available.".into()); }
            } else {
                // Recheck current MR account/range snapshot, not just display generation.
                let (_, groups) = recent_mrs(app);
                let rows = if action == "mine" { groups.mine } else { groups.team };
                if !rows.iter().any(|row| row.url == destination.1) {
                    return Err("Merge request no longer available.".into());
                }
            }
            close();
            show_main_window(app);
            let _ = app.emit_to("main", destination.0, destination.1);
        },
        _ => return Err("Unknown tray action.".into()),
    }
    Ok(())
}

// All coordinates are physical pixels, including a monitor at a negative origin.
fn placement(anchor: (i32, i32), area: (i32, i32, u32, u32), scale: f64, bottom: bool) -> (i32, i32, u32, u32) {
    let (left, top, aw, ah) = area;
    let right = left.saturating_add(aw as i32);
    let lower = top.saturating_add(ah as i32);
    let gap = (8.0 * scale).round() as i32;
    let w = ((455.0 * scale).round() as u32).min(aw);
    let y_edge = anchor.1.clamp(top, lower);
    let room = if bottom { y_edge - top } else { lower - y_edge };
    let h = ((730.0 * scale).round() as u32).min(ah).min(room.saturating_sub(gap).max(1) as u32);
    let x = (anchor.0 - w as i32 / 2).clamp(left, right - w as i32);
    let y = if bottom { y_edge - gap - h as i32 } else { y_edge + gap };
    (x, y.clamp(top, lower - h as i32), w, h)
}

fn show_popover(app: &AppHandle, point: PhysicalPosition<f64>, rect: tauri::Rect) -> Result<(), String> {
    let monitor = app.monitor_from_point(point.x, point.y).map_err(|e| e.to_string())?.or(app.primary_monitor().map_err(|e| e.to_string())?)
        .ok_or("Monitor unavailable")?;
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let position = rect.position.to_physical::<i32>(scale);
    let size = rect.size.to_physical::<u32>(scale);
    let bottom = cfg!(windows) && point.y > f64::from(area.position.y) + f64::from(area.size.height) / 2.0;
    let anchor_y = if bottom { position.y } else { position.y.saturating_add(size.height as i32) };
    let (x, y, w, h) = placement(
        (position.x.saturating_add(size.width as i32 / 2), anchor_y),
        (area.position.x, area.position.y, area.size.width, area.size.height), scale, bottom,
    );
    let window = match app.get_webview_window("tray-popover") {
        Some(window) => window,
        None => WebviewWindowBuilder::new(app, "tray-popover", WebviewUrl::App("tray-popover.html".into()))
            .title("GitEverything activity").decorations(false).always_on_top(true)
            .skip_taskbar(true).resizable(false).visible(false).inner_size(455.0, 730.0)
            .build().map_err(|e| e.to_string())?,
    };
    window.set_size(PhysicalSize::new(w, h)).map_err(|e| e.to_string())?;
    window.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

/// Put the activity mark in the transparent margin of the installed icon.
/// Use a white ring so the mark remains readable against either OS appearance.
#[cfg(windows)]
fn active_icon(icon: &Image<'_>) -> Image<'static> {
    let mut rgba = icon.rgba().to_vec();
    let width = icon.width();
    let height = icon.height();
    let side = width.min(height) as f64;
    let radius = side * 0.14;
    let center_x = f64::from(width) - radius - side * 0.035;
    let center_y = f64::from(height) - radius - side * 0.035;
    let inner = radius * 0.72;
    for (index, pixel) in rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let x = (index % width as usize) as f64 + 0.5 - center_x;
        let y = (index / width as usize) as f64 + 0.5 - center_y;
        let distance = x * x + y * y;
        if distance <= radius * radius {
            let color = if distance > inner * inner {
                [255, 255, 255, 255]
            } else {
                [180, 31, 60, 255]
            };
            pixel.copy_from_slice(&color);
        }
    }
    Image::new_owned(rgba, width, height)
}

#[cfg(target_os = "macos")]
fn template_icon(active: bool) -> Image<'static> {
    let mut rgba = Vec::with_capacity(36 * 36 * 4);
    let disk = |x: f64, y: f64, cx: f64, cy: f64, radius: f64| {
        radius + 0.5 - (x - cx).hypot(y - cy)
    };
    for y in 0..36 {
        for x in 0..36 {
            let (x, y) = (f64::from(x) + 0.5, f64::from(y) + 0.5);
            // Branch stems, two end nodes and the brand's AI spark.
            let stem = disk(x, y, 11.0, y.clamp(9.0, 26.0), 1.4);
            let diagonal = ((y + x - 32.0).abs() / std::f64::consts::SQRT_2)
                .max((x - 21.5).max(11.0 - x));
            let branch = 1.8 - diagonal;
            let top = disk(x, y, 11.0, 8.0, 3.2);
            let bottom = disk(x, y, 11.0, 27.0, 3.2);
            let spark = 4.7 - (x - 24.5).abs() - (y - 9.0).abs();
            let badge = if active {
                disk(x, y, 29.0, 28.0, 3.8)
            } else {
                0.0
            };
            let alpha = stem.max(branch).max(top).max(bottom).max(spark).max(badge);
            rgba.extend_from_slice(&[0, 0, 0, (alpha.clamp(0.0, 1.0) * 255.0) as u8]);
        }
    }
    Image::new_owned(rgba, 36, 36)
}

pub(super) fn setup(app: &AppHandle) -> tauri::Result<()> {
    // Current generation only: an item from an open but outdated platform menu
    // must not open whatever worktree now happens to occupy the same row.
    app.manage(TrayMergeRequests::default());
    let current = Arc::new(Mutex::new((0u64, MenuRows::default())));
    app.manage(TrayMenuState(Arc::clone(&current)));
    let opening = Arc::new(AtomicBool::new(false));
    let fallback = Arc::new(AtomicBool::new(false));
    let mut builder = TrayIconBuilder::new()
        .tooltip(app_display_name())
        .menu(&menu(app, &MenuRows::default(), 0)?)
        // Right click always keeps the native fallback; if rich popup creation
        // fails, the next left click also opens the menu.
        .show_menu_on_left_click(false)
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, position, rect, .. } = event {
                if fallback.load(Ordering::Acquire) || opening.swap(true, Ordering::AcqRel) { return; }
                let opening = Arc::clone(&opening);
                let fallback = Arc::clone(&fallback);
                let tray = tray.clone();
                let app = tray.app_handle().clone();
                tauri::async_runtime::spawn(async move {
                    if show_popover(&app, position, rect).is_err() {
                        fallback.store(true, Ordering::Release);
                        let _ = tray.set_show_menu_on_left_click(true);
                        let _ = crate::diagnostics::record_diagnostic_event(app.clone(), crate::diagnostics::DiagnosticEvent::AgentTrayPopoverFailed).await;
                    }
                    opening.store(false, Ordering::Release);
                });
            }
        })
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "quit" => {
                request_quit(app);
            }
            id => {
                if let Some(days) = id.strip_prefix("range-").and_then(|raw| raw.parse::<u8>().ok()) {
                    if matches!(days, 1 | 3 | 7) {
                        let _ = app.emit_to("main", "tray-mr-range", days);
                    }
                    return;
                }
                let Some((kind, key)) = id.split_once('-') else { return; };
                let Some((generation, index)) = key.split_once('-') else { return; };
                let (Ok(generation), Ok(index)) =
                    (generation.parse::<u64>(), index.parse::<usize>())
                else {
                    return;
                };
                // Use the same exact-generation, scope-checked route as the popover.
                let app = app.clone();
                let kind = kind.to_string();
                tauri::async_runtime::spawn(async move {
                    let _ = action(&app, &kind, Some(generation), Some(index), None).await;
                });
            }
        });
    #[cfg(windows)]
    let original = app.default_window_icon().map(|icon| {
        Image::new_owned(icon.rgba().to_vec(), icon.width(), icon.height())
    });
    #[cfg(target_os = "macos")]
    let (original, active) = (Some(template_icon(false)), Some(template_icon(true)));
    #[cfg(target_os = "macos")]
    {
        builder = builder.icon_as_template(true);
    }
    #[cfg(windows)]
    let active = original.as_ref().map(active_icon);
    if let Some(icon) = &original {
        builder = builder.icon(icon.clone());
    }
    let tray = builder.build(app)?;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut generation = 0u64;
        let mut activity_badge = false;
        let mut badge_error_logged = false;
        let mut menu_error_logged = false;
        let mut read_error_logged = false;
        let mut waves: HashMap<String, u64> = HashMap::new();
        let mut previous_rows = Vec::new();
        loop {
            let read = tauri::async_runtime::spawn_blocking(active_tray_worktrees)
                .await.ok().and_then(Result::ok);
            if read.is_some() {
                read_error_logged = false;
            } else if !read_error_logged {
                read_error_logged = true;
                let _ = crate::diagnostics::record_diagnostic_event(app.clone(), crate::diagnostics::DiagnosticEvent::AgentTrayReadFailed).await;
            }
            let now = chrono::Utc::now().timestamp_millis().max(0) as u64;
            if let Some(rows) = read {
                // One ping per worktree edit wave, not per file/tool event. Allow
                // a new wave only after 60s without confirmed editing.
                for row in rows.iter().filter(|row| row.editing) {
                    let previous = waves.insert(row.path.clone(), now);
                    if previous.is_none_or(|last| now.saturating_sub(last) > 60_000) {
                        let _ = app.emit_to("main", "tray-worktree-edit-started", EditWave {
                            path: row.path.clone(), project: row.project.clone(), worktree: row.worktree.clone(), file_count: row.file_count, wave: now,
                        });
                    }
                }
                waves.retain(|_, last| now.saturating_sub(*last) <= 60_000);
                previous_rows = rows;
            }
            let rows = if read_error_logged { Vec::new() } else { previous_rows.clone() };
            // Cap the displayed historical rows, never trim editing worktrees.
            // Frontend ranges filter the bounded local history; keep editing rows intact.
            let (days, mrs) = recent_mrs(&app);
            let rows = MenuRows { worktrees: rows, mrs, days };
            let editing = rows.active();
            let Some(changed) = current.lock().ok().map(|state| state.1 != rows)
            else {
                break;
            };
            if changed {
                let next = generation.wrapping_add(1);
                let updated = menu(&app, &rows, next).is_ok_and(|native_menu| tray.set_menu(Some(native_menu)).is_ok());
                if updated {
                    if let Ok(mut state) = current.lock() {
                        *state = (next, rows);
                    }
                    generation = next;
                    menu_error_logged = false;
                } else if !menu_error_logged {
                    menu_error_logged = true;
                    let _ = crate::diagnostics::record_diagnostic_event(app.clone(), crate::diagnostics::DiagnosticEvent::AgentTrayMenuFailed).await;
                }
            }
            if activity_badge != editing {
                if let Some(icon) = if editing { &active } else { &original } {
                    #[cfg(target_os = "macos")]
                    let result = tray.set_icon_with_as_template(Some(icon.clone()), true);
                    #[cfg(windows)]
                    let result = tray.set_icon(Some(icon.clone()));
                    if result.is_ok() {
                        activity_badge = editing;
                        badge_error_logged = false;
                        let event = if editing { crate::diagnostics::DiagnosticEvent::AgentTrayActivityShown }
                            else { crate::diagnostics::DiagnosticEvent::AgentTrayActivityCleared };
                        let _ = crate::diagnostics::record_diagnostic_event(app.clone(), event).await;
                    } else if !badge_error_logged {
                        badge_error_logged = true;
                        let _ = crate::diagnostics::record_diagnostic_event(app.clone(), crate::diagnostics::DiagnosticEvent::AgentTrayIconFailed).await;
                    }
                } else {
                    activity_badge = editing;
                }
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_worktree_activity_activates_badge() {
        let mrs = MergeRequestGroups {
            mine: vec![MergeRequestRow {
                url: "https://git.example/team/repo/-/merge_requests/10".into(),
                title: "Test".into(),
                project: "team/repo".into(),
                author: Some("maya".into()),
                number: 10,
                created_at: 0,
                is_draft: false,
            }],
            team: vec![],
        };
        for editing in [false, true] {
            for new_mrs in [false, true] {
                let rows = MenuRows {
                    days: 1,
                    mrs: if new_mrs { mrs.clone() } else { MergeRequestGroups::default() },
                    worktrees: if editing {
                        vec![TrayWorktree {
                            path: "/unused".into(),
                            project: "repo".into(),
                            worktree: "branch".into(),
                            file_count: 1,
                            editing: true,
                            timestamp: 0,
                            common: "/unused/.git".into(),
                        }]
                    } else {
                        vec![]
                    },
                };
                assert_eq!(rows.active(), editing);
            }
        }
    }

    #[test]
    fn popup_placement_clamps_scaled_negative_monitor() {
        let top = placement((-1918, 25), (-1920, 20, 1920, 1080), 2.0, false);
        assert_eq!(top.0, -1920);
        assert!(top.1 >= 20 && top.1 + top.3 as i32 <= 1100);
        let bottom = placement((1919, 1040), (0, 0, 1920, 1040), 1.25, true);
        assert!(bottom.0 + bottom.2 as i32 <= 1920);
        assert!(bottom.1 + (bottom.3 as i32) < 1040);
    }

    #[test]
    fn menu_destinations_are_canonical_mr_urls() {
        assert!(safe_mr_destination("https://git.example/group/repo/-/merge_requests/10"));
        assert!(!safe_mr_destination("https://secret@git.example/group/repo/-/merge_requests/10"));
        assert!(!safe_mr_destination("https://git.example/group/repo/-/merge_requests/10?debug=1"));
        assert!(!safe_mr_destination("https://git.example/group/repo/-/issues/10"));
        assert!(!safe_mr_destination("https://git.example/group/repo/-/merge_requests/10/diffs"));
    }
}
