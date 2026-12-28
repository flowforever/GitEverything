#!/bin/bash
# Local/hosted opt-in conformance only. Requires Linux unprivileged user namespaces.
set -euo pipefail
umask 077
dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
mode="${1:-idle}"
test "$#" -le 1
case "$mode" in idle|stream|all|session|queue) ;; *) exit 2;; esac
test "$(uname -s)" = Linux
node="$(realpath -- "$(command -v node)")"; npm="$(command -v npm)"
test "$("$node" --version)" = v24.24.0
runtime="$(dirname -- "$(dirname -- "$node")")"
p="$(mktemp -d /tmp/ge-pi-official.XXXXXX)"
trap 'rm -rf -- "$p"' EXIT
mkdir "$p/home" "$p/cache"; touch "$p/user.npmrc" "$p/global.npmrc"
cp "$dir/package.json" "$dir/package-lock.json" "$p/"
( cd "$p"; printf '%s  package-lock.json\n' ecdd9650ce2537e3fb54e2b1f0896e303468bc38210c32707e8c5079a7f9ca56 | sha256sum -c >&2
  "$node" -e 'const l=require("./package-lock.json"); const a=Object.entries(l.packages); if(l.lockfileVersion!==3||a.length!==122||a.some(([k,v])=>k&&(!/^https:\/\/registry\.npmjs\.org\/[^?#]+$/.test(v.resolved)||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(v.integrity)||v.link)))process.exit(1); if(l.packages["node_modules/@earendil-works/pi-coding-agent"].integrity!=="sha512-DI7YaoRnLoudJD1Foj+eN1aqTuXowMkM8Biix+IAstlSNPOMSdcESqQO8/YGLenf/JZOBzt5Cgc4FZs+ZANtXQ==")process.exit(1);'
  env -i PATH="$(dirname "$node"):/usr/bin:/bin" HOME="$p/home" HTTPS_PROXY="${HTTPS_PROXY:-}" HTTP_PROXY="${HTTP_PROXY:-}" NO_PROXY="${NO_PROXY:-}" NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-}" npm_config_cache="$p/cache" npm_config_registry=https://registry.npmjs.org npm_config_userconfig="$p/user.npmrc" npm_config_globalconfig="$p/global.npmrc" npm_config_ignore_scripts=true npm_config_audit=false npm_config_fund=false "$npm" ci --ignore-scripts --no-audit --no-fund --fetch-retries=0 --fetch-timeout=30000 >&2
)
if [ "$mode" = stream ] || [ "$mode" = all ] || [ "$mode" = queue ]; then
  cc -O2 -Wall -Wextra -Werror "$dir/loopback-up.c" -o "$p/loopback-up"
fi
run_one() (
  set -euo pipefail
  scenario="$1"; q="$p/$scenario"
  mkdir "$q" "$q/root" "$q/state"
  mkdir "$q/root/usr" "$q/root/runtime" "$q/root/install" "$q/root/state" "$q/root/proc" "$q/root/dev" "$q/root/etc" "$q/root/sdkrepo"
  mkdir "$q/root/sdkrepo/plugin-sdk" "$q/root/sdkrepo/plugin-api"
  ln -s usr/lib "$q/root/lib"; ln -s usr/lib64 "$q/root/lib64"
  mkdir "$q/state/home" "$q/state/agent" "$q/state/sessions" "$q/state/worktree"
  for d in null random urandom zero; do touch "$q/root/dev/$d"; done
  if [ "$scenario" = idle ]; then
    cp "$dir/probe.mjs" "$q/state/probe.mjs"
    printf 'synthetic checkout\n' > "$q/state/worktree/fixture.txt"
  elif [ "$scenario" = session ]; then
    cp "$dir/session-probe.mjs" "$q/state/probe.mjs"
    printf 'synthetic checkout\n' > "$q/state/worktree/fixture.txt"
  elif [ "$scenario" = queue ]; then
    cp "$dir/queue-probe.mjs" "$q/state/probe.mjs"
    printf 'synthetic checkout\n' > "$q/state/worktree/fixture.txt"
  else
    cp "$dir/stream-probe.mjs" "$q/state/probe.mjs"
    printf 'Synthetic fixture contents 中文\n' > "$q/state/worktree/fixture.txt"
  fi
  gitfixture() { env -i PATH=/usr/bin:/bin HOME="$q/state/home" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_DATE=2026-01-01T00:00:00Z GIT_COMMITTER_DATE=2026-01-01T00:00:00Z git -C "$q/state/worktree" -c core.hooksPath=/dev/null -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgSign=false "$@"; }
  gitfixture init -q -b main; gitfixture add fixture.txt; gitfixture commit -qm 'Synthetic fixture'
  headBefore="$(gitfixture rev-parse HEAD)"; hashBefore="$(sha256sum "$q/state/worktree/fixture.txt" | cut -d' ' -f1)"
  # Each case gets a separate network, PID, mount namespace and checkout.
  # Only the stream cases activate loopback; no external interface/routes.
  common=("$dir/ns-run.sh" "$q/root" "$p/node_modules" "$runtime" "$q/state" "$(cd "$dir/../.." && pwd -P)")
  if [ "$scenario" = idle ] || [ "$scenario" = session ]; then
    unshare -Urnmpf --kill-child /bin/sh "${common[@]}" > "$q/raw.json"
  else
    unshare -Urnmpf --kill-child /bin/sh -ceu '"$1"; shift; exec /bin/sh "$@"' _ "$p/loopback-up" "${common[@]}" "$scenario" > "$q/raw.json" || { if [ "$scenario" = queue ] && [ -s "$q/raw.json" ]; then cat "$q/raw.json" >&2; fi; exit 1; }
  fi
  test -z "$(gitfixture status --porcelain)"
  test "$(gitfixture rev-parse HEAD)" = "$headBefore"
  test "$(sha256sum "$q/state/worktree/fixture.txt" | cut -d' ' -f1)" = "$hashBefore"
  test ! -e "$q/state/worktree/denied.txt"
  if [ "$scenario" = session ]; then
    test "$(find "$q/state/sessions" -maxdepth 1 -type f | wc -l)" -eq 2
    "$node" -e 'const fs=require("node:fs"),a=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); const names=["a.jsonl","b.jsonl"];const sha=p=>require("node:crypto").createHash("sha256").update(fs.readFileSync(p)).digest("hex");if(JSON.stringify(names.map(n=>sha(process.argv[2]+"/"+n)))!==JSON.stringify(a.sessionSha256))process.exit(1);a.syntheticGitHead=process.argv[3];a.syntheticGitUnchanged=true;console.log(JSON.stringify(a,null,2));' "$q/raw.json" "$q/state/sessions" "$headBefore" > "$q/receipt.json"
    exit
  fi
  test -z "$(find "$q/state/sessions" -type f -print -quit)"
  "$node" -e 'const fs=require("node:fs"),a=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); a.syntheticGitHead=process.argv[2];a.syntheticFileSha256=process.argv[3];a.syntheticGitUnchanged=true;a.sessionFilesAbsent=true;a.deniedFileAbsent=true;a.packageLockSha256="ecdd9650ce2537e3fb54e2b1f0896e303468bc38210c32707e8c5079a7f9ca56"; console.log(JSON.stringify(a,null,2))' "$q/raw.json" "$headBefore" "$hashBefore" > "$q/receipt.json"
)
if [ "$mode" = idle ] || [ "$mode" = session ] || [ "$mode" = queue ]; then run_one "$mode"; cat "$p/$mode/receipt.json"; exit; fi
scenarios=(complete cancel denied)
if [ "$mode" = all ]; then scenarios+=(idle); fi
pids=()
for scenario in "${scenarios[@]}"; do run_one "$scenario" & pids+=("$!"); done
failed=0
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
if [ "$failed" != 0 ]; then
  for scenario in "${scenarios[@]}"; do if [ -s "$p/$scenario/raw.json" ]; then printf 'case %s\n' "$scenario" >&2; cat "$p/$scenario/raw.json" >&2; fi; done
  exit 1
fi
files=(); for scenario in "${scenarios[@]}"; do files+=("$p/$scenario/receipt.json"); done
"$node" -e 'const fs=require("node:fs");console.log(JSON.stringify({scope:"official-pi-isolated-local-fixture",cases:process.argv.slice(1).map(p=>JSON.parse(fs.readFileSync(p,"utf8"))),externalInference:false,productionAuthority:false},null,2))' "${files[@]}"
