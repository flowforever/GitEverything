import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Structural qualification only. Actual native packaged-window tests remain
// required; this catches accidental registration/gating changes at source.
const read = (path) =>
  readFileSync(new URL("../../src-tauri/src/" + path, import.meta.url), "utf8");
const host = read("extensions/broker/harness_selection/host_context.rs");
const target = read(
  "extensions/broker/harness_selection/host_context/live_target.rs",
);
const surface = read(
  "extensions/broker/harness_selection/host_context/settings_surface.rs",
);
const setup = read("lib.rs");

test("native Settings surface commands are wired to the existing actual main-window owner gate", () => {
  for (const operation of ["begin", "prepare", "stage", "revoke"]) {
    assert.equal(
      setup.split(
        "host_context::settings_surface::settings_chat_" + operation + ",",
      ).length,
      2,
    );
    assert.match(
      surface,
      new RegExp("pub\\(crate\\) async fn settings_chat_" + operation),
    );
  }
  assert.match(
    setup,
    /let settings_surface=.*settings_surface_build_available/,
  );
  assert.match(setup, /user_local_harness\|\|settings_surface/);
  assert.match(setup, /attach_main_window\(&window\)/);
  assert.match(
    target,
    /pub\(super\) fn settings_owner[\s\S]*?settings_surface_build_available[\s\S]*?native_window_owner\(window,focus,/,
  );
  const owner = target.slice(
    target.indexOf("fn native_window_owner("),
    target.indexOf("/// Separate local-user build policy"),
  );
  assert.match(owner, /window\.label\(\)!="main"/);
  assert.match(owner, /window\.is_visible\(\)/);
  assert.match(owner, /window\.is_focused\(\)/);
  assert.match(owner, /packaged_origin\(&url/);
  assert.match(owner, /try_state::<HostContexts>/);
  assert.match(owner, /host\.current_window\(\)/);
});

test("Settings UI principal has bounded exact lifecycle and no config or Agent transport authority", () => {
  assert.match(surface, /struct SettingsUiPrincipal/);
  assert.match(surface, /scope\.proposal\.is_some\(\)/);
  assert.match(surface, /self\.active = None/);
  assert.match(surface, /state\.window != Some\(window\)/);
  assert.match(surface, /now < s\.expires/);
  assert.match(
    host,
    /s\.settings=settings_surface::SettingsSurfaceState::default\(\)/,
  );
  assert.doesNotMatch(
    surface,
    /Principal::Agent\{|VerifiedContext::verified\(|std::fs::|save_settings|run_agent_session|cross_invoke\(/,
  );
});

test("native Settings prepare binds a per-key read revision and native original values, not caller prior values", () => {
  assert.match(
    surface,
    /fn read\(&mut self, window: WindowGeneration[\s\S]*?find\(\|p\| p\.key == key\)/,
  );
  assert.match(
    surface,
    /let original = self\.read\(window,id,section,proposal\.key,now\)/,
  );
  assert.match(surface, /original\.revision != proposal\.expected_revision/);
  assert.match(
    surface,
    /expected_revision:original\.revision,expected_saved:original\.saved,expected_draft:original\.draft/,
  );
  const prepareInput = surface.slice(
    surface.indexOf("pub(crate) struct ProposedPreference"),
    surface.indexOf("/// A fresh local form observation"),
  );
  assert.match(prepareInput, /expected_revision: String/);
  assert.doesNotMatch(prepareInput, /expected_saved|expected_draft/);
});
