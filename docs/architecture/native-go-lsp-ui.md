# Native Go LSP live-source consumer (qualification candidate)

**Held qualification only:** ordinary debug and production builds do not expose this LSP capability. See the release hold below.

This successor wires the previous bounded Linux gopls candidate into the real
read-only WorktreeFilePreview. The native activation returns a verified HEAD and
matching enabled Go provider scope only on Linux; the renderer also requires a
complete parsed root `go.mod` catalog. Existing explicit Project Tools
registration remains required. Only a freshly settled, numbered, live `.go`
source (not index, immutable historical commit, MR snapshot or external source)
can show the two explicit controls. They use the actual selection in the painted
source island, exact text/newline identity, UTF-16 position and digest of native
bytes. No automatic server invocation/discovery or code editing. The native
server/toolchain picker and explicit one-session approval remain mandatory.

Reference results are explicitly partial. Empty results are not absence proof.
Results are bounded to the native provider scope, exact HEAD, active lease and
request nonce. Cancel/close/source or view change retires the request and sends
native cancellation; native consent dialogs already visible must be dismissed
by the user, but cancellation prevents a later launch. Native rejects canceled
request IDs and terminates its owned process on recognized cancellation; later
response cannot update a retired render. The first Go root-module profile refuses
missing `go.mod`, `replace` directives, nested source modules, BOM and bare CR;
this avoids parent module and workspace guesses. Go process permission is still
ordinary approved user-level execution, not OS-level isolation.

A click on a returned location sends only the opaque request ID and bounded
location **index** to a separate native read. The 60-second retained receipt
contains paths/ranges/digests, not source text. Native validates the current
registration, provider epoch, HEAD, initial module/source and exact destination
bytes/range before returning the text. The renderer rehashes the returned bytes
and compares the entire receipt before attempting the existing read-only
DefinitionSourceOpenContext landing (which rechecks full source). If that
existing source opening path cannot handle e.g. a modified file, a small
read-only source Peek shows context around the validated line, not an editor or
checkout operation. No destination path is accepted from the renderer; an
arbitrary index outside the bounded native receipt is unavailable. Results are
retired on interaction/source/account change; only one native destination read
per collector slot and one UI selection attempt is active at a time.

Local proof: the directly imported production UI TSX was rendered with real
React + JSDOM and a mocked native transport, 8/8 interactions (live vs historical,
actual DOM UTF-16 caret, explicit request, exact target landing, partial/changed
target, cancel and stale source/target, read-only Peek), typed API tests 18/18,
Biome targeted production TS/TSX passed. Native Rust cancellation/frame/transport
unit tests authored but not compiled here. No actual installed gopls, packaged
Tauri or physical native window test was possible. The Linux candidate needs
actual hosted compile and synthetic-module gopls qualification before enabling
it in a released app. Windows/macOS, supported linked external modules, actual
cross-root references, other language providers, and historical LSP navigation
remain unavailable. This does not complete #454.

## Release hold

This integrated candidate is OFF in every shipped or ordinary debug application.
The exact native qualification predicate is `cfg!(all(test,target_os="linux"))`.
Native activation therefore returns no Go navigation proof in normal builds,
all navigation/cancel/destination IPC entry points reject before any owner lookup,
picker, filesystem or process action, and the underlying process entry repeats
the same gate; the Linux process module and launch branch are themselves
compiled only for the Linux test harness. Normal builds select a separate
`lsp_held.rs` deny-only IPC module with the same command names and no native
owner, file, picker, transport or process access. No environment/configuration, renderer or Cargo feature can enable
it. The seam is available solely to qualified Linux native tests; the existing
Renderer mock tests use an explicit synthetic proof. Production exposure needs
a separate reviewed change after real native/gopls qualification. Direct language
Run, Node artifact/source navigation, existing provider receipts and historical
E2E catalog are unchanged. This is not a released LSP feature.
