#!/usr/bin/env python3
"""Independent historical layer batch replay; never a canonical admission.
Run with --repo exact Git repo. Default read-only GitHub API live provenance;
--local is explicit archive-only replay, not new live provenance.
"""
import argparse,hashlib,importlib.util,io,json,os,pathlib,re,subprocess,tempfile,zipfile
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parent
PROOF=ROOT/"test/e2e/catalog/historical-frozen-layers-proof.json"
CANDIDATES=PROOF.with_name("historical-frozen-layers-candidates.json")
PROOF_SHA='3e41a489810ef3d34266eb5eb699127bc7bf84c037caf39bdd725a10663b5623'
CANDIDATES_SHA='6220573391cbfe526a9c47f8b9d537529bfcb4ec9b48481883bf89805329ca55'
spec=importlib.util.spec_from_file_location("historical",HERE/"e2e-historical-scope-audit.py")
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
def req(ok,msg):
    if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def j(b):return h.parse(b)
def git(repo,*args):return subprocess.check_output(["git","-C",str(repo),*args],timeout=60)
def text(repo,*args):return git(repo,*args).decode().strip()
def source_identity(d,p):
    ident=d["sourceIdentity"]
    req(d["sourceSha"]==p["sourceSha"] and d["sourceTree"]==p["sourceTree"] and str(d.get("githubRunId",d.get("sourceRun")))==str(p["run"]),"wrong exact producer source")
    req(ident["sourceSha"]==p["sourceSha"] and ident["sourceTree"]==p["sourceTree"] and ident["baselineSha"]==p["baselineSha"] and ident["baselineTree"]==p["baselineTree"] and ident["checkedBase"]==p["baselineSha"] and ident["productEquivalent"] is True and ident["sourceRelation"]=="exact-product-test-only-delta" and ident["nonTestChanges"]==[] and ident["releaseVerified"] is False,"wrong frozen equivalence")
def exact_upload(log,name,digest,artifact):
    s=log.decode("utf8")
    start=list(re.finditer(r"Uploading artifact: "+re.escape(name)+r"\.zip(?:\r?\n|$)",s))
    end=list(re.finditer(r"Artifact "+re.escape(name)+r" successfully finalized\. Artifact ID ([0-9]+)(?:\r?\n|$)",s))
    req(len(start)==len(end)==1 and start[0].end()<end[0].start() and int(end[0].group(1))==artifact,"wrong exact upload job")
    span=s[start[0].end():end[0].start()]
    req("Uploading artifact:" not in span and re.findall(r"SHA256 digest of uploaded artifact is ([0-9a-f]{64})(?:\r?\n|$)",span)==[digest],"wrong upload digest")
def raw_name(slot,p):
    typ={"contract":"e2e-contract","backend":"e2e-backend-contract","renderer":"e2e-renderer"}.get(slot,"e2e-renderer-shadow")
    tail="" if slot in ("contract","backend","renderer") else "-"+slot
    return f"{typ}-{p['run']}-attempt-{p['attempt']}"+tail
def job_name(slot):
    return {"contract":"contract","backend":"backend-contract","renderer":"renderer"}.get(slot,"Renderer shadow shard ("+slot+")")
def live_input(repo,p,get=None):
    spec=importlib.util.spec_from_file_location("transport",repo/"scripts/e2e-historical-proof-primitives.py")
    api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
    if get is None:
        req(bool(os.environ.get("GH_TOKEN")),"missing read-only GitHub token")
        get=api.github_get if hasattr(api,"github_get") else h.old.github_get
        # default existing read-only historical transport includes safe job logs.
        get=h.old.github_get
    ctx={"run":p["run"],"attempt":p["attempt"],"head":p["headSha"],"source":p["sourceSha"]}
    run=j(get(f"actions/runs/{p['run']}"));commit=j(get("git/commits/"+p["sourceSha"]))
    api.validate_run(run,commit,ctx,p["sourceTree"])
    req(run["head_repository"]["id"]==api.REPO_ID and [x["sha"] for x in commit["parents"]]==p["sourceParents"] and run["status"]=="completed" and run["conclusion"]==p["wholeWorkflowConclusion"],"wrong whole workflow conclusion (not green)")
    jobs=api.listed(get,f"actions/runs/{p['run']}/attempts/{p['attempt']}/jobs","jobs")
    arts=api.listed(get,f"actions/runs/{p['run']}/artifacts","artifacts")
    def load(slot):
        artifact,job,size,digest=p["rawArtifacts"][slot];name=raw_name(slot,p);expected={"artifactId":artifact,"name":name,"sha256":digest,"metadataSize":size}
        actual=api.exact_one(jobs,job_name(slot),"frozen prerequisite")
        req(actual["id"]==job,"wrong exact job ID");api.validate_job(actual,job_name(slot),ctx,success=True)
        item=api.exact_one(arts,name,"frozen raw artifact");direct=j(get(f"actions/artifacts/{artifact}"))
        req(api.validate_artifact(item,name,ctx)==api.validate_artifact(direct,name,ctx)==expected and item["workflow_run"]["head_repository_id"]==direct["workflow_run"]["head_repository_id"]==api.REPO_ID,"wrong authoritative artifact metadata")
        exact_upload(get(f"actions/jobs/{job}/logs"),name,digest,artifact)
        return get(f"actions/artifacts/{artifact}/zip")
    return load
def local_input(directory,p):
    def load(slot):
        path=directory/f"351-{p['rawArtifacts'][slot][0]}.zip"
        if not path.is_file():path=directory/"diff-layer-356"/path.name
        return path.read_bytes()
    return load
def replay(repo,p,load,workspace):
    req(p["canonicalAdmissionChanged"] is False and p["caseAdmitted"] is False and p["wholeWorkflowConclusion"]=="failure","wrong candidate-only policy")
    h.local_source(repo,p["sourceSha"],p["sourceTree"])
    req(text(repo,"rev-parse",p["sourceSha"]+"^{tree}")==p["sourceTree"] and text(repo,"show","-s","--format=%P",p["sourceSha"]).split()==p["sourceParents"] and text(repo,"rev-parse",p["baselineSha"]+"^{tree}")==p["baselineTree"],"wrong exact Git objects")
    subprocess.run(["git","-C",str(repo),"merge-base","--is-ancestor",p["baselineSha"],p["sourceSha"]],check=True,timeout=15)
    paths=git(repo,"diff","--name-only","--no-renames","-z",p["baselineSha"],p["sourceSha"]).decode().split("\0")
    (workspace/"source-equivalence-paths.json").write_text(json.dumps([x for x in paths if x]))
    for path,digest in p["frozenPolicyModulePins"].items():
        raw=git(repo,"show",p["sourceSha"]+":"+path);req(sha(raw)==digest,"changed frozen policy blob "+path)
        dest=workspace/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(raw)
    for path,digest in p["frozenRegistryPins"].items():
        raw=git(repo,"show",p["sourceSha"]+":"+path);req(sha(raw)==digest,"changed frozen registry blob")
        (workspace/("frozen-"+pathlib.Path(path).name)).write_bytes(raw)
    for label,ref in (("master",p["canonicalSnapshot"]),("proposal357",p["proposal357Snapshot"])):
        if label=="proposal357":req(text(repo,"rev-parse",ref+"^{tree}")==p["proposal357Tree"],"wrong #357 candidate tree")
        else:req(text(repo,"rev-parse",ref+"^{tree}")==p["canonicalSnapshotTree"],"wrong canonical ledger snapshot")
        for name in ["cases.json","historical-native.json","signed-core.json","historical-business-it-153-candidates.json"]+(["historical-diff-layers-candidates.json"] if label=="proposal357" else []):
            (workspace/(label+"-"+name)).write_bytes(git(repo,"show",ref+":test/e2e/catalog/"+name))
    blobs={}
    for slot,(artifact,job,size,digest) in p["rawArtifacts"].items():
        raw=load(slot);req((len(raw),sha(raw))==(size,digest),"wrong raw ZIP SHA/size "+slot)
        z=h.open_zip(raw,size,digest,limit=256*1024*1024);blobs[slot]=z
    for slot,name in (("contract","contract-case-evidence.json"),("backend","backend-contract-evidence.json"),("renderer","renderer-case-evidence.json")):
        z=blobs[slot];raw=z.read(name);d=j(raw);source_identity(d,p);(workspace/(slot+".json")).write_bytes(raw)
        if slot=="contract":
            raw=z.read("vitest-report.json");req(sha(raw)==d["reportSha256"] and d["actualTests"]["total"]==d["actualTests"]["passed"]==5815 and sum(len(x["assertions"]) for x in d["cases"])==866,"wrong raw contract report")
            (workspace/"vitest-report.json").write_bytes(raw)
        if slot=="backend":
            raw=z.read("backend-contract.log");req(sha(raw)==d["logSha256"] and d["summaries"][0]["passed"]==4761,"wrong raw backend report")
            (workspace/"backend-contract.log").write_bytes(raw)
        if slot=="renderer":req(len(d["checks"])==586 and not d["errors"] and all(x["result"]=="passed" for x in d["checks"]),"wrong raw renderer report")
    z=blobs["renderer"];prov=j(z.read("artifact-provenance.json"));req(prov["source"]==p["sourceSha"] and prov["tree"]==p["sourceTree"] and prov["run"]==p["run"],"wrong shard aggregate identity")
    suite=j(z.read("browser-suite-result.json"));source_identity(suite,p);req(suite["conclusion"]=="passed" and all(x["conclusion"]=="passed" for x in suite["steps"]),"renderer aggregate failed")
    for slot in ("core","review","lifecycle","work","diff"):
        a,job,size,digest=p["rawArtifacts"][slot];row=prov["shards"][slot];req((row["artifactId"],row["jobId"],row["metadataSize"],row["sha256"],row["conclusion"])==(a,job,size,digest,"success"),"wrong exact shard proof")
        raw=blobs[slot].read("shard-result.json");d=j(raw);source_identity(d,p);req(d["shard"]==slot and d["conclusion"]=="passed" and raw==z.read(f"shards/{slot}/shard-result.json"),"wrong shard receipt")
        for f in d["files"]:
            body=blobs[slot].read(f["path"]);req(len(body)==f["bytes"] and sha(body)==f["sha256"] and body==z.read(f"shards/{slot}/"+f["path"]),"changed shard member")
    names={x["suite"] for x in j((workspace/"frozen-renderer-assertions.json").read_bytes())["checks"]};suites={}
    for name in names:
        logs=[n for n in z.namelist() if n.startswith("shards/") and n.endswith("/"+name+".log")]
        steps=[x for x in suite["steps"] if x["name"]==name];req(len(logs)==len(steps)==1,"wrong unique renderer suite marker")
        suites[name]={"log":z.read(logs[0]).decode(),"conclusion":steps[0]["conclusion"]}
    (workspace/"suites.json").write_text(json.dumps(suites))
    (workspace/"artifact-info.json").write_text(json.dumps(p["rawArtifacts"]))
    (workspace/"proof.json").write_text(json.dumps(p))
    (workspace/"replay.mjs").write_bytes((HERE/"e2e-historical-frozen-layers-replay.mjs").read_bytes())
    subprocess.run(["node",str(workspace/"replay.mjs")],check=True,timeout=120)
    return j((workspace/"matrix.json").read_bytes())
def proof():
    raw=PROOF.read_bytes();req(sha(raw)==PROOF_SHA,'fixed frozen layer proof bytes changed');p=j(raw)
    req(p['schemaVersion']==1 and p['canonicalAdmissionChanged'] is False and p['caseAdmitted'] is False and p['nativeCredit'] is False and p['signedCredit'] is False and p['physicalCredit'] is False and p['wholeWorkflowConclusion']=='failure','candidate-only fixed proof')
    req(len(p['expectedNew89'])==len(set(p['expectedNew89']))==89 and p['expectedPolicyPass']=={'contract':65,'renderer-e2e':64},'exact 89 roster and policy counts')
    req(set(p['rawArtifacts'])=={'contract','backend','renderer','core','review','lifecycle','work','diff'},'exact eight archive roster')
    return p
def receipt(result,p):
    summary=result['summary'];req(result['caseAdmitted'] is False and result['canonicalBaselineChanged'] is False and result['nativeCredit'] is False and result['signedCredit'] is False and result['physicalCredit'] is False,'no canonical/native/signed/physical credit')
    keys=summary['exactNew89'];req(keys==p['expectedNew89'] and len(keys)==89 and summary['canonical']==15 and summary['required']==288 and summary['frozenPolicyPass']==129,'fixed case/overlap counts')
    return {'schemaVersion':1,'policy':'historical-frozen-layer-batch-v1','candidateOnly':True,'caseAdmitted':False,'canonicalAdmissionChanged':False,'nativeCredit':False,'signedCredit':False,'physicalCredit':False,'wholeWorkflowConclusion':'failure','sourceSha':p['sourceSha'],'sourceTree':p['sourceTree'],'run':p['run'],'attempt':1,'proofSha256':PROOF_SHA,'candidateCount':89,'candidateKeys':keys,'frozenPolicyPass':p['expectedPolicyPass'],'excludedOverlap':p['excludedPolicyOverlap']}
def expected():
    b=CANDIDATES.read_bytes();req(sha(b)==CANDIDATES_SHA,'fixed candidate receipt bytes changed');return j(b)
def audit(repo,get=None):
    p=proof()
    with tempfile.TemporaryDirectory(prefix="ge-frozen-layer-replay-") as td:
        return receipt(replay(repo,p,live_input(repo,p,get),pathlib.Path(td)),p)
def offline(repo,raw):
    p=proof()
    with tempfile.TemporaryDirectory(prefix="ge-frozen-layer-replay-") as td:
        return receipt(replay(repo,p,local_input(raw,p),pathlib.Path(td)),p)
def main():
    parser=argparse.ArgumentParser();parser.add_argument("--repo",type=pathlib.Path,default=ROOT);parser.add_argument("--local",type=pathlib.Path);parser.add_argument("--verify-manifest",action='store_true')
    a=parser.parse_args()
    # Explicit --local is not accepted with the live verification gate.
    req(not (a.local and a.verify_manifest),'offline replay cannot satisfy live proof gate')
    r=offline(a.repo,a.local) if a.local else audit(a.repo)
    if a.verify_manifest:req(r==expected(),'independent live candidate receipt differs')
    print(json.dumps(r,indent=2))
if __name__=="__main__":main()
