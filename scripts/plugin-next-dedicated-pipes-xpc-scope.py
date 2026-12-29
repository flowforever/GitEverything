#!/usr/bin/env python3
"""Exact source-only typed Host, Windows dedicated pipes and macOS XPC compile-only validation."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/plugin-next-dedicated-pipes-xpc-plan.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
SELF="scripts/plugin-next-dedicated-pipes-xpc-scope.py"
RUNNER="scripts/plugin-next-dedicated-pipes-xpc-run.py"
TEST="scripts/plugin-next-dedicated-pipes-xpc.test.py"
PINS={'scripts/plugin-next-dedicated-pipes-xpc-run.py': 'b726451700d962453b669ad0c4519c247cacd532bb4d7d2e9fbf218ada4ccf14', 'scripts/plugin-next-dedicated-pipes-xpc.test.py': '11d96f5f3fa7341ea964c80c33de0e9347a0d2647f97b671f4124075462182b3', 'test/e2e/native/plugin-next-dedicated-pipes-xpc-plan.json': '9e17182e0fb37650f985c4b816bb3dfdbffa248813ec1679bf43ac1cab5b27ec', '.github/workflows/e2e-regression.yml': '113f0c4661764a9febdd58e768f52f56ebdbfacacc58e2c5b615568767aa8ce2'}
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
    need('#[cfg(windows)]\nmod windows_containment;' in parent,"Windows-only cfg differs")
    def tests(raw):
        return set(re.findall(r"#\[test\]\s*fn\s+(\w+)\(",raw.decode()))
    child=[prefix+n for prefix,path in plan["prefixFiles"].items() if prefix not in (plan["hostPrefix"],plan["peerPrefix"],plan["notificationPrefix"],plan["profilePrefix"]) for n in tests(get(path))]
    host=[plan["hostPrefix"]+n for n in tests(get(plan["prefixFiles"][plan["hostPrefix"]]))]
    parent=[plan["parentPrefix"]+n for n in tests(get(plan["parentFile"]))]
    original=[plan["parentPrefix"]+n for n in tests(old(plan["parentFile"]))]
    need(len(child)==7 and len(parent)==4 and sorted(parent)==sorted(original)==plan["exactParentTests"],"exact dedicated pipe source roster differs")
    peer=[plan["peerPrefix"]+n for n in tests(get(plan["prefixFiles"][plan["peerPrefix"]]))]
    need('#[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))] mod linux_peer;' in get(plan["peerParent"]).decode(),"Linux-only peer cfg differs")
    notification=[plan["notificationPrefix"]+n for n in tests(get(plan["prefixFiles"][plan["notificationPrefix"]]))]
    profileRaw=get(plan["prefixFiles"][plan["profilePrefix"]]);profile=[plan["profilePrefix"]+n for n in tests(profileRaw)]
    unix=[plan["profilePrefix"]+n for n in re.findall(r"#\[cfg\(unix\)\]\s*#\[test\]\s*fn\s+(\w+)\(",profileRaw.decode())]
    need(len(profile)==5 and len(unix)==1 and sorted(unix)==plan["profileUnixOnly"],"wrong exact passive profile cfg roster")
    need(len(host)==9 and len(peer)==7 and len(notification)==6 and sorted(host+notification+profile)==plan["rosters"]["macos-intel"] and sorted(host+peer+notification+profile)==plan["rosters"]["linux"] and sorted(child+parent+host+notification+[n for n in profile if n not in unix])==plan["rosters"]["windows"],"wrong exact platform source roster")
    return {"windows":30,"linux":27,"macos-intel":20,"macosXpc":"portable C and native compile-only"}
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
def source_receipt(s,p):
    need(s["sourceSha"]==p["source"] and s["sourceTree"]==p["sourceTree"] and s["productParent"]==p["product"] and s["productTree"]==p["productTree"],"CE source receipt differs")
    need(all(s[k] is False for k in ("applicationPackage","productionAuthority","providerLaunch","workerLaunch","realCgroupDelegation","realProtectedBackendTransport","caseAdmission","fullSourceGate")),"CE source receipt falsely grants authority")
def verify_ce_raw(raw,row,p,platform):
    with safe_zip(raw,row["archiveBytes"],row["archiveSha256"],row["crcMembers"]) as z:
        prefix="plugin-next-resource-wire-native-proof/"
        def get(n):return json.loads(z.read(prefix+n))
        d,r,ls,ts,img=(get(n) for n in ("native-result.json","native-roster.json","native-list-status.json","native-test-status.json","native-image.json"))
        before=z.read("plugin-next-resource-wire-native-scope.json");after=z.read("plugin-next-resource-wire-native-scope-after.json")
        need(before==after,"CE scope before/after differs");source_receipt(json.loads(before),p)
        names=row["selected"];count=row["passed"]
        need(d["sourceSha"]==p["source"] and d["sourceTree"]==p["sourceTree"] and d["productParent"]==p["product"],"CE result source differs")
        need(d["platform"]==r["platform"]==platform and d["selected"]==r["selected"]==names and len(set(names))==count and d["passed"]==count and d["failed"]==d["ignored"]==0 and d["compileCount"]==1 and r["unrelatedExecuted"] is False,"CE exact native roster differs")
        need(all(d[k] is False for k in ("applicationPackage","workerLaunch","providerLaunch","productionAuthority","realCgroupDelegation","realProtectedBackendTransport","fullRegression")),"CE result falsely grants authority")
        need(ls["exitCode"]==ts["exitCode"]==0 and ls["imageSha256"]==ts["imageSha256"]==d["imageSha256"]==img["sha256"]==row["imageSha256"],"CE image or exit differs")
        log=z.read(prefix+"native-tests.log");err=z.read(prefix+"native-tests.stderr")
        need(sha(log)==ts["stdoutSha256"] and sha(err)==ts["stderrSha256"],"CE exact native log differs")
        rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log.decode())
        need(len(rows)==count and {n for n,_ in rows}==set(names) and all(v=="ok" for _,v in rows),"CE actual result rows differ")
        listed=re.findall(r"(?m)^([A-Za-z0-9_:]+): test$",z.read(prefix+"native-listed.txt").decode())
        need(len(listed)==len(set(listed))==r["compiledTotal"]==row["compiledListingCount"]==d["filtered"]+count and set(names)<=set(listed),"CE exact compiled listing differs")
        cargo=[json.loads(l) for l in z.read(prefix+"cargo-build.jsonl").decode().splitlines() if l.strip()]
        arts=[x for x in cargo if x.get("reason")=="compiler-artifact" and x.get("target",{}).get("name")=="gitdesktop_lib" and x.get("profile",{}).get("test") is True and x.get("executable")]
        need([x["success"] for x in cargo if x.get("reason")=="build-finished"]==[True] and len(arts)==1 and arts[0]["fresh"] is False,"CE fresh compile differs")
        return {"passed":count,"artifact":row["artifact"],"historicalSource":p["source"],"historicalTree":p["sourceTree"],"reexecuted":False}
def verify_scope_raw(raw,p):
    with safe_zip(raw,p["scopeArchiveBytes"],p["scopeArchiveSha256"],1) as z:
        need(z.namelist()==["plugin-next-resource-wire-scope.json"],"CE scope artifact path differs")
        s=json.loads(z.read(z.namelist()[0]));source_receipt(s,p)
        need(s["affectedCounts"]=={"linux":17,"windows":10,"macos-intel":10},"CE scope counts differ")
        old=s["prior115HistoricalOnly"]
        need(set(old)=={"linux","windows","macos-intel"} and [old[k]["passed"] for k in ("linux","windows","macos-intel")]==[41,36,38] and all(x["reexecuted"] is False and x["newSourceEvidence"] is False for x in old.values()),"prior 115 scope differs")
        return old
def verify_ce(p,read=api):
    def get(path):return json.loads(read(path))
    run=get("actions/runs/"+str(p["run"]));commit=get("git/commits/"+p["source"])
    need(run.get("id")==p["run"] and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("head_sha")==p["source"] and run.get("head_branch")==p["branch"] and run.get("run_attempt")==1 and run.get("event")=="workflow_dispatch" and run.get("path")==WORKFLOW and run.get("status")=="completed" and run.get("conclusion")=="success","CE historical run identity differs")
    need(commit.get("sha")==p["source"] and commit.get("tree",{}).get("sha")==p["sourceTree"] and [x["sha"] for x in commit.get("parents",[])]==[p["product"]],"CE source ancestry differs")
    def job(id,name):
        j=get("actions/jobs/"+str(id))
        need(j.get("id")==id and j.get("run_id")==p["run"] and j.get("head_sha")==p["source"] and j.get("name")==name and j.get("status")=="completed" and j.get("conclusion")=="success" and j.get("steps") and all(x.get("status")=="completed" for x in j["steps"]),"CE exact successful job differs")
    def artifact(id,name,size,digest):
        a=get("actions/artifacts/"+str(id))
        need(a.get("id")==id and a.get("name")==name and a.get("size_in_bytes")==size and a.get("digest")=="sha256:"+digest and a.get("expired") is False and a.get("workflow_run",{}).get("id")==p["run"] and a.get("workflow_run",{}).get("head_sha")==p["source"],"CE exact artifact identity differs")
        return read("actions/artifacts/"+str(id)+"/zip")
    job(p["scopeJob"],"scope");job(p["aggregateJob"],"aggregate")
    old=verify_scope_raw(artifact(p["scopeArtifact"],"plugin-next-resource-wire-scope-52507425763-attempt-1",p["scopeArchiveBytes"],p["scopeArchiveSha256"]),p)
    need(set(p["rows"])=={"linux","windows","macos-intel"},"CE proof missing platform")
    out={}
    for platform,row in p["rows"].items():
        job(row["job"],"NON-ADMISSION resource and protected wire native ("+platform+")")
        out[platform]=verify_ce_raw(artifact(row["artifact"],"plugin-next-resource-wire-native-"+platform+"-52507425763-attempt-1",row["archiveBytes"],row["archiveSha256"]),row,p,platform)
    need(sum(x["passed"] for x in out.values())==37,"CE actual scoped aggregate differs")
    return {"prior115HistoricalOnly":old,"ce37HistoricalOnly":out}
def verify_previous_windows(p,read=api):
    def get(path):return json.loads(read(path))
    j=get("actions/jobs/"+str(p["job"]));a=get("actions/artifacts/"+str(p["artifact"]))
    need(j.get("id")==p["job"] and j.get("run_id")==p["run"] and j.get("head_sha")==p["source"] and j.get("conclusion")=="failure" and j.get("status")=="completed" and any(x.get("name")=="One locked libtest and exact affected dedicated pipe, typed Host, Linux peer, notification and profile fixtures" and x.get("conclusion")=="failure" for x in j.get("steps",[])),"wrong prior Windows qualification failure")
    need(a.get("id")==p["artifact"] and a.get("name")=="plugin-next-dedicated-pipes-xpc-windows-52521623952-attempt-1" and a.get("size_in_bytes")==p["size"] and a.get("digest")=="sha256:"+p["sha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==p["run"] and a.get("workflow_run",{}).get("head_sha")==p["source"],"wrong prior Windows artifact")
    return verify_previous_windows_raw(read("actions/artifacts/"+str(p["artifact"])+"/zip"),p)
def verify_previous_windows_raw(raw,p):
    with safe_zip(raw,p["size"],p["sha256"],p["crcMembers"]) as z:
        prefix="plugin-next-dedicated-pipes-xpc-proof/"
        need(set(z.namelist())=={prefix+"cargo-build.jsonl",prefix+"cargo-build.stderr",prefix+"native-toolchain-discovery.json","plugin-next-dedicated-pipes-xpc-rust.txt","plugin-next-dedicated-pipes-xpc-scope.json"},"wrong prior Windows raw roster")
        s=json.loads(z.read("plugin-next-dedicated-pipes-xpc-scope.json"))
        need(s["sourceSha"]==p["source"] and s["sourceTree"]==p["tree"] and s["productParent"]==p["sourceProduct"],"wrong prior Windows raw source")
        cargo=[json.loads(l) for l in z.read(prefix+"cargo-build.jsonl").decode().splitlines() if l.strip()]
        arts=[x for x in cargo if x.get("reason")=="compiler-artifact" and x.get("target",{}).get("name")=="gitdesktop_lib" and x.get("profile",{}).get("test") is True and x.get("executable")]
        need([x["success"] for x in cargo if x.get("reason")=="build-finished"]==[True] and len(arts)==1 and arts[0]["fresh"] is False,"prior Windows actual compile did not succeed")
        return {"actualCompileSucceeded":True,"nativeTestsExecuted":0,"imageRetained":False,"qualificationOnly":True}
def verify_qualification_metadata(plan,read=api):
    p=plan["qualifiedImage"];seal=p["seal"]
    def get(path):return json.loads(read(path))
    run=get("actions/runs/"+str(p["run"]));commit=get("git/commits/"+seal["sourceSha"])
    need(run.get("id")==p["run"] and run.get("head_sha")==seal["sourceSha"] and run.get("head_branch")=="test/plugin-frozen77-windows-image-qualification" and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("run_attempt")==1 and run.get("event")=="workflow_dispatch" and run.get("path")==WORKFLOW and run.get("status")=="completed" and run.get("conclusion")=="success","wrong exact qualification run")
    need(commit.get("sha")==seal["sourceSha"]==plan["qualificationControl"] and commit.get("tree",{}).get("sha")==seal["sourceTree"]==plan["qualificationControlTree"] and [x["sha"] for x in commit.get("parents",[])]==[plan["previousControl"]],"wrong qualification ancestry")
    for id,name in ((p["job"],"NON-ADMISSION Windows image qualification only (windows)"),(p["aggregate"],"aggregate"),(162508890611,"scope")):
        j=get("actions/jobs/"+str(id));need(j.get("id")==id and j.get("run_id")==p["run"] and j.get("head_sha")==seal["sourceSha"] and j.get("name")==name and j.get("status")=="completed" and j.get("conclusion")=="success" and all(x.get("status")=="completed" for x in j.get("steps",[])),"wrong qualification successful job")
        if id==p["job"]:
            needed={"One locked Windows libtest compile, retain image and read-only PE diagnostics","Verify exact bounded seal before image upload"}
            need(needed<={x["name"] for x in j["steps"] if x.get("conclusion")=="success"},"qualification seal steps not successful")
    for id,name,size,digest in ((p["rawArtifact"],"frozen77-windows-qualification-raw-52526515707-attempt-1",p["rawArchiveBytes"],p["rawArchiveSha256"]),(p["imageArtifact"],"frozen77-windows-qualified-image-52526515707-attempt-1",p["imageArchiveBytes"],p["imageArchiveSha256"])):
        a=get("actions/artifacts/"+str(id));need(a.get("id")==id and a.get("name")==name and a.get("size_in_bytes")==size and a.get("digest")=="sha256:"+digest and a.get("expired") is False and a.get("workflow_run",{}).get("id")==p["run"] and a.get("workflow_run",{}).get("head_sha")==seal["sourceSha"],"wrong exact retained producer artifact")
    return {"run":p["run"],"imageArtifact":p["imageArtifact"],"rawArtifact":p["rawArtifact"],"imageSha256":seal["sha256"],"historicalQualificationOnly":True,"nativeTestsExecuted":0}
def verify_frozen47(plan,read=api):
    out={}
    for name,key,count in (("linux","retainedLinux27",27),("macos-intel","retainedMac20",20)):
        row=plan[key];src=plan["previousControl"]
        def get(path):return json.loads(read(path))
        j=get("actions/jobs/"+str(row["job"]));a=get("actions/artifacts/"+str(row["artifact"]))
        need(j.get("id")==row["job"] and j.get("run_id")==52521623952 and j.get("head_sha")==src and j.get("status")=="completed" and j.get("conclusion")=="success" and j.get("name")=="NON-ADMISSION dedicated pipes, XPC, typed Host, Linux peer, notification and profile native ("+name+")","wrong retained frozen47 job")
        need(a.get("id")==row["artifact"] and a.get("name")=="plugin-next-dedicated-pipes-xpc-"+name+"-52521623952-attempt-1" and a.get("size_in_bytes")==row["archiveBytes"] and a.get("digest")=="sha256:"+row["archiveSha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==52521623952 and a.get("workflow_run",{}).get("head_sha")==src,"wrong retained frozen47 archive metadata")
        out[name]=verify_frozen_raw(read("actions/artifacts/"+str(row["artifact"])+"/zip"),row,plan,name,count)
    need(sum(x["passed"] for x in out.values())==47,"wrong retained frozen47 count")
    return out
def verify_frozen_raw(raw,row,plan,name,count):
    with safe_zip(raw,row["archiveBytes"],row["archiveSha256"],row["crcMembers"]) as z:
        prefix="plugin-next-dedicated-pipes-xpc-proof/"
        def get(n):return json.loads(z.read(prefix+n))
        d,r,ls,ts,img=(get(n) for n in ("native-result.json","native-roster.json","native-list-status.json","native-test-status.json","native-image.json"))
        before=z.read("plugin-next-dedicated-pipes-xpc-scope.json");after=z.read("plugin-next-dedicated-pipes-xpc-scope-after.json");scope=json.loads(before)
        need(before==after and scope["sourceSha"]==d["sourceSha"]==plan["previousControl"] and scope["sourceTree"]==d["sourceTree"]==plan["previousControlTree"] and scope["productParent"]==d["productParent"]==plan["productParent"],"retained frozen47 exact source mismatch")
        names=row["selected"];need(d["platform"]==r["platform"]==name and d["selected"]==r["selected"]==names==plan["rosters"][name] and len(set(names))==count and d["passed"]==count and d["failed"]==d["ignored"]==0 and d["compileCount"]==1 and r["unrelatedExecuted"] is False,"retained frozen47 exact selected roster mismatch")
        need(all(d[k] is False for k in ("applicationPackage","workerLaunch","providerLaunch","productionAuthority","realWorkerPipeTransport","realHostOperationAuthority","fullRegression")),"retained frozen47 falsely grants authority")
        need(ls["exitCode"]==ts["exitCode"]==0 and ls["imageSha256"]==ts["imageSha256"]==d["imageSha256"]==img["sha256"]==row["imageSha256"],"retained frozen47 image/exit mismatch")
        log=z.read(prefix+"native-tests.log");err=z.read(prefix+"native-tests.stderr");need(sha(log)==ts["stdoutSha256"] and sha(err)==ts["stderrSha256"],"retained frozen47 log mismatch")
        rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log.decode());need(len(rows)==count and {n for n,_ in rows}==set(names) and all(v=="ok" for _,v in rows),"retained frozen47 result mismatch")
        listed=re.findall(r"(?m)^([A-Za-z0-9_:]+): test$",z.read(prefix+"native-listed.txt").decode());need(len(listed)==len(set(listed))==r["compiledTotal"]==row["compiledListingCount"]==d["filtered"]+count and set(names)<=set(listed),"retained frozen47 listing mismatch")
        if name=="macos-intel":
            xp="plugin-next-dedicated-pipes-xpc-xpc-proof/"
            need(z.read("plugin-next-dedicated-pipes-xpc-xpc-scope.json")==z.read("plugin-next-dedicated-pipes-xpc-xpc-scope-after.json")==before,"retained XPC scope differs")
            x=json.loads(z.read(xp+"xpc-compile-result.json"));need(x==row["xpcCompilerObjectOnly"] and x["portableTestPassed"] is x["compilerObjectOnly"] is True and x["nativeLink"] is x["serviceLaunch"] is x["authority"] is False and b"Mach-O 64-bit object x86_64" in z.read(xp+"xpc-object.txt") and z.read(xp+"portable-test.log")==b"worker XPC transport session gate: exact one-shot and denial checks passed (no authority)\n","retained XPC actual portable/object proof differs")
        return {"passed":count,"artifact":row["artifact"],"historicalSource":plan["previousControl"],"reexecuted":False}
def source(phase,e):
    p=json.loads((ROOT/PLAN).read_text());verify_event(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text()),p)
    head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    qualification=p["qualificationControl"];prior=p["previousControl"]
    need(head==e.get("GITHUB_SHA") and rev("show","-s","--format=%P",head)==qualification and rev("rev-parse",qualification+"^{tree}")==p["qualificationControlTree"] and rev("show","-s","--format=%P",qualification)==prior and rev("rev-parse",prior+"^{tree}")==p["previousControlTree"] and rev("show","-s","--format=%P",prior)==p["productParent"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and rev("show","-s","--format=%P",p["productParent"])==p["base"] and rev("rev-parse",p["base"]+"^{tree}")==p["baseTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong qualification ancestry or dirty checkout")
    need(set(rev("diff","--name-only","--no-renames",qualification,head).splitlines())==set(PINS)|{SELF},"wrong exact qualification controls")
    changed=rev("diff","--name-only","--no-renames",p["base"],p["productParent"]).splitlines()
    need(len(changed)==15 and set(changed)==set(p["productBlobs"]),"wrong exact reviewed product paths")
    for path,blob in p["productBlobs"].items():
        need(rev("rev-parse",head+":"+path)==blob,"reviewed product blob differs")
        raw_file(path,head,p["productModes"][path])
    for path in ("src-tauri/Cargo.toml","src-tauri/Cargo.lock","src-tauri/src/extensions/broker/worker_provenance.rs","plugin-host/src","plugin-host/Cargo.toml","plugin-host/Cargo.lock"):
        need(rev("rev-parse",p["base"]+":"+path)==rev("rev-parse",head+":"+path),"dependency, Worker Rust source or OS cfg changed")
    need(sha(raw_file("src-tauri/Cargo.lock",head))==p["lockSha256"],"wrong dependency lock")
    mod=git("show",head+":src-tauri/src/extensions/broker/mod.rs").decode()
    need(mod.count("mod notification_inbox;")==1 and mod.count("mod notification_profile;")==1,"wrong merged private notification modules")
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
        historical=verify_ce(p["ceHistorical"]);historical["failedWindowsQualificationContext"]=verify_previous_windows(p["previousWindowsFailure"]);historical["qualifiedRetainedImage"]=verify_qualification_metadata(p);historical["frozen47Retained"]=verify_frozen47(p)
        with pathlib.Path(e["GITHUB_OUTPUT"]).open("a",encoding="utf-8") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
    else:
        historical=None
        need(head==e.get("EXPECTED_SHA") and tree==e.get("EXPECTED_TREE") and {"linux":"Linux","windows":"Windows","macos-intel":"macOS"}.get(e.get("PLATFORM"))==e.get("RUNNER_OS"),"consumer source/platform differs from gate")
    return {"sourceSha":head,"sourceTree":tree,"productParent":p["productParent"],"productTree":p["productTree"],"base":p["base"],"affectedCounts":counts,"effectiveLane":"windows-retained-image-consumer-only","compileCount":0,"historicalEvidence":historical,"fullSourceGate":False,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"caseAdmission":False,"realWorkerPipeTransport":False,"realHostOperationAuthority":False}
if __name__=="__main__":
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact phase");print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
