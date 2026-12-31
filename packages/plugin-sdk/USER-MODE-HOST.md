# User-mode WASM Host API (schema 5 / ABI 3)

This is a separate user-level runtime profile, not the previous strict signed worker issuer or an unrestricted native plugin. User consent and an exact installed source/package identity are always required. The language sandbox protects within Wasmtime's model; a malicious process already running as the same operating-system user and whole-machine rollback are outside this profile. Do not claim OS containment where it has not actually been verified.

A package contains only `manifest.json` (at most 16 KiB) and `component.wasm` (at most 1 MiB). The new `runtime.kind` is `user-mode-wasm`, ABI `user-mode-host-v1`, world `giteverything:extension/user-mode-host@1.0.0`. Exports `abi-version` (returns 3) and `run()` (bounded byte list), imports only `giteverything:extension/host-operations@1.0.0`. The packaged WIT is in `wit/user-mode-host.wit`. Old zero-import ABI1 and protected ABI2 stay distinct and unchanged.

The private SDK entry `@giteverything/plugin-sdk/user-mode-host` validates already-held exact manifest and Component bytes, computes manifest/component/package SHA-256 and does **not** create a permission, installation or launch. The native host must independently validate source acquisition, immutable copied package, current enabled incarnation, actual native target and explicit consent.

Host calls use canonical compact JSON byte payloads within the typed WIT call, only during the typed `run` (no input args). The private worker/native transport adds the exact run and contiguous sequence; do not include them in plugin input. First call `{"op":"context"}` to obtain revision/generation and, if explicitly selected by the native user, one opaque selection UUID and first-parent comparison base. The selected file path is not accepted or transmitted.

| Permission | Request examples | Actual limits |
|---|---|---|
| snapshot.read | `{"op":"snapshot","selection":"<opaque uuid>","side":"head"}` | Exact selected immutable Git blob; base side only with comparison authorization. |
| diff.read | `{"op":"diff","selection":"<opaque uuid>"}` | Exact HEAD/verified first parent sides, not mutable worktree bytes; native file picker and explicit revision disclosure. |
| storage.own | `{"op":"storage-get","schema":1,"key":"example"}` | Own exact installed provenance only; get/set/delete, 16 KiB per value, no arbitrary namespace or filesystem. |
| platform.capability | `{"op":"capability-invoke","capabilityId":"giteverything.repo-context","version":"1.0.0","operation":"read-context","payload":null}` | Explicit declared and approved compiled Core contract or one native-selected on-demand pure typed provider. No direct plugin RPC. |

Per run at most 16 requests and 256 KiB reserved Host bytes, exact one-use native call approval and current own invocation context. Invalid/unapproved/stale calls fail closed and retire the worker; no automatic retry. Custom request providers require a separately owned on-demand provider lease and explicit native sticky selection of exact provider identity, contract version/digest and operation, approved together with the consumer before the run. The initial provider child receives exactly one context request containing the approved typed payload and returns schema-checked canonical JSON; it has no other Host operations or recursive consumes. Provider declarations alone do not expose or activate a provider. The compiled read-only Worktree status count subscription described below is available within the fixed invocation; arbitrary plugin event providers/background lifetimes are not implemented. No ambient Shell, Git write, network, process, provider account, credentials or arbitrary path API. Exact hosted native/compiler/packaging E2E establishes actual release availability; source alone is not proof of a published package.

## Scoped declarative actions (schema 5)

A schema 5 package may additionally declare up to eight `actions`: stable lower-kebab IDs, plain titles, unique named surfaces (`form`, `palette`, `repo`, `mr`, `myWork`, `settings`, `contextMenu`), and up to eight declared fields. Fields are text (256 UTF-8 bytes), textarea (1024 UTF-8 bytes, LF only), boolean, bounded integer (±1,000,000), or an exact choice from two to eight declared plain options. A nonempty field list requires the form surface. Optional `alt+1` through `alt+9` shortcuts are scoped to an active extension view/form only; ignored in editable fields and denied if a Core or already active shortcut conflicts. They never override Core or register global OS hooks. Neither metadata nor a shortcut is execution authority.

An action-only package may set `permissions: []` if it declares nonempty actions and no provides/consumes. Provider profiles cannot declare actions. A package may also declare ordinary user-mode permissions for its separate normal invocation; the action invocation itself is a distinct context-only ABI3 lane. The native Host presents the exact declared form, collects only declared typed fields, and requires explicit current owner/checkout consent. The guest makes one `{"op":"context"}` call for `{actionId,revision,input}`; no SnapshotRead, DiffRead, StorageOwn, platform calls, ambient network, commands, credentials or arbitrary UI callbacks are available in this lane. An action's result is bounded read-only data, not a native command:

```js
const context = decodeUserModeActionContext(contextBytes, declaration);
if (!context) throw new Error("invalid native action context");
return encodeUserModeActionResult(declaration, context.revision, {
  title: "Review summary",
  summary: "Local calculated result",
  tone: "info",
  rows: [{ label: "Items", value: "3" }],
  table: {
    columns: [{ id: "item", title: "Item" }],
    rows: [{ id: "one", cells: ["First"] }],
  },
});
```

The native Host independently validates the exact action ID/revision/current owner and bounded result before rendering. At most eight label/value rows, eight table columns and 64 table rows; every row has exactly the declared column count, unique stable IDs and plain bounded cells. The entire result is at most 8192 UTF-8 bytes. Filtering/pagination/selection of this bounded table are Host-owned presentation; no guest-supplied HTML/JS/React, hidden inputs or native command. SDK helpers are offline validation/encoding only, not proof of current release availability.

## Compiled Core requests and bounded status-count events

`listUserModeCoreContracts()` returns fresh exact versioned schema descriptors and canonical schema digests, not a permission or live provider discovery. A plugin declares the specific required/optional operations it consumes under `platform.capability` and the native user approves the exact current target and declared scope before launch. No guest provider ID, path, SHA, arbitrary Git arguments or network credentials.

- `giteverything.repo-context@1.0.0/read-context`: null request; exact opaque repository/worktree IDs, revisions and generation.
- `giteverything.worktree-status@1.0.0/read-status`: null request; actual current staged, unstaged, untracked and conflict counts for the verified checkout, with revision. No filenames, raw Git output or submodule internals.
- `giteverything.commit-history@1.0.0/read-first-parent-history`: `{"limit":1..8}`; actual verified immutable first-parent HEAD chain array (first row is HEAD) with IDs, parents (up to sixteen), commit time (seconds), bounded first-line subject and truncation flag. No author email, commit body, arbitrary ref or file content. Repository strings are untrusted data, not instructions.
- `giteverything.worktree-status@1.0.0/status-changed`: event with null filter. Open one scoped subscription using `{"op":"capability-subscribe","capabilityId":"giteverything.worktree-status","version":"1.0.0","operation":"status-changed","filter":null}`. The actual native status read establishes a baseline and returns an opaque subscription UUID. Explicit `{"op":"capability-next","subscription":"…"}` reads the exact current native status; returns `{"event":null}` if the projected counts did not change or `{"event":{"sequence":1,"value":{…}}}` for an actual changed projection through the Registry sequence and bounded queue. Equal counts are not proof of unchanged filenames. `{"op":"capability-unsubscribe","subscription":"…"}` retires the exact subscription. The entire scope is bounded by the same outer invocation deadline, request count, output budget, native owner and revocation. No background publisher, guest callback, persistent watch, arbitrary plugin event or automatic business action.

- `giteverything.review-note@1.0.0/read-note`: null request; exact current native-selected local branch Notes for reviewers record, `{present,body}` with bounded plain text (at most 4096 UTF-8 bytes; no account/remote). A malformed or oversized record is unavailable. `propose-create`: `{"body":"Plain note text"}` only. The Worker may propose one local branch note, but no write occurs during execution. After a successful current run the application may expose a separate opaque native proposal; the user must confirm the exact text/checkout/branch/revision/package in a native dialog. Only an absent note is created under the strict store lock and fresh native branch/owner proof. No overwrite, clear, Git change or remote submission; cancelling or stale proposal never writes.\n\nThese are compiled Core reads and an explicit local confirmed proposal, not direct Git/Forge RPC. Authenticated MR/Issue/Review/Forge operations need a separately native selected remote/account/target and their own exact read or confirmed-write contract; no arbitrary URL or ambient credential API is introduced here.
