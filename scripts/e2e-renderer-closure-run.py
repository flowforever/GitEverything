"""Exact two additional Renderer source tests; one fixture build per source, no app build."""
import hashlib,json,os,pathlib,re,subprocess,sys,tempfile,signal,time,shutil,zipfile,stat,io,importlib.util
ROOT=pathlib.Path(__file__).resolve().parent.parent
MANIFEST="test/e2e/catalog/renderer-closure-group.json"
RUNNER="scripts/e2e-renderer-closure-run.py"
TEST="scripts/e2e-renderer-closure-run.test.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
MANIFEST_SHA="238eb38d0c1a8266fe779b2183647e01ed41dd15a4b3295f28dcfafdbdc78a7f"
WORKFLOW_SHA="637f663004cc9d6b3b2e7edd5238d0de59955001cfa40a3f0b3baca3b6a3d7b1"
TEST_SHA="4bfa68b26b997361af0eef88ba1ff7d33ea01ffdb27064972e6a13c7ccedf7ea"
CURRENT="a1a6927d75348ce0a128859a5e9cdd9c2df13cbc";CURRENT_TREE="9a670c2f1fd7ccd627e0ed9ae204574074628e45"
PREVIOUS="f5e25781d9966a60350228ee723d9c3a46ec45ca";PREVIOUS_TREE="aa25e7b81fd9242fd9bf901fe926066322a2e9dd"
FIRST="db02cac5804e797adc6eaa3a820cbc8886b5d5fd";FIRST_TREE="b6dd218cd44c901a3348c2a1541a167c12329c2e"
PRIOR_RUN=52466726343
PRIOR={"frozen":(18121711915,162308594926,282251,"888548721f0db917c0b536a26bd12c9aa8516931bf247eb57b0cad7defd7389e","8ac910887f7e9bd718ba5e16722ec92ea443af63e25ac7984fb36612a1304588"),"current":(18120554988,162308594852,282283,"e6b6e19a865a1bff8a63ee0532fe0790e6fbde24fd86a99b6b026f3448289844","e97d52232ae53b1a3f44c6cc518d7b857f5a34b2c84acbc6b444374afa7c1c5f")}
PRIMITIVE="scripts/e2e-historical-proof-primitives.py"
PRIMITIVE_SHA="8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520";FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
TEST_TREE="59e9066b10a4405132f4c968ae2f58f566a6a3a4"
REPO="flowforever/GitEverything";BRANCH="refs/heads/test/e2e-renderer-closure-group"
FILES={f"test/{d}/{n}" for d in ("accessibility-zoom-browser","config-concurrent-renderer") for n in ("check.mjs","fixture.html","fixture.tsx")}|{"scripts/e2e-renderer-chrome-ready.mjs"}
def req(v,msg):
 if not v:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(repo,*args,env=None):return subprocess.check_output(["git","-C",str(repo),*args],env=env,timeout=60)
def text(repo,*args):return git(repo,*args).decode().strip()
def plan(raw):
 req(sha(raw)==MANIFEST_SHA,"changed exact reviewed manifest")
 p=json.loads(raw)
 req(p["current"]==CURRENT and p["currentTree"]==CURRENT_TREE and p["frozen"]==FROZEN and p["frozenTree"]==FROZEN_TREE and p["currentTestTree"]==TEST_TREE and p["branch"]==BRANCH.removeprefix("refs/heads/") and p["profile"]=="refactor-baseline","wrong exact source manifest")
 req(set(p["testFiles"])==FILES and p["proposedRendererCells"]==["GE-NAT-008/renderer-e2e/linux"] and p["supplementalOnly"]==["GE-NAT-006/renderer-e2e/linux"] and p["candidateOnly"] is True and all(p[k] is False for k in ("caseAdmitted","nativeCredit","physicalCredit","appBuild","signedCredit","performanceCredit")),"wrong exact test scope")
 return p
def blob(repo,ref,path):
 e=git(repo,"ls-tree","-z",ref,"--",path)
 m=re.fullmatch(rb"100644 blob ([a-f0-9]{40})\t([^\0]+)\0",e)
 req(m is not None and m[2].decode()==path,"wrong exact regular source")
 return m[1].decode()
def reconstructed(repo,head):
 with tempfile.TemporaryDirectory(prefix="ge-renderer-tree-") as td:
  e=dict(os.environ,GIT_INDEX_FILE=str(pathlib.Path(td)/"index"))
  git(repo,"read-tree",CURRENT_TREE,env=e)
  for path in sorted(FILES):git(repo,"update-index","--add","--cacheinfo","100644",blob(repo,head,path),path,env=e)
  return git(repo,"write-tree",env=e).decode().strip()
def check_bytes(root,head):
 p=plan(git(root,"show",head+":"+MANIFEST))
 req(reconstructed(root,head)==TEST_TREE,"changed actual six-test source tree")
 for name,digest in p["testFiles"].items():
  raw=git(root,"cat-file","blob",blob(root,head,name))
  req(sha(raw)==digest and (root/name).read_bytes()==raw,"changed exact test bytes "+name)
 raw=git(root,"show",head+":"+WORKFLOW)
 normalized,n=re.subn(rb'(?m)^  GE_RENDERER_RUNNER_SHA: "[a-f0-9]{64}"$',b'  GE_RENDERER_RUNNER_SHA: "'+b'0'*64+b'"',raw)
 req(n==1 and sha(normalized)==WORKFLOW_SHA,"changed exact workflow")
 runner=git(root,"show",head+":"+RUNNER)
 test=git(root,"show",head+":"+TEST)
 req(sha(runner)==os.environ.get("GE_RENDERER_RUNNER_SHA") and ('  GE_RENDERER_RUNNER_SHA: "'+sha(runner)+'"').encode() in raw and sha(test)==TEST_SHA,"changed exact control files")
 for path in (WORKFLOW,RUNNER,TEST,MANIFEST):req((root/path).read_bytes()==git(root,"cat-file","blob",blob(root,head,path)),"dirty control file")
 return p
def gate():
 e=os.environ
 req(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")==BRANCH and e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+BRANCH and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong hosted route")
 event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text())
 req(event.get("repository",{}).get("id")==1460836179 and event.get("inputs")=={"profile":"refactor-baseline"} and event.get("ref") in (BRANCH,BRANCH.removeprefix("refs/heads/")),"wrong event profile/ref")
 head=text(ROOT,"rev-parse","HEAD");tree=text(ROOT,"rev-parse","HEAD^{tree}")
 req(head==e.get("GITHUB_SHA")==e.get("GITHUB_WORKFLOW_SHA") and text(ROOT,"show","-s","--format=%P",head)==PREVIOUS and text(ROOT,"rev-parse",PREVIOUS+"^{tree}")==PREVIOUS_TREE and text(ROOT,"rev-parse",CURRENT+"^{tree}")==CURRENT_TREE and text(ROOT,"rev-parse",FROZEN+"^{tree}")==FROZEN_TREE and not text(ROOT,"status","--porcelain","--untracked-files=all"),"wrong exact parent/source/dirty")
 req(text(ROOT,"show","-s","--format=%P",PREVIOUS)==FIRST and text(ROOT,"rev-parse",FIRST+"^{tree}")==FIRST_TREE and text(ROOT,"show","-s","--format=%P",FIRST)==CURRENT and set(text(ROOT,"diff","--name-only","--no-renames",CURRENT,head).splitlines())==FILES|{WORKFLOW,RUNNER,TEST,MANIFEST},"foreign changes")
 req(set(text(ROOT,"diff","--name-only","--no-renames",PREVIOUS,head).splitlines())=={WORKFLOW,RUNNER,TEST,MANIFEST,"test/accessibility-zoom-browser/check.mjs","test/config-concurrent-renderer/check.mjs"},"non-consumer correction")
 return head,tree,check_bytes(ROOT,head)
def proc_identity(pid):
 try:
  raw=pathlib.Path(f"/proc/{pid}/stat").read_text()
  fields=raw[raw.rindex(")")+2:].split()
  return {"pid":pid,"state":fields[0],"pgid":int(fields[2]),"sid":int(fields[3]),"start":int(fields[19])}
 except (FileNotFoundError,ProcessLookupError):return None
def group_members(pid):
 rows=[]
 for d in pathlib.Path("/proc").iterdir():
  if not d.name.isdecimal():continue
  x=proc_identity(int(d.name))
  if x and (x["pgid"]==pid or x["sid"]==pid):rows.append(x)
 return rows
def group_empty(pid,seconds=4):
 end=time.monotonic()+seconds
 while True:
  if not group_members(pid):return True
  if time.monotonic()>=end:return False
  time.sleep(.05)
def exact_live_owner(identity):
 x=proc_identity(identity["pid"])
 return x is not None and x["state"]!="Z" and all(x[k]==identity[k] for k in ("pid","pgid","sid","start"))
def signal_owned(identity,sig):
 req(exact_live_owner(identity),"owned leader retired before signal")
 os.killpg(identity["pgid"],sig)
def run(args,cwd,env,log,timeout):
 # Isolate the complete fixture/child group, not merely Node's parent process.
 # Never signal a retired/reused leader. Fail closed if a group persists.
 receipt={"phase":log.name,"owner":None,"timeout":False,"groupRetired":False,"exitCode":None}
 primary=None
 with log.open("xb") as f:
  proc=subprocess.Popen(args,cwd=cwd,env=env,stdout=f,stderr=subprocess.STDOUT,start_new_session=True)
  owner=proc_identity(proc.pid)
  try:
   req(owner is not None and owner["pgid"]==owner["sid"]==proc.pid,"wrong exact owned group")
   receipt["owner"]={k:owner[k] for k in ("pid","pgid","sid","start")}
   try:receipt["exitCode"]=proc.wait(timeout=timeout)
   except subprocess.TimeoutExpired:
    receipt["timeout"]=True
    if exact_live_owner(owner):
     signal_owned(owner,signal.SIGTERM)
     try:receipt["exitCode"]=proc.wait(timeout=3)
     except subprocess.TimeoutExpired:
      if exact_live_owner(owner):signal_owned(owner,signal.SIGKILL)
      receipt["exitCode"]=proc.wait(timeout=3)
    raise RuntimeError("actual phase timed out "+log.name)
   req(receipt["exitCode"]==0,"actual explicit phase failed "+log.name)
  except BaseException as error:primary=error
  finally:
   if owner is not None and owner["pgid"]==owner["sid"]==proc.pid:
    # Poll/reap only our exact child. Never signal if leader has retired.
    try:
     proc.poll()
     receipt["groupRetired"]=group_empty(proc.pid)
    except Exception as cleanup_error:receipt["cleanupErrorType"]=type(cleanup_error).__name__
   receipt["primaryErrorType"]=type(primary).__name__ if primary else None
   with log.with_suffix(log.suffix+".cleanup.json").open("x") as out:json.dump(receipt,out,sort_keys=True)
  if primary:raise primary
  req(receipt["groupRetired"],"owned process group not fully retired "+log.name)
def markers(logs,p):
 actual=[]
 for log in logs:
  lines=log.read_text().splitlines()
  actual.extend(json.loads(x.removeprefix("GE_RENDERER_CHECK ")) for x in lines if x.startswith("GE_RENDERER_CHECK "))
 req(actual==p["markers"],"wrong actual two-marker roster")
 return actual
def exact_retained_metadata(mode):
 aid,jid,size,digest,inner=PRIOR[mode]
 req(sha((ROOT/PRIMITIVE).read_bytes())==PRIMITIVE_SHA,"changed read-only authenticated transport")
 spec=importlib.util.spec_from_file_location("exact_history",ROOT/PRIMITIVE);h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
 get=h.github_get
 run=json.loads(get(f"actions/runs/{PRIOR_RUN}"));commit=json.loads(get("git/commits/"+PREVIOUS))
 req(run["id"]==PRIOR_RUN and run["run_attempt"]==1 and run["head_sha"]==PREVIOUS and run["head_branch"]==BRANCH.removeprefix("refs/heads/") and run["event"]=="workflow_dispatch" and run["path"].split("@")[0]==WORKFLOW and run["repository"]["id"]==run["head_repository"]["id"]==1460836179 and run["status"]=="completed" and run["conclusion"]=="failure","wrong prior actual workflow")
 req(commit["sha"]==PREVIOUS and commit["tree"]["sha"]==PREVIOUS_TREE and [x["sha"] for x in commit["parents"]]==[FIRST],"wrong prior source ancestry")
 jobs=h.listed(get,f"actions/runs/{PRIOR_RUN}/attempts/1/jobs","jobs")
 expected={"scope":(162308431548,"success"),"NON-ADMISSION Renderer supplementary (current)":(162308594852,"failure"),"NON-ADMISSION Renderer supplementary (frozen)":(162308594926,"failure"),"aggregate":(162308956732,"failure")}
 req(len(jobs)==4 and {j["name"]:(j["id"],j["conclusion"]) for j in jobs}==expected and all(j["status"]=="completed" and j["head_sha"]==PREVIOUS for j in jobs),"wrong prior actual exact job roster")
 job=next(j for j in jobs if j["id"]==jid)
 req(any(s["name"]=="Exact two new Renderer tests, one fixture build per source, no product build" and s["status"]=="completed" and s["conclusion"]=="failure" for s in job["steps"]) and any(s["name"].startswith("Run actions/upload-artifact@") and s["conclusion"]=="success" for s in job["steps"]),"missing actual failure/retention steps")
 arts=h.listed(get,f"actions/runs/{PRIOR_RUN}/artifacts","artifacts")
 name=f"renderer-closure-{mode}-{PRIOR_RUN}-attempt-1";want={"artifactId":aid,"name":name,"sha256":digest,"metadataSize":size}
 item=h.exact_one(arts,name,"retained fixture");direct=json.loads(get(f"actions/artifacts/{aid}"))
 ctx={"run":PRIOR_RUN,"head":PREVIOUS}
 req(len(arts)==2 and h.validate_artifact(item,name,ctx)==h.validate_artifact(direct,name,ctx)==want and item["workflow_run"]["head_repository_id"]==direct["workflow_run"]["head_repository_id"]==1460836179,"wrong actual retained artifact metadata")
 h.verify_upload_job(get(f"actions/jobs/{jid}/logs"),name,want)
 raw=get(f"actions/artifacts/{aid}/zip")
 req(len(raw)==size and sha(raw)==digest,"wrong exact retained archive bytes")
 return raw
def consume_retained(mode,raw,dist,proof):
 aid,jid,size,digest,inner=PRIOR[mode]
 req(len(raw)==size and sha(raw)==digest,"wrong authoritative retained archive")
 expected={"chrome-preflight.log","chrome-preflight.log.cleanup.json","dependencies.log","dependencies.log.cleanup.json","fixture-build.log","fixture-build.log.cleanup.json","fixture-dist-manifest.json","fixture-dist.zip","nat008.log","nat008.log.cleanup.json"}
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  req(len(z.namelist())==10 and set(z.namelist())==expected and z.testzip() is None,"wrong retained outer ZIP roster/CRC")
  ready=[json.loads(x.removeprefix("OWNED_CHROME_READY ")) for x in z.read("chrome-preflight.log").decode().splitlines() if x.startswith("OWNED_CHROME_READY ")]
  req(len(ready)==1 and all(ready[0][k] is True for k in ("profilePortFile","loopbackVersion","ownedListener")),"prior actual preflight not proven")
  for stage in ("chrome-preflight","dependencies","fixture-build","nat008"):
   c=json.loads(z.read(stage+".log.cleanup.json"))
   req(c["groupRetired"] is True and c["timeout"] is False and c["exitCode"]==(1 if stage=="nat008" else 0),"wrong prior group retirement/exit")
  failure=z.read("nat008.log").decode()
  req("AssertionError [ERR_ASSERTION]: private Chrome profile path too long" in failure and "GE_RENDERER_CHECK " not in failure,"wrong prior exact no-assertion failure")
  m=json.loads(z.read("fixture-dist-manifest.json"));data=z.read("fixture-dist.zip")
  req(m["fixtureOnly"] is True and m["appBuild"] is False and m["sha256"]==inner==sha(data) and m["bytes"]==len(data) and len(data)<=16*1024*1024,"wrong exact fixture inner identity")
 with zipfile.ZipFile(io.BytesIO(data)) as z:
  members=m["members"]
  req(len(z.namelist())==len(members)==12 and set(z.namelist())==set(members) and z.testzip() is None,"wrong fixture inner roster/CRC")
  req({n for n in members if n.endswith(".html")}=={"test/accessibility-zoom-browser/fixture.html","test/config-concurrent-renderer/fixture.html"} and sum(x["size"] for x in members.values())<=16*1024*1024,"foreign HTML or size")
  dist.mkdir()
  for info in z.infolist():
   name=info.filename;path=pathlib.PurePosixPath(name)
   req(not path.is_absolute() and len(path.parts)>=2 and ".." not in path.parts and "." not in path.parts and (path.parts[0] in ("assets","test")) and stat.S_IFMT(info.external_attr>>16)==stat.S_IFREG and not info.is_dir() and info.file_size==members[name]["size"]<=8*1024*1024,"foreign fixture ZIP member")
   b=z.read(info);req(sha(b)==members[name]["sha256"],"fixture member digest mismatch")
   dest=dist.joinpath(*path.parts);dest.parent.mkdir(parents=True,exist_ok=True);req(dest.resolve().is_relative_to(dist),"fixture escape");dest.write_bytes(b)
 receipt={"priorRun":PRIOR_RUN,"priorSource":PREVIOUS,"priorTree":PREVIOUS_TREE,"priorJob":jid,"outerArtifact":aid,"outerSha256":digest,"innerSha256":inner,"fixtureMembers":len(members),"authenticatedPreflight":True,"priorAssertionsPassed":0,"fixtureReused":True,"appBuild":False}
 (proof/"retained-fixture-proof.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
 return receipt
def execute(mode):
 head,tree,p=gate()
 req(head==os.environ.get("EXPECTED_SHA") and tree==os.environ.get("EXPECTED_TREE"),"scope/consumer changed")
 temp=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True);proof=temp/("renderer-closure-proof-"+mode);proof.mkdir()
 target=ROOT if mode=="current" else temp/"ge-renderer-frozen"
 if mode=="frozen":
  git(ROOT,"worktree","add","--detach",str(target),FROZEN)
  for name in sorted(FILES):
   dest=target/name;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(git(ROOT,"show",head+":"+name))
  git(target,"add","--",*sorted(FILES))
 def target_check():
  req({n:sha((target/n).read_bytes()) for n in FILES}==p["testFiles"],"target test bytes changed")
  if mode=="frozen":req(text(target,"rev-parse","HEAD")==FROZEN and set(text(target,"diff","--cached","--name-only").splitlines())==FILES and not text(target,"diff","--name-only") and not text(target,"ls-files","--others","--exclude-standard"),"wrong frozen product/test-only staging")
 target_check()
 private=pathlib.Path(tempfile.mkdtemp(prefix="ge-r-",dir="/tmp"));req(private.is_dir() and not private.is_symlink() and private.stat().st_uid==os.getuid() and stat.S_IMODE(private.stat().st_mode)==0o700 and len(str(private))<=30,"wrong short private Chrome root")
 env={k:v for k,v in os.environ.items() if not re.search(r"TOKEN|API_KEY|SECRET|PASSWORD|SSH_AUTH_SOCK|SIGNING|AUTHORIZATION|CREDENTIAL",k,re.I)}
 for key,sub in (("HOME","home"),("XDG_CONFIG_HOME","config"),("XDG_DATA_HOME","data"),("XDG_CACHE_HOME","cache"),("TMPDIR","tmp")):
  d=private/sub;d.mkdir();env[key]=str(d)
 env.update(GIT_CONFIG_NOSYSTEM="1",GIT_CONFIG_GLOBAL=str(private/"gitconfig"),GIT_ALLOW_PROTOCOL="file",GIT_TERMINAL_PROMPT="0",NO_COLOR="1",FORCE_COLOR="0",CHROME_BIN="/usr/bin/google-chrome")
 pathlib.Path(env["GIT_CONFIG_GLOBAL"]).touch()
 preflight=private/"preflight";preflight.mkdir()
 run(["node","scripts/e2e-renderer-chrome-ready.mjs","--preflight"],target,{**env,"TMPDIR":str(preflight)},proof/"chrome-preflight.log",45)
 req((proof/"chrome-preflight.log").read_text().count("OWNED_CHROME_READY ")==1,"actual Chrome preflight absent")
 shutil.rmtree(preflight)
 dist=private/"fixture-dist"
 fixture=consume_retained(mode,exact_retained_metadata(mode),dist,proof)
 env.update(APPLE_REPO_REUSE="1",APPLE_REPO_FIXTURE_DIST=str(dist))
 logs=[proof/"nat008.log",proof/"nat006.log"]
 for i,(test,log) in enumerate(zip(("accessibility-zoom-browser","config-concurrent-renderer"),logs)):
  scratch=private/("t"+str(i));scratch.mkdir();req(len(str(scratch))<=30,"wrong short test scratch")
  run(["node",f"test/{test}/check.mjs"],target,{**env,"TMPDIR":str(scratch)},log,180)
  cleanup=json.loads(log.with_suffix(log.suffix+".cleanup.json").read_bytes())
  req(cleanup["groupRetired"] is True and cleanup["exitCode"]==0,"fixture cleanup proof unavailable")
  shutil.rmtree(scratch) # only after exact owned group retirement; failure retains private evidence
 actual=markers(logs,p);target_check();gate()
 receipt={"source":FROZEN if mode=="frozen" else CURRENT,"candidate":head,"candidateTree":tree,"mode":mode,"testFiles":p["testFiles"],"reviewedTestTree":TEST_TREE,"manifestSha256":MANIFEST_SHA,"actualMarkers":actual,"fixtureBuildCount":0,"fixtureArchiveSha256":fixture["innerSha256"],"priorFailedSource":PREVIOUS,"retainedFixture":fixture,"dependencyInstall":False,"chromePreflight":True,"priorResultsRerun":False,"caseAdmitted":False,"appBuild":False,"nativeCredit":False,"physicalCredit":False,"signedCredit":False}
 (proof/"result.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
if __name__=="__main__":
 req(sys.argv[1:] in (["scope"],["current"],["frozen"]),"wrong phase")
 if sys.argv[1]=="scope":
  head,tree,_=gate()
  with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
  print(json.dumps({"source":head,"tree":tree,"caseAdmitted":False}))
 else:execute(sys.argv[1])
