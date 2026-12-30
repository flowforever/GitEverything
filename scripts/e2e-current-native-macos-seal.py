"""Hosted macOS Native test-only early seal and no-build consumer.
Private recovery draft; exact caller source gate and workflow authorization still required.
"""
import contextlib,ctypes,hashlib,importlib.util,json,os,pathlib,re,selectors,shutil,stat,subprocess,sys,time,tomllib,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";REPO_ID=1460836179;OWNER_ID=1191872;BRANCH="fix/mr-close-reopen-selection-retention"
BASE="e8bbc5c983421d96f52da8076fc903ea77e4402c";OLD_HEAD="b657fd7ea4cce7d536779adc21c33c116e93f33e"
CROSS_PARENT="4342a941ba8746a3b5987793582b2a9e617cd0d1"
CROSS_PRODUCER={"attempt":1,"base":BASE,"prHead":CROSS_PARENT,"prNumber":380,"repository":REPO,"run":52674307561,"sourceSha":"936937602941c8b015f76659630b84c67088dabc","sourceTree":"bef1278599a29e6f87e5e27e45d4c1cccd6f9d5c"}
CROSS_UPLOAD={"artifactId":18211087065,"artifactDigest":"da5a4a2e1249a962ee56c66cb6f806b6672c2a7fbd535a999852a0a49cc07578","artifactName":"e2e-current-native-macos-sealed-52674307561-attempt-1","manifestSha256":"297351b7673d905db9438952b50dd6f3d1ed09f6d511ccd14803ed8dae47fb16","source":CROSS_PRODUCER}
CROSS_PRODUCER_LOG="7de3b377eac12602152b4877d9c6d2fb9ef446b4818fb2672319f639b49a9563"
CROSS_PRIOR_EVIDENCE="6b6055b02640f33b6590e2f2766633d22065eff6af871f64c87b09b74f6f770b"
API="scripts/e2e-historical-proof-primitives.py";API_SHA="8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a"
OLD="scripts/e2e-pr380-successor-retention.py";OLD_SHA="440cfd709c0d584a3dbbb59ddb312f7eed57f832ac1d467258832b41a376946e"
OVERLAY="scripts/e2e-prepare-embedded.py";OVERLAY_SHA="b5994e0d9621597c2db24bdffd640607a8a63b6f4b58fcbc69ed8389976bc651"
OID=re.compile(r"[0-9a-f]{40}\Z");DIGEST=re.compile(r"[0-9a-f]{64}\Z")
MAX_APP=256*1024*1024;MAX_MEMBER=4*1024*1024;MAX_ARCHIVE=256*1024*1024
MEMBERS=("gitdesktop","test-config.json","test-instrumentation.json","test-instrumentation.patch","instrumented-Cargo.lock")
PRODUCER="native-macos-seal";CONSUMER="native-macos"
def need(v,msg):
 if not v:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def json_bytes(v):return (json.dumps(v,sort_keys=True,separators=(",",":"))+"\n").encode()
def command(*args):
 r=subprocess.run(args,cwd=ROOT,capture_output=True,timeout=30,check=True);need(len(r.stdout)<=65536,"oversized command metadata");return r.stdout.decode("utf8","strict").strip()
def git(*args):
 env={k:v for k,v in os.environ.items() if not k.startswith("GIT_") and k not in ("GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN")}
 return subprocess.check_output(["git","-c","core.fsmonitor=false","-C",str(ROOT),*args],env=env,timeout=60).decode("utf8","strict").strip()
def raw_commit(ref):
 need(OID.fullmatch(ref) is not None,"invalid exact source")
 lines=git("cat-file","-p",ref).split("\n\n",1)[0].splitlines()
 ts=[x[5:] for x in lines if x.startswith("tree ")];ps=[x[7:] for x in lines if x.startswith("parent ")]
 need(len(ts)==1 and all(OID.fullmatch(x) for x in ts+ps),"wrong raw source commit")
 return ts[0],ps
def cross_reuse(e):
 return e.get("GE_MAC_CROSS_SUCCESSOR_REUSE")=="true"
def producer_source(e,source):
 if not cross_reuse(e):return source
 need(e.get("GE_MAC_PRIOR_SOURCE")==CROSS_PRODUCER["sourceSha"] and e.get("GE_MAC_PRIOR_CHECKS")=="9" and e.get("GE_MAC_PRIOR_EVIDENCE_DIGEST")==CROSS_PRIOR_EVIDENCE,"wrong exact prior Mac nine-row proof")
 need(source["run"]!=CROSS_PRODUCER["run"] and source["prHead"]!=CROSS_PARENT and source["sourceSha"]!=CROSS_PRODUCER["sourceSha"],"wrong exact distinct Mac continuation scope")
 return CROSS_PRODUCER
def consumer_attempt(e,role):
 a=e.get("GITHUB_RUN_ATTEMPT")
 if cross_reuse(e):
  need(role==CONSUMER and a=="1","cross-successor Mac must be attempt1 consumer only");return 1
 need(a=="1" or (role==CONSUMER and a=="2" and e.get("GE_MAC_SAME_SOURCE_REUSE")=="true"),"wrong exact same-source Mac attempt")
 return int(a)
def event_scope(e,event,role):
 need(role in (PRODUCER,CONSUMER) and e.get("GITHUB_JOB")==role and e.get("GE_MAC_NATIVE_RECOVERY")=="true","wrong exact Mac recovery job")
 need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="macOS" and e.get("RUNNER_ARCH")=="X64" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and e.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER_ID) and e.get("GITHUB_EVENT_NAME")=="pull_request" and e.get("GITHUB_HEAD_REF")==BRANCH and e.get("GITHUB_BASE_REF")=="master" and e.get("GITHUB_REF")=="refs/pull/380/merge","wrong exact hosted Mac scope")
 consumer_attempt(e,role)
 p=event["pull_request"];r=event["repository"]
 need(event["number"]==p["number"]==380 and r["id"]==REPO_ID and r["full_name"]==REPO and r["owner"]["id"]==OWNER_ID and p["head"]["repo"]["id"]==p["base"]["repo"]["id"]==REPO_ID and p["head"]["repo"]["full_name"]==p["base"]["repo"]["full_name"]==REPO and p["head"]["repo"]["owner"]["id"]==p["base"]["repo"]["owner"]["id"]==OWNER_ID and p["head"]["ref"]==BRANCH and p["base"]["ref"]=="master" and p["base"]["sha"]==BASE,"wrong exact Mac PR event")
 run=e.get("GITHUB_RUN_ID","");head=p["head"]["sha"];source=e["GITHUB_SHA"];tree=e.get("GE_MAC_CURRENT_TREE","")
 need(re.fullmatch(r"[1-9][0-9]{0,17}",run) and all(OID.fullmatch(x) for x in (head,source,tree)) and head!=OLD_HEAD and e.get("GE_MAC_CURRENT_HEAD")==head and e.get("GE_MAC_CURRENT_SOURCE")==source and e.get("GE_MAC_CURRENT_BASE")==BASE,"wrong positive Mac current source receipt")
 need(not any(e.get(k) for k in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","GLAB_TOKEN","GITLAB_TOKEN","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")),"ambient provider/signing forbidden")
 current={"repository":REPO,"prNumber":380,"base":BASE,"prHead":head,"sourceSha":source,"sourceTree":tree,"run":int(run),"attempt":1}
 if cross_reuse(e):producer_source(e,current)
 return current
def scope(e,role):
 source=event_scope(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes()),role)
 need(pathlib.Path(e["GITHUB_WORKSPACE"]).resolve(strict=True)==ROOT and git("rev-parse","HEAD")==source["sourceSha"] and raw_commit(source["sourceSha"])==(source["sourceTree"],[BASE,source["prHead"]]) and raw_commit(source["prHead"])==(source["sourceTree"],[CROSS_PARENT if cross_reuse(e) else OLD_HEAD]),"wrong exact current Mac checkout")
 need(not git("status","--porcelain","--untracked-files=all"),"dirty Mac product source")
 return source
def private_dir(p):
 s=p.lstat();need(p.resolve(strict=True)==p and stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o700,"wrong exact private directory")
def paths(e,source):
 temp=pathlib.Path(e["RUNNER_TEMP"]).resolve(strict=True)
 need(temp.is_dir() and temp.lstat().st_uid==os.getuid(),"wrong runner temp owner")
 prefix=f"ge-native-mac-sealed.{producer_source(e,source)['run']}.1"
 return temp,temp/prefix,temp/(prefix+"-bundle"),temp/(prefix+".zip"),temp/(prefix+"-upload.json")
def file_record(path,limit,mode=None):
 fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
 try:
  a=os.fstat(fd);need(path.resolve(strict=True)==path and stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_nlink==1 and 0<a.st_size<=limit and (mode is None or stat.S_IMODE(a.st_mode)==mode),"wrong bounded owned held file")
  x=subprocess.run(["/usr/bin/xattr",str(path)],capture_output=True,timeout=15)
  need(x.returncode==0 and not x.stdout.strip(),"unexpected source file metadata/xattrs")
  with os.fdopen(fd,"rb",closefd=False) as f:h=hashlib.file_digest(f,"sha256").hexdigest()
  b=os.fstat(fd);c=path.lstat();key=lambda v:(v.st_dev,v.st_ino,v.st_mode,v.st_size,v.st_mtime_ns,v.st_ctime_ns,v.st_nlink,v.st_uid)
  need(key(a)==key(b)==key(c),"held file changed")
  return {"sha256":h,"size":a.st_size,"mode":format(stat.S_IMODE(a.st_mode),"04o"),"dev":a.st_dev,"ino":a.st_ino,"mtimeNs":a.st_mtime_ns,"ctimeNs":a.st_ctime_ns}
 finally:os.close(fd)
def content_pin(r):return {"sha256":r["sha256"],"size":r["size"]}
def read_small(path,mode=None):
 before=file_record(path,MAX_MEMBER,mode);fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
 try:
  with os.fdopen(fd,"rb",closefd=False) as f:data=f.read(MAX_MEMBER+1)
  need(len(data)==before["size"] and sha(data)==before["sha256"] and file_record(path,MAX_MEMBER,mode)==before,"held small file changed")
  return data
 finally:os.close(fd)
def copy_exact(src,dst,limit,mode):
 before=file_record(src,limit);fd=os.open(src,os.O_RDONLY|os.O_NOFOLLOW)
 try:
  with os.fdopen(fd,"rb",closefd=False) as f,dst.open("xb") as out:
   shutil.copyfileobj(f,out,1024*1024)
 finally:os.close(fd)
 dst.chmod(mode)
 need(file_record(src,limit)==before and content_pin(file_record(dst,limit,mode))==content_pin(before),"copy changed exact source")
 return content_pin(before)
def atomic(path,data,mode=0o400):
 with path.open("xb") as out:out.write(data)
 path.chmod(mode)
 need(file_record(path,max(len(data),1),mode)["sha256"]==sha(data),"wrong exact private receipt")
def runtime():
 def exe(name):
  p=pathlib.Path(shutil.which(name)).resolve(strict=True)
  with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
 webkit=pathlib.Path("/System/Library/Frameworks/WebKit.framework/Versions/A/Resources/Info.plist").resolve(strict=True)
 need(webkit.is_file(),"missing exact WebKit framework identity")
 xcode=pathlib.Path(command("/usr/bin/xcode-select","-p")).resolve(strict=True)
 return {"imageOS":os.environ["ImageOS"],"imageVersion":os.environ["ImageVersion"],"osVersion":command("/usr/bin/sw_vers","-productVersion"),"osBuild":command("/usr/bin/sw_vers","-buildVersion"),"arch":command("/usr/bin/uname","-m"),"node":command("node","--version"),"nodeSha256":exe("node"),"git":command("git","--version"),"gitSha256":exe("git"),"python":command("python3","--version"),"pythonSha256":exe("python3"),"xcodePath":str(xcode),"xcode":command("/usr/bin/xcodebuild","-version"),"webkitInfoSha256":sha(webkit.read_bytes())}
def macho(path):
 with path.open("rb") as f:h=f.read(8)
 need(h==bytes.fromhex("cffaedfe07000001"),"not exact thin x86_64 Mach-O")
 need(command("/usr/bin/lipo","-archs",str(path))=="x86_64","wrong native Mac architecture")
 deps=command("/usr/bin/otool","-L",str(path)).splitlines()[1:];need(deps,"missing Mach-O load dependencies")
 load=command("/usr/bin/otool","-l",str(path));lines=load.splitlines();rpaths=[]
 for i,line in enumerate(lines):
  if line.strip()=="cmd LC_RPATH":
   need(i+2<len(lines) and lines[i+2].strip().startswith("path "),"invalid LC_RPATH")
   rpaths.append(lines[i+2].strip()[5:].rsplit(" (offset ",1)[0])
 def canonical(p):
  return not any(c in (".","..","") for c in p.strip("/").split("/")) and "\\" not in p and "//" not in p
 allowed=lambda p:p.startswith(("/System/Library/","/usr/lib/","/Library/Apple/System/Library/")) and canonical(p)
 need(all(allowed(x+"/") for x in rpaths),"unexpected native Mac rpath")
 for d in deps:
  name=d.strip().split(" (compatibility version",1)[0]
  need(allowed(name) or (name.startswith("@rpath/") and not name[7:].startswith("/") and canonical(name[7:]) and bool(rpaths)),"unexpected external native Mac dependency")
 r=subprocess.run(["/usr/bin/codesign","-dv","--verbose=2",str(path)],capture_output=True,timeout=30)
 raw=(r.stdout+r.stderr).decode("utf8","strict");need(len(raw)<=16384,"oversized code signature metadata")
 if r.returncode==0:
  verified=subprocess.run(["/usr/bin/codesign","--verify","--strict",str(path)],capture_output=True,timeout=30)
  need(verified.returncode==0,"actual signed Mach-O failed strict read-only signature verification")
  state={"state":"signed","metadataSha256":sha(raw.encode()),"strictSignatureVerified":True}
 else:need(r.returncode==1 and "code object is not signed at all" in raw,"unexpected code signature state");state={"state":"unsigned"}
 return {"arch":"x86_64","dependencies":deps,"rpaths":rpaths,"signature":state}
def expected_config(fixture):
 base=json.loads((ROOT/"src-tauri/tauri.conf.json").read_bytes());windows=base["app"]["windows"]
 need(len(windows)==1 and "dataStoreIdentifier" not in windows[0],"unexpected source window config")
 return {"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e.mac","app":{"appDirectoriesOverride":str(fixture/"profile"),"windows":windows},"bundle":{"active":False},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}
def verify_config(data,fixture):
 need(json.loads(data)==expected_config(fixture),"wrong immutable compiled profile/config")
def verify_instrumentation(raw,patch,lock,source):
 r=json.loads(raw)
 need(r["sourceSha"]==source["sourceSha"] and r["sourceTree"]==source["sourceTree"] and r["instrumented"] is True and r["existingPackageIdentitiesUnchanged"] is True and r["runtimeMacDataStoreIdentity"] is True and r["driver"]=="tauri-plugin-wdio-webdriver" and r["patchSha256"]==sha(patch),"wrong exact native Mac test overlay instrumentation")
 overlay=module("overlay",OVERLAY,OVERLAY_SHA)
 need(r["version"]==overlay.VERSION and set(r["changedPaths"])==overlay.PATHS and r["addedPackages"]==overlay.verify_lock(tomllib.loads((ROOT/"src-tauri/Cargo.lock").read_text()),tomllib.loads(lock.decode("utf8","strict"))),"wrong exact locked embedded driver overlay")
 return r
def check_no_auth(e):
 need(not any(e.get(k) for k in ("GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")) and not any(k.startswith("DYLD_") for k in e),"credential or dyld override in native stage")
def write_output(name,v):
 with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf8") as out:out.write(name+"="+str(v)+"\n")
def seal(e):
 check_no_auth(e);source=scope(e,PRODUCER);temp,fixture,bundle,_,_=paths(e,source)
 private_dir(fixture);private_dir(fixture/"profile")
 out=pathlib.Path(e["GE_MAC_BUILD_EVIDENCE"]);need(out.parent==temp and out.name==fixture.name+"-build-evidence","wrong exact build evidence root");private_dir(out)
 verify_config(read_small(fixture/"test-config.json"),fixture)
 overlay_lock=fixture/"source/src-tauri/Cargo.lock"
 verify_instrumentation(read_small(out/"test-instrumentation.json"),read_small(out/"test-instrumentation.patch"),read_small(overlay_lock),source)
 app=fixture/"gitdesktop";binary=macho(app);r=runtime();need(r["arch"]=="x86_64","wrong producer Mac arch")
 build={"rustc":command("rustc","-Vv"),"cargo":command("cargo","-V"),"pnpm":command("pnpm","--version"),"cargoLockSha":sha((ROOT/"src-tauri/Cargo.lock").read_bytes()),"pnpmLockSha":sha((ROOT/"pnpm-lock.yaml").read_bytes()),"overlayCargoLockSha":sha(read_small(overlay_lock)),"overlayPnpmLockSha":sha((fixture/"source/pnpm-lock.yaml").read_bytes())}
 need(build["overlayPnpmLockSha"]==build["pnpmLockSha"],"instrumentation altered frontend lock")
 bundle.mkdir(mode=0o700);private_dir(bundle)
 files={}
 for name in MEMBERS:
  p=fixture/name if name in ("gitdesktop","test-config.json") else overlay_lock if name=="instrumented-Cargo.lock" else out/name
  files[name]=copy_exact(p,bundle/name,MAX_APP if name=="gitdesktop" else MAX_MEMBER,0o400)
 manifest={"schemaVersion":1,"producerSource":source,"producerJob":PRODUCER,"profileRoot":str(fixture),"compiledProfilePath":str(fixture/"profile"),"runtime":r,"build":build,"macho":binary,"files":files,"productionPackage":False,"historicalAdmission":False,"nativeLaunch":False}
 raw=json_bytes(manifest);atomic(bundle/"manifest.json",raw)
 digest=sha(raw);write_output("manifest_sha256",digest);print("manifest_sha256="+digest)
def upload_identity(e,source):
 aid=e.get("GE_MAC_ARTIFACT_ID","");d=e.get("GE_MAC_ARTIFACT_DIGEST","");m=e.get("GE_MAC_MANIFEST_SHA256","")
 need(re.fullmatch(r"[1-9][0-9]{0,17}",aid) and DIGEST.fullmatch(d) and DIGEST.fullmatch(m),"wrong exact actual Mac upload output")
 source=producer_source(e,source)
 identity={"artifactId":int(aid),"artifactDigest":d,"artifactName":f"e2e-current-native-macos-sealed-{source['run']}-attempt-1","manifestSha256":m,"source":source}
 if cross_reuse(e):need(identity==CROSS_UPLOAD,"wrong exact cross-successor sealed upload")
 return identity
def verify_manifest(m,source,fixture,e):
 need(set(m)=={"schemaVersion","producerSource","producerJob","profileRoot","compiledProfilePath","runtime","build","macho","files","productionPackage","historicalAdmission","nativeLaunch"} and m["schemaVersion"]==1 and m["producerSource"]==source and m["producerJob"]==PRODUCER and m["profileRoot"]==str(fixture) and m["compiledProfilePath"]==str(fixture/"profile") and m["productionPackage"] is False and m["historicalAdmission"] is False and m["nativeLaunch"] is False,"wrong immutable Mac manifest scope/profile")
 need(m["runtime"]==runtime() and m["runtime"]["arch"]=="x86_64","wrong exact Mac runtime; no launch")
 need(set(m["build"])=={"rustc","cargo","pnpm","cargoLockSha","pnpmLockSha","overlayCargoLockSha","overlayPnpmLockSha"} and set(m["macho"])=={"arch","dependencies","rpaths","signature"} and m["macho"]["arch"]=="x86_64","wrong exact Mac build/Mach-O metadata")
 need(m["build"]["cargoLockSha"]==sha((ROOT/"src-tauri/Cargo.lock").read_bytes()) and m["build"]["pnpmLockSha"]==m["build"]["overlayPnpmLockSha"]==sha((ROOT/"pnpm-lock.yaml").read_bytes()) and m["build"]["overlayCargoLockSha"]==m["files"]["instrumented-Cargo.lock"]["sha256"],"wrong prior build inputs")
 need(set(m["files"])==set(MEMBERS) and all(set(v)=={"sha256","size"} and DIGEST.fullmatch(v["sha256"]) and type(v["size"]) is int and 0<v["size"]<=(MAX_APP if n=="gitdesktop" else MAX_MEMBER) for n,v in m["files"].items()),"wrong exact Mac manifest file roster")
def bind(e):
 check_no_auth(e);source=scope(e,PRODUCER);_,fixture,bundle,_,_=paths(e,source);private_dir(bundle)
 identity=upload_identity(e,source);p=bundle/"manifest.json";raw=read_small(p,0o400);need(sha(raw)==identity["manifestSha256"],"wrong exact producer manifest")
 m=json.loads(raw);verify_manifest(m,source,fixture,e)
 need(set(x.name for x in bundle.iterdir())==set(MEMBERS)|{"manifest.json"},"wrong exact producer sealed roster")
 for n,pin in m["files"].items():need(content_pin(file_record(bundle/n,MAX_APP if n=="gitdesktop" else MAX_MEMBER,0o400))==pin,"wrong exact producer sealed bytes")
 print(json.dumps(identity,sort_keys=True))
def module(name,path,digest):
 p=ROOT/path;need(p.resolve(strict=True)==p and sha(p.read_bytes())==digest,"wrong exact approved helper")
 spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def verify_upload(e,source,get,logs,api,old):
 identity=upload_identity(e,source);source=producer_source(e,source);run=source["run"];ctx={"run":run,"attempt":1,"head":source["prHead"],"source":source["sourceSha"]}
 r=json.loads(get(f"actions/runs/{run}"))
 need(r["id"]==run and r["run_attempt"]==consumer_attempt(e,CONSUMER) and r["head_sha"]==source["prHead"] and r["head_branch"]==BRANCH and r["event"]=="pull_request" and r["path"].split("@")[0]==".github/workflows/e2e-regression.yml" and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong actual producer workflow")
 jobs=api.listed(get,f"actions/runs/{run}/attempts/1/jobs","jobs");job=api.exact_one(jobs,PRODUCER,"exact Mac producer")
 api.validate_job(job,PRODUCER,ctx)
 if cross_reuse(e):need(r["status"]=="completed" and r["conclusion"]=="failure" and job["id"]==163013042636,"wrong exact prior completed Mac producer/run")
 for name in ("Build and seal exact Native macOS instrumented App","Upload exact Native macOS seal before GUI","Bind actual early Mac Native upload"):
  rows=[x for x in job["steps"] if x["name"]==name]
  need(len(rows)==1 and rows[0]["status"]=="completed" and rows[0]["conclusion"]=="success","wrong exact Mac producer step")
 raw=logs(f"actions/jobs/{job['id']}/logs").replace(b"\r\n",b"\n");old.checkout_log(raw,source["sourceSha"])
 a=api.exact_one(api.listed(get,f"actions/runs/{run}/artifacts","artifacts"),identity["artifactName"],"exact Mac sealed artifact");b=json.loads(get(f"actions/artifacts/{identity['artifactId']}"))
 info=api.validate_artifact(a,identity["artifactName"],ctx)
 need(info==api.validate_artifact(b,identity["artifactName"],ctx) and info["artifactId"]==identity["artifactId"] and info["sha256"]==identity["artifactDigest"] and info["metadataSize"]<=MAX_ARCHIVE and a["workflow_run"]["head_repository_id"]==b["workflow_run"]["head_repository_id"]==REPO_ID,"wrong exact actual Mac upload metadata")
 old.upload(raw,identity["artifactName"],identity["artifactId"],info["metadataSize"],identity["artifactDigest"])
 lines=[re.sub(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z ","",x) for x in raw.decode("utf8","strict").splitlines()]
 need(lines.count("manifest_sha256="+identity["manifestSha256"])==1 and [json.loads(x) for x in lines if x.startswith('{"artifactDigest": ') and '"artifactName":' in x]==[identity],"wrong exact actual Mac manifest/upload bind log")
 if cross_reuse(e):need(info["metadataSize"]==29092227 and len(raw)==254830 and sha(raw)==CROSS_PRODUCER_LOG,"wrong exact prior Mac producer log/size")
 return {**identity,"size":info["metadataSize"],"producerJobId":job["id"],"producerLogSha256":sha(raw)}
def download(e):
 source=scope(e,CONSUMER);temp,fixture,bundle,archive,receipt=paths(e,source)
 api=module("api",API,API_SHA);old=module("old",OLD,OLD_SHA)
 proof=verify_upload(e,source,api.metadata_get,api.read_upload_job_log,api,old)
 env={k:v for k,v in os.environ.items() if k not in ("GH_DEBUG","DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
 need(not archive.exists() and not archive.is_symlink() and not receipt.exists() and not receipt.is_symlink(),"existing Mac download forbidden")
 p=subprocess.Popen(["gh","api","--method","GET",f"repos/{REPO}/actions/artifacts/{proof['artifactId']}/zip"],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=env)
 n=0;h=hashlib.sha256();deadline=time.monotonic()+180
 try:
  with archive.open("xb") as out,selectors.DefaultSelector() as sel:
   sel.register(p.stdout,selectors.EVENT_READ)
   while True:
    timeout=deadline-time.monotonic();need(timeout>0 and sel.select(timeout),"Mac sealed archive GET timed out")
    b=os.read(p.stdout.fileno(),min(1024*1024,proof["size"]+1-n))
    if not b:break
    n+=len(b);need(n<=proof["size"],"Mac sealed archive exceeded exact pin");h.update(b);out.write(b)
  need(p.wait(timeout=max(1,deadline-time.monotonic()))==0 and n==proof["size"] and h.hexdigest()==proof["artifactDigest"],"wrong actual Mac sealed archive bytes")
  archive.chmod(0o400);need(content_pin(file_record(archive,MAX_ARCHIVE,0o400))=={"sha256":proof["artifactDigest"],"size":proof["size"]},"wrong held Mac archive")
  atomic(receipt,json_bytes(proof));print(json.dumps(proof,sort_keys=True))
 except BaseException:
  if archive.is_file() and not archive.is_symlink():archive.unlink()
  raise
 finally:
  if p.poll() is None:p.kill();p.wait()
  p.stdout.close()
def archive_manifest(z,proof):
 rows=z.infolist();need(set(z.namelist())==set(MEMBERS)|{"manifest.json"} and len(rows)==len(set(z.namelist()))==6 and all(not x.is_dir() and x.create_system==3 and stat.S_ISREG(x.external_attr>>16) and stat.S_IMODE(x.external_attr>>16)==0o400 and 0<x.file_size<=(MAX_APP if x.filename=="gitdesktop" else MAX_MEMBER) for x in rows) and z.testzip() is None,"wrong exact Mac sealed ZIP roster/modes/CRC")
 raw=z.read("manifest.json");need(sha(raw)==proof["manifestSha256"],"wrong exact Mac sealed manifest digest")
 return json.loads(raw)
def stage(e):
 check_no_auth(e);source=scope(e,CONSUMER);temp,fixture,bundle,archive,receipt=paths(e,source)
 private=upload_identity(e,source);need(stat.S_IMODE(receipt.lstat().st_mode)==0o400,"wrong exact Mac upload receipt mode")
 proof=json.loads(read_small(receipt,0o400))
 need(all(proof[k]==v for k,v in private.items()) and type(proof["producerJobId"]) is int and DIGEST.fullmatch(proof["producerLogSha256"]),"wrong actual prior Mac upload receipt")
 need(content_pin(file_record(archive,MAX_ARCHIVE,0o400))=={"sha256":proof["artifactDigest"],"size":proof["size"]},"wrong held exact Mac archive")
 out=pathlib.Path(e["GE_E2E_OUTPUT_DIR"]);need(out.parent==temp and out.name=="ge-native-mac-evidence","wrong exact Mac consumer evidence root");private_dir(out)
 with zipfile.ZipFile(archive) as z:
  m=archive_manifest(z,proof);verify_manifest(m,producer_source(e,source),fixture,e)
  verify_config(z.read("test-config.json"),fixture);verify_instrumentation(z.read("test-instrumentation.json"),z.read("test-instrumentation.patch"),z.read("instrumented-Cargo.lock"),producer_source(e,source))
  for name,pin in m["files"].items():
   need(z.getinfo(name).file_size==pin["size"],"wrong archive member size")
   with z.open(name) as f:need(hashlib.file_digest(f,"sha256").hexdigest()==pin["sha256"],"wrong archive member digest")
  need(not fixture.exists() and not fixture.is_symlink(),"compiled Mac profile root must be absent")
  fixture.mkdir(mode=0o700);private_dir(fixture)
  created=[]
  try:
   for name in ("profile","home"):(fixture/name).mkdir(mode=0o700)
   for name,pin in m["files"].items():
    dest=fixture/name if name in ("gitdesktop","test-config.json") else out/name
    with z.open(name) as f,dest.open("xb") as d:
     created.append(dest);shutil.copyfileobj(f,d,1024*1024)
    mode=0o500 if name=="gitdesktop" else 0o400;dest.chmod(mode)
    need(content_pin(file_record(dest,MAX_APP if name=="gitdesktop" else MAX_MEMBER,mode))==pin,"wrong staged Mac binary/config/instrumentation bytes")
   need(macho(fixture/"gitdesktop")==m["macho"] and runtime()==m["runtime"],"wrong staged native Mac runtime or Mach-O")
   held=held_roster(fixture,out)
   atomic(out/"current-mac-sealed-stage.json",json_bytes({"source":source,"consumerAttempt":consumer_attempt(e,CONSUMER),"upload":proof,"manifest":m,"held":held,"stageOnly":True,"nativeLaunch":False}))
  except BaseException:
   # No app has been launched; clean only our freshly created private files.
   for dest in created:
    if dest.parent==out and dest.is_file() and not dest.is_symlink():dest.unlink()
   private_dir(fixture);shutil.rmtree(fixture)
   raise
 print(str(fixture))
def held_roster(fixture,out):
 return {n:file_record(fixture/n if n in ("gitdesktop","test-config.json") else out/n,MAX_APP if n=="gitdesktop" else MAX_MEMBER,0o500 if n=="gitdesktop" else 0o400) for n in MEMBERS}
def verify_held(prior,source,attempt,held):
 need(prior["source"]==source and prior["consumerAttempt"]==attempt and prior["stageOnly"] is True and prior["nativeLaunch"] is False and set(held)==set(MEMBERS) and prior["held"]==held,"private staged Mac executable/config/instrumentation changed")
 return {"source":source,"consumerAttempt":attempt,"held":held,"privateStageUnchanged":True}
def assert_stage(e):
 check_no_auth(e);source=scope(e,CONSUMER);_,fixture,_,_,_=paths(e,source)
 out=pathlib.Path(e["GE_E2E_OUTPUT_DIR"]);p=out/"current-mac-sealed-stage.json";prior=json.loads(read_small(p,0o400))
 need(prior["manifest"]["runtime"]==runtime(),"native Mac host runtime changed after launch")
 print(json.dumps(verify_held(prior,source,consumer_attempt(e,CONSUMER),held_roster(fixture,out)),sort_keys=True))
def pid_identity(pid,e):
 need(re.fullmatch(r"[1-9][0-9]{0,9}",pid) is not None,"wrong exact native process")
 source=scope(e,CONSUMER);_,fixture,_,_,_=paths(e,source)
 lib=ctypes.CDLL("/usr/lib/libproc.dylib");lib.proc_pidpath.argtypes=[ctypes.c_int,ctypes.c_void_p,ctypes.c_uint32];lib.proc_pidpath.restype=ctypes.c_int
 b=ctypes.create_string_buffer(4096);need(lib.proc_pidpath(int(pid),b,len(b))>0 and pathlib.Path(b.value.decode("utf8","strict")).resolve(strict=True)==fixture/"gitdesktop","wrong actual Mac app process executable")
 uid=command("/bin/ps","-p",pid,"-o","uid=");start=command("/bin/ps","-p",pid,"-o","lstart=")
 need(uid==str(os.getuid()) and bool(start),"wrong actual native Mac process uid/start identity")
 row={"pid":int(pid),"uid":int(uid),"start":start,"exe":str(fixture/"gitdesktop"),"source":source,"consumerAttempt":consumer_attempt(e,CONSUMER),"sha256":file_record(fixture/"gitdesktop",MAX_APP,0o500)["sha256"]}
 if cross_reuse(e):row["producerSource"]=producer_source(e,source)
 return row
def pid_verify(pid,proof,e):
 out=pathlib.Path(e["GE_E2E_OUTPUT_DIR"]);p=pathlib.Path(proof)
 need(p.parent==out and p.name in (("actual-process-continuation.json",) if cross_reuse(e) else ("actual-process-fresh.json","actual-process-seeded.json")),"wrong exact Mac process proof path")
 previous=json.loads(read_small(p,0o600));need(previous==pid_identity(pid,e),"native Mac process identity changed")
def verify_result_rows(stage,pre,post,cleanup,process,reports,instrumentation,source,attempt,fixture,identity):
 m=stage["manifest"];need(stage["source"]==source and stage["consumerAttempt"]==attempt and stage["upload"]["source"]==source and all(stage["upload"][k]==v for k,v in identity.items()) and m["producerSource"]==source and post==verify_held(stage,source,attempt,stage["held"]) and cleanup=={"removedExactFixture":True,"childExitCode":0},"wrong exact Mac stage/cleanup proof")
 expected_held=verify_held(stage,source,attempt,stage["held"])
 need(pre=={"fresh":expected_held,"seeded":expected_held},"wrong exact per-launch Mac pre-stage receipts")
 for n,pin in m["files"].items():need(content_pin(stage["held"][n])==pin and stage["held"][n]["mode"]==("0500" if n=="gitdesktop" else "0400"),"wrong exact held Mac manifest member binding")
 app=m["files"]["gitdesktop"]["sha256"]
 need(set(process)==set(reports)=={"fresh","seeded"},"wrong exact Mac phase roster")
 for phase,count in (("fresh",1),("seeded",18)):
  proc=process[phase];r=reports[phase]
  need(proc["source"]==source and proc["consumerAttempt"]==attempt and proc["exe"]==str(fixture/"gitdesktop") and proc["sha256"]==app and type(proc["pid"]) is int and proc["pid"]>0 and type(proc["uid"]) is int and proc["uid"]>0 and isinstance(proc["start"],str) and bool(proc["start"]),"wrong actual Mac process phase identity")
  need(r["schemaVersion"]==1 and r["platform"]=="macos" and r["layer"]=="native" and r["phase"]==phase and r["sourceSha"]==source["sourceSha"] and r["sourceTree"]==source["sourceTree"] and r["githubRunId"]==str(source["run"]) and r["outcome"]=="subchecks-passed" and r["runtimeMacDataStoreIdentityApplied"] is True and r["instrumentation"]==instrumentation and r["nativePicker"]=="not-tested","wrong exact native Mac phase/source")
  expected_ids=["GE-APP-001"] if phase=="fresh" else ["GE-REP-001"]+["GE-GIT-001"]*3+["GE-GIT-004"]*4+["GE-WT-001"]+["GE-WT-002"]*2+["GE-GIT-003"]*3+["GE-GIT-002"]*4
  need(r["sourceIdentity"]["sourceSha"]==source["sourceSha"] and r["sourceIdentity"]["sourceTree"]==source["sourceTree"] and r["sourceIdentity"]["productEquivalent"] is False and r["sourceIdentity"]["releaseVerified"] is False and len(r["checks"])==count and [x["id"] for x in r["checks"]]==expected_ids and all(x["result"]=="passed" and isinstance(x["details"],dict) for x in r["checks"]),"wrong exact native Mac phase check roster")
 need((process["fresh"]["pid"],process["fresh"]["start"])!=(process["seeded"]["pid"],process["seeded"]["start"]),"Mac phases did not use separate actual app processes")
 return {"macosRecoveryVerified":True,"producerSource":source,"consumerAttempt":attempt,"appSha256":app,"manifestSha256":identity["manifestSha256"],"freshChecks":1,"seededChecks":18,"nativeLaunchCount":2,"nativePicker":"not-tested","physicalDevice":False,"arm64Runtime":False,"productionPackage":False,"historicalAdmission":False}
CROSS_FIXTURE={"setupOnly":True,"priorRowsCredited":False,"head":"ef8877d7321df8e9a8ba5fe11dd31daae9fa7250","tree":"942bfc1855f0a2bfe7e278d7756d7149da45057d","parent":"cadfe9e5698cb32c80f037811533b793f3404403","branch":"main","file":"base\nchanged\n","clean":True,"noRemote":True,"noStash":True,"primaryOnly":True,"exactActiveRepo":True}
CROSS_REMAINING=["GE-WT-001"]+["GE-WT-002"]*2+["GE-GIT-003"]*3+["GE-GIT-002"]*4
def verify_continuation_rows(stage,pre,post,cleanup,proc,r,instrumentation,source,attempt,fixture,identity):
 m=stage["manifest"];need(stage["source"]==source and stage["consumerAttempt"]==attempt==1 and identity==CROSS_UPLOAD and all(stage["upload"][k]==v for k,v in identity.items()) and stage["upload"]["producerJobId"]==163013042636 and stage["upload"]["producerLogSha256"]==CROSS_PRODUCER_LOG and stage["upload"]["size"]==29092227 and m["producerSource"]==CROSS_PRODUCER,"wrong cross-successor stage/producer identity")
 expected=verify_held(stage,source,attempt,stage["held"])
 need(pre==post==expected and cleanup=={"removedExactFixture":True,"childExitCode":0},"wrong exact continuation pre/post stage or cleanup")
 for n,pin in m["files"].items():need(content_pin(stage["held"][n])==pin and stage["held"][n]["mode"]==("0500" if n=="gitdesktop" else "0400"),"wrong exact continuation held manifest member")
 app=m["files"]["gitdesktop"]["sha256"]
 need(proc["source"]==source and proc["producerSource"]==CROSS_PRODUCER and proc["consumerAttempt"]==1 and proc["exe"]==str(fixture/"gitdesktop") and proc["sha256"]==app and type(proc["pid"]) is int and proc["pid"]>0 and type(proc["uid"]) is int and proc["uid"]>0 and isinstance(proc["start"],str) and bool(proc["start"]),"wrong actual continuation Mac process")
 need(r["schemaVersion"]==1 and r["platform"]=="macos" and r["layer"]=="native" and r["phase"]=="continuation" and r["sourceSha"]==source["sourceSha"] and r["sourceTree"]==source["sourceTree"] and r["githubRunId"]==str(source["run"]) and r["producerSource"]==CROSS_PRODUCER and r["fixtureEquivalent"]==CROSS_FIXTURE and r["outcome"]=="subchecks-passed" and r["runtimeMacDataStoreIdentityApplied"] is True and r["instrumentation"]==instrumentation and r["nativePicker"]=="not-tested","wrong actual continuation fixture/source")
 need(r["sourceIdentity"]["sourceSha"]==source["sourceSha"] and r["sourceIdentity"]["sourceTree"]==source["sourceTree"] and r["sourceIdentity"]["productEquivalent"] is False and r["sourceIdentity"]["releaseVerified"] is False and [x["id"] for x in r["checks"]]==CROSS_REMAINING and all(x["result"]=="passed" and isinstance(x["details"],dict) for x in r["checks"]),"wrong exact remaining ten Mac checks")
 return {"macosRecoveryVerified":True,"producerSource":CROSS_PRODUCER,"consumerSource":source,"consumerAttempt":1,"appSha256":app,"manifestSha256":identity["manifestSha256"],"retainedPriorChecks":9,"retainedPriorEvidenceSha256":CROSS_PRIOR_EVIDENCE,"newChecks":10,"combinedChecks":19,"nativeLaunchCount":1,"nativePicker":"not-tested","physicalDevice":False,"arm64Runtime":False,"productionPackage":False,"historicalAdmission":False}
def verify_result(e):
 check_no_auth(e);source=scope(e,CONSUMER);temp,fixture,_,_,_=paths(e,source)
 need(not fixture.exists() and not fixture.is_symlink(),"Mac consumer fixture not removed")
 out=temp/"ge-native-mac-evidence";private_dir(out)
 def load(name,mode=0o600):return json.loads(read_small(out/name,mode))
 stage=load("current-mac-sealed-stage.json",0o400);post=load("current-mac-post-stage.json");cleanup=load("current-mac-cleanup.json")
 identity=upload_identity(e,source);verify_manifest(stage["manifest"],producer_source(e,source),fixture,e)
 need(content_pin(file_record(out/"test-config.json",MAX_MEMBER))==stage["manifest"]["files"]["test-config.json"],"wrong copied exact compiled config evidence")
 instrumentation=load("test-instrumentation.json",0o400)
 if cross_reuse(e):
  result=verify_continuation_rows(stage,load("current-mac-pre-continuation.json"),post,cleanup,load("actual-process-continuation.json"),load("native-continuation-case-evidence.json"),instrumentation,source,consumer_attempt(e,CONSUMER),fixture,identity)
 else:
  pre={phase:load("current-mac-pre-"+phase+".json") for phase in ("fresh","seeded")}
  process={phase:load("actual-process-"+phase+".json") for phase in ("fresh","seeded")}
  reports={phase:load("native-"+phase+"-case-evidence.json") for phase in ("fresh","seeded")}
  result=verify_result_rows(stage,pre,post,cleanup,process,reports,instrumentation,source,consumer_attempt(e,CONSUMER),fixture,identity)
 atomic(out/"current-mac-recovery-verified.json",json_bytes(result));print(json.dumps(result,sort_keys=True));write_output("macos_recovery_verified","true")
def main():
 os.umask(0o077)
 e=os.environ;args=sys.argv[1:]
 if args==["root"]:
  source=scope(e,PRODUCER);print(paths(e,source)[1])
 elif args==["seal"]:seal(e)
 elif args==["bind"]:bind(e)
 elif args==["download"]:download(e)
 elif args==["stage"]:stage(e)
 elif args==["assert-stage"]:assert_stage(e)
 elif args==["verify-result"]:verify_result(e)
 elif len(args)==2 and args[0]=="pid":print(json.dumps(pid_identity(args[1],e),sort_keys=True))
 elif len(args)==3 and args[0]=="pid-verify":pid_verify(args[1],args[2],e)
 else:raise ValueError("wrong exact Mac recovery command")
if __name__=="__main__":main()
