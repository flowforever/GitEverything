"""Immutable App raw-log requirements, independent of mutable Case registry.
The live artifact auditor must retain exact archive, source, job, suite and log
provenance. These maps cover Linux renderer/contract ONLY.
"""
import json
from types import MappingProxyType

def _markers(case, names, variant):
    return frozenset((case, name, variant) for name in names)

def _titles(path, names):
    return frozenset((path, name) for name in names)

APP_LAYER_RENDERER_POLICY = MappingProxyType({
    "GE-APP-001": MappingProxyType({"profile-startup": _markers("GE-APP-001", (
        "real-app-fresh-profile-git-retry-empty-welcome",
        "real-app-repository-picker-reload-reopen-no-duplicate-recents",
    ), "light/1440")}),
    "GE-APP-002": MappingProxyType({"profile-startup": _markers("GE-APP-002", (
        "real-app-legacy-alias-pin-worktree-malformed-record-preserved",
        "real-app-corrupt-settings-refuses-alias-overwrite-visible-error",
    ), "dark/1440")}),
    "GE-APP-003": MappingProxyType({"global-workspace": _markers("GE-APP-003", (
        "real-layout-picker-titlebar-pointer-keyboard-and-reload",
        "real-interface-zoom-persist-reload-native-boundary-reset",
    ), "light/1440-to-900")}),
})
APP_LAYER_CONTRACT_POLICY = MappingProxyType({
    "GE-APP-003": (
        _titles("src/test/workspace-layout-picker.test.tsx", (
            "selects the existing layout and synchronizes the titlebar cycle with persisted choices",
            "keeps the selected mode in this window and logs a bounded storage failure",
        )) |
        _titles("src/test/work-document-tabs.test.tsx", (
            "remembers a keyboard-adjusted width without losing it when collapsed",
        )) |
        _titles("src/test/appearance-zoom.test.tsx", (
            "drives the controller with the settings source",
            "blocks zoom in at the display's maximum with its own reason",
            "keeps Reset live for a clamped saved level, as Ctrl+0 does",
        )) |
        _titles("src/test/zoom-controller.test.ts", (
            "counter-scales only window chrome after native zoom is applied",
            "applies the mirror before the store answers, then reconciles",
            "persists the saved level when a monitor hop clamps after keyboard zoom",
            "rolls the cache and saved level back when a write rejects",
        )) |
        _titles("src/test/zoom-settings-draft.test.tsx", (
            "a form Save carries the live zoom, not the seed-time one",
        ))
    ),
    "GE-APP-004": (
        _titles("src/test/work-document-tabs.test.tsx", (
            "opens once, keeps its entry on another work tab, and closes without changing the current view when inactive",
            "opens once, survives switching tabs, participates in cycling and closes independently",
            "leaves MR tabs open when switching between the chooser and My works",
            "reuses the same MR document after switching queues and closes only its active identity",
            "closes through the existing shortcut and restores the active MR",
            "uses the normal leave guard for the close shortcut and returns to the active review",
        )) |
        _titles("src/test/repository-document-tabs.test.tsx", (
            "opens and reuses a closable tab for each chosen checkout",
            "restores each repository tab's selections and navigation history",
            "closes a background repository without moving the focused tab",
            "closes active repository tabs through their ordered neighbors, then home",
            "drops a pending repository activation after a newer navigation",
        ))
    ),
    "GE-APP-007": (
        _titles("src/test/theme-preferences.test.ts", (
            "lists ten light, ten independent white workspace and ten dark presets",
            "shares Classic White surfaces and changes only first-group accent tokens",
            "keeps every white-workspace surface neutral except the navigation tint",
            "shares neutral dark workspace surfaces and retains every accent identity",
            "changes only the chosen family and does not overwrite either on Follow system",
            "follows the OS using each remembered palette on startup and on changes",
            "restores a new white workspace and dark pair after restarting",
        )) |
        _titles("src/test/glass-motion.test.tsx", (
            "keeps a single decorative layer, real labels and focus; no duplicate controls",
            "fades only the existing content node after navigation and cancels a superseded animation",
            "does not animate routed content when reduced motion is requested",
        ))
    ),
    "GE-APP-010": (
        _titles("src/test/app-language.test.tsx", (
            "changes the mounted UI and lang only once the store commits",
            "does not change the UI when the settings write fails",
        )) |
        _titles("src/test/help-screen.test.tsx", (
            "groups topics, searches article content and restores navigation when cleared",
        )) |
        _titles("src/test/help-content.test.ts", (
            "uses unique section IDs and current branding",
            "makes current workflows independently discoverable",
            "resolves shortcut and inline AI tokens in every section",
        ))
    ),

})

def app_layer_renderer_policy(env):
    if env.get("level") != "renderer-e2e" or env.get("platform") != "linux":
        return None
    p = APP_LAYER_RENDERER_POLICY.get(env.get("caseId"))
    return dict(p) if p else None

def app_layer_contract_policy(env):
    if env.get("level") != "contract" or env.get("platform") != "linux":
        return None
    return APP_LAYER_CONTRACT_POLICY.get(env.get("caseId"))

def verify_app_layer_raw_renderer_log(env, suite_name, log_text):
    policy = app_layer_renderer_policy(env)
    assert policy is not None and suite_name in policy
    expected = policy[suite_name]
    found = []
    prefix = "GE_RENDERER_CHECK "
    for line in log_text.splitlines():
        if not line.startswith(prefix):
            continue
        row = json.loads(line[len(prefix):])
        if row["id"] != env["caseId"]:
            continue
        assert set(row) == {"id", "check", "variant"}
        found.append((row["id"], row["check"], row["variant"]))
    assert len(found) == len(expected) and set(found) == expected, "Missing/duplicated/incorrect raw App Case marker"
