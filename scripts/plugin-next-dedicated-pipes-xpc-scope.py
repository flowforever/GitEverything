#!/usr/bin/env python3
"""Exact source-only typed Host, Windows dedicated pipes and macOS XPC compile-only validation."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/plugin-next-dedicated-pipes-xpc-plan.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
SELF="scripts/plugin-next-dedicated-pipes-xpc-scope.py"
RUNNER="scripts/plugin-next-dedicated-pipes-xpc-run.py"
TEST="scripts/plugin-next-dedicated-pipes-xpc.test.py"
PINS={'scripts/plugin-next-dedicated-pipes-xpc-run.py': '8f6bc29ccaf5f94e00f6e8a57049d1f684719f5a534bb6c5315658b5ab32213e', 'scripts/plugin-next-dedicated-pipes-xpc.test.py': '5645248c22facf666e4799e8502d74ec788eef82c946ec702aee835568da7669', 'test/e2e/native/plugin-next-dedicated-pipes-xpc-plan.json': '3017b8604cec3500fb2e03337dbf614b3f56e83459281e930099235f483eafe3', '.github/workflows/e2e-regression.yml': '584d5dbdf00a7c50b86d6fb082e31425f2d14635b700cd877139f11e3140d474'}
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
def source_roster(raw):
    prefix="extensions::broker::harness_selection::native_approval::external_slot::adapter_transaction::session_manager::tests::"
    return sorted(prefix+n for n in re.findall(r"(?m)^    #\[test\]\n    fn (native_adapter_manager_\w+)\(",raw.decode()))
def roster(p,get,old):
    new=source_roster(get(p["sourcePath"]));previous=source_roster(old(p["sourcePath"]))
    need(new==p["nativeTestsNewOrAffected"] and len(new)==3 and len(previous)==2 and set(previous)<set(new),"wrong exact manager source roster")
    for name,row in p["platforms"].items():
        need(row["exactSelectedNames"]==new and row["nextCompiledListingCount"]==row["priorCompiledListingCount"]+1 and row["old118Reexecuted"] is False and row["compileCountRequired"]==1,"wrong exact manager test scope")
    return {"linux":3,"windows":3,"macos-intel":3}
def api(path,limit=4*1024*1024):
    need(re.fullmatch(r"actions/(?:runs/[0-9]+(?:/artifacts\?per_page=100)?|jobs/[0-9]+|artifacts/[0-9]+(?:/zip)?)|git/commits/[a-f0-9]{40}",path) is not None,"unexpected read-only endpoint")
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
        need(before==after and s["sourceSha"]==d["sourceSha"]==row["source"] and s["sourceTree"]==d["sourceTree"]==row["sourceTree"] and s["productParent"]==d["productParent"]==p["base"] and s["productTree"]==p["baseTree"],"prior118 exact source differs")
        names=row["selected"];count=row["passed"];new=p["platforms"][platform]
        need(r["selected"]==d["selected"]==names and d["platform"]==r["platform"]==platform and d["passed"]==count==len(set(names)) and d["failed"]==d["ignored"]==0 and d["compileCount"]==row["compileCount"] and r["unrelatedExecuted"] is False and not set(names)&set(new["exactSelectedNames"]),"prior118 exact selected roster differs")
        need(all(d[k] is False for k in ("applicationPackage","workerLaunch","providerLaunch","productionAuthority","realInactivePlatformIssuer","realWorkerLaunchAuthority","fullRegression")),"prior118 falsely grants authority")
        need(ls["exitCode"]==ts["exitCode"]==0 and ls["imageSha256"]==ts["imageSha256"]==d["imageSha256"]==img["sha256"]==row["imageSha256"],"prior118 image or exit differs")
        log=z.read(prefix+"native-tests.log");err=z.read(prefix+"native-tests.stderr");need(sha(log)==ts["stdoutSha256"]==row["stdoutSha256"] and sha(err)==ts["stderrSha256"]==row["stderrSha256"],"prior118 exact log differs")
        rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log.decode());need(len(rows)==count and {n for n,_ in rows}==set(names) and all(v=="ok" for _,v in rows),"prior118 actual tests differ")
        listing=z.read(new["priorListingMember"]);listed=re.findall(r"(?m)^([A-Za-z0-9_:]+): test$",listing.decode())
        need(sha(listing)==new["priorListingSha256"] and len(listed)==len(set(listed))==r["compiledTotal"]==row["compiledListingCount"]==new["priorCompiledListingCount"]==d["filtered"]+count and set(names)<=set(listed) and canonical(sorted(listed))==new["priorCompiledRosterCanonicalSha256"],"prior118 compiled listing mismatch")
        inserted=set(new["exactSelectedNames"])-set(listed)
        need(len(inserted)==1 and canonical(sorted(listed+list(inserted)))==new["nextCompiledRosterCanonicalSha256"],"new exact compiled listing derivation differs")
        if platform=="windows":
            producer=get("reuse-producer.json")
            need(d["compileCount"]==0 and d["reusedImageOnly"] is True and img["cargoCompile"] is False and producer==row["producer"] and img["actualPECanonicalSha256"]==p["qualifiedWindowsPE"]["actualPECanonicalSha256"] and img["manifestSha256"]==row["manifestSha256"],"prior Windows retained exact producer differs")
        else:
            cargo=[json.loads(l) for l in z.read(prefix+"cargo-build.jsonl").decode().splitlines() if l.strip()]
            arts=[x for x in cargo if x.get("reason")=="compiler-artifact" and x.get("target",{}).get("name")=="gitdesktop_lib" and x.get("profile",{}).get("test") is True and x.get("executable")]
            need([x["success"] for x in cargo if x.get("reason")=="build-finished"]==[True] and len(arts)==1 and arts[0]["fresh"] is False,"prior native compile differs")
        return {"platform":platform,"passed":count,"artifact":row["artifact"],"historicalSource":row["source"],"reexecuted":False}
def verify_prior(p,read=api):
    old=p["prior118"];need(sha((json.dumps(old,sort_keys=True,indent=2)+"\n").encode())==p["priorCompositeSha256"],"wrong exact historical composite bytes");need(old["product"]==p["base"] and old["productTree"]==p["baseTree"] and old["affectedNativePassed"]==118,"wrong prior118 identity")
    def get(path):return json.loads(read(path))
    for run,branch,source,concl in ((52535670086,"test/plugin-inactive-admission-head-native",old["rows"]["linux"]["source"],"failure"),(52542214629,"test/plugin-inactive-admission-head-windows-retained",old["rows"]["windows"]["source"],"success")):
        r=get("actions/runs/"+str(run));need(r.get("id")==run and r.get("head_sha")==source and r.get("head_branch")==branch and r.get("repository",{}).get("id")==1460836179 and r.get("head_repository",{}).get("id")==1460836179 and r.get("run_attempt")==1 and r.get("event")=="workflow_dispatch" and r.get("path")==WORKFLOW and r.get("status")=="completed" and r.get("conclusion")==concl,"prior exact run differs")
    out={}
    for platform,row in old["rows"].items():
        j=get("actions/jobs/"+str(row["job"]));a=get("actions/artifacts/"+str(row["artifact"]));source=row["source"]
        name="NON-ADMISSION Windows retained image tests only (windows)" if platform=="windows" else "NON-ADMISSION inactive admission and HEAD stage native ("+platform+")"
        artifactName="admission-windows-retained-consumer-raw-52542214629-attempt-1" if platform=="windows" else "plugin-next-dedicated-pipes-xpc-"+platform+"-52535670086-attempt-1"
        need(j.get("id")==row["job"] and j.get("run_id")==row["run"] and j.get("head_sha")==source and j.get("name")==name and j.get("status")=="completed" and j.get("conclusion")=="success","prior exact native job differs")
        need(a.get("id")==row["artifact"] and a.get("name")==artifactName and a.get("size_in_bytes")==row["archiveBytes"] and a.get("digest")=="sha256:"+row["archiveSha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==row["run"] and a.get("workflow_run",{}).get("head_sha")==source,"prior exact archive metadata differs")
        out[platform]=verify_prior_raw(read("actions/artifacts/"+str(row["artifact"])+"/zip"),row,p,platform)
    need(sum(x["passed"] for x in out.values())==118,"prior118 aggregate differs")
    return out
def verify_pi_raw(raw,p):
    row=p["retainedLinux3"]
    with safe_zip(raw,row["archiveBytes"],row["archiveSha256"],row["crcMembers"]) as z:
        prefix="plugin-next-dedicated-pipes-xpc-proof/"
        def get(n):return json.loads(z.read(prefix+n))
        d,r,ls,ts,img=(get(n) for n in ("native-result.json","native-roster.json","native-list-status.json","native-test-status.json","native-image.json"))
        before=z.read("plugin-next-dedicated-pipes-xpc-scope.json");after=z.read("plugin-next-dedicated-pipes-xpc-scope-after.json");s=json.loads(before)
        need(before==after and s["productTree"]==p["productTree"] and all(s[k]==d[k]==p[v] for k,v in (("sourceSha","producerControl"),("sourceTree","producerTree"),("productParent","productParent"))),"retained admission source differs")
        names=p["rosters"]["linux"];need(r["selected"]==names and r["platform"]==d["platform"]=="linux" and d["selected"]==names and d["passed"]==len(set(names))==3 and d["failed"]==d["ignored"]==0 and d["compileCount"]==1 and r["unrelatedExecuted"] is False,"retained Linux3 roster differs")
        need(all(d[k] is False for k in ("applicationPackage","workerLaunch","providerLaunch","productionAuthority","realInactivePlatformIssuer","realWorkerLaunchAuthority","fullRegression")),"retained Linux3 authority differs")
        need(ls["exitCode"]==ts["exitCode"]==0 and ls["imageSha256"]==ts["imageSha256"]==d["imageSha256"]==img["sha256"]==row["imageSha256"],"retained Linux3 image/exit differs")
        log=z.read(prefix+"native-tests.log");err=z.read(prefix+"native-tests.stderr");need(sha(log)==ts["stdoutSha256"] and sha(err)==ts["stderrSha256"],"retained Linux3 log differs")
        rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log.decode());need(len(rows)==3 and {n for n,_ in rows}==set(names) and all(v=="ok" for _,v in rows),"retained Linux3 results differ")
        listed=re.findall(r"(?m)^([A-Za-z0-9_:]+): test$",z.read(prefix+"native-listed.txt").decode());need(len(listed)==len(set(listed))==r["compiledTotal"]==row["compiledListingCount"]==d["filtered"]+3 and set(names)<=set(listed) and canonical(sorted(listed))==p["platforms"]["linux"]["nextCompiledRosterCanonicalSha256"],"retained Linux3 listing differs")
        return {"artifact":row["artifact"],"passed":3,"reexecuted":False,"historicalSource":p["producerControl"]}
def verify_pi_producer(p,read=api):
    q=p["qualifiedImage"];seal=q["seal"];row=p["retainedLinux3"]
    def get(path):return json.loads(read(path))
    run=get("actions/runs/"+str(q["run"]));commit=get("git/commits/"+p["producerControl"])
    need(run.get("id")==q["run"] and run.get("head_sha")==p["producerControl"] and run.get("head_branch")=="test/plugin-pi-resume-fence-native" and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("run_attempt")==1 and run.get("event")=="workflow_dispatch" and run.get("path")==WORKFLOW and run.get("status")=="completed" and run.get("conclusion")=="failure","wrong exact terminal admission producer run")
    need(commit.get("sha")==p["producerControl"]==seal["sourceSha"] and commit.get("tree",{}).get("sha")==p["producerTree"]==seal["sourceTree"] and [x["sha"] for x in commit.get("parents",[])]==[p["productParent"]],"wrong admission producer ancestry")
    for id,name,conclusion in ((q["job"],"NON-ADMISSION Pi resume fence native (windows)","failure"),(q["scopeJob"],"scope","success"),(row["job"],"NON-ADMISSION Pi resume fence native (linux)","success")):
        j=get("actions/jobs/"+str(id));need(j.get("id")==id and j.get("run_id")==q["run"] and j.get("head_sha")==p["producerControl"] and j.get("name")==name and j.get("status")=="completed" and j.get("conclusion")==conclusion and all(x.get("status")=="completed" for x in j.get("steps",[])),"wrong exact admission producer job")
        if id==q["job"]:
            steps={x["name"]:x["conclusion"] for x in j["steps"]}
            need(steps.get("One locked libtest and exact affected Pi manager fixtures")=="failure" and steps.get("Verify exact fresh Windows seal before image upload")=="success" and steps.get("Verify exact candidate source and Rust toolchain")=="success","wrong preexecution failure/seal steps")
    for id,name,size,digest in ((q["rawArtifact"],"plugin-next-dedicated-pipes-xpc-windows-52547594769-attempt-1",q["rawArchiveBytes"],q["rawArchiveSha256"]),(q["imageArtifact"],"pi-resume-windows-sealed-image-52547594769-attempt-1",q["imageArchiveBytes"],q["imageArchiveSha256"]),(row["artifact"],"plugin-next-dedicated-pipes-xpc-linux-52547594769-attempt-1",row["archiveBytes"],row["archiveSha256"])):
        a=get("actions/artifacts/"+str(id));need(a.get("id")==id and a.get("name")==name and a.get("size_in_bytes")==size and a.get("digest")=="sha256:"+digest and a.get("expired") is False and a.get("workflow_run",{}).get("id")==q["run"] and a.get("workflow_run",{}).get("head_sha")==p["producerControl"],"wrong exact admission producer artifact")
    return verify_pi_raw(read("actions/artifacts/"+str(row["artifact"])+"/zip"),p)
def verify_old_mac(p,read=api):
    old=p["oldMacJob"]
    job=json.loads(read("actions/jobs/"+str(old["id"])))
    need(job.get("id")==old["id"] and job.get("run_id")==old["run"] and job.get("head_sha")==p["producerControl"] and job.get("name")=="NON-ADMISSION Pi resume fence native (macos-intel)" and job.get("status")=="completed" and job.get("conclusion")=="failure" and job.get("started_at")==old["started_at"] and job.get("completed_at")==old["completed_at"] and job.get("runner_name")==old["runnerName"],"old Mac failure changed")
    steps={x["name"]:x for x in job["steps"]};locked=steps["One locked libtest and exact affected Pi manager fixtures"]
    need(locked.get("started_at")==old["lockedStepStartedAt"] and locked.get("status")=="in_progress" and locked.get("completed_at") is None and locked.get("conclusion") is None and steps["Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"].get("status")=="pending","old Mac may have reusable image or evidence")
    artifacts=json.loads(read("actions/runs/"+str(old["run"])+"/artifacts?per_page=100"))
    need(artifacts.get("total_count")==4 and sorted(x.get("id") for x in artifacts["artifacts"])==sorted(old["expectedOriginalArtifactIDs"]),"old run artifact roster changed; inspect before new compile")
    return {"job":old["id"],"run":old["run"],"terminalFailure":True,"causeUnknown":True,"oldMacArtifactAbsent":True,"oldMacTestsProven":0}
def verify_pi_windows(p,read=api):
    prior=p["priorPiPartial"];need(sha((json.dumps(prior,sort_keys=True,indent=2)+"\n").encode())==p["priorPiPartialSha256"] and prior["affectedNativePassed"]==6 and prior["required"]==9 and prior["integrationReady"] is False,"wrong prior partial proof")
    row=prior["rows"]["windows"];run=json.loads(read("actions/runs/"+str(row["run"])));j=json.loads(read("actions/jobs/"+str(row["job"])));a=json.loads(read("actions/artifacts/"+str(row["artifact"])))
    need(run.get("id")==row["run"] and run.get("head_sha")==row["source"] and run.get("head_branch")=="test/plugin-pi-resume-fence-windows-retained" and run.get("status")=="completed" and run.get("conclusion")=="success" and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("run_attempt")==1,"wrong retained Pi Windows run")
    need(j.get("id")==row["job"] and j.get("run_id")==row["run"] and j.get("head_sha")==row["source"] and j.get("name")=="NON-ADMISSION Windows retained image tests only (windows)" and j.get("status")=="completed" and j.get("conclusion")=="success","wrong retained Pi Windows job")
    need(a.get("id")==row["artifact"] and a.get("name")=="pi-resume-windows-retained-consumer-raw-52557329822-attempt-1" and a.get("size_in_bytes")==row["archiveBytes"] and a.get("digest")=="sha256:"+row["archiveSha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==row["run"] and a.get("workflow_run",{}).get("head_sha")==row["source"],"wrong retained Pi Windows artifact")
    return verify_pi_windows_raw(read("actions/artifacts/"+str(row["artifact"])+"/zip"),p)
def verify_pi_windows_raw(raw,p):
    row=p["priorPiPartial"]["rows"]["windows"]
    with safe_zip(raw,row["archiveBytes"],row["archiveSha256"],row["crcMembers"]) as z:
        prefix="plugin-next-dedicated-pipes-xpc-proof/"
        def get(n):return json.loads(z.read(prefix+n))
        d,r,ls,ts,img,producer=(get(n) for n in ("native-result.json","native-roster.json","native-list-status.json","native-test-status.json","native-image.json","reuse-producer.json"))
        before=z.read("plugin-next-dedicated-pipes-xpc-scope.json");after=z.read("plugin-next-dedicated-pipes-xpc-scope-after.json");s=json.loads(before)
        need(before==after and s["sourceSha"]==d["sourceSha"]==row["source"] and s["sourceTree"]==d["sourceTree"]==row["sourceTree"] and s["productParent"]==d["productParent"]==p["productParent"] and s["productTree"]==d["productTree"]==p["productTree"],"retained Pi Windows source differs")
        names=p["rosters"]["windows"];need(d["selected"]==r["selected"]==names==row["selected"] and len(set(names))==d["passed"]==3 and d["failed"]==d["ignored"]==0 and d["compileCount"]==0 and d["reusedImageOnly"] is True and r["unrelatedExecuted"] is False and img["cargoCompile"] is False,"retained Pi Windows roster differs")
        need(ls["exitCode"]==ts["exitCode"]==0 and ls["imageSha256"]==ts["imageSha256"]==img["sha256"]==d["imageSha256"]==row["imageSha256"] and producer==row["producer"] and img["manifestSha256"]==row["manifestSha256"],"retained Pi Windows exact image differs")
        log=z.read(prefix+"native-tests.log");err=z.read(prefix+"native-tests.stderr");need(sha(log)==ts["stdoutSha256"]==row["stdoutSha256"] and sha(err)==ts["stderrSha256"]==row["stderrSha256"],"retained Pi Windows exact logs differ")
        tests=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log.decode());need(len(tests)==3 and {n for n,_ in tests}==set(names) and all(v=="ok" for _,v in tests),"retained Pi Windows actual logs differ")
        listed=re.findall(r"(?m)^([A-Za-z0-9_:]+): test$",z.read(prefix+"native-listed.txt").decode());need(len(listed)==len(set(listed))==r["compiledTotal"]==d["filtered"]+3==5138 and canonical(sorted(listed))==p["platforms"]["windows"]["nextCompiledRosterCanonicalSha256"],"retained Pi Windows compiled listing differs")
        need(all(d[k] is False for k in ("applicationPackage","workerLaunch","providerLaunch","productionAuthority","fullRegression","realInactivePlatformIssuer","realWorkerLaunchAuthority")),"retained Pi Windows falsely grants authority")
        return {"artifact":row["artifact"],"passed":3,"reexecuted":False,"compileCount":0}
def source(phase,e):
    p=json.loads((ROOT/PLAN).read_text());verify_event(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text()),p)
    head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    need(head==e["GITHUB_SHA"] and rev("show","-s","--format=%P",head)==p["producerControl"] and rev("rev-parse",p["producerControl"]+"^{tree}")==p["producerTree"] and rev("show","-s","--format=%P",p["producerControl"])==p["productParent"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and rev("show","-s","--format=%P",p["productParent"])==p["base"] and rev("rev-parse",p["base"]+"^{tree}")==p["baseTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong exact reviewed source ancestry or dirty checkout")
    need(set(rev("diff","--name-only","--no-renames",p["producerControl"],head).splitlines())==set(PINS)|{SELF},"wrong exact control files")
    changed=rev("diff","--name-only","--no-renames",p["base"],p["productParent"]).splitlines()
    need(len(changed)==1 and changed==[p["sourcePath"]],"wrong exact reviewed product paths")
    path=p["sourcePath"]
    need(rev("rev-parse",head+":"+path)==p["newBlob"] and rev("rev-parse",p["base"]+":"+path)==p["oldBlob"],"reviewed product blob differs");raw_file(path,head)
    for path in ("src-tauri/Cargo.toml","src-tauri/Cargo.lock","plugin-host/src","plugin-host/Cargo.toml","plugin-host/Cargo.lock"):
        need(rev("rev-parse",p["base"]+":"+path)==rev("rev-parse",head+":"+path),"dependency or Worker source changed")
    need(sha(raw_file("src-tauri/Cargo.lock",head))==p["lockSha256"],"wrong dependency lock")
    own=sha(raw_file(SELF,head));marker=own.encode()+b"  "+SELF.encode()
    for path,digest in PINS.items():
        raw=raw_file(path,head)
        if path==WORKFLOW:
            need(raw.count(marker)==2,"source guard not exactly pinned twice");raw=raw.replace(marker,b"__SCOPE_SHA__  "+SELF.encode())
        need(sha(raw)==digest,"wrong reviewed control file: "+path)
    counts=roster(p,lambda path:git("show",head+":"+path),lambda path:git("show",p["base"]+":"+path));git("diff","--check",p["producerControl"],head)
    if phase=="scope":
        need(e.get("RUNNER_OS")=="Linux","scope must run on Linux")
        historical=verify_prior(p);retained=verify_pi_producer(p);retainedWin=verify_pi_windows(p);oldMac=verify_old_mac(p)
        with pathlib.Path(e["GITHUB_OUTPUT"]).open("a",encoding="utf-8") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
    else:
        need(head==e.get("EXPECTED_SHA") and tree==e.get("EXPECTED_TREE") and {"linux":"Linux","windows":"Windows","macos-intel":"macOS"}.get(e.get("PLATFORM"))==e.get("RUNNER_OS"),"consumer source/platform differs from gate");historical=None;retained=None;retainedWin=None;oldMac=None
    return {"sourceSha":head,"sourceTree":tree,"productParent":p["productParent"],"productTree":p["productTree"],"base":p["base"],"affectedCounts":counts,"prior118Historical":historical,"retainedPiLinux3":retained,"retainedPiWindows3":retainedWin,"oldMacFailure":oldMac,"fullSourceGate":False,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"caseAdmission":False,"realInactivePlatformIssuer":False,"realWorkerLaunchAuthority":False}
if __name__=="__main__":
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact phase");print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
