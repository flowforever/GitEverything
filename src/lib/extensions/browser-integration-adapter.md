# Host Browser Integration contribution

`ge.browser-integration` is a **host-owned built-in**, not a package in the
third-party manifest registry. The same native Chrome/Edge integration now
has two separate fixed contribution surfaces through the internal adapter:

| Surface | Existing UI | Authority |
| --- | --- | --- |
| `settings.browserIntegration` | Settings → Browser Integration | Existing native status, explicit Install / Disconnect and host settings commands |
| `app.browserMrHandoff` | Existing automatic GitLab MR handoff | Existing native-admitted queue drain only |

The adapter has a stable ID, immutable metadata and closed host operations.
Discovering a contribution does not read settings, drain a queue, install,
disconnect or change a native registration. Unknown provider IDs and unknown
browsers are rejected before IPC. No raw command names are provided by callers,
and the queue interface exposes neither registration nor settings operations.
The UI continues to own explicit user actions, localized status/errors,
clipboard, loading state, host enable/disable and existing diagnostics.

The native browser host still validates configured and authorized GitLab hosts,
owns installation and native messaging, and admits the queue. The existing
Core handoff subscribes before its first drain, matches and proves checkout
identity, prevents duplicate tabs, and preserves blocked/newer user navigation.
The adapter does not broaden automatic handoff or supply browser/forge
credentials; no new listener or native command is introduced.

This is an internal contribution migration, **not** a third-party Browser
Integration SDK API, external extension runtime, guaranteed browser installation
or approval to reuse arbitrary URL/IPC values. Supporting external providers
later requires a separately versioned API, operating-system registration policy,
permission decisions, and authenticated runtime isolation.

Parity: `browser-integration-adapter.test.ts` exercises fixed command and
payload contracts and negative IDs; existing Settings and MR handoff tests
assert explicit user action, host filtering, subscription/drain/cleanup,
checkout identity, background navigation and duplicate prevention. These are
renderer/contract tests at the existing synthetic transport boundary, not
physical Chrome/Edge installation proof.
