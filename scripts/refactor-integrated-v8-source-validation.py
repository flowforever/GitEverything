"""Exact private integrated-source CI gate; no authority or product execution."""
import hashlib
import json
import os
from pathlib import Path
import subprocess

def require(ok, label):
    if not ok:
        raise RuntimeError(label)

def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()

def blob(commit, path):
    got = subprocess.run(["git", "rev-parse", "--verify", commit + ":" + path],
                         text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return got.stdout.strip() if got.returncode == 0 else "0" * 40

manifest_path = Path("test/e2e/refactor-integrated-v8-source-validation.json")
m = json.loads(manifest_path.read_text(encoding="utf-8"))
event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
head = git("rev-parse", "HEAD")
expected_ref = "refs/heads/" + m["branch"]
require(os.environ["GITHUB_REPOSITORY"] == "flowforever/GitEverything", "repository")
require(os.environ["GITHUB_REPOSITORY_ID"] == "1460836179", "repository id")
require(event["repository"]["id"] == 1460836179 and event["repository"]["owner"]["id"] == 1191872, "canonical owner")
require(os.environ["GITHUB_EVENT_NAME"] == "push", "event")
require(os.environ["GITHUB_RUN_ATTEMPT"] == "1", "first attempt only")
require(os.environ["RUNNER_OS"] == "Linux" and os.environ["RUNNER_ARCH"] == "X64" and os.environ["RUNNER_ENVIRONMENT"] == "github-hosted", "hosted scope")
require(os.environ["GITHUB_REF"] == expected_ref and event["ref"] == expected_ref, "ref")
require(os.environ["GITHUB_WORKFLOW_REF"] == "flowforever/GitEverything/" + m["workflow"] + "@" + expected_ref, "workflow ref")
require(event["created"] is True and event["deleted"] is False and event["forced"] is False, "single created push")
require(event["before"] == "0" * 40 and event["after"] == head == os.environ["GITHUB_SHA"], "exact head and before")
parents = git("show", "-s", "--format=%P", head).split()
require(len(parents) == 1, "validator sole parent")
source = parents[0]
require(git("rev-parse", source + "^{tree}") == m["sourceTree"], "exact content tree")
require(git("show", "-s", "--format=%P", source) == m["base"], "source sole d57 parent")
require(git("rev-parse", m["base"] + "^{tree}") == m["baseTree"], "d57 tree")
control = sorted([m["workflow"], m["guard"], "test/e2e/refactor-integrated-v8-source-validation.json"])
require(sorted(git("diff", "--name-only", source, head).splitlines()) == control, "only three private validation controls")
for p in control:
    require(blob(source,p) == "0" * 40 and blob(head,p) != "0" * 40, "new control only: " + p)
paths = m["paths"]
require(len(paths) == 59 and len({x["path"] for x in paths}) == 59, "exact 59 source paths")
require(sorted(git("diff", "--name-only", m["base"], source).splitlines()) == sorted(x["path"] for x in paths), "exact content path roster")
for x in paths:
    old = x["old"] or "0" * 40
    require(blob(m["base"],x["path"]) == old and blob(source,x["path"]) == x["new"] and blob(head,x["path"]) == x["new"], "source pin " + x["path"])
graph = m["workflowGraph"]
require(len(graph) == 22, "exact 22 source workflows")
require(sorted(git("ls-tree", "-r", "--name-only", source, ".github/workflows").splitlines()) == sorted(x["path"] for x in graph), "source workflow graph")
require(sorted(git("ls-tree", "-r", "--name-only", head, ".github/workflows").splitlines()) == sorted([x["path"] for x in graph] + [m["workflow"]]), "validator workflow graph")
for x in graph:
    require(blob(m["base"],x["path"]) == blob(source,x["path"]) == blob(head,x["path"]) == x["blob"], "unchanged workflow " + x["path"])
require(len(m["nativeTests"]) == len(set(m["nativeTests"])) == 41, "exact native roster")
require(not git("status", "--porcelain"), "clean source")
result = {"source": source, "tree": m["sourceTree"], "validator": head, "run": os.environ["GITHUB_RUN_ID"], "attempt": 1, "paths": len(paths), "workflowGraph": len(graph), "nativeTests": len(m["nativeTests"])}
print(json.dumps(result, sort_keys=True))
with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
    print("source=" + source, file=out)
    print("tree=" + m["sourceTree"], file=out)
