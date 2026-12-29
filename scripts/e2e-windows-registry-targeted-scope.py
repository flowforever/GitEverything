"""Exact Windows-only affected registry regression; preserve prior source evidence only."""
import hashlib,importlib.util,io,json,os,pathlib,re,subprocess,sys,tempfile,zipfile,stat
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";REPO_ID=1460836179;BRANCH="test/plugin-integrated-windows-registry-targeted-v4";REF="refs/heads/"+BRANCH
BASE="f7c9e501d2d8cf3caaa3145ad71871f920ef1016";BASE_TREE="4fdf56299d61ac514b4f90454ff5aea75f5a3a73";PRODUCT_TREE="1f2c3742dc082187adfe0cab3370d003fd36bbe0"
PRODUCT={"src-tauri/src/extensions/registry.rs":"017273541b7009acb298b0b1aabf2371311804ea","src-tauri/src/extensions/registry/passive_slots.rs":"b7fef29100361b0d7559f973dcc68276395be53e","src-tauri/src/extensions/registry/windows_commit.rs":"aa7459cf6fa98cd2a9c87e4bfa317184e6769e9c"}
WORKFLOW=".github/workflows/e2e-regression.yml";SELF="scripts/e2e-windows-registry-targeted-scope.py";RUNNER="scripts/e2e-windows-registry-targeted-run.py";TEST="scripts/e2e-windows-registry-targeted.test.py";PRIMITIVE="scripts/e2e-windows-registry-primitive.py"
PINS={RUNNER:"24b25587dfc47f0e99275329c0134c8b987fdd806d1f7c4eeec16e7de6199bdd",TEST:"f89b3ae8355cdd1b0c91254857a1d8564eebea0c0e6165cc1d35defd9baefbc8",PRIMITIVE:"304d25356a00adb2a26ce302f8f3a36027430eb031703a2ab5031f30568cce52",WORKFLOW:"b540f549f6fcb8351e1d9ae9350d455f97bd1d6cae1efe8f59149f164df7caf8"}
MARKER=b"__EXACT_TARGETED_SCOPE_SHA__"
PRIOR={"run":52470057402,"job":162319562030,"source":"dd90060a352c905db9fae5263abf164d6dafc81b","tree":"b1dde90a0d8f9dee4fb1732cb2eacf325ed91365","artifact":18123436306,"size":146278,"sha256":"fbde20b5d28a96e5dc07e6f53018840c0a687c0303e94edfd98ca523f8e77f63","image":"8be3cfad81b4a9e191601a16b7b6ad1f4d4ac3ab973281e0a08ebece5fd1d9df","roster":"44a1eb952623c9e92b5b72b63eb51d409fea47fb1e334ab58ca4aa81171e3a1c"}
EXPECTED_FAILURES={"extensions::registry::passive_slots::tests::"+x for x in ("passive_slot_downgrade_isolated_legacy_unchanged_and_no_persisted_enable","passive_slot_older_writer_duplicate_conflict_visible_and_exact_remove","passive_slot_update_in_namespace_atomic_no_transfer_and_no_inherited_enable")}
def req(v,msg):
    if not v:raise ValueError(msg)
def sha(x):return hashlib.sha256(x).hexdigest()
def git(*args,env=None):return subprocess.check_output(["git","-C",str(ROOT),*args],env=env,timeout=60)
def rev(*args):return git(*args).decode().strip()
def raw_file(path,head):
    p=ROOT/path;st=p.lstat();req(p.resolve()==p and p.is_file() and not p.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1,"aliased exact source file")
    raw=git("show",head+":"+path);actual=p.read_bytes()
    req(actual==raw or os.environ.get("RUNNER_OS")=="Windows" and b"\r" not in raw and actual==raw.replace(b"\n",b"\r\n"),"changed source worktree bytes")
    req(rev("ls-tree",head,"--",path)=="100644 blob "+hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()+"\t"+path,"wrong exact source blob mode")
    return raw
def reconstruct(head):
    with tempfile.TemporaryDirectory(prefix="ge-registry-index-") as td:
        env={**os.environ,"GIT_INDEX_FILE":str(pathlib.Path(td)/"index")};git("read-tree",BASE_TREE,env=env)
        for path,blob in PRODUCT.items():
            req(rev("rev-parse",head+":"+path)==blob,"changed reviewed product blob");git("update-index","--add","--cacheinfo","100644",blob,path,env=env)
        return git("write-tree",env=env).decode().strip()
def verify_event(e,event):
    req(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")==REF and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and e.get("GITHUB_SHA")==e.get("GITHUB_WORKFLOW_SHA"),"wrong isolated hosted event")
    req(event.get("ref") in (REF,BRANCH) and event.get("inputs")=={"profile":"refactor-baseline"} and event.get("repository",{}).get("id")==REPO_ID and event["repository"].get("owner",{}).get("id")==1191872,"wrong exact hosted event body")
def source(e):
    verify_event(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text()));head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    req(head==e["GITHUB_SHA"] and rev("show","-s","--format=%P",head)==BASE and rev("rev-parse",BASE+"^{tree}")==BASE_TREE,"wrong exact integrated product ancestry")
    req(set(rev("diff","--name-only","--no-renames",BASE,head).splitlines())==set(PRODUCT)|set(PINS)|{SELF} and not rev("status","--porcelain","--untracked-files=all"),"wrong exact eight changed paths or dirty source")
    git("diff","--check",BASE,head);req(reconstruct(head)==PRODUCT_TREE,"wrong independently reviewed product tree")
    for p in PRODUCT:raw_file(p,head)
    own=raw_file(SELF,head);digest=sha(own)
    for p,h in PINS.items():
        raw=raw_file(p,head)
        if p==WORKFLOW:
            mark=digest.encode()+b"  "+SELF.encode();req(raw.count(mark)==2,"wrong fixed workflow gate markers");raw=raw.replace(mark,MARKER+b"  "+SELF.encode())
        req(sha(raw)==h,"wrong exact reviewed control bytes")
    req(rev("rev-parse",BASE+":src-tauri/Cargo.lock")==rev("rev-parse",head+":src-tauri/Cargo.lock") and rev("rev-parse",BASE+":src-tauri/Cargo.toml")==rev("rev-parse",head+":src-tauri/Cargo.toml"),"product dependency lock changed")
    return head,tree

def api(path):
    req(re.fullmatch(r"(?:actions/(?:runs/[0-9]+|jobs/[0-9]+|artifacts/[0-9]+(?:/zip)?)|git/commits/[a-f0-9]{40})",path) is not None,"unexpected read-only endpoint")
    env={k:v for k,v in os.environ.items() if k not in ("GH_DEBUG","DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
    result=subprocess.run(["gh","api","--method","GET",f"repos/{REPO}/{path}"],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=90,check=False)
    req(result.returncode==0 and len(result.stdout)<=2*1024*1024,"exact prior proof read failed");return result.stdout

def verify_prior_raw(raw):
    p=PRIOR;req(len(raw)==p["size"] and sha(raw)==p["sha256"],"wrong prior actual raw digest")
    pf="plugin-integrated-native-proof/";files=["native-image.json","native-listed.txt","native-listed.stderr","native-result.json","native-roster.json","native-tests-01.log","native-tests-01.stderr","native-tests-02.log","native-tests-02.stderr","native-tests-03.log","native-tests-03.stderr","previous-loader-failure.json","native-toolchain-discovery.json","windows-native-launch.json","reuse-producer.json","windows-native-list-status.json","windows-sxs-context.json"]
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        req(set(z.namelist())=={pf+x for x in files}|{"plugin-integrated-native-scope.json"} and len(z.namelist())==18 and z.testzip() is None and sum(x.file_size for x in z.infolist())<=2*1024*1024,"wrong exact prior artifact roster/CRC")
        scope=json.loads(z.read("plugin-integrated-native-scope.json"));r=json.loads(z.read(pf+"native-roster.json"));result=json.loads(z.read(pf+"native-result.json"));status=json.loads(z.read(pf+"windows-native-list-status.json"));sxs=json.loads(z.read(pf+"windows-sxs-context.json"))
        req(scope["sourceSha"]==p["source"] and scope["sourceTree"]==p["tree"] and scope["integratedParent"]==BASE and scope["integratedParentTree"]==BASE_TREE and scope["cargoCompile"] is False and scope["productionAppBuild"] is False,"wrong previously verified exact source")
        req(status["imageSha256"]==sxs["imageSha256"]==p["image"] and status["exitCode"]==0 and sxs["createActCtx"] is True and sxs["queryActCtx"] is True and sxs["rootManifestExact"] is True,"prior loader recovery was not actual")
        req(r["compiledTotal"]==5079 and len(r["selected"])==len(set(r["selected"]))==579 and sha(("\n".join(sorted(r["selected"]))+"\n").encode())==p["roster"] and result["selectedCount"]==579 and result["passedCount"]==475,"wrong prior raw native roster")
        rows=[]
        for i,(passed,failed) in enumerate(((297,0),(178,0),(101,3)),1):
            log=z.read(pf+f"native-tests-{i:02d}.log").decode();res=re.findall(r"(?m)^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out",log)
            req(len(res)==1 and tuple(map(int,res[0][:4]))==(passed,failed,0,0),"wrong actual prior test group count")
            records=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log);req(len(records)==passed+failed,"wrong prior actual test observations");rows+=records
            if failed:req(log.count('Cannot commit extension registry.')==3,"wrong prior actual failure boundary")
        req(len(rows)==len({n for n,_ in rows})==579 and set(r["selected"])=={n for n,_ in rows} and {n for n,v in rows if v=="FAILED"}==EXPECTED_FAILURES and sum(v=="ok" for _,v in rows)==576,"prior actual native test evidence differs")
        fe=scope["retainedFrontendProof"];lin=scope["retainedNativeLinux"];mac=scope["retainedNativeMac"]
        req(fe["receipt"]["componentPassed"]>=6009 and fe["receipt"]["sdkPassed"]>=102 and all(x==0 for x in fe["receipt"]["actualExits"].values()) and lin["selected"]==626 and mac["passed"]==590,"prior retained non-Windows source evidence differs")
    return {"source":p["source"],"tree":p["tree"],"artifact":p["artifact"],"sha256":p["sha256"],"selected":579,"actualPassed":576,"actualFailed":3,"failureNames":sorted(EXPECTED_FAILURES),"priorProofHistoricalOnly":True,"priorFrontendProof":fe,"priorLinuxProof":lin,"priorMacProof":mac,"prior576Reexecuted":False}
PRIOR_TARGETED={"run":52473108126,"job":162329484465,"source":"f7c221e4e2f4de0316c85700a7358a5b7f4fa1f5","tree":"5138c9e77aa7bdfb43e61570ccc1c19e0e65d58a","product":"8d9b524161423b30ab896853d25dca93714db6d2","artifact":18124059671,"size":128124,"sha256":"5f882c181935b324907523fb554e3332ba56b8ab6412d95d7f9992579f72c9e9","image":"02505f4120246f2116bad38a2bd023bc947c692d96d4d62c3bd44e21946d2e74"}
def targeted_raw(raw):
    p=PRIOR_TARGETED;req(len(raw)==p["size"] and sha(raw)==p["sha256"],"wrong failed targeted artifact identity")
    prefix="registry-targeted-native-proof/"
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        req(len(z.namelist())==14 and len(set(z.namelist()))==14 and z.testzip() is None and sum(x.file_size for x in z.infolist())<2*1024*1024,"wrong failed targeted artifact roster")
        scope=json.loads(z.read("registry-targeted-native-scope.json"));status=json.loads(z.read(prefix+"native-test-status.json"));roster=json.loads(z.read(prefix+"native-roster.json"));listed=json.loads(z.read(prefix+"native-list-status.json"))
        req(scope["sourceSha"]==p["source"] and scope["sourceTree"]==p["tree"] and scope["productTree"]==p["product"] and scope["applicationPackage"] is False,"wrong failed targeted source")
        req(status["imageSha256"]==listed["imageSha256"]==p["image"] and status["exitCode"]==101 and listed["exitCode"]==0 and roster["compiledTotal"]==5083 and len(set(roster["selected"]))==7 and not roster["unrelatedExecuted"],"wrong failed targeted actual list/result")
        log=z.read(prefix+"targeted-native-tests.log").decode();err=z.read(prefix+"targeted-native-tests.stderr").decode()
        names=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. FAILED$",log)
        req(len(names)==len(set(names))==7 and set(names)==set(roster["selected"]) and EXPECTED_FAILURES<=set(names) and "test result: FAILED. 0 passed; 7 failed;" in log and err.count("Cannot commit extension registry (Windows error 87).")==7,"wrong exact native error87 boundary")
    return {"source":p["source"],"tree":p["tree"],"artifact":p["artifact"],"sha256":p["sha256"],"actualFailed":7,"win32Error":87,"classicObservationReached":False,"priorCompileSucceeded":True,"replayed":False}
def live_targeted(get=api):
    p=PRIOR_TARGETED;r=json.loads(get(f"actions/runs/{p['run']}"));j=json.loads(get(f"actions/jobs/{p['job']}"));a=json.loads(get(f"actions/artifacts/{p['artifact']}"));c=json.loads(get("git/commits/"+p["source"]))
    req(r["id"]==p["run"] and r["head_sha"]==p["source"] and r["head_branch"]=="test/plugin-integrated-windows-registry-targeted" and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID and r["event"]=="workflow_dispatch" and r["run_attempt"]==1 and r["status"]=="completed" and r["conclusion"]=="failure","wrong prior targeted workflow")
    req(c["sha"]==p["source"] and c["tree"]["sha"]==p["tree"] and [x["sha"] for x in c["parents"]]==[BASE],"wrong failed targeted ancestry")
    req(j["id"]==p["job"] and j["run_id"]==p["run"] and j["head_sha"]==p["source"] and j["status"]=="completed" and j["conclusion"]=="failure" and len([s for s in j["steps"] if s["name"]=="One changed-source libtest compile and seven exact affected Windows tests only" and s["status"]=="completed" and s["conclusion"]=="failure"])==1,"wrong prior targeted job")
    req(a["id"]==p["artifact"] and a["name"]==f"registry-targeted-native-{p['run']}-attempt-1" and a["size_in_bytes"]==p["size"] and a["digest"]=="sha256:"+p["sha256"] and a["expired"] is False and a["workflow_run"]["id"]==p["run"] and a["workflow_run"]["head_sha"]==p["source"],"wrong failed targeted artifact")
    return targeted_raw(get(f"actions/artifacts/{p['artifact']}/zip"))

def live_prior(get=api):
    p=PRIOR;r=json.loads(get(f"actions/runs/{p['run']}"));j=json.loads(get(f"actions/jobs/{p['job']}"));a=json.loads(get(f"actions/artifacts/{p['artifact']}"));c=json.loads(get("git/commits/"+p["source"]))
    req(r["id"]==p["run"] and r["head_sha"]==p["source"] and r["head_branch"]=="test/plugin-integrated-native-windows-manifest-reuse" and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID and r["event"]=="workflow_dispatch" and r["run_attempt"]==1 and r["status"]=="completed" and r["conclusion"]=="failure","wrong prior exact workflow identity")
    req(c["sha"]==p["source"] and c["tree"]["sha"]==p["tree"] and [x["sha"] for x in c["parents"]]==[BASE],"wrong prior exact product ancestry")
    req(j["id"]==p["job"] and j["run_id"]==p["run"] and j["head_sha"]==p["source"] and j["name"]=="NON-ADMISSION integrated native Rust (windows)" and j["status"]=="completed" and j["conclusion"]=="failure" and len([s for s in j["steps"] if s["name"]=="Execute only authenticated unchanged image with exact v6 sibling manifest" and s["status"]=="completed" and s["conclusion"]=="failure"])==1,"wrong prior exact native failure")
    req(a["id"]==p["artifact"] and a["name"]==f"plugin-integrated-native-windows-{p['run']}-attempt-1" and a["size_in_bytes"]==p["size"] and a["digest"]=="sha256:"+p["sha256"] and a["expired"] is False and a["workflow_run"]["id"]==p["run"] and a["workflow_run"]["head_sha"]==p["source"],"wrong prior actual artifact identity")
    return verify_prior_raw(get(f"actions/artifacts/{p['artifact']}/zip"))
if __name__=="__main__":
    req(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact phase")
    h,t=source(os.environ)
    if sys.argv[1]=="scope":
        req(os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("GH_TOKEN"),"wrong read-only prior proof gate")
        old=live_prior();failed=live_targeted()
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("source_sha="+h+"\nsource_tree="+t+"\n")
        print(json.dumps({"sourceSha":h,"sourceTree":t,"productTree":PRODUCT_TREE,"prior":old,"priorTargetedFailure":failed,"applicationPackage":False,"fullWindowsRegression":False},sort_keys=True))
    else:
        req(os.environ.get("RUNNER_OS")=="Windows" and h==os.environ.get("EXPECTED_SHA") and t==os.environ.get("EXPECTED_TREE") and not os.environ.get("GH_TOKEN"),"wrong exact consumer source")
        print(json.dumps({"sourceSha":h,"sourceTree":t,"productTree":PRODUCT_TREE,"targetedOnly":True,"applicationPackage":False},sort_keys=True))
