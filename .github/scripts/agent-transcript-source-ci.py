#!/usr/bin/env python3
"""Exact one-off product source verification only. Never package, launch app or admit E2E."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
REPO = "flowforever/GitEverything"
REPO_ID = 1460836179
OWNER_ID = 1191872
BASE = "a1a6927d75348ce0a128859a5e9cdd9c2df13cbc"
BASE_TREE = "9a670c2f1fd7ccd627e0ed9ae204574074628e45"
PRODUCT_TREE = "213bd0fdaa12a3b15ae6d7b0158f1f9bdd8079eb"
REF = "refs/heads/test/agent-transcript-ordering-source-check-20261229"
WORKFLOW = ".github/workflows/agent-transcript-source-ci.yml"
SCRIPT = ".github/scripts/agent-transcript-source-ci.py"
CI_PATHS = {WORKFLOW, SCRIPT}
PRODUCT_PATHS = {
    "src-tauri/src/sessions.rs",
    "src/features/sessions/SessionComposer.tsx",
    "src/features/sessions/store.ts",
    "src/test/agent-session-target-semantic.test.ts",
    "src/test/session-defaults.test.tsx",
}
LOCK = "3deac46d3a005b2b162f00722456e39ba26d6f415091aa84323d8a11ec1ba5c5"
HOSTS = {"linux": "x86_64-unknown-linux-gnu", "windows": "x86_64-pc-windows-msvc"}
TESTS = {
    "sessions::tests::" + suffix for suffix in (
        "validate_id_rejects_traversal",
        "fold_pairs_results_and_tracks_head_and_kept",
        "fold_marks_resultless_turn_interrupted_even_when_not_last",
        "fold_matches_exact_sequences_when_results_arrive_out_of_order",
        "fold_refuses_conflicting_duplicate_results_without_commit_hashes",
        "meta_reads_legacy_codex_thread_id_key",
        "fold_requires_header_first",
        "append_then_load_roundtrip_and_orders_by_creation",
        "rejects_early_append_and_duplicate_header_without_modifying_bytes",
        "preserves_invalid_existing_transcript_and_allows_legacy_header",
        "read_events_skips_a_torn_final_line",
    )
}


def need(ok, msg):
    if not ok:
        raise ValueError(msg)


def git(*args, env=None):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], env=env, timeout=30).decode().strip()


def verify_event(env, data, head, parents, changed, clean):
    need(env.get("GITHUB_ACTIONS") == "true" and env.get("RUNNER_ENVIRONMENT") == "github-hosted", "wrong hosted runner")
    need(env.get("GITHUB_REPOSITORY") == REPO and env.get("GITHUB_REPOSITORY_ID") == str(REPO_ID), "wrong repo")
    need(env.get("GITHUB_EVENT_NAME") == "push" and env.get("GITHUB_REF") == REF and env.get("GITHUB_RUN_ATTEMPT") == "1", "wrong exact one-off event")
    need(env.get("GITHUB_WORKFLOW_REF") == REPO + "/" + WORKFLOW + "@" + REF and env.get("GITHUB_WORKFLOW_SHA") == head == env.get("GITHUB_SHA"), "wrong workflow/checkout")
    need(data["repository"]["id"] == REPO_ID and data["repository"]["full_name"] == REPO and data["repository"]["owner"]["id"] == OWNER_ID and data.get("sender", {}).get("id") == OWNER_ID and env.get("GITHUB_ACTOR_ID") == str(OWNER_ID), "wrong owner")
    need(data["ref"] == REF and data["before"] == BASE and data["after"] == head and not data.get("forced") and not data.get("deleted"), "wrong exact nonforce source event")
    need(parents == [BASE] and set(changed) == PRODUCT_PATHS | CI_PATHS and len(changed) == len(PRODUCT_PATHS | CI_PATHS) and clean, "wrong exact source delta")


def scope(emit=False, consumer=False):
    env = os.environ
    event = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    head = git("rev-parse", "HEAD")
    tree = git("rev-parse", "HEAD^{tree}")
    changed = git("diff", "--name-only", "--no-renames", BASE, head).splitlines()
    verify_event(env, event, head, git("show", "-s", "--format=%P", head).split(), changed, not git("status", "--porcelain", "--untracked-files=all"))
    need(git("rev-parse", BASE + "^{tree}") == BASE_TREE and git("diff", "--check", BASE, head) == "", "wrong exact base/whitespace")
    # Remove only the two independently reviewed CI files in a temporary Git
    # index, not working tree; the resulting product tree must be precisely the
    # earlier independent V3b source tree, not a subset or another product.
    with tempfile.TemporaryDirectory() as tmp:
        isolated = {**env, "GIT_INDEX_FILE": str(Path(tmp) / "index")}
        git("read-tree", head, env=isolated)
        git("update-index", "--force-remove", "--", *sorted(CI_PATHS), env=isolated)
        need(git("write-tree", env=isolated) == PRODUCT_TREE, "wrong exact reviewed product tree")
    # Bind the immutable Git object; Windows checkout can translate LF to
    # CRLF. Permit only that exact byte conversion, not semantically altered
    # lock content or arbitrary whitespace.
    lock_blob = subprocess.check_output(
        ["git", "-C", str(ROOT), "show", "HEAD:src-tauri/Cargo.lock"], timeout=30)
    working_lock = (ROOT / "src-tauri/Cargo.lock").read_bytes()
    need(hashlib.sha256(lock_blob).hexdigest() == LOCK and
         (working_lock == lock_blob or (sys.platform == "win32" and working_lock == lock_blob.replace(b"\n", b"\r\n"))),
         "wrong locked Cargo inputs")
    if consumer:
        need(env.get("EXPECTED_SHA") == head and env.get("EXPECTED_TREE") == tree, "wrong scope handoff")
    out = {"source": head, "tree": tree, "productTree": PRODUCT_TREE, "base": BASE, "cargoLockSha256": LOCK, "sourceOnly": True, "productBuild": False, "baselineAdmission": False}
    if emit:
        with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
            f.write(f"source={head}\ntree={tree}\n")
    return out


def verify_roster(output):
    entries = re.findall(r"(?m)^test (sessions::tests::[^ ]+) \.\.\. (ok|FAILED|ignored)\r?$", output)
    need(len(entries) == len(TESTS) and {name for name, state in entries if state == "ok"} == TESTS, "wrong exact session-test roster")
    summary = re.findall(r"(?m)^test result: ok\. (\d+) passed; 0 failed; 0 ignored;.*$", output)
    need(summary == [str(len(TESTS))], "wrong exact successful libtest summary")


def native(platform, proof):
    need(platform in HOSTS, "wrong exact native platform")
    before = scope(consumer=True)
    proof.mkdir(parents=False, exist_ok=False)
    (proof / "scope.json").write_text(json.dumps(before, sort_keys=True), encoding="utf-8")
    need((sys.platform == "win32" if platform == "windows" else sys.platform.startswith("linux")), "wrong platform")
    for key in ("RUSTC", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_BUILD_TARGET", "CARGO_TARGET_DIR"):
        need(not os.environ.get(key), "unexpected native compiler override: " + key)
    rust = subprocess.check_output(["rustc", "+1.98.0", "-vV"], text=True, timeout=30)
    cargo = subprocess.check_output(["cargo", "+1.98.0", "--version"], text=True, timeout=30)
    fields = dict(re.findall(r"(?m)^(release|host): ([^\r\n]+)$", rust))
    need(fields == {"release": "1.98.0", "host": HOSTS[platform]} and cargo.startswith("cargo 1.98.0 "), "wrong exact hosted Rust/Cargo release or host")
    (proof / "toolchain.txt").write_text(rust + cargo, encoding="utf-8")
    argv = ["cargo", "+1.98.0", "test", "--locked", "--manifest-path", "src-tauri/Cargo.toml", "--lib", "--jobs", "2", "sessions::tests::", "--", "--test-threads=1"]
    # Tauri embeds dist at compile time. A one-file stub is sufficient for
    # source-only libtests; no renderer build, installed binary or package.
    dist = ROOT / "dist"
    need(not dist.exists(), "unexpected pre-existing frontend dist")
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>Session Rust libtest only</title>\n", encoding="utf-8")
    with (proof / "cargo.log").open("wb") as out:
        result = subprocess.run(argv, cwd=ROOT, stdout=out, stderr=subprocess.STDOUT, timeout=4800, check=False)
    (proof / "native-result.json").write_text(json.dumps({"platform": platform, "argv": argv, "exitCode": result.returncode, "sourceOnly": True, "productBuild": False, "baselineAdmission": False}), encoding="utf-8")
    log = (proof / "cargo.log").read_text(encoding="utf-8", errors="replace")
    print("\n".join(log.splitlines()[-80:]))
    need(result.returncode == 0, "native session libtest failed")
    verify_roster(log)
    # No tracked file may have changed during compile; dist/target are ignored.
    need(scope(consumer=True) == before, "source changed during native test")
    (proof / "native-result.json").write_text(json.dumps({**before, "platform": platform, "host": HOSTS[platform], "rust": "1.98.0", "argv": argv, "exitCode": 0, "tests": sorted(TESTS), "passed": len(TESTS)}, sort_keys=True), encoding="utf-8")


class Tests(unittest.TestCase):
    def test_roster(self):
        log = "\n".join("test " + x + " ... ok" for x in sorted(TESTS)) + f"\ntest result: ok. {len(TESTS)} passed; 0 failed; 0 ignored; 100 filtered out; finished in 0.00s"
        verify_roster(log)
        for bad in (log.replace(" ... ok", " ... ignored", 1), log.replace(sorted(TESTS)[0], "sessions::tests::wrong"), log.replace("0 failed", "1 failed"), log + "\ntest " + sorted(TESTS)[0] + " ... ok"):
            with self.assertRaises(ValueError):
                verify_roster(bad)

    def test_event(self):
        head = "a" * 40
        env = {"GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted", "GITHUB_REPOSITORY": REPO, "GITHUB_REPOSITORY_ID": str(REPO_ID), "GITHUB_EVENT_NAME": "push", "GITHUB_REF": REF, "GITHUB_RUN_ATTEMPT": "1", "GITHUB_WORKFLOW_REF": REPO + "/" + WORKFLOW + "@" + REF, "GITHUB_WORKFLOW_SHA": head, "GITHUB_SHA": head, "GITHUB_ACTOR_ID": str(OWNER_ID)}
        event = {"repository": {"id": REPO_ID, "full_name": REPO, "owner": {"id": OWNER_ID}}, "sender": {"id": OWNER_ID}, "ref": REF, "before": BASE, "after": head, "forced": False, "deleted": False}
        paths = sorted(PRODUCT_PATHS | CI_PATHS)
        verify_event(env, event, head, [BASE], paths, True)
        for changed_env, changed_event, changed_paths, clean in (({**env, "GITHUB_RUN_ATTEMPT": "2"}, event, paths, True), (env, {**event, "forced": True}, paths, True), (env, event, paths + ["src-tauri/Cargo.lock"], True), (env, event, paths, False)):
            with self.assertRaises(ValueError):
                verify_event(changed_env, changed_event, head, [BASE], changed_paths, clean)


if __name__ == "__main__":
    if sys.argv[1:] == ["selftest"]:
        unittest.main(argv=[sys.argv[0]])
    elif sys.argv[1:] == ["scope"]:
        print(json.dumps(scope(emit=True), sort_keys=True))
    elif sys.argv[1:] == ["consumer"]:
        print(json.dumps(scope(consumer=True), sort_keys=True))
    elif len(sys.argv) == 4 and sys.argv[1] == "native":
        native(sys.argv[2], Path(sys.argv[3]))
    else:
        raise ValueError("exact source-only modes")
