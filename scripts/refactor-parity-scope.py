"""Provisional fail-closed exact branch-only source parity gate.
Requires independently pinned full base tree and manifest/controls. No output
claims, native/package build, network or repository writes.
"""
import hashlib,json,os,pathlib,re,subprocess,sys
from pathlib import Path
BRANCH="refs/heads/test/refactor-current-parity-only"
BASE="d57a7285f1432c3021add6d38d1de92c1d357bcf"
PREVIOUS="2dac7ca1589e17ccf6afdc6be7e680ac2074b90c"
PREVIOUS_TREE="def80c31e3e90332b452833a15b8df05f55b0f94"
PRIOR="7cd60b6dd4b78d6a8a629f3a06610d58c3b3ee73"
PRIOR_TREE="546f26f3535b40f00f3d4bbd42c320b90bc9b0e1"
WORKFLOW=".github/workflows/e2e-regression.yml"
MANIFEST="scripts/refactor-parity-scope.json"
SELF="scripts/refactor-parity-scope.py"
ROOT=Path(__file__).resolve().parent.parent
HEX40=re.compile("[0-9a-f]{40}");HEX64=re.compile("[0-9a-f]{64}")
def need(ok,m):
    if not ok:raise ValueError(m)
def git(*a):return subprocess.check_output(["git","-C",str(ROOT),*a],timeout=30)
def rev(*a):return git(*a).decode().strip()
def sha(b):return hashlib.sha256(b).hexdigest()
def entry(ref,path):
    b=git("ls-tree","-z",ref,"--",path)
    if not b:return None
    need(b.count(b"\0")==1,"multiple path source entries")
    x=re.fullmatch(rb"100644 blob ([0-9a-f]{40})\t([^\0]+)\0",b)
    need(x is not None and x[2].decode()==path,"wrong regular Git path or mode")
    return x[1].decode()
def own(ref,path):
    f=ROOT/path
    need(f.is_file() and not f.is_symlink() and f.resolve()==f,"aliased control/content path")
    b=git("show",ref+":"+path)
    need(f.read_bytes()==b,"working file differs from exact Git source")
    oid=hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
    need(entry(ref,path)==oid,"wrong Git content identity")
    return b
def main():
    e=os.environ
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872","foreign hosted source")
    need(e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")==BRANCH and e.get("GE_PARITY_PROFILE")=="refactor-baseline","not exact manual source-only ref/profile")
    need(e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_JOB")=="isolated-parity-scope","wrong exact Linux hosted gate or attempt")
    need(e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@"+BRANCH,"wrong exact dispatch workflow ref")
    source=e.get("GE_PARITY_EXPECTED_SOURCE","");tree=e.get("GE_PARITY_EXPECTED_TREE","")
    need(HEX40.fullmatch(source) and HEX40.fullmatch(tree),"missing externally independently reviewed source/tree")
    need(source==rev("rev-parse","HEAD")==e.get("GITHUB_SHA")==e.get("GITHUB_WORKFLOW_SHA") and tree==rev("rev-parse",source+"^{tree}"),"wrong actual source/checkout/workflow tree")
    need(rev("rev-parse",PREVIOUS+"^{tree}")==PREVIOUS_TREE and rev("show","-s","--format=%P",PREVIOUS)==PRIOR and rev("rev-parse",PRIOR+"^{tree}")==PRIOR_TREE and rev("show","-s","--format=%P",PRIOR)==BASE,"wrong exact prior isolated validation candidate")
    need(rev("show","-s","--format=%P",source)==PREVIOUS,"not exact single corrective child of prior isolated candidate")
    ev=json.loads(Path(e["GITHUB_EVENT_PATH"]).read_text())
    need(ev["repository"]["id"]==1460836179 and ev["repository"]["owner"]["id"]==1191872 and ev["ref"] in (BRANCH,BRANCH.removeprefix("refs/heads/")) and ev["inputs"]["profile"]=="refactor-baseline" and ev["inputs"]["expected_source"]==source and ev["inputs"]["expected_tree"]==tree,"wrong exact dispatch input/repository")
    need(not git("status","--porcelain","--untracked-files=all").strip(),"dirty admitted source")
    mp=own(source,MANIFEST);mh=e.get("GE_PARITY_MANIFEST_SHA256","")
    need(HEX64.fullmatch(mh) and sha(mp)==mh,"manifest not immutable/workflow pinned")
    m=json.loads(mp);need(m["reviewed"] is True and m["base"]==BASE and HEX40.fullmatch(m["baseTree"]) and rev("rev-parse",BASE+"^{tree}")==m["baseTree"],"provisional/unreviewed base tree")
    retained=json.loads("{\"source\":\"2dac7ca1589e17ccf6afdc6be7e680ac2074b90c\",\"tree\":\"def80c31e3e90332b452833a15b8df05f55b0f94\",\"run\":52679475845,\"attempt\":1,\"contract\":{\"job\":163029938105,\"artifact\":18212171550,\"sha256\":\"596a67c16309c2b8273bbb6082b4bde5d352940e0e2f40c580f5dc246c46b265\",\"reportSha256\":\"d6e54cc74277024fbcc368e905e398047085c9f1ecc95c1482fa28ac373f4496\",\"passed\":6044,\"total\":6044,\"criterionReferences\":96,\"uniqueAssertions\":92},\"renderer\":[{\"group\":\"tray-activity-semantic\",\"job\":163029938343,\"artifact\":18212265045,\"sha256\":\"6f9f3d84ba58616dd8241fe3563eaf4c4f2b04279e5a01619a83f2e32d69a577\",\"criteria\":2},{\"group\":\"review\",\"job\":163029938214,\"artifact\":18210864557,\"sha256\":\"6ec6ed878d1b0b23487e7c3c26360907e5d42d7bb2d76d04b1e8ed92ce531226\",\"criteria\":14},{\"group\":\"mr-refresh\",\"job\":163029938213,\"artifact\":18210792868,\"sha256\":\"f0cc9295851fbfe2671daeeac2b0028bc904e80368a62a4c7e7961c0bfaa0444\",\"criteria\":4}],\"scope\":\"Actual previous source only; independent raw archive/log verification completed. Candidate direct test-only changes do not alter product, dependencies or these fixture sources. No E2E admission.\"}")
    need(m.get("retainedEvidence")==retained,"missing exact independently authenticated prior C/R evidence binding")
    rows=m["contentRoster"];need(len(rows)==39 and len({r["path"] for r in rows})==39,"wrong exact 39 source roster")
    controls=m["controlPins"];need(set(controls)=={SELF,"scripts/refactor-parity-source-renderer.mjs","scripts/refactor-parity-criteria-map.json",WORKFLOW},"unknown/missing control source")
    paths=set(git("diff","--name-only","--no-renames","-z",BASE,source).decode().split("\0"))-{""}
    need(paths=={r["path"] for r in rows}|set(controls)|{MANIFEST},"foreign/missing changed path")
    direct=set(git("diff","--name-only","--no-renames","-z",PREVIOUS,source).decode().split("\0"))-{""}
    need(direct=={"test/apple-repo-browser/tools-integrations-journey-fixture-data.ts","scripts/e2e-paired-renderer-performance.sh","test/apple-repo-browser/tools-integrations-journey-fixture.tsx","test/apple-repo-browser/palette-focus-journey.mjs",SELF,MANIFEST,"scripts/refactor-parity-criteria-map.json",WORKFLOW},"foreign or missing focused correction path")
    for r in rows:
        p=r["path"];old=entry(BASE,p);need((old or "0"*40)==r["oldBlob"],"wrong exact old content "+p)
        b=own(source,p);need(entry(source,p)==r["newBlob"],"wrong exact new content "+p)
    for p,pin in controls.items():
        need(HEX64.fullmatch(pin),"provisional control checksum")
        b=own(source,p)
        if p==WORKFLOW:
            needle=mh.encode();need(b.count(needle)==1,"wrong workflow manifest checksum occurrence")
            b=b.replace(needle,b"__REF_PARITY_MANIFEST_SHA__")
        need(sha(b)==pin,"wrong control source identity "+p)
    criteria=json.loads(own(source,"scripts/refactor-parity-criteria-map.json"))
    expected={"GE-APP-008/contract/linux":(48,0),"GE-APP-008/renderer-e2e/linux":(0,8),"GE-WT-004/contract/linux":(15,0),"GE-WT-004/renderer-e2e/linux":(0,2),"GE-MR-005/contract/linux":(16,0),"GE-MR-005/renderer-e2e/linux":(0,4),"GE-DIF-007/contract/linux":(17,0),"GE-DIF-007/renderer-e2e/linux":(0,14)}
    need(len(criteria["rows"])==8 and {r["key"]:(len(r["names"]),len(r["markers"])) for r in criteria["rows"]}==expected,"wrong exact named criterion roster")
    by_path={r["path"]:r for r in rows}; seen={}
    for r in criteria["rows"]:
        need(r["testSources"],"empty criterion source roster")
        for t in r["testSources"]:
            p=t["path"];pin=t["referenceBlob"]
            need(HEX40.fullmatch(pin) and entry(source,p)==pin,"criterion source identity mismatch "+p)
            own(source,p)
            need((by_path[p]["newBlob"] if p in by_path else entry(BASE,p))==pin,"criterion source not exact unchanged or reviewed candidate blob "+p)
            need(p not in seen or seen[p]==pin,"conflicting criterion source pin "+p);seen[p]=pin
        need({a["path"] for a in r["names"]}<={t["path"] for t in r["testSources"]},"criterion name path not covered by pinned fixture")
    print(json.dumps({"source":source,"tree":tree,"base":BASE,"scope":"isolated current refactor source failed-only static/palette; prior raw separate","productBuild":False,"nativeAdmission":False,"historicalCredit":0,"releaseGateChanged":False,"caseAdmitted":False},sort_keys=True))
if __name__=="__main__":main()
