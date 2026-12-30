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

manifest_path = Path("test/e2e/refactor-integrated-capability-native-fix-source-validation.json")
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
require(git("show", "-s", "--format=%P", source) == m["parent"], "source sole actual current104 parent")
require(git("rev-parse", m["parent"] + "^{tree}") == m["parentTree"], "actual previous current104 tree")
require(git("show", "-s", "--format=%P", m["parent"]) == m["ancestor109"], "actual capability130 sole future109 parent")
require(git("rev-parse", m["ancestor109"] + "^{tree}") == m["ancestor109Tree"], "actual future109 tree")
require(git("show", "-s", "--format=%P", m["ancestor109"]) == m["ancestor104"], "actual future109 sole current104 parent")
require(git("rev-parse", m["ancestor104"] + "^{tree}") == m["ancestor104Tree"], "actual current104 tree")
require(git("show", "-s", "--format=%P", m["ancestor104"]) == m["earlierParent"], "actual current104 sole corrected81 parent")
require(git("rev-parse", m["earlierParent"] + "^{tree}") == m["earlierTree"], "actual corrected81 tree")
require(git("show", "-s", "--format=%P", m["earlierParent"]) == m["ancestor76"], "actual corrected81 sole next76 parent")
require(git("rev-parse", m["ancestor76"] + "^{tree}") == m["ancestor76Tree"], "actual next76 tree")
require(git("show", "-s", "--format=%P", m["ancestor76"]) == m["ancestor59"], "actual next76 sole actual59 parent")
require(git("rev-parse", m["ancestor59"] + "^{tree}") == m["ancestor59Tree"], "actual59 tree")
require(git("show", "-s", "--format=%P", m["ancestor59"]) == m["base"], "actual59 sole d57 parent")
require(git("rev-parse", m["base"] + "^{tree}") == m["baseTree"], "d57 tree")
control = sorted([m["workflow"], m["guard"], m["manifest"], m["windowsRunner"]])
require(sorted(git("diff", "--name-only", source, head).splitlines()) == control, "only four private validation controls")
for p in control:
    require(blob(source,p) == "0" * 40 and blob(head,p) != "0" * 40, "new control only: " + p)
paths = m["paths"]
require(len(paths) == len({x["path"] for x in paths}) == m["sourcePaths"] == 130, "exact 130 source paths")
require(sorted(git("diff", "--name-only", m["base"], source).splitlines()) == sorted(x["path"] for x in paths), "exact content path roster")
for x in paths:
    old = x["old"] or "0" * 40
    require(blob(m["base"],x["path"]) == old and blob(source,x["path"]) == x["new"] and blob(head,x["path"]) == x["new"], "source pin " + x["path"])
direct = m["direct"]
require(len(direct) == len({x["path"] for x in direct}) == m["directPaths"] == 2, "exact 2 direct updated paths")
require(sorted(git("diff", "--name-only", m["parent"], source).splitlines()) == sorted(x["path"] for x in direct), "exact direct changed roster")
for x in direct:
    require(blob(m["parent"], x["path"]) == (x["old"] or "0" * 40) and blob(source,x["path"]) == x["new"], "exact direct pin "+x["path"])
graph = m["workflowGraph"]
require(len(graph) == 22, "exact 22 source workflows")
require(sorted(git("ls-tree", "-r", "--name-only", source, ".github/workflows").splitlines()) == sorted(x["path"] for x in graph), "source workflow graph")
require(sorted(git("ls-tree", "-r", "--name-only", head, ".github/workflows").splitlines()) == sorted([x["path"] for x in graph] + [m["workflow"]]), "validator workflow graph")
for x in graph:
    require(blob(m["base"],x["path"]) == blob(source,x["path"]) == blob(head,x["path"]) == x["blob"], "unchanged workflow " + x["path"])
for platform,names in m["nativeTestsByPlatform"].items():
    require(platform in ("linux","macos","windows") and len(names) == len(set(names)) == m["nativeCounts"][platform], "exact native roster "+platform)
require(set(m["nativeTestsByPlatform"]) == {"linux","macos","windows"} and m["nativeCounts"] == {"linux":19,"macos":19,"windows":19}, "exact platform test counts")
require(len(m["sourceTests"]) == 0 and len(m["formatPaths"]) == len(set(m["formatPaths"])) == 0, "exact source suite and format rosters")
require(len(m["workerTests"]) == 0 and git("rev-parse", source + ":plugin-host") == git("rev-parse", m["parent"] + ":plugin-host"), "same standalone Worker; reuse prior exact proof")
require(not git("status", "--porcelain"), "clean source")
result = {"source": source, "tree": m["sourceTree"], "validator": head, "run": os.environ["GITHUB_RUN_ID"], "attempt": 1, "paths": len(paths), "workflowGraph": len(graph), "nativeTestsByPlatform": m["nativeCounts"], "workerTests": len(m["workerTests"])}
print(json.dumps(result, sort_keys=True))
with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
    print("source=" + source, file=out)
    print("tree=" + m["sourceTree"], file=out)
