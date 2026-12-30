"""One reviewed #382 test-and-developer-SDK-only successor, never a build or release claim.
Private draft until all five exact prior current-product raw slots, with fresh Mac Native are independently authenticated.
"""
import hashlib, importlib.util, json, os, pathlib, re, subprocess, sys

ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; REPO_ID=1460836179; OWNER=1191872
PR=382; BRANCH="refactor/plugin-platform-unified"
BASE="35f84849b3ca238ba59034f79a433469867f7860"
PRIOR_HEAD="8e3137cca61d83d4ca5650894bded3ffc3b6ee0d"
PRIOR_PARENT="347d0a3647a47cf74a73510b8c54427e57a3e2c8"
PRIOR_SOURCE="8d5f2162359347014393ebd017cd3f906a2c8621"
PRIOR_TREE="d606fd732fa670cec91b96e828cc583202bb709c"
RUN=52736968786
WORKFLOW=".github/workflows/e2e-regression.yml"
SCRIPT="scripts/e2e-pr382-exact-retention.py"
TEST="scripts/e2e-pr382-exact-retention.test.py"
PINS="scripts/e2e-pr382-exact-retention-pins.json"
TEST_SHA="40631647792819a2c251bb6d46b51d7515d0ff37fbef2745cdc1677dfb2fa023"; PINS_SHA="8c699fe78a52160388500cf47b05f3e2c137bd7a5e2b4730f1e20b7c14f79c59"; NORMAL_WORKFLOW="f87c9245e03fac65a06ba5f82173a9badfa94ee709d3073e9cbb1f2df38bb987"
OLD_WORKFLOW="30c2a31f3fa042381eec2172c5381d450263e820"
AUDIT="scripts/e2e-historical-proof-primitives.py"
AUDIT_SHA="8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a"
OLD_HELPER="scripts/e2e-pr380-successor-retention.py"
OLD_HELPER_SHA="440cfd709c0d584a3dbbb59ddb312f7eed57f832ac1d467258832b41a376946e"
ZIP_HELPER="scripts/e2e-pr380-v7-test-only-retention.py"
ZIP_HELPER_SHA="5c595455a40c0a3c6aec04d8df4633ab18b90bb4fe654f44d8a34ccc1929fdc8"
LINUX="src-tauri/src/extensions/broker/linux_companion_identity.rs"
MARK=b"#[cfg(test)]\nmod tests{"
PREFIX_BYTES=25298
PREFIX_SHA="71259ed0c2d260cdb9f4c933ac0e706972f7f2a9a369ab842fbe3cb35c7cf894"
SOURCE_DELTA={
 "packages/plugin-sdk/distribution.mjs":("d1c76e6c40a45851b136caed5c70af381242a04b","6c3675c0154231b14e5aa2338bbe2e9eb38fa29d","4c1320959b6466c400d01f6eb25b8a17cc773af71a75558ab5478bf63ae9e4c4",7725),
 "packages/plugin-sdk/distribution.test.mjs":("ab3ac634aebf3d2fb23a3b51e57daabfb692816f","9d5a3ba55221031760f85f0dbaef1fe52b9b6542","57df59783e36abc7ae5fac488153f0014d36f0a82d8f01bb4c931164e99e256c",13458),
 "scripts/pr382-windows-ordinary-nextest-loader.py":("6b42eda6776f406a48e98009131f40fe970d5939","4ba39852a27bdd32f3114cea36bb3e05f1260902","2dadf1b95eb655e32ee67b2fee5ed3bdc98291b393f82de1076741994f0781e3",42950),
 "scripts/pr382-windows-ordinary-nextest-loader.test.py":("6cfe6bb902cce9083f0fad13eb4a8331c1f99089","0a1ffd30216ff20af303a8f695881670b3c7c33e","cc0bd15b3f12bb018189cedc2d4c1739a7abb57e36b684cb3083b2e09959a9d5",14717),
 ".github/workflows/rust-tests.yml":("6d2f33a3bd448a9ac7489c9bc8a9ac0e7b1dd786","a25c8f08e97bed106433c79508812ad74263ae5f","e972626f9fa16f9cb0e1fbd7dd56dd0fb3a8f76d33e65b8c8fdba5788ec0cedf",23663),
 LINUX:("81b3b7ef61ad70902ca0f0e14822b700aa5c3f41","60691e33d9478fe2c29f32fd3ac66e7576d937d0","fbccfab1369b166b7968ecbcb9d1d282e125cfacdbb874f0122bd3c993c64ba2",55157),
}
DIRECT=set(SOURCE_DELTA)|{WORKFLOW,SCRIPT,TEST,PINS}
SLOTS=("native-linux","native-windows","packaged-linux","packaged-windows","packaged-macos")
CONTEXT={"run":RUN,"attempt":1,"head":PRIOR_HEAD,"source":PRIOR_SOURCE}
OID=re.compile(r"[a-f0-9]{40}\Z"); SHA=re.compile(r"[a-f0-9]{64}\Z")

def need(value,message):
    if not value: raise ValueError(message)
def digest(raw): return hashlib.sha256(raw).hexdigest()
def git(*args):
    env={k:v for k,v in os.environ.items() if not k.startswith("GIT_") and k not in ("GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN")}
    return subprocess.check_output(["git","-c","core.fsmonitor=false","-C",str(ROOT),*args],env=env,timeout=90)
def commit(ref):
    need(OID.fullmatch(ref),"wrong exact commit ID")
    h=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
    t=[x[5:].decode("ascii") for x in h if x.startswith(b"tree ")]
    p=[x[7:].decode("ascii") for x in h if x.startswith(b"parent ")]
    need(git("cat-file","-t",ref).strip()==b"commit" and len(t)==1 and all(OID.fullmatch(x) for x in t+p),"wrong raw commit headers")
    return ref,t[0],p
def tree(ref):
    out={}
    for row in git("ls-tree","-rz",ref).split(b"\0")[:-1]:
        meta,path=row.split(b"\t",1);mode,kind,oid=meta.decode("ascii").split();p=path.decode("utf8")
        need(mode in ("100644","100755","120000","160000") and kind in ("blob","commit") and OID.fullmatch(oid) and p not in out,"wrong tree row")
        out[p]=(mode,oid)
    return out
def exact_event(e,event):
    expected={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_EVENT_NAME":"pull_request","GITHUB_JOB":"pr382_exact_retention","GITHUB_REPOSITORY":REPO,"GITHUB_REPOSITORY_ID":str(REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":str(OWNER),"GITHUB_HEAD_REF":BRANCH,"GITHUB_BASE_REF":"master","GITHUB_REF":"refs/pull/382/merge","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":REPO+"/"+WORKFLOW+"@refs/pull/382/merge","RUNNER_OS":"Linux","RUNNER_ARCH":"X64"}
    need(all(e.get(k)==v for k,v in expected.items()),"wrong exact hosted #382 identity")
    p=event["pull_request"];r=event["repository"]
    need(event["number"]==p["number"]==PR and r["id"]==REPO_ID and r["full_name"]==REPO and r["owner"]["id"]==OWNER and p["base"]["ref"]=="master" and p["base"]["sha"]==BASE and p["head"]["ref"]==BRANCH,"wrong exact #382 base or branch")
    need(all(x["repo"]["id"]==REPO_ID and x["repo"]["full_name"]==REPO and x["repo"]["owner"]["id"]==OWNER for x in (p["head"],p["base"])),"foreign repo identity")
    need(p["merged"] is False and p["state"]=="open","wrong exact open #382")
    need(not any(e.get(k) for k in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","GLAB_TOKEN","GITLAB_TOKEN","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")),"ambient provider/signing forbidden")
    h=p["head"]["sha"];s=e["GITHUB_SHA"]
    need(OID.fullmatch(h) and OID.fullmatch(s) and e.get("GITHUB_WORKFLOW_SHA")==s and h!=PRIOR_HEAD and re.fullmatch(r"[1-9][0-9]*",e.get("GITHUB_RUN_ID","")) and e["GITHUB_RUN_ID"]!=str(RUN),"wrong successor identity")
    return h,s
def exact_delta(old,new,tested):
    need(new==tested and len(old)==4278 and len(new)==4281,"wrong exact old/new tested roster")
    changed={p for p in old.keys()|new.keys() if old.get(p)!=new.get(p)}
    need(changed==DIRECT and all(new[p][0]=="100644" for p in DIRECT),"wrong exact reviewed ten-path scope")
    need(old[WORKFLOW]==("100644",OLD_WORKFLOW) and not any(p in old for p in (SCRIPT,TEST,PINS)),"wrong exact old control scope")
    for p,(before,after,_,_) in SOURCE_DELTA.items():
        need(old[p]==("100644",before) and new[p]==("100644",after),"wrong exact reviewed source blob: "+p)
    return changed
def linux_test_only(old,new):
    need(old.count(MARK)==new.count(MARK)==1,"wrong sole Rust test module marker")
    a,b=old.split(MARK,1);c,d=new.split(MARK,1)
    need(a==c and len(a)==PREFIX_BYTES and digest(a)==PREFIX_SHA and b.rstrip().endswith(b"}") and d.rstrip().endswith(b"}"),"Rust production prefix drift")
def normalized_workflow(raw,own):
    need(raw.count(own)==1,"wrong single reciprocal workflow script pin")
    return digest(raw.replace(own,b"__PR382_GUARD_SHA__"))
def checked_module(name,path,pin):
    p=ROOT/path
    need(p.resolve(strict=True)==p and digest(p.read_bytes())==pin,"wrong existing exact helper: "+path)
    spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def check_source(e,event):
    h,s=exact_event(e,event)
    try: git("cat-file","-e",PRIOR_SOURCE+"^{commit}")
    except subprocess.CalledProcessError: git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",PRIOR_SOURCE)
    need(commit(PRIOR_HEAD)==(PRIOR_HEAD,PRIOR_TREE,[PRIOR_PARENT]) and commit(PRIOR_SOURCE)==(PRIOR_SOURCE,PRIOR_TREE,[BASE,PRIOR_HEAD]),"wrong exact prior current ancestry")
    hc=commit(h);need(hc[2]==[PRIOR_HEAD] and commit(s)==(s,hc[1],[BASE,h]) and git("rev-parse","HEAD").decode().strip()==s,"wrong exact successor synthetic ancestry")
    old=tree(PRIOR_HEAD);need(old==tree(PRIOR_SOURCE),"prior actual tested tree differs")
    new=tree(h);changed=exact_delta(old,new,tree(s))
    need(not git("status","--porcelain","--untracked-files=all").strip() and not git("status","--porcelain","--ignored","--untracked-files=normal").strip(),"unexpected dirty/ignored scope")
    for p in changed:
        f=ROOT/p;need(f.resolve(strict=True)==f and f.read_bytes()==git("show",h+":"+p),"wrong exact checked-out bytes")
    for p,(_,_,sha,size) in SOURCE_DELTA.items():
        raw=(ROOT/p).read_bytes();need(len(raw)==size and digest(raw)==sha,"wrong exact reviewed source bytes")
    linux_test_only(git("show",PRIOR_HEAD+":"+LINUX),(ROOT/LINUX).read_bytes())
    need(digest((ROOT/TEST).read_bytes())==TEST_SHA and digest((ROOT/PINS).read_bytes())==PINS_SHA,"wrong reviewed test or evidence manifest bytes")
    own=digest((ROOT/SCRIPT).read_bytes()).encode()
    need(normalized_workflow((ROOT/WORKFLOW).read_bytes(),own)==NORMAL_WORKFLOW,"wrong exact reciprocal workflow")
    return {"head":h,"sourceSha":s,"sourceTree":hc[1],"base":BASE,"priorHead":PRIOR_HEAD,"priorSource":PRIOR_SOURCE,"priorTree":PRIOR_TREE,"sourceDelta":sorted(changed),"runtimeInputsUnchanged":True,"rawSourceTreeUnchanged":False,"retainedSlotsFreshBuild":False,"retainedSlotsFreshNativeLaunch":False,"historicalAdmission":False,"productionRelease":False}
def member(z,name,pin):
    need(SHA.fullmatch(pin),"wrong exact member pin")
    raw=z.read(name);need(digest(raw)==pin,"wrong exact raw member: "+name)
    return json.loads(raw)
def file_sha(z,name):
    with z.open(name) as f:return hashlib.file_digest(f,"sha256").hexdigest()
def step(job,name):
    row=[s for s in job["steps"] if s["name"]==name]
    need(len(row)==1 and row[0]["status"]=="completed" and row[0]["conclusion"]=="success","missing exact successful prior step: "+name)
def passed_checks(r,n):
    need(len(r["checks"])==n and all(x["result"]=="passed" for x in r["checks"]),"wrong exact prior check roster")
def source_report(r,platform,layer,tree_required=True):
    need(r["schemaVersion"]==1 and r["platform"]==platform and r["layer"]==layer and r["githubRunId"]==str(RUN) and r["sourceSha"]==PRIOR_SOURCE,"wrong exact prior report scope")
    if tree_required: need(r["sourceTree"]==PRIOR_TREE,"wrong exact prior report tree")
def read_artifact(api,old,ziphelper,get,artifacts,log,pin):
    aid,size,sha,count=pin["zip"]
    expected={"artifactId":aid,"metadataSize":size,"sha256":sha,"name":pin["name"]}
    a=api.exact_one(artifacts,pin["name"],"exact prior artifact");b=json.loads(get(f"actions/artifacts/{aid}"))
    need(api.validate_artifact(a,pin["name"],CONTEXT)==api.validate_artifact(b,pin["name"],CONTEXT)==expected and a["workflow_run"]["head_repository_id"]==b["workflow_run"]["head_repository_id"]==REPO_ID,"wrong exact prior artifact metadata")
    old.upload(log,pin["name"],aid,size,sha)
    return ziphelper.stream_archive(pin["zip"])
def verify_native(z,platform,pin):
    reports=pin["reports"]
    need({n for n in z.namelist() if n.endswith("case-evidence.json")}==set(reports),"wrong exact native report roster")
    total=0
    for n,record in reports.items():
        r=member(z,n,record["sha256"]);source_report(r,platform,"native")
        need(r["outcome"]=="subchecks-passed","wrong prior native outcome");passed_checks(r,record["count"]);need(all(isinstance(x["details"],dict) for x in r["checks"]),"wrong native check details");total+=record["count"]
        i=r["sourceIdentity"]
        need(i["sourceSha"]==PRIOR_SOURCE and i["sourceTree"]==PRIOR_TREE and i["productEquivalent"] is False and i["releaseVerified"] is False,"wrong native current-vs-historical boundary")
        need(platform in ("linux","windows"),"Mac Native must be freshly run, never retained")
    need(total==19,"wrong native roster count")
    return {"checks":19}
def verify_packaged(sealed,consumer,slot,pins):
    name=pins["assetName"]
    need(set(sealed.namelist())=={name,name+".sig","source.json","config.json","pr-candidate-pair.json","candidate.key.pub"},"wrong sealed package roster")
    pair=member(sealed,"pr-candidate-pair.json",pins["pair"]);source=member(sealed,"source.json",pins["source"])
    r=member(consumer,f"packaged-{slot}-evidence.json",pins["report"]);source_report(r,slot,"packaged-pr-candidate",False)
    need((slot=="windows" and r["outcome"]=="subchecks-passed") or (slot!="windows" and "outcome" not in r),"wrong package result schema")
    passed_checks(r,pins["checks"])
    common={"sourceSha":PRIOR_SOURCE,"sourceTree":PRIOR_TREE,"headSha":PRIOR_HEAD,"baseSha":BASE,"prNumber":PR,"runId":str(RUN),"attempt":"1","job":"packaged-"+slot,"platform":slot,"releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
    need(all(pair[k]==source[k]==v for k,v in common.items()) and pair==member(consumer,"pr-candidate-pair.json",pins["pair"])==r["packagePair"]["pair"] and r["packagePair"]["candidate"] is True,"wrong actual package pair/source")
    need(pair["candidateAsset"]=={"name":name,"bytes":sealed.getinfo(name).file_size,"sha256":file_sha(sealed,name),"signatureSha256":file_sha(sealed,name+".sig")},"wrong exact package payload")
    need(pair["signing"]=={"oldStableSignatureVerified":True,"ephemeralCandidateSignatureVerified":True,"candidatePublicKeySha256":file_sha(sealed,"candidate.key.pub"),"candidateConfigSha256":file_sha(sealed,"config.json")} and source["configDigest"]==file_sha(sealed,"config.json"),"wrong exact signature/config receipt")
    identity=member(consumer,"source-identity.json",pins["consumerSource"])
    need(identity["sourceSha"]==PRIOR_SOURCE and identity["sourceTree"]==PRIOR_TREE,"wrong consumer source")
    profiles=[member(consumer,"profile-preservation-"+x+".json",pins["profiles"][x]) for x in ("old","upgrade","rollback")]
    need(all(sum(v is True for v in p.values())==7 for p in profiles) and len({p["sessionSha256"] for p in profiles})==1,"wrong exact prior installed profile preservation")
    return {"checks":pins["checks"],"freshPackageBuild":False,"freshConsumer":False}
def failed_native_boundary(j):
    need((j["id"],j["name"],j["head_sha"],j["started_at"],j["completed_at"],j["runner_name"])==(163220710007,"native-macos",PRIOR_HEAD,"2026-12-30T11:11:17Z","2026-12-30T12:00:19Z","GitHub Actions 1000014578"),"wrong exact old failed Mac Native job identity")
    rows={s["number"]:s for s in j["steps"]}
    need(len(rows)==len(j["steps"]),"duplicate old Mac job step")
    a,b=rows[14],rows[15]
    need((a["name"],a["status"],a["conclusion"],a["started_at"],a["completed_at"])==("Actual WKWebView GUI with isolated fixture and Git index","in_progress",None,"2026-12-30T11:13:18Z",None),"wrong observed old failed Mac GUI boundary")
    need((b["status"],b["conclusion"],b["started_at"],b["completed_at"])==("pending",None,None,None),"old Mac raw upload must not have started")
def verify_prior(pins,api,old,ziphelper,get,logs):
    r=json.loads(get(f"actions/runs/{RUN}"))
    need((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"].split("@")[0],r["status"],r["conclusion"])==(RUN,1,PRIOR_HEAD,BRANCH,"pull_request",WORKFLOW,"completed","failure") and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact prior terminal workflow with sole unadmitted Mac Native failure")
    rows=api.listed(get,f"actions/runs/{RUN}/attempts/1/jobs","jobs")
    expected=pins["jobs"];need({str(x["id"]) for x in rows}==set(expected) and len(rows)==len(expected),"wrong exact prior job roster")
    active={}
    for j in rows:
        p=expected[str(j["id"])];name=p["name"];conclusion=p["conclusion"]
        need((j["name"],j["status"],j["conclusion"],j["run_id"],j["run_attempt"])==(name,"completed",conclusion,RUN,1),"wrong exact prior job status")
        if conclusion=="skipped":
            need(not j["steps"],"unexpected skipped job execution");continue
        if conclusion=="failure":
            need(name=="native-macos","unexpected failed prior slot");failed_native_boundary(j);continue
        need(conclusion=="success","unexpected prior job status")
        api.validate_job(j,name,CONTEXT)
        for n in p["requiredSteps"]:step(j,n)
        if name in ("contract","renderer"):continue  # Fresh reruns on successor, never retained.
        raw=logs(f"actions/jobs/{j['id']}/logs").replace(b"\r\n",b"\n")
        need(len(raw)==p["logBytes"] and digest(raw)==p["logSha256"],"wrong exact canonical prior job log: "+name)
        old.checkout_log(raw,PRIOR_SOURCE)
        active[name]=raw
    need(set(active)==set(SLOTS)|{"proof_scope"} and set(pins["slots"])==set(SLOTS),"wrong exact prior five-slot success roster")
    artifacts=api.listed(get,f"actions/runs/{RUN}/artifacts","artifacts")
    need({x["id"] for x in artifacts}==set(pins["artifactIds"]) and len(artifacts)==10 and not any(x["name"]==f"e2e-native-macos-{RUN}-attempt-1" for x in artifacts),"wrong exact prior artifact roster or unexpected old Mac Native raw")
    result={}
    for name in SLOTS:
        p=pins["slots"][name];log=active[name]
        if name.startswith("packaged-"):
            with read_artifact(api,old,ziphelper,get,artifacts,log,p["sealed"]) as sealed:
                with read_artifact(api,old,ziphelper,get,artifacts,log,p["consumer"]) as consumer:
                    result[name]=verify_packaged(sealed,consumer,name.removeprefix("packaged-"),p)
        else:
            with read_artifact(api,old,ziphelper,get,artifacts,log,p) as z:
                result[name]=verify_native(z,name.removeprefix("native-"),p)
    return result
def main():
    e=os.environ;event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes())
    scope=check_source(e,event)
    # Existing reviewed GET/log/stream ZIP helpers, no mutation, no provider.
    audit=checked_module("pr382_audit",AUDIT,AUDIT_SHA)
    old=checked_module("pr382_old",OLD_HELPER,OLD_HELPER_SHA)
    ziphelper=checked_module("pr382_zip",ZIP_HELPER,ZIP_HELPER_SHA)
    pins=json.loads((ROOT/PINS).read_bytes())
    slots=verify_prior(pins,audit.api,old,ziphelper,audit.api.github_get,audit.github_get)
    receipt={"schemaVersion":1,"freshContractRequired":True,"freshRendererRequired":True,"freshMacNativeRequired":True,"unadmittedPriorMacNative":{"job":163220710007,"outcome":"failure","rawArtifact":False,"cause":"unproven; no actual log or completed GUI evidence"},"scope":scope,"priorRun":RUN,"priorAttempt":1,"slots":slots,"artefactPins":pins["artifactIds"],"historicalAdmission":False,"productionRelease":False,"retainedSlotsFreshBuild":False,"retainedSlotsFreshNativeLaunch":False}
    raw=(json.dumps(receipt,sort_keys=True,separators=(",",":"))+"\n").encode()
    out=pathlib.Path(e["RUNNER_TEMP"])/"pr382-exact-retention.json";need(not out.exists(),"retention receipt already exists")
    with out.open("xb") as f:f.write(raw)
    with pathlib.Path(e["GITHUB_OUTPUT"]).open("a") as f:f.write("retained=true\nreceipt_sha="+digest(raw)+"\n")
    print("Exact prior current-product five Native/package slots authenticated; no fresh build or launch for retained slots. Receipt SHA256 "+digest(raw))
if __name__=="__main__":main()
