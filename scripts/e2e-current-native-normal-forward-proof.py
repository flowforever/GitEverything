"""Exact read-only GitHub producer and failed-only row authentication; no launch/build."""
import hashlib,importlib.util,io,json,os,stat,subprocess,sys,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";RID=1460836179
RUN=52630338797;JOB=162867143116;PRIOR=52563030158
HEAD="e532c429af8a1e6adc6c31216496d31a6fec4046";OLD="4aa3e299fc66c97345996c164e3da76a0cc40117"
BRANCH="fix/mr-close-reopen-selection-retention";OLD_BRANCH="test/e2e-current-app006-app008-retained-failed-only"
ARTS=json.loads(r'''{"18192810062":{"id":18192810062,"name":"e2e-current-linux-native-mr-close-52630338797-attempt-1","size":886,"sha256":"abb0eed1e55aabe022e8e8ceccca448c40afeff8fec7fadb7ed918d0894c2d6b","run":52630338797,"head":"e532c429af8a1e6adc6c31216496d31a6fec4046","branch":"fix/mr-close-reopen-selection-retention"},"18192301610":{"id":18192301610,"name":"e2e-current-linux-native-generated-audit-52630338797-attempt-1","size":1043,"sha256":"30f7f7b0b26c1fdfe907bc2b7e1f70f5bf7b43d2855e1fca7245a400a1eb09de","run":52630338797,"head":"e532c429af8a1e6adc6c31216496d31a6fec4046","branch":"fix/mr-close-reopen-selection-retention"},"18191319434":{"id":18191319434,"name":"e2e-native-linux-52630338797-attempt-1","size":1401989,"sha256":"90b68ced5a1a6f172342792d75c1e7f90a1d4a5890aee557fe9df261fedc84e5","run":52630338797,"head":"e532c429af8a1e6adc6c31216496d31a6fec4046","branch":"fix/mr-close-reopen-selection-retention"},"18191057934":{"id":18191057934,"name":"e2e-current-linux-native-product-retained-52630338797-attempt-1","size":31398730,"sha256":"69f1fadca561780cab1ab5e73a96c97dc61b98c7eec86af71aa71abbcecba9fb","run":52630338797,"head":"e532c429af8a1e6adc6c31216496d31a6fec4046","branch":"fix/mr-close-reopen-selection-retention"},"18163470559":{"id":18163470559,"name":"current-native-forward-app008-52563030158-attempt-1","size":3937,"sha256":"cd6b293573fe1c468ab3d8e833b08e03b1280a1f66c95b0251cc3e548f33d667","run":52563030158,"head":"4aa3e299fc66c97345996c164e3da76a0cc40117","branch":"test/e2e-current-app006-app008-retained-failed-only"},"18160449878":{"id":18160449878,"name":"current-native-forward-repo-dock-52563030158-attempt-1","size":2491,"sha256":"0ef02d2a91e73deef419ed4618440a98fdbe48684f0d145a79281b2ebb337626","run":52563030158,"head":"4aa3e299fc66c97345996c164e3da76a0cc40117","branch":"test/e2e-current-app006-app008-retained-failed-only"}}''')
BIND=json.loads(r'''{"artifactDigest":"69f1fadca561780cab1ab5e73a96c97dc61b98c7eec86af71aa71abbcecba9fb","artifactId":18191057934,"artifactName":"e2e-current-linux-native-product-retained-52630338797-attempt-1","manifestSha256":"baed3480d38ada39c3a687de653a543e6181e9fdbbe0ac5272da4d3b32b1f0dd","source":{"attempt":1,"base":"e8bbc5c983421d96f52da8076fc903ea77e4402c","prHead":"e532c429af8a1e6adc6c31216496d31a6fec4046","prNumber":380,"productFixTree":"46b3c3ebb5f1fdb95e622a9094381d381559bffe","repository":"flowforever/GitEverything","run":52630338797,"sourceSha":"9ca5fabdc1c7eccdfd8dbb3d8ca317980371f4ab","sourceTree":"849e465a610ec48d012249b3393ef8ae3f9ee1bb"}}''')
STEPS=json.loads(r'''{"17":["Build once exact current Native product fix and seal app plus existing driver","success"],"18":["Upload bounded current Native generated-path diagnostic","success"],"19":["Upload inert exact generated-parent-collapse quarantine (never consumer)","skipped"],"20":["Upload exact Native app and driver BEFORE any consumer","success"],"21":["Bind actual early upload outputs to same-host sealed manifest","success"],"22":["Actual Tauri GUI plus native folder picker from exact same retained producer","success"],"23":["Actual Tauri GUI + native folder picker and isolated Git index","skipped"],"24":["Actual current MR affirmative close then reopen from same sealed Native producer","failure"],"25":["Upload separate current MR-close native evidence","success"],"26":["Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success"]}''')
FAILURES=json.loads(r'''{"repo":{"artifact":18160449878,"job":162635369502,"name":"native (repo-dock, app-window-handoff, dock)","logBytes":220303,"logSha":"69f80c4042771220b156a2d33090ac92bbb97781e1cfcc6a841e072a6b8ade3f","error":"2026-12-29T16:26:09.8283481Z ValueError: actual retained runtime changed"},"app":{"artifact":18163470559,"job":162635369511,"name":"native (app008, current-app008)","logBytes":223668,"logSha":"ee5ad09e91e0d7ab5d5410da1e4a43e101c1ea45a70beabb632549125f2055a7","error":"2026-12-29T16:26:14.4118058Z Current APP008 native adapter failed: Exact native condition unavailable: actual Keyboard Settings"}}''')
NORMAL=ARTS["18191057934"]
WORKFLOW=".github/workflows/e2e-regression.yml"
LOG_SHA="3f8ad86463f59d67cba8ed4cc6f310fdb5d12f6370cc5bff5758ec3c70f38d5a"
LOG_BYTES=447875
def need(ok,why):
    if not ok:raise ValueError(why)
def sha(b):return hashlib.sha256(b).hexdigest()
def load(name):
    p=ROOT/"scripts"/name;s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
def source():
    result=load("e2e-current-native-forward-source.py").scope()
    need(result["row"] in ("repo-dock","app008"),"proof action needs exact two-row caller")
    return result
def verify_run(data,id,head,branch,event):
    need(data.get("id")==id and data.get("head_sha")==head and data.get("head_branch")==branch and data.get("event")==event and data.get("status")=="completed" and data.get("conclusion")=="failure" and data.get("run_attempt")==1 and data.get("path")==WORKFLOW,"wrong exact terminal producer/prior run")
    need(data.get("repository",{}).get("id")==RID and data.get("head_repository",{}).get("id")==RID and data.get("repository",{}).get("full_name")==REPO,"wrong canonical repository")
def verify_job(job,id,run,name,conclusion):
    need(job.get("id")==id and job.get("run_id")==run and job.get("run_attempt")==1 and job.get("name")==name and job.get("status")=="completed" and job.get("conclusion")==conclusion,"wrong exact terminal job")
def steps(job,pins):
    rows=job.get("steps",[]);by={str(s["number"]):s for s in rows}
    need(len(rows)==len(by),"duplicate step number")
    for n,(name,status) in pins.items():
        s=by.get(str(n),{});need(s.get("name")==name and s.get("status")=="completed" and s.get("conclusion")==status,"wrong exact step status")
def verify_art(a,pin):
    wr=a.get("workflow_run",{})
    need(a.get("id")==pin["id"] and a.get("name")==pin["name"] and a.get("size_in_bytes")==pin["size"] and a.get("digest")=="sha256:"+pin["sha256"] and a.get("expired") is False and wr.get("id")==pin["run"] and wr.get("repository_id")==RID and wr.get("head_repository_id")==RID and wr.get("head_sha")==pin["head"] and wr.get("head_branch")==pin["branch"],"wrong live immutable artifact metadata")
def verify_list(data,run):
    expected={p["id"]:p for p in ARTS.values() if p["run"]==run};rows=data.get("artifacts",[])
    actual={a["id"]:a for a in rows}
    need(data.get("total_count")==len(rows)==len(actual)==len(expected) and set(actual)==set(expected),"wrong complete producer/prior artifact roster")
    for id,p in expected.items():verify_art(actual[id],p)
def canonical_log(raw,size,digest):
    need(type(raw) is bytes and len(raw)<=2*1024*1024,"wrong bounded job log")
    b=raw.decode("utf-8").replace("\r\n","\n").encode("utf-8")
    need(len(b)==size and sha(b)==digest,"wrong exact canonical terminal job log")
    return b.decode("utf-8").splitlines()
def binding(lines):
    required=["2026-12-29T22:57:28.5457735Z manifest_sha256="+BIND["manifestSha256"],
    "2026-12-29T22:57:33.1551011Z SHA256 digest of uploaded artifact is "+BIND["artifactDigest"],
    "2026-12-29T22:57:33.6457301Z Artifact "+BIND["artifactName"]+" successfully finalized. Artifact ID 18191057934",
    "2026-12-29T22:57:33.6458326Z Artifact "+BIND["artifactName"]+" has been successfully uploaded! Final size is 31398730 bytes. Artifact ID is 18191057934"]
    positions=[]
    for line in required:
        need(lines.count(line)==1,"missing or duplicate upload/log binding line");positions.append(lines.index(line))
    joined=[(i,x.split("Z ",1)[1]) for i,x in enumerate(lines) if x.startswith("2026-12-29T22:57:34.6271801Z {")]
    need(len(joined)==1 and json.loads(joined[0][1])==BIND,"wrong exact upload binding JSON")
    positions.append(joined[0][0]);need(positions==sorted(set(positions)),"wrong upload binding order")
def exact_old_zip(raw,pin,row):
    need(len(raw)==pin["size"] and sha(raw)==pin["sha256"],"wrong prior actual raw")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist()
        common={"current-retained-package-delta.json","current-retained-runtime-context.json","current-forward-source-identity.json","current-forward-retained-stage.json"}
        extra={"display-readiness.log","driver.log","network-isolation.json","shadow-exec-6944-9729.json","shadow-launch-6944-9729.json","window-manager.log"} if row=="app008" else set()
        need(len(names)==len(common|extra) and set(names)==common|extra and all(i.file_size<=2*1024*1024 and not i.flag_bits&1 for i in z.infolist()) and z.testzip() is None,"wrong prior raw CRC/roster")
        rd=lambda n:json.loads(z.read(n))
        s=rd("current-forward-source-identity.json");r=rd("current-retained-runtime-context.json")
        need(s["sourceSha"]==OLD and s["sourceTree"]=="f292d36e23099bfc25007fca5b29c3379046e66e" and s["row"]==row and s["currentProductSha"]=="c93e12e7f69605f8c0b6f54a551969469971a1ce" and s["producerArtifactId"]==18145295730 and s["historicalAdmission"] is False,"wrong old current-only source")
        if row=="repo-dock":
            need(r["qualified"] is False and r["mismatchedFields"]==["dpkgRosterSha256"] and z.read("current-forward-retained-stage.json")==b"","old RepoDock mismatch was not exact prelaunch runtime")
        else:
            need(r["qualified"] is True and r["mismatchedFields"]==[],"wrong old APP008 runtime")
            stage=rd("current-forward-retained-stage.json");iso=rd("network-isolation.json");launch=rd("shadow-launch-6944-9729.json");ex=rd("shadow-exec-6944-9729.json")
            need(stage["artifactId"]==18145295730 and stage["appSha256"]=="063d86fc4a8807434fde221840bb45d9f69944cf84d83695b5122cd33cc189e2" and stage["stageOnly"] is True and stage["caseAdmission"] is False,"wrong prior App custody")
            need(iso["sourceSha"]==OLD and iso["githubRunId"]==str(PRIOR) and iso["scenario"]=="current-app008" and iso["result"]=="failed" and iso["childExitCode"]==1 and iso["loopbackOnly"] is True and iso["noNonLoopbackRoutes"] is True and iso["capabilitiesDropped"] is True and iso["networkBefore"]==iso["networkAfter"],"wrong old exact network/child proof")
            need(ex["actualProcExe"] is True and ex["exactProfile"] is True and all(ex[k]==v for k,v in launch.items()) and launch["sha256"]==stage["appSha256"] and launch["pid"]==6944 and launch["start"]=="9729","wrong old actual App exec")
    return {"row":row,"artifactId":pin["id"],"sha256":pin["sha256"],"crcMembers":len(names),"priorFailedOnly":True,"newCaseAdmission":False}
def validate_prior_jobs(data):
    expected={162634989594:("scope","success"),**{p["job"]:(p["name"],"failure") for p in FAILURES.values()}}
    rows=data.get("jobs",[]);actual={j["id"]:j for j in rows}
    need(data.get("total_count")==len(rows)==len(actual)==len(expected) and set(actual)==set(expected),"wrong old exact two-row job roster")
    for id,(name,result) in expected.items():verify_job(actual[id],id,PRIOR,name,result)
    for p in FAILURES.values():steps(actual[p["job"]],{"9":["Current Native exact retained fixture (one new row only)","failure"],"10":["Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success"]})
def gh(path,limit):
    allowed={f"actions/runs/{RUN}",f"actions/jobs/{JOB}",f"actions/jobs/{JOB}/logs",f"actions/runs/{RUN}/artifacts?per_page=100",f"actions/artifacts/{NORMAL['id']}",f"actions/artifacts/{NORMAL['id']}/zip",f"actions/runs/{PRIOR}",f"actions/runs/{PRIOR}/attempts/1/jobs?per_page=100",f"actions/runs/{PRIOR}/artifacts?per_page=100"}
    for p in FAILURES.values():allowed.update({f"actions/jobs/{p['job']}/logs",f"actions/artifacts/{p['artifact']}/zip"})
    need(path in allowed and os.environ.get("GH_TOKEN"),"unexpected or unauthenticated exact GET")
    tool=Path("/usr/bin/gh");st=tool.lstat();need(tool.resolve(strict=True)==tool and stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022 and os.access(tool,os.X_OK),"untrusted system GitHub client")
    e={"PATH":"/usr/bin:/bin","HOME":os.environ["HOME"],"GH_TOKEN":os.environ["GH_TOKEN"],"GH_HOST":"github.com","GH_PROMPT_DISABLED":"1","GH_NO_UPDATE_NOTIFIER":"1","LC_ALL":"C.UTF-8","NO_COLOR":"1"}
    r=subprocess.run([str(tool),"api","--method","GET","-H","X-GitHub-Api-Version: 2022-11-28","repos/"+REPO+"/"+path],env=e,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=100,check=False)
    need(r.returncode==0 and 0<len(r.stdout)<=limit and len(r.stderr)<=65536,"exact authenticated GitHub GET failed (no fallback)")
    return r.stdout
def jget(path):return json.loads(gh(path,2*1024*1024))
def temp():
    p=Path(os.environ["RUNNER_TEMP"]);need(p.resolve(strict=True)==p,"wrong canonical runner temp")
    st=p.lstat();need(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and not st.st_mode&0o022,"unexpected runner temp owner/mode")
    return p
def held(path,maximum):
    p=Path(path);need(p.resolve(strict=True)==p,"unsafe owned file")
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    def ident(s):return (s.st_dev,s.st_ino,s.st_uid,s.st_mode,s.st_nlink,s.st_size,s.st_ctime_ns,s.st_mtime_ns)
    try:
        st=os.fstat(fd);need(stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o400 and 0<st.st_size<=maximum,"unsafe retained file")
        with os.fdopen(fd,"rb",closefd=False) as f:raw=f.read(maximum+1)
        need(len(raw)==st.st_size and ident(st)==ident(os.fstat(fd))==ident(p.lstat()),"held retained file changed")
    finally:os.close(fd)
    return raw,ident(st)
def write_fixed(path,raw):
    p=Path(path);need(p.parent==temp(),"wrong exact owned writer location")
    parent=os.open(p.parent,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        a=os.fstat(parent);b=p.parent.lstat();need((a.st_dev,a.st_ino,a.st_uid,a.st_mode)==(b.st_dev,b.st_ino,b.st_uid,b.st_mode),"owned writer parent replaced")
        fd=os.open(p.name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o400,dir_fd=parent)
        with os.fdopen(fd,"wb") as f:f.write(raw)
        need(held(p,len(raw))[0]==raw,"retained bytes changed after write")
    finally:os.close(parent)
def receipt(scope):
    return {"schemaVersion":1,"consumer":{"sha":scope["sourceSha"],"tree":scope["sourceTree"],"row":scope["row"],"run":int(os.environ["GITHUB_RUN_ID"])},"producer":BIND,"producerLogSha256":LOG_SHA,"outerSize":NORMAL["size"],"priorFailedOnly":{"repo-dock":FAILURES["repo"],"app008":FAILURES["app"]},"nativeLaunch":False,"caseAdmission":False,"productionPackage":False,"historicalAdmission":False}
def receipt_bytes(scope):return (json.dumps(receipt(scope),sort_keys=True,separators=(",",":"))+"\n").encode()
def fetch():
    scope=source();root=temp()
    for n in ("ge-current-native-normal-retained.zip","ge-current-native-normal-producer-receipt.json"):need(not os.path.lexists(root/n),"prior retained input already exists")
    verify_run(jget(f"actions/runs/{RUN}"),RUN,HEAD,BRANCH,"pull_request")
    j=jget(f"actions/jobs/{JOB}");verify_job(j,JOB,RUN,"native-linux","failure");steps(j,STEPS)
    verify_list(jget(f"actions/runs/{RUN}/artifacts?per_page=100"),RUN);verify_art(jget(f"actions/artifacts/{NORMAL['id']}"),NORMAL)
    binding(canonical_log(gh(f"actions/jobs/{JOB}/logs",2*1024*1024),LOG_BYTES,LOG_SHA))
    verify_run(jget(f"actions/runs/{PRIOR}"),PRIOR,OLD,OLD_BRANCH,"workflow_dispatch")
    validate_prior_jobs(jget(f"actions/runs/{PRIOR}/attempts/1/jobs?per_page=100"));verify_list(jget(f"actions/runs/{PRIOR}/artifacts?per_page=100"),PRIOR)
    for row,key in (("repo-dock","repo"),("app008","app")):
        p=FAILURES[key];lines=canonical_log(gh(f"actions/jobs/{p['job']}/logs",2*1024*1024),p["logBytes"],p["logSha"])
        need(lines.count(p["error"])==1,"wrong exact prior failure boundary")
        pin=ARTS[str(p["artifact"])];exact_old_zip(gh(f"actions/artifacts/{p['artifact']}/zip",pin["size"]),pin,row)
    raw=gh(f"actions/artifacts/{NORMAL['id']}/zip",NORMAL["size"])
    need(len(raw)==NORMAL["size"] and sha(raw)==NORMAL["sha256"],"wrong exact normal retained artifact")
    write_fixed(root/"ge-current-native-normal-retained.zip",raw)
    write_fixed(root/"ge-current-native-normal-producer-receipt.json",receipt_bytes(scope))
    print(json.dumps(receipt(scope),sort_keys=True))
def require_receipt():
    s=source();p=temp()/"ge-current-native-normal-producer-receipt.json";need(held(p,65536)[0]==receipt_bytes(s),"missing/wrong exact token-scoped producer proof")
    raw,identity=held(temp()/"ge-current-native-normal-retained.zip",NORMAL["size"]);need(len(raw)==NORMAL["size"] and sha(raw)==NORMAL["sha256"],"wrong retained archive custody")
    return receipt(s)
def evidence_dir():
    p=Path(os.environ["GE_E2E_OUTPUT_DIR"]);need(p.parent==temp() and p.resolve(strict=True)==p,"wrong exact evidence directory")
    s=p.lstat();need(stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o700,"wrong private evidence owner/mode")
    return p
def verify_staged():
    source();out=evidence_dir();m=load("e2e-current-native-normal-retained.py")
    path=out/"current-forward-retained-stage.json";need(path.resolve(strict=True)==path and path.is_file() and path.stat().st_size<=65536,"wrong stage proof path")
    before=json.loads(path.read_bytes());need(before["artifactId"]==NORMAL["id"] and before["outerSha256"]==NORMAL["sha256"] and before["manifestSha256"]==BIND["manifestSha256"] and before["stageOnly"] is True and before["nativeLaunch"] is False and before["caseAdmission"] is False,"wrong stage proof")
    actual=m.assert_staged(Path(os.environ["GE_NATIVE_DIR"]));need(before["files"]==actual,"retained executable/config identity or bytes changed across scenario")
    raw=(json.dumps({"files":actual,"unchanged":True,"artifactId":NORMAL["id"],"caseAdmission":False},sort_keys=True)+"\n").encode()
    after=out/"current-forward-staged-after.json"
    if os.path.lexists(after):need(after.resolve(strict=True)==after and after.is_file() and after.read_bytes()==raw,"wrong already recorded after proof")
    else:
        with after.open("xb") as f:f.write(raw)
def cleanup_archive():
    expected=receipt(source());out=evidence_dir()
    stored=out/"current-forward-producer-receipt.json";need(stored.resolve(strict=True)==stored and stored.is_file() and json.loads(stored.read_bytes())==expected,"producer receipt not preserved")
    root=temp();rows=[]
    for name,limit,digest in (("ge-current-native-normal-retained.zip",NORMAL["size"],NORMAL["sha256"]),("ge-current-native-normal-producer-receipt.json",65536,sha(receipt_bytes(source())))):
        raw,ident=held(root/name,limit);need(sha(raw)==digest,"wrong owned cleanup input");rows.append((name,ident));del raw
    fd=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        for name,ident in rows:
            s=os.stat(name,dir_fd=fd,follow_symlinks=False)
            need((s.st_dev,s.st_ino,s.st_uid,s.st_mode,s.st_nlink,s.st_size,s.st_ctime_ns,s.st_mtime_ns)==ident,"owned cleanup input changed")
        for name,_ in rows:os.unlink(name,dir_fd=fd)
        need(all(not os.path.lexists(root/name) for name,_ in rows),"owned cleanup incomplete")
    finally:os.close(fd)
    with (out/"current-forward-archive-cleanup.json").open("x") as f:json.dump({"ownedArchiveAndReceiptRemoved":True,"artifactId":NORMAL["id"],"caseAdmission":False},f,sort_keys=True)
if __name__=="__main__":
    need(sys.argv[1:] in (["fetch"],["require-receipt"],["verify-staged"],["cleanup-archive"]),"wrong sole proof command")
    if sys.argv[1]=="fetch":fetch()
    elif sys.argv[1]=="require-receipt":print(json.dumps(require_receipt(),sort_keys=True))
    elif sys.argv[1]=="verify-staged":verify_staged()
    else:cleanup_archive()
