"""Exact Pages-content-only routing for the ordinary unsigned desktop preview.
Never a package/E2E result, no release or signed-preview policy change.
Unknown or unverifiable pushes retain the original desktop bundle.
"""
import json, pathlib, os, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPO = "flowforever/GitEverything"
REPO_ID = 1460836179
OWNER_ID = 1191872
WORKFLOW = ".github/workflows/push-preview.yml"
REF = "refs/heads/master"
# Existing registered manual pages and exact developer guide/static styles only.
# Do not discover from the checkout, glob a directory, or include build scripts,
# site JS, screenshots, new assets, README, application or workflow files.
CHAPTERS = (
    "actions-releases", "agents-automations", "ai-chat", "branches", "changes",
    "history", "hooks", "insights-findings", "issues-projects", "merge-requests",
    "quick-start", "repo-settings", "repositories", "repository", "review",
    "settings", "syncing", "troubleshooting", "worktrees",
)
KNOWN = frozenset({
    "docs/extension-development.md", "user-manual/index.md", "user-manual/en/index.md",
    "user-manual/assets/manual.css", "user-manual/developers/developer.css",
} | {f"user-manual/{locale}/{name}.md" for locale in ("en", "zh-CN") for name in CHAPTERS})
PRODUCT = ("src", "src-tauri", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "vite.config.ts", "index.html")
SHA = re.compile(r"[0-9a-f]{40}\Z")
RAW_M = re.compile(rb":100644 100644 ([0-9a-f]{40}) ([0-9a-f]{40}) M\Z")


def git(root, *args):
    # No Git path/index/object override from the job environment. Checked-out
    # repository is the only source of truth. No user-controlled external diff.
    env = {k:v for k,v in os.environ.items() if not k.startswith("GIT_")}
    return subprocess.check_output(
        ["git", "-c", "core.fsmonitor=false", "-C", str(root), *args],
        env=env, stderr=subprocess.DEVNULL, timeout=30,
    )


def exact_content_delta(raw):
    """All records must modify existing regular non-executable known blobs."""
    if not isinstance(raw, bytes) or not raw or len(raw) > 128 * 1024 or not raw.endswith(b"\0"):
        return False
    fields = raw[:-1].split(b"\0")
    if len(fields) % 2 or len(fields) > 2 * len(KNOWN):
        return False
    seen = set()
    for i in range(0, len(fields), 2):
        match = RAW_M.fullmatch(fields[i])
        if not match or match[1] == match[2] or match[1] == b"0" * 40 or match[2] == b"0" * 40:
            return False
        try:
            path = fields[i+1].decode("utf-8", "strict")
        except UnicodeError:
            return False
        if path not in KNOWN or path in seen:
            return False
        seen.add(path)
    return bool(seen)


def actual_event(root, env):
    fixed = {
        "GITHUB_ACTIONS":"true", "RUNNER_ENVIRONMENT":"github-hosted",
        "GITHUB_REPOSITORY":REPO, "GITHUB_REPOSITORY_ID":str(REPO_ID),
        "GITHUB_EVENT_NAME":"push", "GITHUB_REF":REF, "GITHUB_REF_TYPE":"branch",
        "GITHUB_WORKFLOW_REF":f"{REPO}/{WORKFLOW}@{REF}",
    }
    if any(env.get(k) != v for k,v in fixed.items()):
        return None
    head = env.get("GITHUB_SHA", "")
    if not SHA.fullmatch(head) or head == "0" * 40 or env.get("GITHUB_WORKFLOW_SHA") != head:
        return None
    with pathlib.Path(env["GITHUB_EVENT_PATH"]).open("rb") as f:
        raw = f.read(2 * 1024 * 1024 + 1)
    if len(raw) > 2 * 1024 * 1024:
        return None
    def strict_object(pairs):
        out = {}
        for k,v in pairs:
            if k in out: raise ValueError("duplicate event member")
            out[k] = v
        return out
    e = json.loads(raw, object_pairs_hook=strict_object)
    if (e["repository"]["id"] != REPO_ID or e["repository"]["full_name"] != REPO or
        e["repository"]["owner"]["id"] != OWNER_ID or e["ref"] != REF or e["after"] != head or
        any(e.get(k) is not False for k in ("created", "deleted", "forced"))):
        return None
    base = e["before"]
    if not isinstance(base,str) or not SHA.fullmatch(base) or base in (head,"0"*40):
        return None
    # Exactly one direct parent, not a forced, merge, ambiguous or multi-commit
    # push. Any missing, shallow or foreign object forces ordinary bundling.
    if (git(root,"rev-parse","--show-object-format").strip()!=b"sha1" or
        git(root,"rev-parse","--verify","HEAD^{commit}").decode().strip()!=head or
        git(root,"rev-list","--parents","-n","1",head).decode().split()!=[head,base] or
        git(root,"rev-parse","--verify",base+"^{commit}").decode().strip()!=base or
        git(root,"status","--porcelain=v1","--untracked-files=normal","-z")):
        return None
    return base,head


def classify(root, env):
    """Fail closed; only actual canonical hosted master push can skip."""
    try:
        pair = actual_event(root,env)
        if pair is None:
            return False
        base,head = pair
        # Git's complete local tree diff, not GitHub's path-filter/API roster
        # (which can omit files beyond the first 300). Never limit to docs paths.
        raw = git(root,"diff","--raw","--no-abbrev","--no-renames","--no-ext-diff","--no-textconv","-z",base,head,"--")
        if not exact_content_delta(raw):
            return False
        # Independent exact product tree/file object comparison in addition to
        # the complete strict allowlist, not a product version-string proxy.
        return all(git(root,"rev-parse","--verify",base+":"+p)==git(root,"rev-parse","--verify",head+":"+p) for p in PRODUCT)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.SubprocessError):
        return False


if __name__ == "__main__":
    if len(sys.argv) != 1: raise SystemExit("no arguments")
    skip = classify(ROOT,os.environ)
    with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8",newline="\n") as out:
        out.write("exact_static_docs="+str(skip).lower()+"\n")
    print("Exact static Pages content-only push: ordinary desktop Preview bundle skipped (not test credit)." if skip else "Normal desktop Preview bundling remains eligible.")
