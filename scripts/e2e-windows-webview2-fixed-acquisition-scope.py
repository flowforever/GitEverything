"""Dedicated one-shot installed official WebView2 fixed runtime acquisition only, no package/admission."""
import hashlib,json,os,pathlib,re,stat,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";BRANCH="test/e2e-windows-webview2-fixed-runtime-acquisition";REF="refs/heads/"+BRANCH
WORKFLOW=".github/workflows/e2e-regression.yml"
BASE="e8bbc5c983421d96f52da8076fc903ea77e4402c";TREE="d1a80624dd5c4a49caa88575d9b6ad9935122921"
SELF="scripts/e2e-windows-webview2-fixed-acquisition-scope.py"
PINS={'scripts/e2e-windows-webview2-fixed-acquisition.py': '1adb026b2c74883c60b425f1078815fda6ec2822bed012a055f91e35be845db8', 'scripts/e2e-windows-webview2-fixed-acquisition.test.py': 'c1adc9745fbb32dae9b3a7373732a658cf2829ed1f34c2871e5f4d18f9dc9502', 'scripts/e2e-windows-webview2-fixed-acquisition-scope.test.py': '521560aeefd4b92902770e0dbf55d17f290d0a394677f7390ab8971783230515', '.github/workflows/e2e-regression.yml': '9d3dfb89ca3c88c1d0fa5a834081f9f59ff1bf89c8a77b38761928796335e4a1'}
RETAINED={}
def need(v):
 if not v:raise ValueError("wrong exact fixed WebView2 acquisition source or dispatch")
def verify_env(env,event):
 need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_REF_NAME")==BRANCH and env.get("GITHUB_REF_TYPE")=="branch" and env.get("GITHUB_RUN_ATTEMPT")=="1")
 need(env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env["GITHUB_SHA"]==env.get("GITHUB_WORKFLOW_SHA") and re.fullmatch("[1-9][0-9]*",env.get("GITHUB_RUN_ID","")))
 need(event.get("ref") in (REF,BRANCH) and event.get("repository",{}).get("id")==1460836179 and event["repository"].get("full_name")==REPO and event["repository"].get("owner",{}).get("id")==1191872 and event.get("inputs")=={"profile":"daily"})
 need(env.get("RUNNER_ARCH")=="X64" and (env.get("GITHUB_JOB"),env.get("RUNNER_OS")) in (("scope","Linux"),("acquire","Windows")))
def verify(root,env):
 verify_env(env,json.loads(P(env["GITHUB_EVENT_PATH"]).read_text()))
 git="git.exe" if env["RUNNER_OS"]=="Windows" else "/usr/bin/git"
 def raw(*cmd):return subprocess.check_output([git,"-C",str(root),*cmd],timeout=30)
 def g(*cmd):return raw(*cmd).decode().strip()
 head=g("rev-parse","HEAD");tree=g("rev-parse","HEAD^{tree}")
 need(head==env["GITHUB_SHA"] and g("show","-s","--format=%P",head)==BASE and g("rev-parse",BASE+"^{tree}")==TREE and not g("status","--porcelain","--untracked-files=all"))
 paths=g("diff","--no-renames","--name-only",BASE,head).splitlines();need(len(paths)==len(PINS)+1 and set(paths)==set(PINS)|{SELF});g("diff","--check",BASE,head)
 for name in (set(PINS)|{SELF}):
  p=root/name
  need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)())
  for part in (p,*[x for x in p.parents if x==root or root in x.parents]):
   st=part.lstat();need(not part.is_symlink() and not getattr(part,"is_junction",lambda:False)() and not getattr(st,"st_file_attributes",0)&0x400)
  fd=os.open(p,os.O_RDONLY|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_BINARY",0)|getattr(os,"O_NOINHERIT",0))
  try:
   a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and 0<a.st_size<=1024*1024)
   with os.fdopen(fd,"rb",closefd=False) as f:actual=f.read(1024*1024+1)
   meta=lambda s:(s.st_ino,s.st_dev,s.st_size,s.st_nlink,s.st_ctime_ns,s.st_mtime_ns)
   need(meta(a)==meta(os.fstat(fd))==meta(p.lstat()) and len(actual)==a.st_size)
  finally:os.close(fd)
  b=raw("show",head+":"+name)
  need(actual==b or env.get("RUNNER_OS")=="Windows" and b"\r" not in b and actual==b.replace(b"\n",b"\r\n"))
  need(g("ls-tree",head,"--",name)=="100644 blob "+hashlib.sha1(b"blob "+str(len(b)).encode()+bytes([0])+b).hexdigest()+"\t"+name)
  if name==WORKFLOW:
   pattern=rb"(?m)^# normalized-scope-sha256: ([a-f0-9]{64})$"
   matches=re.findall(pattern,b);need(len(matches)==1)
   self_bytes=raw("show",head+":"+SELF);need(matches[0].decode()==hashlib.sha256(self_bytes).hexdigest())
   normalized=re.sub(pattern,b"# normalized-scope-sha256: "+b"0"*64,b)
   need(hashlib.sha256(normalized).hexdigest()==PINS[name])
  elif name!=SELF:need(hashlib.sha256(b).hexdigest()==PINS[name])
 need(g("rev-parse",head+":src")==g("rev-parse",BASE+":src") and g("rev-parse",head+":src-tauri")==g("rev-parse",BASE+":src-tauri"))
 return {"sourceSha":head,"sourceTree":tree,"parent":BASE,"parentTree":TREE,"fixedWebView2AcquisitionOnly":True,"appLaunched":False,"productBuild":False,"sharedRuntimeModified":False,"baselineAdmission":False,"appBuild":False,"packageUse":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),indent=2))
