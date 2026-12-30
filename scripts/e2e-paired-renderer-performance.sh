#!/usr/bin/env bash
# Same-runner paired baseline/candidate comparison. Only user-owned repository
# commits, no external fetch or credentials, no production release or Git write.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_REF_NAME:-}" = master
test -n "${RUNNER_TEMP:-}" && test -n "${GE_E2E_OUTPUT_DIR:-}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source_root="$PWD"
candidate="${GE_PERF_CANDIDATE_SHA:-}"
baseline=$(node -p 'require("./test/e2e/catalog/cases.json").baseline.merged_sha')
baseline_tree=$(node -p 'require("./test/e2e/catalog/cases.json").baseline.tree')
[[ "$candidate" =~ ^[a-f0-9]{40}$ && "$baseline" =~ ^[a-f0-9]{40}$ ]]
test "$candidate" != "$baseline"
test "$(git rev-parse "$baseline^{commit}")" = "$baseline"
test "$(git rev-parse "$candidate^{commit}")" = "$candidate"
test "$(git rev-parse "$baseline^{tree}")" = "$baseline_tree"
git merge-base --is-ancestor "$baseline" "$candidate"
# The candidate must have real product changes (not just two test commits).
node --input-type=module - "$baseline" "$candidate" <<'JS'
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { isTestOnlyDelta } from "./scripts/e2e-source-identity.mjs";
const paths=execFileSync("git",["diff","--name-only","--no-renames","-z",process.argv[2],process.argv[3]],{encoding:"utf8"}).split("\0").filter(Boolean);
assert.ok(paths.length && !isTestOnlyDelta(paths),"Candidate must contain actual non-test source changes");
JS
work=$(mktemp -d "$RUNNER_TEMP/ge-perf-pair.XXXXXX")
out=$(realpath "$GE_E2E_OUTPUT_DIR")
case "$out" in "$(realpath "$RUNNER_TEMP")"/*) ;; *) exit 1;; esac
cleanup(){
  for label in baseline candidate; do
    if test -f "$work/$label/.git"; then git -C "$source_root" worktree remove --force "$work/$label" || true; fi
  done
  rm -rf -- "$work"
}
trap cleanup EXIT
export GE_PERF_PAIR_ID
GE_PERF_PAIR_ID=$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')
export VITE_POSTHOG_KEY="" VITE_POSTHOG_HOST="" VITE_GITDESKTOP_FORK_STABLE=1
export CHROME_BIN="${CHROME_BIN:-google-chrome}"
# Both product SHAs get the exact identical reviewed benchmark harness; no
# other production source or dependency lock is copied from master.
harness=(
  test/apple-review-browser/check-preferences.mjs
  test/apple-review-browser/markdown-quiet.mjs
  test/apple-review-browser/fixture.html
  test/apple-review-browser/fixture.tsx
  test/apple-review-browser/conversation-fixture-data.ts
  scripts/e2e-performance-metrics.mjs
)
for label in baseline candidate; do
  if test "$label" = baseline; then target="$baseline"; else target="$candidate"; fi
  overlay="$work/$label"
  git worktree add --detach "$overlay" "$target"
  for file in "${harness[@]}"; do
    mkdir -p "$overlay/$(dirname "$file")"
    cp "$source_root/$file" "$overlay/$file"
  done
  git -C "$overlay" add -- "${harness[@]}"
  if ! git -C "$overlay" diff --cached --quiet; then
    git -C "$overlay" -c user.name='GitEverything E2E pair fixture' -c user.email=fixture@example.invalid -c commit.gpgsign=false commit -m 'Isolated test-only paired performance harness'
  fi
  # Verify every byte of the changed path names is one of the exact harness
  # files; no broad test-prefix rule can accidentally admit changed product.
  python3 - "$overlay" "$target" "$out/$label-provenance.json" "${harness[@]}" <<'PY'
import hashlib,json,os,pathlib,subprocess,sys
root=pathlib.Path(sys.argv[1]);original=sys.argv[2];report=pathlib.Path(sys.argv[3]);allowed=set(sys.argv[4:])
def git(*args):return subprocess.check_output(["git","-C",str(root),*args])
actual=git("diff","--name-only","--no-renames","-z",original,"HEAD").decode().split("\0")
changed={p for p in actual if p}
assert changed<=allowed
assert not git("status","--porcelain","--untracked-files=all")
p={"productSourceSha":original,"productTree":git("rev-parse",original+"^{tree}").decode().strip(),
   "actualOverlaySha":git("rev-parse","HEAD").decode().strip(),"actualOverlayTree":git("rev-parse","HEAD^{tree}").decode().strip(),
   "changedPaths":sorted(changed),"overlayDiffSha256":hashlib.sha256(git("diff","--binary",original,"HEAD")).hexdigest(),
   "pairedRunnerId":os.environ["GE_PERF_PAIR_ID"],"scope":"exact source product tree plus only fixed reviewed test overlay"}
report.write_text(json.dumps(p,indent=2)+"\n")
PY
  (
    cd "$overlay"
    pnpm install --frozen-lockfile
    test -z "$(git status --porcelain --untracked-files=all)"
    GE_REVIEW_PERF_OUTPUT="$out/$label-performance.json" GE_REVIEW_PREFS_SCREENSHOT_DIR="$out/$label-screenshots" node test/apple-review-browser/check-preferences.mjs
  ) > "$out/$label-run.log" 2>&1
done
node scripts/e2e-compare-renderer-performance.mjs "$out/baseline-performance.json" "$out/candidate-performance.json" > "$out/paired-comparison.json"
cat "$out/paired-comparison.json"
