"""Offline raw-evidence audit of the remaining Renderer cells.

Only exact previously executed artifacts are accepted. No browser/build/network
execution, native or signed-package claim, or ledger mutation.
"""
import hashlib
import json
import pathlib
import sys
import subprocess
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
MANIFEST = "test/e2e/catalog/historical-renderer-remaining-audit.json"
MANIFEST_SHA = "004293fbdf460a7f946ee6a8f8805c81a11ad5079782e918dc2a94316d4e03b0"
BASE = ("12e765ef63790bd41900bcd0164e088ae2a8b520",
        "bdaa0a50a89c8b4f76e02c0655bef056438c1043")
PINS = {
    18112124087: (52446456577, 475797, "b290ff2cdfaf29fd7e0ff29f543b3e14213c1632e9434b4da7a51dcc27d51e54", "e1d7e6ced41eea68263689ddc595731d0d135241", "a2fd695378b0c0258873b02bd544697d5ae74f57", "frozen",
                  ("agent-remaining-semantic", "agent-hooks-tray-semantic", "ai-context-semantic", "modal", "config-handoff", "performance-renderer", "performance-concurrent")),
    18113456773: (52446456505, 474295, "c4ed24ed6aa24ccd75da2d7efec655e7995b95ef96bfe3ae9a59933feb7ebaa2", "c26a4a30449c04860447b86c065fe0a93118716e", "639b09bb8e310cb0aef725699e3b86d921062270", "current",
                  ("config-handoff", "performance-renderer", "performance-concurrent")),
    18113234150: (52449167050, 1704, "0eb3cc6e1e0812f43654ec286b3cc5e66a60895b16579bf353cad416a1032792", "2d8a4574312aa86b639788aaa94fa7561e7bb059", "75eff1fe0572e7e55b3def2424012ebae4b094ed", "frozen", ("config-handoff",)),
    18113859571: (52449166338, 2725, "f3bede9dc7df388840e24fd11d2fbdab247751a44ffdb85170ab263138b5ae9c", "69ca8547eda4f2c3148d3d5130855aebe9ab9ca9", '1ff98a7a63f4143ab233293dcc2fa34ce24552f1', "current", ("config-handoff",)),
}

def req(ok, msg):
    if not ok:
        raise ValueError(msg)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def parse(data):
    def unique(pairs):
        obj = {}
        for k,v in pairs:
            req(k not in obj, "duplicate JSON key")
            obj[k] = v
        return obj
    return json.loads(data, object_pairs_hook=unique,
                      parse_constant=lambda v: (_ for _ in ()).throw(ValueError("nonfinite JSON")))

def reconcile_marker_log(log, result):
    regular, perf = [], []
    for line in log.decode("utf-8", "strict").splitlines():
        if line.startswith("GE_RENDERER_CHECK "):
            regular.append(parse(line.removeprefix("GE_RENDERER_CHECK ")))
        elif line.startswith("GE_PERFORMANCE_CHECK "):
            perf.append(parse(line.removeprefix("GE_PERFORMANCE_CHECK ")))
    req(regular == result["markers"] and perf == result["performanceMarkers"], "marker roster differs from real log")
    req(len(regular) == len({(x["id"], x["check"], x["variant"]) for x in regular}), "duplicate marker")
    req(len(regular) == result["markerCount"], "marker count")
    if result["complete"]:
        req(result["exitCode"] == 0 and result["signal"] is None and result["reason"] is None, "invalid completion")
        req(len(regular) == result["expectedCount"], "missing required markers")
    else:
        req(result["exitCode"] != 0 and not regular and not perf, "unexpected failed suite credit")
    req(result["caseAdmitted"] is False, "unexpected admission claim")
    cleanup = result["cleanup"]
    req(cleanup["clean"] is True and cleanup["foreign"] is False and
        cleanup["ownedLeaderVerified"] is True and cleanup["finalLive"] == 0 and cleanup["finalZombies"] == 0, "unclean process scope")
    return regular + perf

def verify(artifact_id, path):
    run, size, digest, source, tree, kind, suites = PINS[artifact_id]
    data = pathlib.Path(path).read_bytes()
    req(len(data) == size and sha(data) == digest, "artifact byte identity")
    with zipfile.ZipFile(path) as z:
        req(z.testzip() is None and len(z.namelist()) == len(set(z.namelist())), "invalid archive roster/CRC")
        req(all("/" not in i.filename and not i.is_dir() and i.file_size < 2_000_000
                for i in z.infolist()), "unexpected ZIP entry")
        identity = parse(z.read("source-identity.json"))
        r = parse(z.read("focused-renderer-result.json"))
        req(identity == r["sourceIdentity"] and identity["sourceSha"] == source and identity["sourceTree"] == tree, "exact source identity")
        req((identity["baselineSha"], identity["baselineTree"]) == BASE and identity["releaseVerified"] is False, "baseline identity")
        req(identity["productEquivalent"] is (kind == "frozen"), "source equivalence")
        if kind == "frozen":
            req(identity["nonTestChanges"] == [] and identity["sourceRelation"] == "exact-product-test-only-delta", "frozen code difference")
        req(r["runId"] == str(run) and r["attempt"] == "1" and r["sourceKind"] == kind and r["sharedFixtureBuilds"] == 1, "run identity")
        req(r["caseAdmitted"] is False and r["canonicalAdmissionChanged"] is False and r["signedProductionCredit"] is False, "nonadmission scope")
        req(tuple(s["suite"] for s in r["results"]) == suites, "exact suite roster")
        markers = {}
        for s in r["results"]:
            log = z.read(s["suite"] + ".log")
            req(len(log) == s["bytes"] and sha(log) == s["logSha256"], "log identity")
            markers[s["suite"]] = reconcile_marker_log(log, s)
        if artifact_id == 18112124087:
            line = z.read("agent-remaining-semantic.log").splitlines()[0]
            prefix = b"Exact agent activity route trace "
            req(line.startswith(prefix), "missing actual AG002 renderer route")
            trace = parse(line[len(prefix):])
            a,b = "/fixture/agent-project/checkout-a","/fixture/agent-project/checkout-b"
            expected = [
                {"command":"agent_progress_read","repoPath":a,"phase":0},
                {"command":"agent_progress_read","repoPath":a,"phase":1},
                {"command":"agent_progress_read","repoPath":b,"phase":1},
                {"command":"held-read-delivered","repoPath":a,"phase":1},
                {"command":"agent_progress_open_codex_session","repoPath":b,"sessionId":"33333333-3333-4333-8333-333333333333"},
                {"command":"agent_progress_read","repoPath":b,"phase":2},
                {"command":"agent_progress_read","repoPath":b,"phase":3},
                {"command":"agent_progress_read","repoPath":a,"phase":3},
                {"command":"agent_progress_open_codex_session","repoPath":a,"sessionId":"44444444-4444-4444-8444-444444444444"},
            ]
            req(trace == expected, "AG002 actual route/ordering mismatch")
        return {"artifact": artifact_id, "run": run, "source": source, "tree": tree,
                "sourceKind": kind, "archiveSHA256": digest, "fileCount": len(z.namelist()),
                "markersBySuite": markers,
                "completedSuites": [s["suite"] for s in r["results"] if s["complete"]]}

def audit(paths, manifest=ROOT/MANIFEST):
    req(set(paths)==set(PINS), "exact four artifact roster")
    records=[verify(k,paths[k]) for k in sorted(PINS)]
    b=pathlib.Path(manifest).read_bytes()
    req(sha(b)==MANIFEST_SHA,"exact reviewed manifest bytes changed")
    m=parse(b)
    req(m["baseline"]==dict(zip(("sha","tree"),BASE)) and m["caseAdmitted"] is False, "manifest baseline/scope")
    req(m["actualArtifacts"] == records, "actual artifact inventory mismatch")
    req(len(m["cells"])==15 and len({x["key"] for x in m["cells"]})==15, "remaining renderer row roster")
    req(all(x["caseAdmitted"] is False and x["key"].endswith("/renderer-e2e/linux") for x in m["cells"]), "nonadmission cell scope")
    return {"exactArtifacts":len(records),"remainingRendererCells":15,"caseAdmitted":False,"candidateOnly":m["reviewCandidates"]}

def source_check(repo, manifest=ROOT/MANIFEST):
    b=pathlib.Path(manifest).read_bytes()
    req(sha(b)==MANIFEST_SHA,"exact source manifest bytes changed")
    m=parse(b)
    def git(*args):
        return subprocess.check_output(["git","-C",str(repo),*args],text=True).strip()
    frozen=PINS[18112124087][3]
    req(git("rev-parse",frozen+"^{tree}")==PINS[18112124087][4],"frozen public source tree")
    req(git("rev-parse",BASE[0]+"^{tree}")==BASE[1],"frozen release tree")
    for row in m["sourcePins"]:
        req(git("rev-parse",frozen+":"+row["path"])==row["actualFrozenTestBlob"],"exact source blob mismatch")
        if row["path"].startswith("src/"):
            req(git("rev-parse",BASE[0]+":"+row["path"])==row["actualFrozenTestBlob"],"product source content changed")
    return len(m["sourcePins"])

if __name__ == "__main__":
    if len(sys.argv) not in (2,3):
        raise SystemExit("usage: script directory containing exact ARTIFACT_ID.zip files [existing-source-repo]")
    root=pathlib.Path(sys.argv[1])
    result=audit({k:root/f"{k}.zip" for k in PINS})
    if len(sys.argv)==3:
        result["exactSourceBlobs"]=source_check(sys.argv[2])
    print(json.dumps(result,indent=2))
