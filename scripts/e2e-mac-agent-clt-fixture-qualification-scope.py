"""Dedicated one-shot installed official CLT fixture compile/preflight only, no package/admission."""
import hashlib,json,os,pathlib,re,stat,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";BRANCH="test/e2e-macos-agent-clt-fixture-qualification";REF="refs/heads/"+BRANCH
WORKFLOW=".github/workflows/e2e-regression.yml"
BASE="42e8d6df04bba7857eea3d26c06fe7c381dfb2b3";TREE="1ecec0f83bb8b3d5cc8458b9cf308b861f362197"
SELF="scripts/e2e-mac-agent-clt-fixture-qualification-scope.py"
PINS={'scripts/e2e-mac-agent-clt-inventory.py': '65e7f05ce6a929dcb0081e9eb86ddb827fea9fc86fc6f5d04a0f42bf27d03f3e', 'scripts/e2e-mac-agent-clt-fixture.py': '9b3308d4bd839dc3ee18edd4226402a271e72ef9bbec5425c8498a2d5d7b048e', 'scripts/e2e-mac-agent-clt-fixture-qualification.test.py': 'dc02c81acb91daa62cb1c7f9c0fcd349654879d76ba66c08673bf59bd12c4de7', '.github/workflows/e2e-regression.yml': '1f7fd96f3dce7bef9aa86949f6b204dbb914d46a5d0b72a1d50f31dd0c6edd0f'}
RETAINED={"scripts/e2e-mac-agent-fixture-qualification.py":"026220a9a7ce32ca28912444eb916d1f5b4a9de3941ce5d4b74721144fa3ce2f","test/e2e/packaged/signed-macos-agent-fixture.swift":"f1011cf53b31fd63c6e0b821359ce6590f29f80128d6d173ce905b4484527b40","test/e2e/packaged/signed-macos-diagnostic-identity.h":"9b2f083d9de3955c6068d4a857c0634c4abfb1864a444c72a57be1948e77cb8b"}
def need(v):
 if not v:raise ValueError("wrong exact compiler qualification source or dispatch")
def verify_env(env,event):
 need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_REF_NAME")==BRANCH and env.get("GITHUB_REF_TYPE")=="branch" and env.get("GITHUB_RUN_ATTEMPT")=="1")
 need(env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env["GITHUB_SHA"]==env.get("GITHUB_WORKFLOW_SHA") and re.fullmatch("[1-9][0-9]*",env.get("GITHUB_RUN_ID","")))
 need(event.get("ref") in (REF,BRANCH) and event.get("repository",{}).get("id")==1460836179 and event["repository"].get("full_name")==REPO and event["repository"].get("owner",{}).get("id")==1191872 and event.get("inputs")=={"profile":"daily"})
 need(env.get("RUNNER_ARCH")=="X64" and (env.get("GITHUB_JOB"),env.get("RUNNER_OS")) in (("scope","Linux"),("fixture","macOS")))
def verify(root,env):
 verify_env(env,json.loads(P(env["GITHUB_EVENT_PATH"]).read_text()))
 git="/usr/local/bin/git" if env["RUNNER_OS"]=="macOS" else "/usr/bin/git"
 def raw(*cmd):return subprocess.check_output([git,"-C",str(root),*cmd],timeout=30)
 def g(*cmd):return raw(*cmd).decode().strip()
 head=g("rev-parse","HEAD");tree=g("rev-parse","HEAD^{tree}")
 need(head==env["GITHUB_SHA"] and g("show","-s","--format=%P",head)==BASE and g("rev-parse",BASE+"^{tree}")==TREE and not g("status","--porcelain","--untracked-files=all"))
 paths=g("diff","--no-renames","--name-only",BASE,head).splitlines();need(len(paths)==len(PINS)+1 and set(paths)==set(PINS)|{SELF});g("diff","--check",BASE,head)
 for name in (set(PINS)|set(RETAINED)|{SELF}):
  p=root/name;need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink())
  fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
  try:
   a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and 0<a.st_size<=1024*1024)
   with os.fdopen(fd,"rb",closefd=False) as f:b=f.read(1024*1024+1)
   meta=lambda s:(s.st_ino,s.st_dev,s.st_size,s.st_nlink,s.st_ctime_ns,s.st_mtime_ns)
   need(meta(a)==meta(os.fstat(fd))==meta(p.lstat()) and len(b)==a.st_size)
  finally:os.close(fd)
  need(b==raw("show",head+":"+name) and g("ls-tree",head,"--",name)=="100644 blob "+hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()+"\t"+name)
  if name==WORKFLOW:
   pattern=rb"(?m)^# normalized-scope-sha256: ([a-f0-9]{64})$"
   matches=re.findall(pattern,b);need(len(matches)==1)
   self_bytes=(root/SELF).read_bytes();need(matches[0].decode()==hashlib.sha256(self_bytes).hexdigest())
   normalized=re.sub(pattern,b"# normalized-scope-sha256: "+b"0"*64,b)
   need(hashlib.sha256(normalized).hexdigest()==PINS[name])
  elif name!=SELF:need(hashlib.sha256(b).hexdigest()==(PINS.get(name) or RETAINED[name]))
  if name in RETAINED:need(b==raw("show",BASE+":"+name))
 need(g("rev-parse",head+":src")==g("rev-parse",BASE+":src") and g("rev-parse",head+":src-tauri")==g("rev-parse",BASE+":src-tauri"))
 return {"sourceSha":head,"sourceTree":tree,"parent":BASE,"parentTree":TREE,"closedFixtureQualificationOnly":True,"officialInstalledCLTOnly":True,"baselineAdmission":False,"appBuild":False,"packageUse":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),indent=2))
