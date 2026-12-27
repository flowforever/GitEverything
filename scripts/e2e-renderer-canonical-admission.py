"""Independent canonical renderer verifier for the reviewed V15-only route.

No network calls, no admissions, no implicit old-run fallback. Requires exact
source pins, actual independent API job/artifact objects and raw ZIPs.
"""
import hashlib
import importlib.util
import io
import json
import pathlib
import subprocess
import sys
import tempfile
import types
import re
import zipfile

PIN_SHA="2720ee0436ae752abd3422f6bf4acf250b9a9eef"
PIN_TREE="90de1bf04aa1798c2d666fe5f58fa9e045d65306"
SOURCE_PINS={
    ".github/workflows/e2e-regression.yml":"eebde9ef60cefa689d2d2aa65dbcf1576f20a50dfac8e950a933b09cf471dc9a",
    "scripts/e2e-renderer-shards.mjs":"8a9c90a28d9e6526128c306388dfd5823800686ce7f4a3aa48ad2d79c4bbea34",
    "scripts/e2e-renderer-evidence.mjs":"b7bddfa127c547a47f63c5d54ba38838a67b62308fd5dcf8a0e035dd39e606bb",
    "scripts/e2e-renderer-shadow-artifacts.py":"09483e84ddd0994c3505c5903e0776b44225f8bd693127c61eb143b5bca3fa76",
    "scripts/e2e-renderer-shard-unpack.py":"2864efca3dda3331b0b7cb5c8aee479776b695df59c0e101e32ef7684f3b2925",
    "scripts/e2e-source-identity.mjs":"7fb42754152790ad916e76c0214eb48657beb5a6a01b285c4582ba525664a8a4",
}
SHARDS=("core","review","lifecycle","work","diff")
INPUTS=("scripts/run-e2e-browser.mjs","test/e2e/catalog/renderer-assertions.json","test/e2e/catalog/cases.json","pnpm-lock.yaml")
ROUTE_STEPS=("Require the exact scoped renderer execution route","Validate exact shard membership and artifact provenance guards","Authenticate every fresh exact-run shard ZIP","Reconstruct canonical report with the original renderer oracle","Publish renderer summary and catalog coverage")
SERIAL_STEP="Run all existing renderer suites on production components"
SCOPE="controlled canonical renderer shards; partial subchecks only"
MAX_FILE=128*1024*1024

def require(x,msg):
    if not x:raise ValueError(msg)
def equal(a,b,msg):
    require(a==b,msg)
def digest(data):return hashlib.sha256(data).hexdigest()
def git(root,*args):return subprocess.check_output(["git",*args],cwd=root)
def source_bytes(root,sha,path):return git(root,"show",sha+":"+path)

def verify_source_pin(root,args):
    # The private review commit need not be present on hosted proof CI.
    # The actual landed tree is independently tied to tested merge metadata.
    equal(git(root,"rev-parse",args.landed_source+"^{tree}").decode().strip(),args.tested_tree,"landed/tested renderer tree differs")
    for path,want in SOURCE_PINS.items():
        equal(digest(source_bytes(root,args.landed_source,path)),want,"landed source is not reviewed cutover: "+path)
        equal(digest((root/path).read_bytes()),want,"local executing verifier source differs: "+path)

def is_reviewed_cutover(root,env):
    require(re.fullmatch(r"[a-f0-9]{40}",env["landedSourceSha"]),"bad landed SHA")
    return digest(source_bytes(root,env["landedSourceSha"],".github/workflows/e2e-regression.yml"))==SOURCE_PINS[".github/workflows/e2e-regression.yml"]


def independent_details(n,j,a,data):
    jd=data["jobDetails"][str(j["id"])]
    ad=data["artifactDetails"][str(a["id"])]
    for k in ("id","name","run_id","run_attempt","head_sha","status","conclusion","started_at","completed_at"):
        equal(jd[k],j[k],"renderer job detail/list mismatch "+n+":"+k)
    for k in ("id","name","digest","size_in_bytes","workflow_run","expired"):
        equal(ad[k],a[k],"renderer artifact detail/list mismatch "+n+":"+k)
    return jd,ad

def verify_route(jd):
    for name in ROUTE_STEPS:
        rows=[s for s in jd["steps"] if s["name"]==name]
        require(len(rows)==1 and rows[0]["status"]=="completed" and rows[0]["conclusion"]=="success","canonical route step not successful: "+name)
    serial=[s for s in jd["steps"] if s["name"]==SERIAL_STEP]
    require(len(serial)==1 and serial[0]["conclusion"]=="skipped","serial unexpectedly executed or missing")

def verify_provenance(p,args,jobs,files,data):
    attempt=data["runAttempt"]
    equal((p["schemaVersion"],p["run"],p["attempt"],p["head"],p["source"],p["tree"],p["scope"],p["serial"]),(1,args.run_id,attempt,args.head,args.tested_source,args.tested_tree,SCOPE,None),"canonical provenance mismatch or old serial attached")
    equal(set(p["shards"]),set(SHARDS),"canonical exact five provenance shards missing/extra")
    seen=set()
    for shard in SHARDS:
        n=f"Renderer shadow shard ({shard})";j=jobs[n];a=files[n];v=p["shards"][shard]
        equal((j["run_id"],j["run_attempt"],j["head_sha"],j["status"],j["conclusion"]),(args.run_id,attempt,args.head,"completed","success"),"wrong final shard job")
        equal((v["jobId"],v["artifactId"],v["name"],v["sha256"],v["metadataSize"],v["conclusion"],v["start"],v["end"]),(j["id"],a["id"],a["name"],a["digest"].removeprefix("sha256:"),a["size_in_bytes"],"success",j["started_at"],j["completed_at"]),"canonical shard provenance not independent exact artifact/job")
        require(a["id"] not in seen and a["id"]!=files["renderer"]["id"],"reused shard/canonical artifact")
        seen.add(a["id"])
        independent_details(n,j,a,data)

def member(z,name):
    require(z.namelist().count(name)==1,"missing/duplicate member: "+name)
    require(z.getinfo(name).file_size<=MAX_FILE,"oversized member: "+name)
    return z.read(name)
def obj(z,name):
    return json.loads(member(z,name))
def names(z):
    raw=[i.filename for i in z.infolist() if not i.is_dir()]
    equal(len(raw),len(set(raw)),"duplicate raw member")
    return set(raw)

def verify_member_binding(canonical,shard_zips,plan):
    expected_nested=set();expected_logs=set();expected_screens=set()
    for shard,z in shard_zips.items():
        rs=obj(z,"shard-result.json")
        for name in names(z):
            promoted=f"shards/{shard}/{name}"
            equal(member(canonical,promoted),member(z,name),"canonical nested bytes differ: "+promoted)
            expected_nested.add(promoted)
        for step in rs["steps"]:
            name=step["name"]
            promoted=name+".log" if name in plan["shards"][shard] else shard+"-"+name+".log"
            equal(member(canonical,promoted),member(z,name+".log"),"canonical promoted log differs: "+promoted)
            expected_logs.add(promoted)
        if shard=="core":
            for name in names(z):
                if name.split("/",1)[0] in ("desktop","repo","review","preferences") and "/" in name:
                    equal(member(canonical,name),member(z,name),"canonical promoted screenshot differs: "+name)
                    expected_screens.add(name)
    all_names=names(canonical)
    equal({n for n in all_names if n.startswith("shards/")},expected_nested,"missing/extra canonical nested membership")
    equal({n for n in all_names if "/" not in n and n.endswith(".log")},expected_logs,"missing/extra canonical root logs")
    equal({n for n in all_names if n.split("/",1)[0] in ("desktop","repo","review","preferences") and "/" in n},expected_screens,"missing/extra canonical screenshot membership")
    for folder in ("desktop","repo","review","preferences"):
        require(any(n.startswith(folder+"/") for n in expected_screens),"missing canonical screenshot directory: "+folder)
    for n in ("renderer-performance-baseline.json","renderer-repo-performance-baseline.json"):
        zs=[z for z in shard_zips.values() if n in names(z)]
        require(len(zs)==1,"missing/duplicate original performance report: "+n)
        equal(member(canonical,n),member(zs[0],n),"canonical promoted performance report differs")

def verify_oracle(root,args,attempt,plan,canonical,raw_by_shard,base):
    blobs={p:source_bytes(root,args.landed_source,p) for p in INPUTS}
    equal(plan["inputs"],{p:digest(v) for p,v in blobs.items()},"source plan input digest differs")
    base.source_identity(plan["sourceIdentity"],args)
    equal((plan["sourceSha"],plan["sourceTree"],plan["sourceRun"],plan["runAttempt"],plan["profile"],plan["platform"]),(args.tested_source,args.tested_tree,str(args.run_id),str(attempt),"daily","linux"),"canonical renderer source/attempt/profile mismatch")
    spec=importlib.util.spec_from_file_location("renderer_raw_unpack",root/"scripts/e2e-renderer-shard-unpack.py")
    mod=importlib.util.module_from_spec(spec)
    old=sys.dont_write_bytecode
    try:
        sys.dont_write_bytecode=True;spec.loader.exec_module(mod)
    finally:sys.dont_write_bytecode=old
    # Execute the reviewed ORIGINAL oracle and independent raw shard verifier
    # over fresh strict extracts; no old actual test result is accepted.
    with tempfile.TemporaryDirectory(prefix="ge-renderer-v15-verify-") as d:
        inp=pathlib.Path(d)
        for shard,raw in raw_by_shard.items():mod.unpack(raw,digest(raw),inp/shard)
        code='''import {buildPlan,parseSuiteInventory,verifyShard} from "./scripts/e2e-renderer-shards.mjs";import {evaluateRenderer} from "./scripts/e2e-renderer-evidence.mjs";
import assert from "node:assert/strict";import fs from "node:fs";import path from "node:path";
const d=JSON.parse(fs.readFileSync(0,"utf8")), p=d.plan;
const expected=buildPlan({pairs:parseSuiteInventory(d.runner),registry:d.registry,identity:p.sourceIdentity,sourceRun:p.sourceRun,runAttempt:p.runAttempt,profile:p.profile,inputs:p.inputs});
assert.deepEqual(p,expected,"independent plan exact source mismatch");
const rs={},suiteResults={},steps=[];
for(const shard of Object.keys(p.shards)){rs[shard]=verifyShard(p,shard,path.join(d.input,shard));assert.equal(rs[shard].conclusion,"passed");}
for(const {name} of p.suites){const shard=Object.keys(p.shards).find(x=>p.shards[x].includes(name));const r=rs[shard].steps.find(x=>x.name===name);suiteResults[name]={log:new TextDecoder("utf-8",{fatal:true}).decode(fs.readFileSync(path.join(d.input,shard,name+".log"))),conclusion:r.conclusion};steps.push({...r,shard});}
for(const shard of Object.keys(p.shards)){for(const r of rs[shard].steps.filter(x=>!p.shards[shard].includes(x.name)))steps.push({...r,name:shard+"-"+r.name,shard});}
const evidence=evaluateRenderer(d.registry,d.catalog.cases,suiteResults);assert.equal(evidence.outcome,"subchecks-passed");steps.push({name:"renderer-case-evidence",conclusion:"passed"});console.log(JSON.stringify({evidence,steps}));'''
        payload=dict(plan=plan,runner=blobs[INPUTS[0]].decode(),registry=json.loads(blobs[INPUTS[1]]),catalog=json.loads(blobs[INPUTS[2]]),input=str(inp))
        checked=json.loads(subprocess.check_output(["node","--input-type=module","-e",code],cwd=root,input=json.dumps(payload).encode()))
    report=obj(canonical,"renderer-case-evidence.json");suite=obj(canonical,"browser-suite-result.json")
    equal({k:report[k] for k in checked["evidence"]},checked["evidence"],"canonical case evidence differs from independent oracle")
    equal(suite["steps"],checked["steps"],"canonical suite/step semantics differ from independent oracle")
    for r in (report,suite):
        base.source_identity(r["sourceIdentity"],args)
        equal((r["sourceSha"],r["sourceTree"]),(args.tested_source,args.tested_tree),"canonical report source differs")
    equal((report["platform"],report["layer"],report["githubRunId"],report["outcome"],report["coverage"]),("linux","renderer-e2e",str(args.run_id),"subchecks-passed","partial-subchecks"),"canonical evidence scope/identity mismatch")
    equal((suite["schemaVersion"],suite["platform"],suite["sourceRun"],suite["runAttempt"],suite["profile"],suite["planSha256"],suite["conclusion"]),(1,"linux",str(args.run_id),str(attempt),"daily",plan["planSha256"],"passed"),"canonical suite final identity/conclusion mismatch")
    require(len(plan["suites"])==36 and checked["evidence"]["checks"],"reviewed suite inventory changed")
    return len(checked["evidence"]["checks"])

def check_binding(env,binding):
    require(env["level"]=="renderer-e2e" and env["platform"]=="linux","canonical renderer binding on wrong layer")
    equal((binding["sourceSha"],binding["sourceTree"],binding["runId"],binding["attempt"],binding["canonicalArtifactId"],binding["canonicalArtifactSha256"]),(env["testedSourceSha"],env["testedTree"],env["runId"],env["attempt"],env["artifactId"],env["artifactSha256"]),"canonical renderer binding not exact evidence")
    equal(binding["scope"],"exact fresh raw shards; renderer partial subchecks, not Case admission","wrong canonical scope")
    equal(set(binding["shards"]),set(SHARDS),"canonical binding missing shards")
    require(binding["suites"]==36 and isinstance(binding["markers"],int) and binding["markers"]>0 and re.fullmatch(r"[a-f0-9]{64}",binding["planSha256"]),"canonical binding plan/marker count invalid")
    require(len({s["jobId"] for s in binding["shards"].values()})==5 and len({s["artifactId"] for s in binding["shards"].values()})==5,"canonical binding reused shard IDs")
    for s in binding["shards"].values():
        require(s["conclusion"]=="success" and re.fullmatch(r"[a-f0-9]{64}",s["sha256"]),"canonical binding failed/invalid shard")

def safe_raw(raw,meta,limit):
    equal(len(raw),meta["size_in_bytes"],"raw exact ZIP size mismatch")
    require(0<len(raw)<=limit,"raw ZIP size bound")
    equal("sha256:"+digest(raw),meta["digest"],"raw exact ZIP digest mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        entries=z.infolist()
        require(0<len(entries)<=5000 and sum(i.file_size for i in entries)<=512*1024*1024,"renderer raw archive limit")
        require(len(z.namelist())==len(set(z.namelist())),"duplicate raw ZIP member")
        for name in z.namelist():
            require(not name.startswith(("/","\\")) and "\\" not in name and ".." not in pathlib.PurePosixPath(name).parts,"unsafe ZIP member")
    return raw

def verify_live(env,run,jobs,commit,artifact,archive,root,admission_base,get):
    """Independently read exact successful final run/raw five shard artifacts.
    Only the returned binding may unlock the renderer-specific larger cap.
    """
    require(env["level"]=="renderer-e2e" and env["platform"]=="linux","wrong canonical renderer evidence layer")
    equal((run["id"],run["run_attempt"],run["head_sha"],run["status"],run["conclusion"],run["event"],run["workflow_id"],run["head_branch"],run["repository"]["id"]),(env["runId"],env["attempt"],env["headSha"],"completed","success","pull_request",469074850,"test/e2e-parallel-full-product-coverage",1460836179),"wrong controlled canonical run")
    require(run["path"].split("@")[0]==".github/workflows/e2e-regression.yml" and any(p["number"]==351 for p in run["pull_requests"]),"wrong canonical workflow/PR")
    equal((commit["sha"],commit["tree"]["sha"]),(env["testedSourceSha"],env["testedTree"]),"canonical tested commit differs")
    require(env["headSha"] in [p["sha"] for p in commit["parents"]] or env["headSha"]==commit["sha"],"canonical tested commit unrelated to PR head")
    require(re.fullmatch(r"[a-f0-9]{40}",admission_base),"bad proof base SHA")
    subprocess.run(["git","merge-base","--is-ancestor",env["landedSourceSha"],admission_base],cwd=root,check=True)
    args=types.SimpleNamespace(run_id=env["runId"],head=env["headSha"],tested_source=env["testedSourceSha"],tested_tree=env["testedTree"],landed_source=env["landedSourceSha"])
    verify_source_pin(root,args)
    all_names=["renderer"]+[f"Renderer shadow shard ({s})" for s in SHARDS]
    exact={}
    for n in all_names:
        rows=[j for j in jobs if j["name"]==n]
        require(len(rows)==1,"missing/duplicate exact canonical job: "+n)
        j=rows[0]
        equal((j["run_id"],j["run_attempt"],j["head_sha"],j["status"],j["conclusion"]),(args.run_id,env["attempt"],args.head,"completed","success"),"wrong final canonical job: "+n)
        exact[n]=j
    require(not any(j["name"]=="Renderer shadow aggregate (not baseline admission)" for j in jobs),"old serial comparison job present")
    require(len({j["id"] for j in exact.values()})==6,"reused canonical job ID")
    equal(exact["renderer"]["id"],env["jobId"],"wrong canonical renderer job")
    # Authoritative final run artifact list (paginate strictly; no candidate
    # envelope can select shard IDs, paths or substitute an old attempt).
    artifacts=[];total=None
    for page in range(1,21):
        r=json.loads(get(f"actions/runs/{args.run_id}/artifacts?per_page=100&page={page}"))
        if total is None:total=r["total_count"]
        equal(r["total_count"],total,"artifact list changed during pagination")
        artifacts.extend(r["artifacts"])
        if len(artifacts)>=total:break
        require(r["artifacts"],"incomplete artifact list")
    equal(len(artifacts),total,"artifact list incomplete")
    require(len({a["id"] for a in artifacts})==len(artifacts),"duplicate listed artifact IDs")
    prefix=f"e2e-renderer-shadow-{args.run_id}-attempt-{env['attempt']}-"
    equal(sorted(a["name"] for a in artifacts if a["name"].startswith(prefix)),sorted(prefix+s for s in SHARDS),"wrong exact shard artifact set")
    require(not any(a["name"]==f"e2e-renderer-shadow-aggregate-{args.run_id}-attempt-{env['attempt']}" for a in artifacts),"old serial aggregate artifact present")
    files={};data=dict(runAttempt=env["attempt"],jobDetails={},artifactDetails={});raws={}
    for n,j in exact.items():
        shard=n.split("(",1)[1][:-1] if n!="renderer" else None
        want=prefix+shard if shard else f"e2e-renderer-{args.run_id}-attempt-{env['attempt']}"
        rows=[a for a in artifacts if a["name"]==want]
        require(len(rows)==1,"missing/duplicate exact artifact "+want)
        a=rows[0]
        require(a["expired"] is False and re.fullmatch(r"sha256:[a-f0-9]{64}",a["digest"]),"expired/invalid raw artifact")
        equal((a["workflow_run"]["id"],a["workflow_run"]["head_sha"],a["workflow_run"]["repository_id"]),(args.run_id,args.head,1460836179),"foreign canonical raw artifact")
        data["jobDetails"][str(j["id"])]=json.loads(get(f"actions/jobs/{j['id']}"))
        data["artifactDetails"][str(a["id"])]=json.loads(get(f"actions/artifacts/{a['id']}"))
        files[n]=a
        jd,ad=independent_details(n,j,a,data)
        if shard:
            raws[shard]=safe_raw(get(f"actions/artifacts/{a['id']}/zip"),a,32*1024*1024)
        else:
            for k in ("id","name","digest","size_in_bytes","workflow_run","expired"):
                equal(a[k],artifact[k],"canonical artifact metadata differs from independent list: "+k)
            verify_route(jd)
            safe_raw(archive,a,128*1024*1024)
    require(len({a["id"] for a in files.values()})==6,"reused canonical artifact ID")
    class SourcePolicy:
        @staticmethod
        def source_identity(ident,args):
            equal((ident["sourceSha"],ident["sourceTree"],ident["baselineSha"],ident["baselineTree"],ident["checkedBase"],ident["sourceRelation"],ident["productEquivalent"],ident["nonTestChanges"]),(args.tested_source,args.tested_tree,env["baselineSha"],env["baselineTree"],env["baselineSha"],"exact-product-test-only-delta",True,[]),"canonical source identity mismatch")
    with zipfile.ZipFile(io.BytesIO(archive)) as canonical:
        p=obj(canonical,"artifact-provenance.json");verify_provenance(p,args,exact,files,data)
        plan=obj(canonical,"renderer-shard-plan.json")
        zips={s:zipfile.ZipFile(io.BytesIO(r)) for s,r in raws.items()}
        try:
            verify_member_binding(canonical,zips,plan)
            markers=verify_oracle(root,args,env["attempt"],plan,canonical,raws,SourcePolicy)
        finally:
            for z in zips.values():z.close()
    binding=dict(sourceSha=args.tested_source,sourceTree=args.tested_tree,runId=args.run_id,attempt=env["attempt"],canonicalArtifactId=artifact["id"],canonicalArtifactSha256=digest(archive),planSha256=plan["planSha256"],suites=len(plan["suites"]),markers=markers,shards=p["shards"],scope="exact fresh raw shards; renderer partial subchecks, not Case admission")
    check_binding(env,binding)
    return binding
