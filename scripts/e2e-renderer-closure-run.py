"""Exact two additional Renderer source tests; one fixture build per source, no app build."""
import hashlib,json,os,pathlib,re,subprocess,sys,tempfile,signal,time,shutil,zipfile,stat
ROOT=pathlib.Path(__file__).resolve().parent.parent
MANIFEST="test/e2e/catalog/renderer-closure-group.json"
RUNNER="scripts/e2e-renderer-closure-run.py"
TEST="scripts/e2e-renderer-closure-run.test.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
MANIFEST_SHA="df9402aa3b4a7d13a50fe3c786e0ebafe358ce21033f4ff6ec0fc9ad04560ac6"
WORKFLOW_SHA="1aae2f021b475f7577b0a7284e7498192f22b9e02d6783166325676078a1519c"
TEST_SHA="6cac5b719c2ff6bfbe341454f9d7c3691b1cf6d2eea453c89180e5a10d897c9f"
CURRENT="a1a6927d75348ce0a128859a5e9cdd9c2df13cbc";CURRENT_TREE="9a670c2f1fd7ccd627e0ed9ae204574074628e45"
PREVIOUS="db02cac5804e797adc6eaa3a820cbc8886b5d5fd";PREVIOUS_TREE="b6dd218cd44c901a3348c2a1541a167c12329c2e"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520";FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
TEST_TREE="0d4f51bcc272220fde450cd17454b0ba005834a3"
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
 req(text(ROOT,"show","-s","--format=%P",PREVIOUS)==CURRENT and set(text(ROOT,"diff","--name-only","--no-renames",CURRENT,head).splitlines())==FILES|{WORKFLOW,RUNNER,TEST,MANIFEST},"foreign changes")
 req(set(text(ROOT,"diff","--name-only","--no-renames",PREVIOUS,head).splitlines())=={WORKFLOW,RUNNER,TEST,MANIFEST,"scripts/e2e-renderer-chrome-ready.mjs","test/accessibility-zoom-browser/check.mjs","test/config-concurrent-renderer/check.mjs"},"non-startup correction")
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
def retain_fixture(dist,proof):
 paths=sorted(dist.rglob("*"));members={}
 for p in paths:
  req(not p.is_symlink() and p.resolve().is_relative_to(dist),"fixture symlink or foreign output")
  if p.is_dir():continue
  rel=p.relative_to(dist).as_posix();req(p.is_file() and p.stat().st_size<=8*1024*1024,"unexpected fixture artifact member")
  members[rel]={"size":p.stat().st_size,"sha256":sha(p.read_bytes())}
 req(set(k for k in members if k.endswith(".html"))=={"test/accessibility-zoom-browser/fixture.html","test/config-concurrent-renderer/fixture.html"} and len(members)<=128 and sum(x["size"] for x in members.values())<=16*1024*1024,"fixture artifact scope exceeds bounds")
 archive=proof/"fixture-dist.zip"
 with zipfile.ZipFile(archive,"x",compression=zipfile.ZIP_DEFLATED) as z:
  for rel,row in members.items():
   raw=(dist/rel).read_bytes();req(len(raw)==row["size"] and sha(raw)==row["sha256"],"fixture output changed")
   info=zipfile.ZipInfo(rel);info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16;z.writestr(info,raw)
 with zipfile.ZipFile(archive) as z:req(z.testzip() is None and set(z.namelist())==set(members),"fixture archive CRC/roster")
 result={"sha256":sha(archive.read_bytes()),"bytes":archive.stat().st_size,"members":members,"fixtureOnly":True,"appBuild":False}
 (proof/"fixture-dist-manifest.json").write_text(json.dumps(result,sort_keys=True,indent=2)+"\n")
 return result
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
 run(["pnpm","install","--frozen-lockfile"],target,env,proof/"dependencies.log",900)
 dist=private/"fixture-dist"
 # Exactly two fixture HTML entries in one Vite graph; never production index.html.
 code="""import {build} from 'vite';import path from 'node:path';await build({base:'./',build:{outDir:process.env.GE_FIXTURE_DIST,emptyOutDir:true,copyPublicDir:false,rolldownOptions:{input:{main:path.resolve('test/accessibility-zoom-browser/fixture.html'),tray:path.resolve('test/config-concurrent-renderer/fixture.html')}}}});"""
 env.update(GE_FIXTURE_DIST=str(dist))
 run(["node","--input-type=module","-e",code],target,env,proof/"fixture-build.log",600)
 req((dist/"test/accessibility-zoom-browser/fixture.html").is_file() and (dist/"test/config-concurrent-renderer/fixture.html").is_file() and not (dist/"index.html").exists() and not (dist/"tray-popover.html").exists(),"wrong fixture graph")
 fixture=retain_fixture(dist,proof)
 env.update(APPLE_REPO_REUSE="1",APPLE_REPO_FIXTURE_DIST=str(dist))
 logs=[proof/"nat008.log",proof/"nat006.log"]
 for test,log in zip(("accessibility-zoom-browser","config-concurrent-renderer"),logs):
  scratch=private/(test+"-owned-profile");scratch.mkdir()
  run(["node",f"test/{test}/check.mjs"],target,{**env,"TMPDIR":str(scratch)},log,180)
  cleanup=json.loads(log.with_suffix(log.suffix+".cleanup.json").read_bytes())
  req(cleanup["groupRetired"] is True and cleanup["exitCode"]==0,"fixture cleanup proof unavailable")
  shutil.rmtree(scratch) # only after exact owned group retirement; failure retains private evidence
 actual=markers(logs,p);target_check();gate()
 receipt={"source":FROZEN if mode=="frozen" else CURRENT,"candidate":head,"candidateTree":tree,"mode":mode,"testFiles":p["testFiles"],"reviewedTestTree":TEST_TREE,"manifestSha256":MANIFEST_SHA,"actualMarkers":actual,"fixtureBuildCount":1,"fixtureArchiveSha256":fixture["sha256"],"priorFailedSource":PREVIOUS,"chromePreflight":True,"priorResultsRerun":False,"caseAdmitted":False,"appBuild":False,"nativeCredit":False,"physicalCredit":False,"signedCredit":False}
 (proof/"result.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
if __name__=="__main__":
 req(sys.argv[1:] in (["scope"],["current"],["frozen"]),"wrong phase")
 if sys.argv[1]=="scope":
  head,tree,_=gate()
  with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
  print(json.dumps({"source":head,"tree":tree,"caseAdmitted":False}))
 else:execute(sys.argv[1])
