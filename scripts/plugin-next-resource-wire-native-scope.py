#!/usr/bin/env python3
"""Exact source-only Linux resource validation and retained historical 115 proof."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/plugin-next-resource-wire-native-plan.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
SELF="scripts/plugin-next-resource-wire-native-scope.py"
RUNNER="scripts/plugin-next-resource-wire-native-run.py"
TEST="scripts/plugin-next-resource-wire-native.test.py"
PINS={'.github/workflows/e2e-regression.yml': '83b302203501f57a889f38132f4f4f4c031ae8c36800162c8e10f7981e429c4c', 'scripts/plugin-next-resource-wire-native-run.py': '62f531993e63390a6e6abba689124362cdd8ac445908fc2a1e5e9355825baaa0', 'scripts/plugin-next-resource-wire-native.test.py': '5b0657aca4de0a56810d5f4cae58663b525ea7ca51f9b0cd1eef54c9e0028f1a', 'test/e2e/native/plugin-next-resource-wire-native-plan.json': '94cff6827de988d022b7e6e05cccbfe78b12c01d337cc3b35702dca81f9f2399'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=60)
def rev(*args):return git(*args).decode().strip()
def raw_file(path,head,mode="100644"):
    p=ROOT/path;st=p.lstat()
    need(p.resolve()==p and p.is_file() and not p.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1,"aliased exact source file")
    raw=git("show",head+":"+path);actual=p.read_bytes();need(actual==raw or os.environ.get("RUNNER_OS")=="Windows" and b"\r" not in raw and actual==raw.replace(b"\n",b"\r\n"),"changed exact source bytes")
    need(rev("ls-tree",head,"--",path)==mode+" blob "+hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()+"\t"+path,"wrong exact source mode")
    return raw
def verify_event(e,data,p):
    branch=p["branch"];ref="refs/heads/"+branch
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS") in ("Linux","Windows","macOS") and e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")==ref and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@"+ref and e.get("GITHUB_SHA")==e.get("GITHUB_WORKFLOW_SHA"),"wrong isolated hosted event")
    need(data.get("ref") in (ref,branch) and data.get("inputs")=={"profile":"refactor-baseline"} and data.get("repository",{}).get("id")==1460836179 and data["repository"].get("owner",{}).get("id")==1191872,"wrong exact hosted event body")
def roster(plan,get,old):
    parent=get("src-tauri/src/extensions/broker/worker_provenance.rs").decode()
    need('#[cfg(all(target_os="linux", any(target_arch="x86_64",target_arch="aarch64")))]\nmod linux_image;' in parent,"Linux-only cfg differs")
    def tests(raw):
        return set(re.findall(r"#\[test\]\s*fn\s+(\w+)\(",raw.decode()))
    c,e=[],[]
    for prefix,path in plan["prefixFiles"].items():
        names=[prefix+n for n in tests(get(path))]
        if prefix==plan["linuxOnlyPrefix"]:c=names
        else:e=names
    added=[plan["parentPrefix"]+n for n in tests(get(plan["parentFile"]))-tests(old(plan["parentFile"]))]
    need(len(c)==7 and len(e)==8 and len(added)==2 and sorted(added)==plan["exactParentTests"],"exact resource/wire source roster differs")
    for platform,count in {"linux":17,"windows":10,"macos-intel":10}.items():
        names=e+added+(c if platform=="linux" else [])
        need(len(names)==len(set(names))==count and sorted(names)==plan["rosters"][platform],"exact source affected roster differs")
    return {"linux":17,"windows":10,"macos-intel":10}
def api(path,limit=4*1024*1024):
    need(re.fullmatch(r"actions/(?:runs/[0-9]+|jobs/[0-9]+|artifacts/[0-9]+(?:/zip)?)|git/commits/[a-f0-9]{40}",path) is not None,"unexpected read-only endpoint")
    env={k:v for k,v in os.environ.items() if k not in ("GH_DEBUG","DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
    r=subprocess.run(["gh","api","--method","GET","repos/flowforever/GitEverything/"+path],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=90,check=False)
    need(r.returncode==0 and len(r.stdout)<=limit,"exact historical proof read failed");return r.stdout
def verify_prior_raw(raw,p,platform,plan):
    need(len(raw)==p["archiveBytes"] and sha(raw)==p["archiveSha256"],"historical raw artifact identity differs")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist()
        need(len(names)==len(set(names))==p["crcMembers"] and all(not n.startswith("/") and ".." not in n.split("/") and chr(92) not in n for n in names) and sum(x.file_size for x in z.infolist())<=150*1024*1024 and z.testzip() is None,"historical raw roster or CRC differs")
        prefix="plugin-sdk-lifecycle-native-proof/"
        def get(n):return json.loads(z.read(prefix+n))
        d,r,ls,ts,img=(get(n) for n in ("native-result.json","native-roster.json","native-list-status.json","native-test-status.json","native-image.json"))
        before=z.read("plugin-sdk-lifecycle-native-scope.json");after=z.read("plugin-sdk-lifecycle-native-scope-after.json")
        need(before==after,"historical scope pre/post differs")
        s=json.loads(before);expected=p["testNames"];count=p["passed"]
        need(d["sourceSha"]==s["sourceSha"]==p["source"] and d["sourceTree"]==s["sourceTree"]==p["tree"] and d["productParent"]==s["productParent"]==plan["priorProduct"] and s["productTree"]==plan["priorTree"],"historical source identity differs")
        need(d["platform"]==r["platform"]==platform and d["selected"]==r["selected"]==expected and len(set(expected))==count and d["passed"]==count and d["failed"]==d["ignored"]==0 and d["compileCount"]==1 and d["fullRegression"] is r["unrelatedExecuted"] is False,"historical affected roster differs")
        need(all(d[k] is False for k in ("applicationPackage","workerLaunch","providerLaunch","productionAuthority")),"historical receipt falsely grants authority")
        need(ls["exitCode"]==ts["exitCode"]==0 and ls["imageSha256"]==ts["imageSha256"]==d["imageSha256"]==p["imageSha256"] and r["compiledTotal"]==p["compiledListingCount"],"historical exit/image differs")
        log=z.read(prefix+"native-tests.log");err=z.read(prefix+"native-tests.stderr")
        need(sha(log)==ts["stdoutSha256"] and sha(err)==ts["stderrSha256"],"historical native raw logs differ")
        rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log.decode())
        need(len(rows)==count and {n for n,_ in rows}==set(expected) and all(v=="ok" for _,v in rows),"historical actual test roster differs")
        listed=re.findall(r"(?m)^([A-Za-z0-9_:]+): test$",z.read(prefix+"native-listed.txt").decode())
        need(len(listed)==len(set(listed))==r["compiledTotal"] and set(expected)<=set(listed) and d["filtered"]+count==len(listed),"historical actual compiled listing differs")
        return {"passed":count,"historicalSource":p["source"],"historicalTree":p["tree"],"artifact":p["artifact"],"reexecuted":False,"newSourceEvidence":False}
def verify_prior(p,platform,plan,read=api):
    def get(path):return json.loads(read(path))
    run=get("actions/runs/"+str(p["run"]));job=get("actions/jobs/"+str(p["job"]));art=get("actions/artifacts/"+str(p["artifact"]));commit=get("git/commits/"+p["source"])
    need(run.get("id")==p["run"] and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("head_sha")==p["source"] and run.get("head_branch")==p["branch"] and run.get("run_attempt")==1 and run.get("event")=="workflow_dispatch" and run.get("path")==WORKFLOW and run.get("status")=="completed","wrong historical run identity")
    need(commit.get("sha")==p["source"] and commit.get("tree",{}).get("sha")==p["tree"],"historical source tree differs")
    need(job.get("id")==p["job"] and job.get("run_id")==p["run"] and job.get("head_sha")==p["source"] and job.get("name")==p["jobName"] and job.get("status")=="completed" and job.get("conclusion")=="success" and job.get("steps") and all(x.get("status")=="completed" for x in job["steps"]),"wrong exact successful historical job")
    need(art.get("id")==p["artifact"] and art.get("name")==p["name"] and art.get("size_in_bytes")==p["archiveBytes"] and art.get("digest")=="sha256:"+p["archiveSha256"] and art.get("expired") is False and art.get("workflow_run",{}).get("id")==p["run"] and art.get("workflow_run",{}).get("head_sha")==p["source"],"historical artifact identity differs")
    return verify_prior_raw(read("actions/artifacts/"+str(p["artifact"])+"/zip"),p,platform,plan)
def source(phase,e):
    p=json.loads((ROOT/PLAN).read_text());verify_event(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text()),p)
    head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    need(head==e["GITHUB_SHA"] and rev("show","-s","--format=%P",head)==p["productParent"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and rev("show","-s","--format=%P",p["productParent"])==p["base"] and rev("rev-parse",p["base"]+"^{tree}")==p["baseTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong exact reviewed source ancestry or dirty checkout")
    need(set(rev("diff","--name-only","--no-renames",p["productParent"],head).splitlines())==set(PINS)|{SELF},"wrong exact control files")
    changed=rev("diff","--name-only","--no-renames",p["base"],p["productParent"]).splitlines()
    need(len(changed)==13 and set(changed)==set(p["productBlobs"]),"wrong exact reviewed product paths")
    for path,blob in p["productBlobs"].items():
        need(rev("rev-parse",head+":"+path)==blob,"reviewed product blob differs")
        raw_file(path,head,p["productModes"][path])
    for path in ("src-tauri/Cargo.toml","src-tauri/Cargo.lock","src-tauri/src/extensions/broker/worker_provenance.rs","plugin-host/src","plugin-host/Cargo.toml","plugin-host/Cargo.lock"):
        need(rev("rev-parse",p["base"]+":"+path)==rev("rev-parse",head+":"+path),"dependency, Worker source or Linux cfg changed")
    need(sha(raw_file("src-tauri/Cargo.lock",head))==p["lockSha256"],"wrong dependency lock")
    own=sha(raw_file(SELF,head));marker=own.encode()+b"  "+SELF.encode()
    for path,digest in PINS.items():
        raw=raw_file(path,head)
        if path==WORKFLOW:
            need(raw.count(marker)==2,"source guard not exactly pinned twice")
            raw=raw.replace(marker,b"__SCOPE_SHA__  "+SELF.encode())
        need(sha(raw)==digest,"wrong reviewed control file: "+path)
    counts=roster(p,lambda path:git("show",head+":"+path),lambda path:git("show",p["base"]+":"+path));git("diff","--check",p["productParent"],head)
    if phase=="scope":
        need(e.get("RUNNER_OS")=="Linux","scope must run on Linux")
        need(set(p["priorProofs"])=={"linux","windows","macos-intel"},"wrong historical proof platform roster")
        prior={platform:verify_prior(row,platform,p) for platform,row in p["priorProofs"].items()}
        need(sum(x["passed"] for x in prior.values())==p["priorPassedHistoricalOnly"]==115,"wrong historical proof count")
        with pathlib.Path(e["GITHUB_OUTPUT"]).open("a",encoding="utf-8") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
    else:
        need(head==e.get("EXPECTED_SHA") and tree==e.get("EXPECTED_TREE") and {"linux":"Linux","windows":"Windows","macos-intel":"macOS"}.get(e.get("PLATFORM"))==e.get("RUNNER_OS"),"consumer source/platform differs from gate");prior=None
    return {"sourceSha":head,"sourceTree":tree,"productParent":p["productParent"],"productTree":p["productTree"],"base":p["base"],"affectedCounts":counts,"prior115HistoricalOnly":prior,"fullSourceGate":False,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"caseAdmission":False,"realCgroupDelegation":False,"realProtectedBackendTransport":False}
if __name__=="__main__":
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact phase");print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
