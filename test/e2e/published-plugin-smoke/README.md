# Published 0.15.112 plugin smoke (Linux)
 
This is a distinct non-admitting test route, not the historical .110/.111 ledger,
PR-candidate E2E or the three-platform installer/upgrade smoke. The test uses
only the exact previously published .112 Linux AppImage, verified public
release metadata, BUILD.json and updater signature. The app is not built,
instrumented, or launched with a test bridge.

A restricted test branch push performs one hosted Linux job. It installs
desktop runtime dependencies (including AT-SPI) in an ephemeral container,
runs the exact extracted AppImage offline with no account/credentials, and
drives only the real UI through its owned accessibility tree. No developer
protocol, direct invoke or worker launch, visual guess, or permission bypass.
The GUI driver first establishes exact native window and WebKit AX ownership,
confirms the default-disabled state, and records successful checks separately.
Failure to qualify a native control is a blocked automation result, not a pass
and not automatically a product defect. The raw job output remains authoritative.

Cases: Developer mode defaults off; local exact declarative example install
disabled, enable, repository dashboard render, disable and confirmed uninstall;
a separate synthetic permission-requesting declarative package remains disabled.
A schema-5 package requests only the compiled scoped worktree status read. Its
installation/enable/native checkout preparation/run are real user-visible
actions. Cancel enable and run before the corresponding explicit approval.
The guest's returned summary requires actual host stage/unstaged/untracked
counts 1/1/1 and conflict count 0 plus the returned revision. The app independently
validates the revision; the GUI verifies summary and revision, then revokes
target/user-mode, confirms removal and verifies original sources and Git state.
The test cannot infer full sandbox isolation, Pi/native provider execution,
remote forge/MR operations, OS signing, physical or cross-platform behavior.

The WAT is deterministic and the exact 1,543-byte component binary is checked
in with its SHA-256 and package identity. Offline fixture verification can use
the Wasmtime Python 51.0.0 wheel with SHA-256
`cb4a48bae3de3c0ca99a67e05debbe4bfe48bea7f25ac71ee42fb3fd681ef93c`
(Linux x86_64); `python test-guest.py` compiles/validates guest bytes only,
using a mock WIT host to assert the exact request and wrong-count/denied traps.
The native Worker strips the private wire status prefix before WIT returns
Core JSON; the guest accepts only exact compact status JSON with real
40-character lowercase hex revision and the expected counts. Prefix bytes,
malformed/truncated replies, wrong counts, and foreign fields trap.
This does not recompile the app. `node validate-guest.mjs` is an additional
offline exact schema/digest check using the repository's SDK.

Local cloud qualification could verify and extract the signed installer and
load the host AT-SPI runtime, but the executor denied creating the private
D-Bus socket before launch (EPERM). The hosted GUI qualification is not yet
verified. No runtime acceptance is claimed on source or mocks alone.
