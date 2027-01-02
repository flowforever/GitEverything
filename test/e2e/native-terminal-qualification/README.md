# Held Linux native Terminal core qualification (non-admitting)

This is an explicit native **Rust test binary**, not a release build, signed
package E2E, browser fixture, or replacement for the real native consent dialog.
It uses the exact existing `workspace_shell`, `write_inner`, `resize_inner`,
`close_inner`, `has_live_inner`, `VerifiedCheckout::from_registered`,
`require_registered` and volatile receipt primitives. Tauri's actual native
`Channel::new` consumes the real PTY events in the Rust test, without a Webview.
No production command, plugin permission, or test IPC endpoint is added.
The test is Linux-only, `cfg(test)` and explicitly ignored by normal tests.
No claim about macOS, Windows/ConPTY, native picker/consent, frontend hide/show,
IME, installed-package behavior or physical UI follows from this result.

## Exact compile and isolated execution

Use an explicitly reviewed exact source/tree containing this test; record
candidate commit/tree, locked Cargo.lock SHA, Rust compiler/host, runner image,
and exact executable SHA256. Reuse an already built **same-source** Linux
libtest binary from the ordinary Rust CI where possible. Otherwise compile
only the library test target in a disposable build workspace with the existing
Rust CI dependency recipe. As in the existing Rust CI, a synthetic stub
`dist/index.html` satisfies Tauri's compile-time embed; no frontend build,
installer, signer or stable/preview features are used.

```bash
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib --no-run --message-format=json > cargo-test-artifacts.jsonl
```

Select exactly one `compiler-artifact` with `target.name == "gitdesktop_lib"`,
`profile.test == true` and a real executable path from this successful command;
reject ambiguity/stale binaries. Hash and immutable-stage this exact ELF
executable. Use a compatible reviewed Linux runtime image (same distro and
ABI as the compile runner, normal existing Linux Rust CI runtime dependencies
and Git/Bash/coreutils/stty). Qualify its dynamic loader dependencies before
credit; do not substitute a fake compiled binary or compile App package.
The image only needs empty `/qualification` and `/fixture` mountpoints. Retain
its exact image digest and actual host/native `uname` for the evidence.

The execution requires an empty private mode-700 fixture root owned by the
non-root runtime UID:GID, a read-only bind of the exact test binary and this
exact script, a fresh Docker container with `--network none --init`, no
privileged/device/capability grants, and no other bind mounts (especially no
host credentials, user HOME, source checkout, agent sessions or sockets).
Example shape, with the verified paths/hash/image supplied by the trusted
producer:

```bash
docker run --rm --init --network none --cap-drop ALL --security-opt no-new-privileges \
  --read-only --user "$(id -u):$(id -g)" \
  -e GE_TERMINAL_TEST_BINARY_SHA256="$verified_binary_sha256" \
  --mount "type=bind,src=$verified_test_binary,dst=/qualification/terminal-test,readonly" \
  --mount "type=bind,src=$verified_runner_script,dst=/qualification/run-linux.sh,readonly" \
  --mount "type=bind,src=$empty_owned_fixture,dst=/fixture" \
  "$verified_runtime_image" /bin/bash /qualification/run-linux.sh
```

Use only a hosted runner where these normal isolation controls are supported;
no host network or escalation fallback. The shell verifies binary SHA,
non-root owner, clean exact fixture, no network interface besides loopback;
then supplies an explicit minimal environment. The Rust test independently
checks those constraints and never uses a real checkout or account data.
The outer container bounds all activity; the runner applies a 150-second
deadline, and each observation has its own bounded timeout. It rejects
zero-test/libtest-filter success, requiring the final exact qualification marker
and one exact successful test receipt. Retain fixture log regardless of failure.

## Assertions and scope

* Create two actual synthetic Git checkouts (one primary Repo, one linked
  Worktree), with an actual commit. Only the primary path appears in the
  synthetic registry; actual broker proof must recognize the exact linked
  registration via native Git, same common dir and distinct held Git dirs.
* Actual volatile approval owner/epoch/path and pending/retired receipt
  primitives deny mismatch; actual moved/replaced held checkout fails before
  native PTY launch, no live handle or emitted event. These are **core
  primitives**, not a forged owner window or an exercise of the actual
  production dialog/IPC authorization.
* Two independent actual Bash PTYs: exact PID/parent/starttime/UID/executable
  and physical cwd independently checked against Linux procfs; actual
  output markers cannot match echoed command text.
* Resize A and verify actual `stty size` 37×113; B remains 25×91. A runs
  numbered output while there is no rendering consumer; B responds before
  A completes, and A subsequently reports the same process identity and
  exact checkout. All eight actual markers remain ordered and never cross
  channels. This proves native stream continuity, **not real UI hide/show**.
* Close A with an actual running foreground Bash child producing output. A
  and child must disappear as their exact PID/starttime identities, not
  merely disappear from the map or enter zombie state. Read actual Exit
  event; B stays live and independently responsive, then exits normally
  with code 23 and is reaped. Final actual Git heads and clean status
  unchanged. Failure records exact observed process state and parent; no
  arbitrary PID kill, no production behavior weakened.

The current production teardown has no explicit child wait in
`teardown_handle`, so a real close/reap failure is possible. This test does not
presume success or hide it. If observed, retain actual failure diagnostics
and separately review a minimal teardown correction and rerun this exact
native test. Do not attribute a compile/adapter/infrastructure failure to
the product without evidence.

The existing `scripts/e2e-native-workspace-terminal.mjs` remains the distinct
actual signed-package UI journey. It requires independently qualified native
picker/consent/keyboard/process observers; no adapter is supplied or bypassed
here. This core fixture neither activates Terminal in release nor admits any
historical regression ledger entry. A signed package produced through normal
release, real UI consent/hide/show and macOS/Windows adapters still need
separate qualified proof.
