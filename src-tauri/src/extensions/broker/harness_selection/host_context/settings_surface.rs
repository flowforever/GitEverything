//! Native owner for the existing trusted Settings UI, not a Git worktree or
//! a provider Agent principal. The renderer still owns the explicit Stage
//! action and form Save; this lease validates a selected field snapshot and
//! consumes exact proposals. No config, shell, plugin, provider, or network
//! access is available here. A future native Agent needs its own verified
//! account/run issuer before it can consume this surface.
use super::{Error, HostContexts, Result, WindowGeneration};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tauri::WebviewWindow;
use uuid::Uuid;

const LEASE_TTL: Duration = Duration::from_secs(600);
const MAX_PREFERENCES: usize = 5;
const DENIED: &str = "Settings assistant context is unavailable or changed.";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum SettingsSection {
    General, Appearance, Notifications, Keyboard, Accounts, Jira,
    BrowserIntegration, Extensions, Git, Syntax, Editor, Terminal, Ai,
    Commands, McpServers, AgentIntegrations, Automations, About,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum PreferenceKey {
    CloseToTray, CreatePrsAsDraft, ShowSelectionHint,
    ShowBoardSelectionHint, ShowLineStageHint,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Preference {
    key: PreferenceKey,
    saved: bool,
    draft: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ProposedPreference {
    key: PreferenceKey,
    value: bool,
    expected_saved: bool,
    expected_draft: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SurfaceReceipt {
    context_id: String,
    section: SettingsSection,
    preferences: Vec<Preference>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OfferReceipt {
    offer_id: String,
}

/// The real native window generation is the Core UI owner proof. IDs supplied
/// from the renderer are only lookup handles, never a Principal or authority.
#[derive(Clone, Copy, PartialEq, Eq)]
struct SettingsUiPrincipal {
    window: WindowGeneration,
    id: Uuid,
}
struct Surface {
    owner: SettingsUiPrincipal,
    section: SettingsSection,
    preferences: Vec<Preference>,
    expires: Instant,
    proposal: Option<(Uuid, ProposedPreference)>,
}

#[derive(Default)]
pub(super) struct SettingsSurfaceState {
    active: Option<Surface>,
}

fn valid_id(raw: &str) -> Result<Uuid> {
    let id: Uuid = raw.parse().map_err(|_| Error::Denied)?;
    if id.is_nil() || id.get_version_num() != 4 || id.to_string() != raw {
        return Err(Error::Denied);
    }
    Ok(id)
}

impl SettingsSurfaceState {
    fn begin(&mut self, window: WindowGeneration, section: SettingsSection,
        preferences: Vec<Preference>, now: Instant) -> Result<SurfaceReceipt> {
        if preferences.is_empty() || preferences.len() > MAX_PREFERENCES ||
            preferences.iter().enumerate().any(|(i,p)| preferences[..i].iter().any(|q| q.key == p.key)) {
            return Err(Error::Denied);
        }
        let id = Uuid::new_v4();
        if id.is_nil() { return Err(Error::Internal); }
        let receipt = SurfaceReceipt {context_id: id.to_string(), section, preferences: preferences.clone()};
        self.active = Some(Surface {owner: SettingsUiPrincipal {window,id}, section, preferences,
            expires: now + LEASE_TTL, proposal: None});
        Ok(receipt)
    }
    fn exact(&mut self, window: WindowGeneration, id: Uuid, section: SettingsSection,
        now: Instant) -> Result<&mut Surface> {
        self.active.as_mut().filter(|s| s.owner == (SettingsUiPrincipal {window,id}) &&
            s.section == section && now < s.expires).ok_or(Error::Stale)
    }
    fn prepare(&mut self, window: WindowGeneration, id: Uuid, section: SettingsSection,
        proposal: ProposedPreference, now: Instant) -> Result<OfferReceipt> {
        let scope = self.exact(window,id,section,now)?;
        if scope.proposal.is_some() || !scope.preferences.iter().any(|p| p.key == proposal.key &&
            p.saved == proposal.expected_saved && p.draft == proposal.expected_draft) {
            return Err(Error::Denied);
        }
        let offer_id = Uuid::new_v4();
        if offer_id.is_nil() { return Err(Error::Internal); }
        scope.proposal = Some((offer_id, proposal));
        Ok(OfferReceipt {offer_id: offer_id.to_string()})
    }
    fn stage(&mut self, window: WindowGeneration, id: Uuid, section: SettingsSection,
        offer: Uuid, fresh: ProposedPreference, now: Instant) -> Result<()> {
        let scope = self.exact(window,id,section,now)?;
        let Some((expected, proposal)) = scope.proposal.as_ref() else {return Err(Error::Denied)};
        // A foreign offer must not retire a different valid one.
        if *expected != offer {return Err(Error::Denied);}
        let matches = proposal == &fresh;
        // Exact offer is single-use, even if the current draft comparison fails.
        self.active = None;
        if !matches {return Err(Error::Stale);}
        Ok(())
    }
    fn revoke(&mut self, window: WindowGeneration, id: Uuid) -> bool {
        if self.active.as_ref().is_some_and(|s| s.owner == (SettingsUiPrincipal {window,id})) {
            self.active = None;
            true
        } else {false}
    }
}

impl HostContexts {
    fn begin_settings_surface(&self, window: WindowGeneration, section: SettingsSection,
        preferences: Vec<Preference>, now: Instant) -> Result<SurfaceReceipt> {
        let mut state = self.state.lock().map_err(|_| Error::Internal)?;
        if state.window != Some(window) {return Err(Error::Stale);}
        state.settings.begin(window,section,preferences,now)
    }
    fn prepare_settings_offer(&self, window: WindowGeneration, id: Uuid, section: SettingsSection,
        proposal: ProposedPreference, now: Instant) -> Result<OfferReceipt> {
        let mut state = self.state.lock().map_err(|_| Error::Internal)?;
        if state.window != Some(window) {return Err(Error::Stale);}
        state.settings.prepare(window,id,section,proposal,now)
    }
    fn stage_settings_offer(&self, window: WindowGeneration, id: Uuid, section: SettingsSection,
        offer: Uuid, fresh: ProposedPreference, now: Instant) -> Result<()> {
        let mut state = self.state.lock().map_err(|_| Error::Internal)?;
        if state.window != Some(window) {return Err(Error::Stale);}
        state.settings.stage(window,id,section,offer,fresh,now)
    }
    fn revoke_settings_surface(&self, window: WindowGeneration, id: Uuid) -> Result<bool> {
        let mut state = self.state.lock().map_err(|_| Error::Internal)?;
        if state.window != Some(window) {return Err(Error::Stale);}
        Ok(state.settings.revoke(window,id))
    }
}

pub(crate) fn settings_surface_build_available(identifier: &str) -> bool {
    use crate::app_identity::{APP_IDENTIFIER, FORK_STABLE_IDENTIFIER, REFACTOR_PREVIEW_IDENTIFIER};
    identifier == APP_IDENTIFIER &&
        (identifier == FORK_STABLE_IDENTIFIER || identifier == REFACTOR_PREVIEW_IDENTIFIER)
}

#[tauri::command]
pub(crate) async fn settings_chat_begin(window: WebviewWindow, section: SettingsSection,
    preferences: Vec<Preference>) -> std::result::Result<SurfaceReceipt, String> {
    let (host, owner) = super::live_target::settings_owner(&window,true).map_err(|_| DENIED.to_owned())?;
    host.begin_settings_surface(owner,section,preferences,Instant::now()).map_err(|_| DENIED.into())
}

#[tauri::command]
pub(crate) async fn settings_chat_prepare(window: WebviewWindow, context_id: String, section: SettingsSection,
    proposal: ProposedPreference) -> std::result::Result<OfferReceipt,String> {
    let (host,owner)=super::live_target::settings_owner(&window,false).map_err(|_| DENIED.to_owned())?;
    let id=valid_id(&context_id).map_err(|_| DENIED.to_owned())?;
    host.prepare_settings_offer(owner,id,section,proposal,Instant::now()).map_err(|_| DENIED.into())
}

/// This is the existing explicit Core Settings Stage action, not a model
/// tool. It only consumes approval for an exact proposal. The trusted form
/// independently rechecks the latest draft and performs ordinary user Save.
#[tauri::command]
pub(crate) async fn settings_chat_stage(window: WebviewWindow, context_id: String,
    section: SettingsSection, offer_id: String, fresh: ProposedPreference) -> std::result::Result<bool,String> {
    let (host,owner)=super::live_target::settings_owner(&window,true).map_err(|_| DENIED.to_owned())?;
    let id=valid_id(&context_id).map_err(|_| DENIED.to_owned())?;
    let offer=valid_id(&offer_id).map_err(|_| DENIED.to_owned())?;
    host.stage_settings_offer(owner,id,section,offer,fresh,Instant::now()).map(|_|true).map_err(|_| DENIED.into())
}

#[tauri::command]
pub(crate) async fn settings_chat_revoke(window: WebviewWindow, context_id: String) -> std::result::Result<bool,String> {
    let (host,owner)=super::live_target::settings_owner(&window,false).map_err(|_| DENIED.to_owned())?;
    let id=valid_id(&context_id).map_err(|_| DENIED.to_owned())?;
    host.revoke_settings_surface(owner,id).map_err(|_| DENIED.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn preference(key: PreferenceKey) -> Preference {Preference {key,saved:false,draft:false}}
    fn proposed(key: PreferenceKey) -> ProposedPreference {
        ProposedPreference {key,value:true,expected_saved:false,expected_draft:false}
    }
    #[test]
    fn settings_surface_build_policy_is_canonical_and_not_a_repo_harness_grant() {
        use crate::app_identity::{APP_IDENTIFIER, FORK_STABLE_IDENTIFIER, REFACTOR_PREVIEW_IDENTIFIER};
        assert!(!settings_surface_build_available("arbitrary.extension"));
        assert_eq!(settings_surface_build_available(FORK_STABLE_IDENTIFIER), APP_IDENTIFIER == FORK_STABLE_IDENTIFIER);
        assert_eq!(settings_surface_build_available(REFACTOR_PREVIEW_IDENTIFIER), APP_IDENTIFIER == REFACTOR_PREVIEW_IDENTIFIER);
    }
    #[test]
    fn settings_surface_exact_owner_key_scope_and_one_use_stage() {
        let host=HostContexts::default();
        let window=host.fixture_open_window();
        let foreign=HostContexts::default().fixture_open_window();
        let now=Instant::now();
        let key=PreferenceKey::CreatePrsAsDraft;
        let receipt=host.begin_settings_surface(window,SettingsSection::General,vec![preference(key)],now).unwrap();
        let context=valid_id(&receipt.context_id).unwrap();
        assert!(host.prepare_settings_offer(foreign,context,SettingsSection::General,proposed(key),now).is_err());
        assert!(host.prepare_settings_offer(window,context,SettingsSection::Appearance,proposed(key),now).is_err());
        assert!(host.prepare_settings_offer(window,context,SettingsSection::General,proposed(PreferenceKey::CloseToTray),now).is_err());
        let offer=host.prepare_settings_offer(window,context,SettingsSection::General,proposed(key),now).unwrap();
        let offer=valid_id(&offer.offer_id).unwrap();
        assert!(host.stage_settings_offer(window,context,SettingsSection::General,Uuid::new_v4(),proposed(key),now).is_err());
        assert!(host.stage_settings_offer(window,context,SettingsSection::General,offer,proposed(key),now).is_ok());
        assert!(host.stage_settings_offer(window,context,SettingsSection::General,offer,proposed(key),now).is_err());
    }
    #[test]
    fn settings_surface_replacement_stale_draft_expiry_and_window_retirement() {
        let host=HostContexts::default();
        let window=host.fixture_open_window();
        let now=Instant::now();
        let key=PreferenceKey::CreatePrsAsDraft;
        let invalid=vec![preference(key),preference(key)];
        assert!(host.begin_settings_surface(window,SettingsSection::General,invalid,now).is_err());
        let first=host.begin_settings_surface(window,SettingsSection::General,vec![preference(key)],now).unwrap();
        let second=host.begin_settings_surface(window,SettingsSection::General,vec![preference(key)],now).unwrap();
        let a=valid_id(&first.context_id).unwrap();let b=valid_id(&second.context_id).unwrap();
        assert!(!host.revoke_settings_surface(window,a).unwrap());
        let offer=host.prepare_settings_offer(window,b,SettingsSection::General,proposed(key),now).unwrap();
        let offer=valid_id(&offer.offer_id).unwrap();
        let mut stale=proposed(key);stale.expected_draft=true;
        assert!(host.stage_settings_offer(window,b,SettingsSection::General,offer,stale,now).is_err());
        assert!(host.stage_settings_offer(window,b,SettingsSection::General,offer,proposed(key),now).is_err());
        let later=host.begin_settings_surface(window,SettingsSection::General,vec![preference(key)],now).unwrap();
        let c=valid_id(&later.context_id).unwrap();
        assert!(host.prepare_settings_offer(window,c,SettingsSection::General,proposed(key),now+LEASE_TTL).is_err());
        host.retire_window(window).unwrap();
        assert!(host.prepare_settings_offer(window,c,SettingsSection::General,proposed(key),now).is_err());
    }
}
