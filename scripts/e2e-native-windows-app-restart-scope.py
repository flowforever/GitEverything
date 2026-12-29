"""Exact Windows-only fresh historical lifecycle candidate on original immutable build.
No admissions or builds. Reuse prior provenance verifier without modifying its source.
"""
import hashlib,importlib.util,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="8c660d96cc0f91a37042f5a8c95480c99da7c9a0"
BASE_TREE="8abcbc8410ee8962ee6527de70edb85623d96556"
BRANCH="test/e2e-native-functional-frozen-windows-app-lifecycle";REF="refs/heads/"+BRANCH
REPO="flowforever/GitEverything";RID=1460836179;OWNER=1191872
SCENARIO="desktop-app-restart-windows"
WORKFLOW=".github/workflows/e2e-regression.yml";SELF="scripts/e2e-native-windows-app-restart-scope.py"
MARKER=b"__GE_WIN_APP001_SCOPE_SHA__"
PINS={'.github/workflows/e2e-regression.yml': '8ef01b66469bfcf2ec5c368237fece9c543c9f1da7bc7f839c8d8840b7a907f4', 'scripts/e2e-native-windows-app-restart-owner.ps1': '3a5acdb768e12b677daa9a67a2e4816c262c56b2bc1ab7fe5f5723f98045ae60', 'scripts/e2e-native-windows-app-restart-scope.test.py': '8f321809aac3110c4a03503d3f5f775b18bdacd6a801fa91bf50cae0996ede9b', 'scripts/e2e-native-windows-app-restart-window-proof.ps1': '527d250d6ae4146ea3cd06860f7d2d4f28b3a072809a0e9718d2d6d6f921767a', 'scripts/e2e-native-windows-app-restart-window-proof.test.ps1': 'c523e2cdbed6a7e4659df73090e879481191a5a0921577bae2a8758d59220a9e', 'scripts/e2e-native-windows-app-restart.mjs': '233d17a871390c2ec939e28fa8fd445f60525f4daf1cb77996e165b13cf5e82c', 'scripts/e2e-native-windows-app-restart.ps1': '9f6eab136066ef0786f8ad92c8c1783df0d29d76538be6ed8d78a26e51ea2e36', 'scripts/e2e-native-windows-app-restart.test.mjs': '7df6255e2614ab86bfe806f6378ddcae19352dc9e721e03de5773fd9a5c88b9f'}
def need(x,msg):
 if not x:raise ValueError(msg)
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=40)
def txt(*args):return git(*args).decode().strip()
def verify_event(env,event,head,p1,actual_tree,os_name):
 need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(RID),"wrong exact hosted repository")
 need(env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_RUN_ATTEMPT")=="1" and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF,"wrong exact hosted event")
 need(head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA") and p1==BASE and actual_tree==BASE_TREE,"wrong exact reviewed source parent")
 need(event.get("ref") in (BRANCH,REF) and event.get("repository",{}).get("id")==RID and event.get("repository",{}).get("full_name")==REPO and event.get("repository",{}).get("owner",{}).get("id")==OWNER and event.get("inputs")=={"profile":"daily"},"wrong event owner/ref/profile")
 need(os_name in ("Linux","Windows"),"wrong hosted runner")
 need((os_name=="Linux" and not env.get("GE_FROZEN_DESKTOP_SCENARIO")) or (os_name=="Windows" and env.get("GE_FROZEN_DESKTOP_SCENARIO")==SCENARIO and env.get("GE_WIN_NATIVE_BUILD_ONCE")=="true"),"wrong exact lifecycle scope")
def normalized(name,data,own):
 if name!=WORKFLOW:return data
 needle=own.encode()+b"  "+SELF.encode()
 need(data.count(needle)==2,"missing/duplicate exact workflow self-checksum")
 return data.replace(needle,MARKER+b"  "+SELF.encode())
def scope():
 env=os.environ;head=txt("rev-parse","HEAD");event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes())
 verify_event(env,event,head,txt("show","-s","--format=%P",head),txt("rev-parse",BASE+"^{tree}"),env.get("RUNNER_OS"))
 paths=txt("diff","--name-only","--no-renames",BASE,head).splitlines()
 need(set(paths)==set(PINS)|{SELF} and len(paths)==len(set(paths)) and not txt("status","--porcelain","--untracked-files=all"),"dirty/foreign source delta")
 own=hashlib.sha256((ROOT/SELF).read_bytes()).hexdigest()
 for name in {*PINS,SELF}:
  p=ROOT/name;raw=git("show",head+":"+name)
  need(p.is_file() and p.resolve()==p and not p.is_symlink() and p.read_bytes()==raw,"dirty exact reviewed bytes")
  if name!=SELF:need(hashlib.sha256(normalized(name,raw,own)).hexdigest()==PINS[name],"reviewed source bytes changed: "+name)
 git("diff","--check",BASE,head)
 return head
def activate():
 scope()
 need(os.environ.get("RUNNER_OS")=="Windows","exact Windows consumer only")
 p=ROOT/"scripts/e2e-native-frozen-desktop.py"
 s=importlib.util.spec_from_file_location("desktop_original",p);d=importlib.util.module_from_spec(s);s.loader.exec_module(d)
 # Only the exact current branch/scenario are selected. Original producer
 # branch/ID/raw archive/lock verification and product equivalence unchanged.
 d.common.BRANCH=BRANCH;d.common.REF=REF
 d.SCENARIOS["windows"]=(SCENARIO,)
 pin=d.read_plan()["windows"]
 need(pin=={"mode":"reuse","run":52113413746,"attempt":1,"source":"edf4e6300d27e44cb114235b9b1c8c244c596a01","tree":"6241a5b773eac06eed6c8af057de7a0e91a7e32b","jobId":161141641911,"artifactId":17978790862,"sha256":"1871653bbc9e05e03fc8a0ece8bb063d632bbb9f9b5e71e0e58d70b79fcca7c0","size":30897227,"manifestSha256":"3d3ec8165feb5b5262e88021cb7a57db834a63724ddf5ba5c18d74e1de50f1af","binarySha256":"cf056fa4bb7f0815376585847ff4e2e02315fc60af6494b797da86d5739dcfb0"},"wrong immutable Windows producer")
 need(d.common.HISTORICAL_BRANCH=="test/e2e-native-functional-frozen","historical producer branch changed")
 return d
if __name__=="__main__":
 args=sys.argv[1:]
 if args==["scope"]:scope()
 elif len(args)==2 and args[0]=="fetch":activate().authenticate("windows",pathlib.Path(args[1]).resolve())
 elif len(args)==4 and args[0]=="stage":activate().stage("windows",*(pathlib.Path(x).resolve() for x in args[1:]))
 else:raise ValueError("exact scope/fetch/stage only")
