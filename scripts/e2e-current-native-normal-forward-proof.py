"""Exact current #380 normal producer custody; no product build, launch or admission."""
import hashlib,importlib.util,json,os,re,stat,subprocess,sys,urllib.error,urllib.parse,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";RID=1460836179
RUN=52659722116;JOB=162964867330
HEAD="47b85579cc170c0932b02409cdd92df1eb5ddd08"
BRANCH="fix/mr-close-reopen-selection-retention"
ARTS=json.loads(r'''{"18204081796":{"id":18204081796,"name":"e2e-current-linux-native-product-retained-52659722116-attempt-1","size":31397770,"sha256":"af653fd0057bd034ed9686a2b4fcfb8de3e8c4ce35f09f6a1b081e2d736631a7","run":52659722116,"head":"47b85579cc170c0932b02409cdd92df1eb5ddd08","branch":"fix/mr-close-reopen-selection-retention"},"18203997005":{"id":18203997005,"name":"e2e-current-linux-native-generated-audit-52659722116-attempt-1","size":1048,"sha256":"d3e26e83751150770fb4dc72ff1621f1ee9fd3be9a70e5576c7dc9ed42d888f8","run":52659722116,"head":"47b85579cc170c0932b02409cdd92df1eb5ddd08","branch":"fix/mr-close-reopen-selection-retention"},"18204111013":{"id":18204111013,"name":"e2e-current-linux-native-mr-close-52659722116-attempt-1","size":804756,"sha256":"f672fa41006d223814daf4c21ddc93eb03656e4e2fbdb073d2f20b1f7ad85ea4","run":52659722116,"head":"47b85579cc170c0932b02409cdd92df1eb5ddd08","branch":"fix/mr-close-reopen-selection-retention"},"18204121061":{"id":18204121061,"name":"e2e-native-linux-52659722116-attempt-1","size":1422359,"sha256":"117ee113317f164e3aea7d86ea3b7362f777cd341b28bcac7b7dcaf5cc181792","run":52659722116,"head":"47b85579cc170c0932b02409cdd92df1eb5ddd08","branch":"fix/mr-close-reopen-selection-retention"}}''')
BIND=json.loads(r'''{"artifactDigest":"af653fd0057bd034ed9686a2b4fcfb8de3e8c4ce35f09f6a1b081e2d736631a7","artifactId":18204081796,"artifactName":"e2e-current-linux-native-product-retained-52659722116-attempt-1","manifestSha256":"c209bb8569cb66e989f79e4f085007b6dc0deaa067edc2842360628d6722c308","source":{"attempt":1,"base":"e8bbc5c983421d96f52da8076fc903ea77e4402c","prHead":"47b85579cc170c0932b02409cdd92df1eb5ddd08","prNumber":380,"productFixTree":"0145f2598e7d4ed070bbf3323fba34459c7ed897","repository":"flowforever/GitEverything","run":52659722116,"sourceSha":"70072f20e7290b45b2196c8e273547212b9d658d","sourceTree":"21eaf800770ddc2695283ce17c9cd9e896dc22cf"}}''')
STEPS=json.loads(r'''{"18":["Build once exact current Native product fix and seal app plus existing driver","success"],"19":["Upload bounded current Native generated-path diagnostic","success"],"20":["Upload inert exact generated-parent-collapse quarantine (never consumer)","skipped"],"21":["Upload exact Native app and driver BEFORE any consumer","success"],"22":["Bind actual early upload outputs to same-host sealed manifest","success"],"23":["Actual Tauri GUI plus native folder picker from exact same retained producer","success"],"24":["Actual Tauri GUI + native folder picker and isolated Git index","skipped"],"25":["Actual current MR affirmative close then reopen from same sealed Native producer","success"],"26":["Require actual exact fresh affirmative close/reopen proof","success"],"27":["Upload separate current MR-close native evidence","success"],"28":["Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success"]}''')
MR_PROOF=json.loads(r'''{"appSha256":"8775814f664db67a238f583ad37c7e7b28ed77008d4de4e49b0d6c77cf5b5643","caseAdmission":false,"currentProductSha":"70072f20e7290b45b2196c8e273547212b9d658d","currentProductTree":"21eaf800770ddc2695283ce17c9cd9e896dc22cf","freshBuild":true,"historicalAdmission":false,"manifestSha256":"c209bb8569cb66e989f79e4f085007b6dc0deaa067edc2842360628d6722c308","nativeLaunch":true,"nativeLaunchCount":1,"productionPackage":false,"target":"mr-close"}''')
NORMAL=ARTS["18204081796"]
WORKFLOW=".github/workflows/e2e-regression.yml"
LOG_SHA="52f0fb507974e3f76e412e0fbc2a5852e1f519c9422352114757ad498e74dd88"
LOG_BYTES=485952
def need(ok,why):
    if not ok:raise ValueError(why)
def sha(b):return hashlib.sha256(b).hexdigest()
def load(name):
    p=ROOT/"scripts"/name;s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
def source(preflight=False):
    result=load("e2e-current-native-forward-source.py").scope()
    need(result["row"] is None if preflight else result["row"] =="app008","wrong exact proof caller")
    need(os.environ.get("GITHUB_JOB")==("scope" if preflight else "native"),"wrong exact proof job")
    return result
def verify_run(data,id,head,branch,event):
    need(data.get("id")==id and data.get("head_sha")==head and data.get("head_branch")==branch and data.get("event")==event and data.get("run_attempt")==1 and data.get("path")==WORKFLOW and data.get("workflow_id")==469074850,"wrong exact current producer run")
    need(data.get("status") in ("in_progress","completed"),"wrong current producer run state")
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
    need(run==RUN,"unexpected current producer roster run")
    expected={p["id"]:p for p in ARTS.values()};rows=data.get("artifacts",[])
    need(type(rows) is list and data.get("total_count")==len(rows)<=100 and all(type(a) is dict and type(a.get("id")) is int and type(a.get("name")) is str for a in rows) and len({a["id"] for a in rows})==len(rows),"wrong complete producer artifact listing")
    actual={a["id"]:a for a in rows if a["name"].startswith("e2e-current-linux-native-") or a["name"].startswith("e2e-native-linux-") or a["id"] in expected}
    need(set(actual)==set(expected),"wrong exact native producer artifact roster (quarantine or missing)")
    for id,p in expected.items():verify_art(actual[id],p)
def canonical_log(raw,size,digest):
    need(type(raw) is bytes and len(raw)<=2*1024*1024,"wrong bounded job log")
    b=raw.decode("utf-8").replace("\r\n","\n").encode("utf-8")
    need(len(b)==size and sha(b)==digest,"wrong exact canonical terminal job log")
    return b.decode("utf-8").splitlines()
def binding(lines):
    required=["2026-12-30T02:14:48.0142974Z manifest_sha256="+BIND["manifestSha256"],
    "2026-12-30T02:14:51.4039043Z SHA256 digest of uploaded artifact is "+BIND["artifactDigest"],
    "2026-12-30T02:14:51.7312071Z Artifact "+BIND["artifactName"]+" successfully finalized. Artifact ID 18204081796",
    "2026-12-30T02:14:51.7313254Z Artifact "+BIND["artifactName"]+" has been successfully uploaded! Final size is 31397770 bytes. Artifact ID is 18204081796"]
    positions=[]
    for line in required:
        need(lines.count(line)==1,"missing or duplicate exact upload/log binding line");positions.append(lines.index(line))
    for prefix,expected in (("2026-12-30T02:14:52.5161483Z {",BIND),("2026-12-30T02:16:25.5519979Z {",MR_PROOF)):
        joined=[(i,x.split("Z ",1)[1]) for i,x in enumerate(lines) if x.startswith(prefix)]
        need(len(joined)==1 and json.loads(joined[0][1])==expected,"wrong exact logged upload or MR proof JSON")
        positions.append(joined[0][0])
    need(positions==sorted(set(positions)),"wrong exact upload binding order")
# GitHub Actions job-log API documents an authenticated 302 to a short-lived
# URL. Use only that route, with no API credential on the second request.
# https://docs.github.com/en/rest/actions/workflow-jobs?apiVersion=2022-11-28
# https://docs.github.com/en/actions/reference/runners/github-hosted-runners
LOG_LIMIT=2*1024*1024
class NoLogRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
def log_response(opener,request,phase):
    try:return opener.open(request,timeout=60)
    except urllib.error.HTTPError as error:
        if phase=="api" and error.code==302:return error
        status=error.code if type(error.code) is int and 100<=error.code<=599 else "unknown"
        error.close()
        raise ValueError("exact job log "+phase+" HTTP "+str(status)) from None
    except (OSError,ValueError):
        raise ValueError("exact job log "+phase+" transport failure") from None
def signed_log_url(location):
    need(type(location) is str and 0<len(location)<=16384 and all(32<ord(c)<127 for c in location) and "\\" not in location,"invalid exact job log redirect")
    try:
        parsed=urllib.parse.urlsplit(location)
        host=parsed.hostname
        allowed=host=="results-receiver.actions.githubusercontent.com" or bool(host and re.fullmatch(r"[a-z0-9]{3,24}\.blob\.core\.windows\.net",host))
        secure=parsed.scheme=="https" and parsed.netloc==host and parsed.username is None and parsed.password is None and parsed.port is None and not parsed.fragment and parsed.path.startswith("/") and bool(parsed.query)
    except ValueError:raise ValueError("invalid exact job log redirect") from None
    need(allowed,"exact job log redirect host allowlisted=false")
    need(secure,"invalid exact job log redirect")
    return location
def read_job_log(path,opener=None,token=None):
    allowed={f"actions/jobs/{JOB}/logs"}
    need(path in allowed,"unexpected exact job log GET")
    token=os.environ.get("GH_TOKEN") if token is None else token
    need(type(token) is str and bool(token) and not any(c.isspace() for c in token),"missing exact job log authentication")
    if opener is None:opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoLogRedirect())
    req=urllib.request.Request("https://api.github.com/repos/"+REPO+"/"+path,headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},method="GET")
    with log_response(opener,req,"api") as response:
        need(response.code==302,"exact job log API did not return 302")
        locations=response.headers.get_all("Location") or []
        need(len(locations)==1,"missing or duplicate exact job log redirect")
        location=signed_log_url(locations[0])
    # New Request object, no Authorization header or redirect handler.
    with log_response(opener,urllib.request.Request(location,method="GET"),"signed") as response:
        need(response.code==200,"exact signed job log did not return 200")
        lengths=response.headers.get_all("Content-Length") or []
        need(len(lengths)<=1 and (not lengths or re.fullmatch(r"[0-9]{1,7}",lengths[0]) and 0<int(lengths[0])<=LOG_LIMIT),"invalid bounded signed job log length")
        try:data=response.read(LOG_LIMIT+1)
        except (OSError,ValueError):raise ValueError("exact signed job log read failure") from None
        need(type(data) is bytes and 0<len(data)<=LOG_LIMIT and (not lengths or len(data)==int(lengths[0])),"invalid bounded signed job log body")
    return data
def gh(path,limit):
    allowed={f"actions/runs/{RUN}",f"actions/jobs/{JOB}",f"actions/runs/{RUN}/artifacts?per_page=100",f"actions/artifacts/{NORMAL['id']}",f"actions/artifacts/{NORMAL['id']}/zip"}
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
def proof_payload(scope,run):
    need(scope["candidateBaseSha"]==BIND["source"]["sourceSha"] and scope["candidateBaseTree"]==BIND["source"]["sourceTree"] and scope["producerSourceSha"]==BIND["source"]["sourceSha"] and scope["producerSourceTree"]==BIND["source"]["sourceTree"] and scope["producerArtifactId"]==NORMAL["id"] and scope["immutableBuildEquivalent"] is True and scope["currentBranchEquivalent"] is False and scope["producerRuntimeEquivalent"] is False and scope["masterProductEquivalent"] is False and scope["historicalAdmission"] is False and scope["productionPackage"] is False and scope["nativeLaunch"] is False and scope["artifactAuthorization"] is False,"wrong exact producer/source for same-run proof")
    need(re.fullmatch(r"[0-9a-f]{40}",scope["sourceSha"]) and re.fullmatch(r"[0-9a-f]{40}",scope["sourceTree"]) and type(run) is int and run>0,"wrong exact consumer identity")
    return {"schemaVersion":2,"consumer":{"sha":scope["sourceSha"],"tree":scope["sourceTree"],"run":run,"rows":["app008"]},"producer":BIND,"producerJobId":JOB,"producerLogSha256":LOG_SHA,"producerLogBytes":LOG_BYTES,"outerSize":NORMAL["size"],"nativeProducerSuccess":True,"candidateEvidenceOnly":True,"immutableBuildOnly":True,"currentBranchEquivalent":False,"producerRuntimeEquivalent":False,"masterProductEquivalent":False,"nativeLaunch":False,"caseAdmission":False,"productionPackage":False,"historicalAdmission":False}
def proof_json(scope,run):return json.dumps(proof_payload(scope,run),sort_keys=True,separators=(",",":"))
def verify_scope_output(scope,run,raw,digest):
    need(scope["row"]=="app008","wrong exact APP008 receipt row")
    expected=proof_json(scope,run)
    need(type(raw) is str and 0<len(raw)<=8192 and raw==expected and type(digest) is str and digest==sha(expected.encode()),"wrong exact same-workflow producer scope output")
    return json.loads(raw)
def receipt(scope):
    need(scope["row"]=="app008","wrong exact native receipt row")
    return {"scopeProof":proof_payload(scope,int(os.environ["GITHUB_RUN_ID"])),"row":scope["row"],"caseAdmission":False}
def receipt_bytes(scope):return (json.dumps(receipt(scope),sort_keys=True,separators=(",",":"))+"\n").encode()
def live_producer():
    verify_run(jget(f"actions/runs/{RUN}"),RUN,HEAD,BRANCH,"pull_request")
    j=jget(f"actions/jobs/{JOB}");verify_job(j,JOB,RUN,"native-linux","success");steps(j,STEPS)
    verify_list(jget(f"actions/runs/{RUN}/artifacts?per_page=100"),RUN);verify_art(jget(f"actions/artifacts/{NORMAL['id']}"),NORMAL)
def preflight():
    scope=source(preflight=True);live_producer()
    binding(canonical_log(read_job_log(f"actions/jobs/{JOB}/logs"),LOG_BYTES,LOG_SHA))
    raw=proof_json(scope,int(os.environ["GITHUB_RUN_ID"]));digest=sha(raw.encode())
    need(len(raw)<=8192 and "\n" not in raw and "\r" not in raw,"wrong bounded proof output")
    with Path(os.environ["GITHUB_OUTPUT"]).open("a",encoding="utf-8") as out:out.write("receipt="+raw+"\nreceipt_sha256="+digest+"\n")
    print(json.dumps({"producerJobId":JOB,"receiptSha256":digest,"nativeProducerSuccess":True,"nativeLaunch":False,"caseAdmission":False},sort_keys=True))
def fetch():
    scope=source();root=temp()
    for n in ("ge-current-native-normal-retained.zip","ge-current-native-normal-producer-receipt.json"):need(not os.path.lexists(root/n),"prior retained input already exists")
    verify_scope_output(scope,int(os.environ["GITHUB_RUN_ID"]),os.environ.get("GE_CURRENT_PRODUCER_RECEIPT"),os.environ.get("GE_CURRENT_PRODUCER_RECEIPT_SHA256"))
    # Same-workflow source proof already read the sole producer log. Each
    # isolated consumer independently rechecks live metadata and raw archive.
    live_producer()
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
def post_stage_record(before,actual,runtime):
    need(before["files"]==actual,"retained executable/config identity or bytes changed across scenario")
    need(runtime["qualified"] is True and runtime["mismatchedFields"]==[] and runtime["artifactId"]==NORMAL["id"] and runtime["qualificationScope"]=="observed-current-host" and runtime["producerRuntimeEquivalent"] is False,"actual retained runtime changed across scenario")
    return {"files":actual,"unchanged":True,"artifactId":NORMAL["id"],"caseAdmission":False,"runtime":runtime}
def verify_staged():
    source();out=evidence_dir();m=load("e2e-current-native-normal-retained.py")
    path=out/"current-forward-retained-stage.json";need(path.resolve(strict=True)==path and path.is_file() and path.stat().st_size<=65536,"wrong stage proof path")
    before=json.loads(path.read_bytes());need(before["artifactId"]==NORMAL["id"] and before["outerSha256"]==NORMAL["sha256"] and before["manifestSha256"]==BIND["manifestSha256"] and before["stageOnly"] is True and before["qualificationScope"]=="observed-current-host" and before["producerRuntimeEquivalent"] is False and before["nativeLaunch"] is False and before["caseAdmission"] is False,"wrong stage proof")
    actual=m.assert_staged(Path(os.environ["GE_NATIVE_DIR"]));observer=load("e2e-current-native-fresh-host-observe.py");setup=observer.read_json(out/"current-normal-runtime-setup.json",out);runtime=m.compare_current_runtime(m.observe_runtime(),setup)
    raw=(json.dumps(post_stage_record(before,actual,runtime),sort_keys=True)+"\n").encode()
    after=out/"current-forward-staged-after.json"
    if os.path.lexists(after):need(after.resolve(strict=True)==after and after.is_file() and after.read_bytes()==raw,"wrong already recorded after proof")
    else:
        with after.open("xb") as f:f.write(raw)
def verified_observed(scope,run,setup,loader,start,end,after):
    common=(scope["sourceSha"],run,scope["row"])
    for row in (loader,start,end):
        need((row.get("sourceSha"),row.get("run"),row.get("row"))==common and row.get("qualificationScope")=="observed-current-host" and row.get("producerRuntimeEquivalent") is False and row.get("caseAdmission") is False,"wrong immutable observed host evidence identity")
    need(loader.get("nativeLaunch") is False and loader.get("qualifiedStandardLoader") is True and set(("app","driver","WebKitWebDriver","WebKitWebProcess"))<=set(loader["programs"]) and loader.get("currentDpkgSha256")==setup.get("finalDpkgSha256"),"missing exact standard loader qualification")
    for name in ("app","driver","WebKitWebDriver"):
        rows=loader["programs"][name]["loaderChecks"]
        need([x.get("mode") for x in rows]==["verify","list"] and all(x.get("exitCode")==0 and x.get("qualified") is True and x.get("unresolvedDependency") is False for x in rows),"missing actual standard loader success")
    need(loader["programs"]["WebKitWebProcess"].get("requiredOwnedPackageExecutable") is True,"missing required WebKit runtime ownership")
    def identity(row):return {k:row[k] for k in ("pid","start","net","mount","exe")}
    for phase,row in (("start",start),("end",end)):
        need(row.get("phase")==phase and row.get("nativeLaunchObserved") is True and row.get("observedSnapshotOnly") is True and row.get("ownedPrivateAppDriverVerified") is True and row.get("allLoadedModulesVerified") is False and row.get("appExecutable")==loader["programs"]["app"]["executable"] and row.get("driverExecutable")==loader["programs"]["driver"]["executable"],"missing actual private App/driver identity")
        need(type(row.get("optionalMapsRecorded")) is bool,"missing explicit optional maps status")
    need(identity(start["app"])==identity(end["app"]) and identity(start["driver"])==identity(end["driver"]),"observed App/driver identity changed")
    runtime=after["runtime"]
    need(after.get("unchanged") is True and after.get("caseAdmission") is False and runtime.get("qualificationScope")=="observed-current-host" and runtime.get("producerRuntimeEquivalent") is False and runtime.get("qualified") is True and runtime["fields"]["dpkgRosterSha256"]["actual"]==setup.get("finalDpkgSha256"),"missing exact post-launch host/file qualification")
    return {"qualificationScope":"observed-current-host","immutableBuildOnly":True,"currentBranchEquivalent":False,"producerRuntimeEquivalent":False,"candidateEvidenceOnly":True,"sourceSha":scope["sourceSha"],"run":run,"row":scope["row"],"observedCurrentHostVerified":True,"standardLoaderVerified":True,"ownedPrivateAppDriverVerified":True,"optionalMapsRecordedBoth":start["optionalMapsRecorded"] and end["optionalMapsRecorded"],"allLoadedModulesVerified":False,"nativeLaunchObserved":True,"caseAdmission":False,"historicalAdmission":False,"productionPackage":False}
def verify_observed():
    scope=source();out=evidence_dir();m=load("e2e-current-native-fresh-host-observe.py")
    names=("current-normal-runtime-setup.json","current-observed-loader-qualification.json","current-observed-maps-start.json","current-observed-maps-end.json","current-forward-staged-after.json")
    rows=[m.read_json(out/n,out) for n in names]
    receipt=verified_observed(scope,os.environ["GITHUB_RUN_ID"],*rows)
    m.write_json(out,"current-observed-host-verified.json",receipt)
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
    need(sys.argv[1:] in (["preflight"],["fetch"],["require-receipt"],["verify-staged"],["verify-observed"],["cleanup-archive"]),"wrong sole proof command")
    if sys.argv[1]=="preflight":preflight()
    elif sys.argv[1]=="fetch":fetch()
    elif sys.argv[1]=="require-receipt":print(json.dumps(require_receipt(),sort_keys=True))
    elif sys.argv[1]=="verify-staged":verify_staged()
    elif sys.argv[1]=="verify-observed":verify_observed()
    else:cleanup_archive()
