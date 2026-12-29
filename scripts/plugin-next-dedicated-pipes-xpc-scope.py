#!/usr/bin/env python3
"""Exact source-only typed Host, Windows dedicated pipes and macOS XPC compile-only validation."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/plugin-next-dedicated-pipes-xpc-plan.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
SELF="scripts/plugin-next-dedicated-pipes-xpc-scope.py"
RUNNER="scripts/plugin-next-dedicated-pipes-xpc-run.py"
TEST="scripts/plugin-next-dedicated-pipes-xpc.test.py"
PINS={'scripts/plugin-next-dedicated-pipes-xpc-run.py': '7ad34ed6f29d6cd563019f1c00f073103fe816f29805d403c6118f7003ae0341', 'scripts/plugin-next-dedicated-pipes-xpc.test.py': '708bd197662f15cdfc5e9b9172e0cddd333a7160351324798d0e6c2e27ce11b6', 'test/e2e/native/plugin-next-dedicated-pipes-xpc-plan.json': 'ba1be921c8ea7721faa0e7e51a36976ed34f7bf0ce8fef219953fc609053b3bc', '.github/workflows/e2e-regression.yml': '45267c4ceeb393d0e9b3d9bf47a13f24661cee0db78b41bfe7a9be2b134ff02d'}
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
def roster(p,get,old):
    selected=p["selectedPerPlatform"];need(len(selected)==len(set(selected))==4,"wrong affected dialog roster")
    ep=next(x for x in p["productBlobs"] if x.endswith("/enrollment.rs"));bp=next(x for x in p["productBlobs"] if x.endswith("/native_broker.rs"))
    def names(raw):return set(re.findall(r"(?m)^    #\[test\]\n    fn (\w+)\(",raw.decode()))
    before=names(old(ep));after=names(get(ep));new={x.split("::")[-1] for x in p["newActualNativeRequired"]};shared={x.split("::")[-1] for x in p["oldPromptSlotTestsIntentionalReuse"]}
    need(after-before==new and before<=after and shared<=names(old(bp)) and names(get(bp))==names(old(bp)) and set(selected)==set(p["newActualNativeRequired"])|set(p["oldPromptSlotTestsIntentionalReuse"]),"wrong exact changed source tests")
    for row in p["platforms"].values():need(row["selectedNames"]==selected and row["expectedAfterDialogCount"]==row["expectedAfterPiCount"]+2 and row["actualPiListingPresent"] is True,"wrong exact dialog plan")
    return {"linux":4,"windows":4,"macos-intel":4}
def api(path,limit=4*1024*1024):
    need(re.fullmatch(r"actions/(?:runs/[0-9]+|jobs/[0-9]+|artifacts/[0-9]+(?:/zip)?)|git/commits/[a-f0-9]{40}",path) is not None,"unexpected read-only endpoint")
    env={k:v for k,v in os.environ.items() if k not in ("GH_DEBUG","DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
    r=subprocess.run(["gh","api","--method","GET","repos/flowforever/GitEverything/"+path],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=90,check=False)
    need(r.returncode==0 and len(r.stdout)<=limit,"exact historical CE evidence read failed");return r.stdout
def safe_zip(raw,size,digest,count):
    need(len(raw)==size and sha(raw)==digest,"wrong exact CE raw archive identity")
    z=zipfile.ZipFile(io.BytesIO(raw));names=z.namelist()
    need(len(names)==len(set(names))==count and all(not n.startswith("/") and ".." not in n.split("/") and chr(92) not in n for n in names) and sum(x.file_size for x in z.infolist())<=150*1024*1024 and z.testzip() is None,"wrong CE archive roster/CRC")
    return z
def canonical(obj):return sha(json.dumps(obj,sort_keys=True,separators=(",",":")).encode())
def verify_prior_raw(raw,row,p,platform):
    with safe_zip(raw,row["archiveBytes"],row["archiveSha256"],row["crcMembers"]) as z:
        prefix="plugin-next-dedicated-pipes-xpc-proof/"
        def get(n):return json.loads(z.read(prefix+n))
        d,r,ls,ts,img=(get(n) for n in ("native-result.json","native-roster.json","native-list-status.json","native-test-status.json","native-image.json"))
        before=z.read("plugin-next-dedicated-pipes-xpc-scope.json");after=z.read("plugin-next-dedicated-pipes-xpc-scope-after.json");s=json.loads(before)
        need(before==after and s["sourceSha"]==d["sourceSha"]==row["source"] and s["sourceTree"]==d["sourceTree"]==row["sourceTree"] and s["productParent"]==d["productParent"]==p["base"] and s["productTree"]==p["baseTree"],"prior Pi9 source differs")
        names=row["selected"];entry=p["platforms"][platform]
        need(d["selected"]==r["selected"]==names and d["platform"]==r["platform"]==platform and d["passed"]==len(set(names))==3 and d["failed"]==d["ignored"]==0 and d["compileCount"]==row["compileCount"] and r["unrelatedExecuted"] is False and not set(names)&set(p["selectedPerPlatform"]),"prior Pi9 roster differs")
        need(all(d[k] is False for k in ("applicationPackage","workerLaunch","providerLaunch","productionAuthority","realInactivePlatformIssuer","realWorkerLaunchAuthority","fullRegression")),"prior Pi9 falsely grants authority")
        need(ls["exitCode"]==ts["exitCode"]==0 and ls["imageSha256"]==ts["imageSha256"]==d["imageSha256"]==img["sha256"]==row["imageSha256"],"prior Pi9 image/exit differs")
        log=z.read(prefix+"native-tests.log");err=z.read(prefix+"native-tests.stderr");need(sha(log)==ts["stdoutSha256"]==row["stdoutSha256"] and sha(err)==ts["stderrSha256"]==row["stderrSha256"],"prior Pi9 log differs")
        actual=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log.decode());need(len(actual)==3 and {n for n,_ in actual}==set(names) and all(v=="ok" for _,v in actual),"prior Pi9 results differ")
        listing=z.read(prefix+"native-listed.txt");listed=re.findall(r"(?m)^([A-Za-z0-9_:]+): test$",listing.decode());need(sha(listing)==entry["baseListSha256"] and len(listed)==len(set(listed))==r["compiledTotal"]==row["compiledListingCount"]==entry["expectedAfterPiCount"]==d["filtered"]+3 and canonical(sorted(listed))==entry["expectedAfterPiCanonicalSha256"]==row["compiledRosterCanonicalSha256"],"prior Pi9 exact list differs")
        need(not set(p["newActualNativeRequired"])&set(listed) and set(p["oldPromptSlotTestsIntentionalReuse"])<=set(listed) and canonical(sorted(listed+p["newActualNativeRequired"]))==entry["expectedAfterDialogCanonicalSha256"],"wrong new exact list derivation")
        if platform=="windows":
            need(d["compileCount"]==0 and d["reusedImageOnly"] is True and img["cargoCompile"] is False and get("reuse-producer.json")==row["producer"],"prior Pi Windows retained source differs")
        if platform=="macos-intel":
            need(d["compileCount"]==1 and d["sealedBeforeList"] is True and img["sameHostOriginalExecutablePath"] is True and img["sealedArtifactID"]==d["sealedArtifactID"]==row["sealedImageArtifact"]["artifact"] and img["sealedArtifactDigest"]==d["sealedArtifactDigest"]==row["sealedImageArtifact"]["archiveSha256"],"prior Pi Mac early seal differs")
        return {"platform":platform,"passed":3,"artifact":row["artifact"],"historicalSource":row["source"],"reexecuted":False}
def verify_prior(p,read=api):
    old=p["priorPi9"];need(sha((json.dumps(old,sort_keys=True,indent=2)+"\n").encode())==p["priorPi9Sha256"] and old["product"]==p["base"] and old["productTree"]==p["baseTree"] and old["affectedNativePassed"]==9 and old["integrationReady"] is True,"wrong prior Pi9 exact composite")
    out={}
    for platform,row in old["rows"].items():
        run=json.loads(read("actions/runs/"+str(row["run"])));j=json.loads(read("actions/jobs/"+str(row["job"])));a=json.loads(read("actions/artifacts/"+str(row["artifact"])))
        names={"linux":("test/plugin-pi-resume-fence-native","NON-ADMISSION Pi resume fence native (linux)","plugin-next-dedicated-pipes-xpc-linux-52547594769-attempt-1","failure"),"windows":("test/plugin-pi-resume-fence-windows-retained","NON-ADMISSION Windows retained image tests only (windows)","pi-resume-windows-retained-consumer-raw-52557329822-attempt-1","success"),"macos-intel":("test/plugin-pi-resume-fence-macos-recovery","NON-ADMISSION Pi resume fence Mac recovery (macos-intel)","pi-resume-mac-recovery-raw-52562040621-attempt-1","success")}
        branch,name,artifact,conclusion=names[platform]
        need(run.get("id")==row["run"] and run.get("head_sha")==row["source"] and run.get("head_branch")==branch and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("run_attempt")==1 and run.get("event")=="workflow_dispatch" and run.get("path")==WORKFLOW and run.get("status")=="completed" and run.get("conclusion")==conclusion,"prior Pi9 exact run differs")
        need(j.get("id")==row["job"] and j.get("run_id")==row["run"] and j.get("head_sha")==row["source"] and j.get("name")==name and j.get("status")=="completed" and j.get("conclusion")=="success","prior Pi9 exact job differs")
        need(a.get("id")==row["artifact"] and a.get("name")==artifact and a.get("size_in_bytes")==row["archiveBytes"] and a.get("digest")=="sha256:"+row["archiveSha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==row["run"] and a.get("workflow_run",{}).get("head_sha")==row["source"],"prior Pi9 exact archive metadata differs")
        out[platform]=verify_prior_raw(read("actions/artifacts/"+str(row["artifact"])+"/zip"),row,p,platform)
    need(sum(x["passed"] for x in out.values())==9,"prior Pi9 aggregate differs")
    return out
def source(phase,e):
    p=json.loads((ROOT/PLAN).read_text());verify_event(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text()),p)
    head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    need(head==e["GITHUB_SHA"] and rev("show","-s","--format=%P",head)==p["productParent"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and rev("show","-s","--format=%P",p["productParent"])==p["base"] and rev("rev-parse",p["base"]+"^{tree}")==p["baseTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong exact reviewed source ancestry or dirty checkout")
    need(set(rev("diff","--name-only","--no-renames",p["productParent"],head).splitlines())==set(PINS)|{SELF},"wrong exact control files")
    changed=rev("diff","--name-only","--no-renames",p["base"],p["productParent"]).splitlines()
    need(len(changed)==3 and set(changed)==set(p["productBlobs"]),"wrong exact reviewed product paths")
    for path,blob in p["productBlobs"].items():
        need(rev("rev-parse",head+":"+path)==blob and rev("rev-parse",p["base"]+":"+path)==p["previousBlobs"][path],"wrong reviewed changed source blob");raw_file(path,head)
    for path in ("src-tauri/Cargo.toml","src-tauri/Cargo.lock","plugin-host/src","plugin-host/Cargo.toml","plugin-host/Cargo.lock"):
        need(rev("rev-parse",p["base"]+":"+path)==rev("rev-parse",head+":"+path),"dependency or Worker source changed")
    need(sha(raw_file("src-tauri/Cargo.lock",head))==p["lockSha256"],"wrong dependency lock")
    own=sha(raw_file(SELF,head));marker=own.encode()+b"  "+SELF.encode()
    for path,digest in PINS.items():
        raw=raw_file(path,head)
        if path==WORKFLOW:
            need(raw.count(marker)==2,"source guard not exactly pinned twice");raw=raw.replace(marker,b"__SCOPE_SHA__  "+SELF.encode())
        need(sha(raw)==digest,"wrong reviewed control file: "+path)
    counts=roster(p,lambda path:git("show",head+":"+path),lambda path:git("show",p["base"]+":"+path));git("diff","--check",p["productParent"],head)
    if phase=="scope":
        need(e.get("RUNNER_OS")=="Linux","scope must run on Linux")
        historical=verify_prior(p)
        with pathlib.Path(e["GITHUB_OUTPUT"]).open("a",encoding="utf-8") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
    else:
        need(head==e.get("EXPECTED_SHA") and tree==e.get("EXPECTED_TREE") and {"linux":"Linux","windows":"Windows","macos-intel":"macOS"}.get(e.get("PLATFORM"))==e.get("RUNNER_OS"),"consumer source/platform differs from gate");historical=None
    return {"sourceSha":head,"sourceTree":tree,"productParent":p["productParent"],"productTree":p["productTree"],"base":p["base"],"affectedCounts":counts,"priorPi9Historical":historical,"fullSourceGate":False,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"caseAdmission":False,"realInactivePlatformIssuer":False,"realWorkerLaunchAuthority":False}
if __name__=="__main__":
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact phase");print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
