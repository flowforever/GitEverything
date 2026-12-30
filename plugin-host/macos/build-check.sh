#!/usr/bin/env bash
# Isolated synthetic helper compile/ABI test only. Never signs, installs,
# publishes, grants ACL, launches a product helper or accepts Team ID input.
set -euo pipefail
: "${RUNNER_TEMP:?hosted isolated runner required}"
[[ "$(uname -s)" == Darwin && "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 2
root="$(cd -- "$(dirname -- "$0")/../.." && pwd -P)"
cd "$root"
target="$(rustc -vV | sed -n 's/^host: //p')"
case "$target" in
  aarch64-apple-darwin|x86_64-apple-darwin) ;;
  *) exit 2 ;;
esac
work="$(mktemp -d "$RUNNER_TEMP/ge-worker-xpc-compile.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
# Portable transport state fixture only. No helper service is launched.
/usr/bin/clang -std=c11 -Wall -Wextra -pedantic -Werror \
  plugin-host/macos/WorkerService/session_gate.test.c -o "$work/session-gate-test"
"$work/session-gate-test"
# Compile the exact fixed bounded Worker ABI using the SAME release profile
# as the static helper so Wasmtime dependencies are not rebuilt in debug.
# Only the necessary test executable and static archive differ; no app build.
cargo test --locked --release --manifest-path plugin-host/Cargo.toml --target "$target" --target-dir "$work/target" --lib macos_xpc_ffi::tests::xpc_ffi_exact_fixed_component_and_rejected_bad_frame -- --exact
cargo rustc --locked --manifest-path plugin-host/Cargo.toml --target "$target" --target-dir "$work/target" --release --lib --crate-type staticlib
archive="$work/target/$target/release/libge_plugin_host.a"
[[ -f "$archive" && ! -L "$archive" ]]
/usr/bin/clang -fblocks -Werror=implicit-function-declaration -Wall -Wextra \
  plugin-host/macos/WorkerService/service.c "$archive" -framework CoreFoundation -framework Security -framework SystemConfiguration -liconv -lresolv \
  -o "$work/ge-plugin-worker-xpc"
[[ -f "$work/ge-plugin-worker-xpc" && ! -L "$work/ge-plugin-worker-xpc" ]]
/usr/bin/plutil -lint plugin-host/macos/WorkerService/Info.plist plugin-host/macos/WorkerService/WorkerService.entitlements
/usr/bin/python3 - <<'PY'
import plistlib
with open('plugin-host/macos/WorkerService/Info.plist','rb') as f:b=plistlib.load(f)
with open('plugin-host/macos/WorkerService/WorkerService.entitlements','rb') as f:e=plistlib.load(f)
assert b['CFBundleIdentifier']=='io.github.flowforever.gitdesktop.WorkerService' and b['CFBundleExecutable']=='ge-plugin-worker-xpc'
assert b['CFBundlePackageType']=='XPC!' and b['XPCService']=={'ServiceType':'Application'}
assert e=={'com.apple.security.app-sandbox':True,'com.apple.security.cs.allow-jit':True}
PY
# This is an unsigned/ad-hoc synthetic compile artifact and is NOT installed
# or started as an XPC service. No actual signing or production grant.
printf '%s\n' 'macOS Worker XPC source/ABI link checks completed (synthetic only; no launch/signing/physical claim)'
