"""Proposed exact MR product-app build retention; nonproduction test bytes only.
Private source prototype: final PR branch and control tree require independent review.
No existing user account, real provider, signing, release or historical admission.
"""
import hashlib,json,math,os,pathlib,re,stat,subprocess,sys,tempfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="e8bbc5c983421d96f52da8076fc903ea77e4402c"
PRODUCT_FIX_TREE="46b3c3ebb5f1fdb95e622a9094381d381559bffe"
BRANCH="fix/mr-close-reopen-selection-retention"
PRODUCT={'changelog.d/fixed-review-window-reopen-selection.md': '92aac58a332f6ab7c2a2a28a5bb6c09d49d0ebad', 'scripts/pr-section-pick.test.mjs': '4b1225b5d0fc1087588936f1ca2092946033cd03', 'src/features/pulls/RemotePrView.tsx': '28e887140ad6e39a8f1b5ba77b8a4ec3101e2332', 'src/features/pulls/RemotePrViewParts.tsx': 'b065ab31e567a65ee8ae3bc8bdccdb424753edea', 'src/features/review-windows/closed-selection.ts': 'ad6a1d2de88cd7472bd7f5a9e214983c204058f2', 'src/lib/i18n/zh-CN.ts': 'bd1b134c46d2aabebd9aa79a7fa34c82a1abc5b0', 'src/test/mr-refresh-retained-comparison.test.tsx': '0839b11f7d583eacece69b142b20dec69ec345a5', 'src/test/review-window-handoff.test.ts': '8493daf4ae83cbf52aa92cf65e366235843a1f62', 'test/apple-review-browser/mr-refresh/check.mjs': '00e268853b92c219fbddf5e523d1f9a07c277a11', 'test/apple-review-browser/mr-refresh/fixture.tsx': '1f4fb66f1b82589f01f20cfc822a42c55ebe1bb8'}
CONTROL={".github/workflows/e2e-regression.yml","scripts/e2e-native-linux.sh","scripts/e2e-native-linux-product-retention.py","scripts/e2e-native-linux-product-retention.test.py"}
CONFIG=b'{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}\n'
MAX_APP=256*1024*1024
MAX_DRIVER=16*1024*1024
CONTROL_HASHES={"scripts/e2e-native-linux.sh":"a0cc2bd481f5fbb2e028036a0d14ca95ee7e9bf01bc96396fa3602ab83b62109","scripts/e2e-native-linux-product-retention.test.py":"1e1d4c3f135fc677acdac58146201c21db9a5032852010cbbdaeff84d0599573"}
WORKFLOW_NORMALIZED_SHA="aa4ad2c2694c974260f9acdbb2c87031a088da17b4b6bb262dfbefacfe642ba2"
IGNORED_GENERATED={"node_modules/","site/node_modules/","dist/","src-tauri/target/","src-tauri/gen/schemas/"}
def need(x,msg):
 if not x:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def command(*args):
 return subprocess.check_output(args,cwd=ROOT,timeout=60)
def git(*args):return command("git",*args).decode().strip()
def ignored_diagnostic(status,ignored):
 # Matching mode reports actual paths matched by ignore rules, not a
 # collapsed enclosing untracked parent containing only ignored children.
 need(not status,"dirty/untracked product source")
 rows=ignored.splitlines();need(len(rows)<=2048 and len(ignored.encode())<=256*1024,"oversized ignored roster")
 known=[];unknown=[];unsafe=[]
 for row in rows:
  if not row.startswith("!! ") or row[3:] not in IGNORED_GENERATED:
   unknown.append(row);continue
  p=ROOT/row[3:].rstrip("/")
  try:ok=p.resolve(strict=True)==p and p.is_dir() and not p.is_symlink() and p.lstat().st_uid==os.getuid()
  except OSError:ok=False
  if ok:known.append(row[3:])
  else:unsafe.append(row[3:])
 return {"knownGenerated":sorted(known),"unknownCount":len(unknown),"unknownRowSha256":[sha(x.encode()) for x in unknown[:64]],"unknownTruncated":len(unknown)>64,"unsafeKnownGenerated":sorted(unsafe),"qualified":not unknown and not unsafe},unknown
def audit_checkout(status,ignored):
 report,_=ignored_diagnostic(status,ignored)
 need(report["qualified"],"unexpected or unsafe ignored product path")
 return report
def actual_ignored():
 return ignored_diagnostic(git("status","--porcelain","--untracked-files=all"),git("status","--porcelain","--ignored=matching","--untracked-files=normal"))
def strict_schema_object(path):
 # Parse actual bounded held JSON bytes, not the suffix or size alone.
 def pairs(rows):
  result={}
  for key,value in rows:
   need(key not in result,"duplicate generated JSON member")
   result[key]=value
  return result
 def constant(_):raise ValueError("non-JSON generated constant")
 def finite_float(raw):
  value=float(raw);need(math.isfinite(value),"non-finite generated JSON number");return value
 data=read_held(path,16*1024*1024)
 result=json.loads(data.decode("utf-8"),object_pairs_hook=pairs,parse_constant=constant,parse_float=finite_float)
 need(type(result) is dict,"generated schema/ACL JSON must be an object")
 return True
def quarantine_safe(unknown):
 # No unknown scope broadening. Only the exact generated Tauri parent
 # collapse reproduced on the reviewed ignore rules may retain inert
 # diagnostic bytes; other unexpected paths never permit copying an app.
 if unknown!=["!! src-tauri/gen/"]:return False
 parent=ROOT/"src-tauri/gen";child=parent/"schemas"
 try:
  if parent.resolve(strict=True)!=parent or child.resolve(strict=True)!=child:return False
  if not parent.is_dir() or not child.is_dir() or parent.is_symlink() or child.is_symlink():return False
  if parent.lstat().st_uid!=os.getuid() or child.lstat().st_uid!=os.getuid():return False
  if set(x.name for x in parent.iterdir())!={"schemas"}:return False
  members=list(child.iterdir())
  if not 0<len(members)<=32:return False
  for item in members:
   st=item.lstat()
   if item.resolve(strict=True)!=item or item.suffix!=".json" or not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_nlink!=1 or not 0<st.st_size<=16*1024*1024:return False
   if not strict_schema_object(item):return False
  if git("ls-files","--","src-tauri/gen"):return False
  # Exact pre-reviewed ignore rule, not arbitrary extra .gitignore.
  return git("check-ignore","-v","src-tauri/gen/schemas")=="src-tauri/.gitignore:7:/gen/schemas\tsrc-tauri/gen/schemas"
 except (OSError,ValueError,RecursionError,subprocess.CalledProcessError):return False
def check_controls():
 for name,h in CONTROL_HASHES.items():
  p=ROOT/name;need(p.resolve(strict=True)==p and sha(p.read_bytes())==h,"wrong exact reviewed control: "+name)
 own=sha(pathlib.Path(__file__).read_bytes()).encode()
 w=ROOT/".github/workflows/e2e-regression.yml";need(w.resolve(strict=True)==w,"wrong workflow path")
 raw=w.read_bytes();need(raw.count(own)==1 and sha(raw.replace(own,b"__HELPER_SHA__"))==WORKFLOW_NORMALIZED_SHA,"wrong normalized exact workflow")
def source_identity(e=os.environ):
 need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64","wrong hosted producer")
 need(e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_EVENT_NAME")=="pull_request" and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_HEAD_REF")==BRANCH and e.get("GITHUB_BASE_REF")=="master","wrong exact product PR")
 event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text());pr=event["pull_request"];repo=event["repository"]
 need(repo["id"]==1460836179 and repo["owner"]["id"]==1191872 and pr["head"]["repo"]["id"]==1460836179 and pr["base"]["repo"]["id"]==1460836179 and pr["head"]["ref"]==BRANCH and pr["base"]["ref"]=="master" and pr["base"]["sha"]==BASE,"wrong exact PR source")
 need(pathlib.Path(e["GITHUB_WORKSPACE"]).resolve(strict=True)==ROOT and e.get("GITHUB_REF")==f"refs/pull/{pr['number']}/merge","wrong exact actual product checkout/ref")
 head=pr["head"]["sha"];merge=git("rev-parse","HEAD");tree=git("rev-parse","HEAD^{tree}")
 old_head="2eaabcea9a5b0858d8efe780b51f58125843c559"
 need(merge==e.get("GITHUB_SHA") and git("show","-s","--format=%P",merge).split()==[BASE,head],"wrong exact merge ancestry")
 if head!=old_head:
  import importlib.util
  path=ROOT/"scripts/e2e-pr380-successor-retention.py"
  spec=importlib.util.spec_from_file_location("successor_scope",path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
  receipt=m.check_source(event,e)
  need(receipt["head"]==head and receipt["source"]==merge and receipt["tree"]==tree,"wrong successor source receipt")
 else:
  need(git("show","-s","--format=%P",head).split()==[BASE],"wrong exact original ancestry")
 if head==old_head:
  expected=set(PRODUCT)|CONTROL
  for ref in (head,merge):
   need(set(git("diff","--name-only","--no-renames",BASE,ref).splitlines())==expected,"unexpected product/control scope")
   for p,h in PRODUCT.items():
    need(git("ls-tree",ref,"--",p).split("\t")[0]==f"100644 blob {h}","wrong reviewed V4 product blob")
  for p in CONTROL:
   need(git("ls-tree",head,"--",p)==git("ls-tree",merge,"--",p),"control changed in merge")
 for ref in (head,merge):
  for p,h in PRODUCT.items():
   need(git("ls-tree",ref,"--",p).split("\t")[0]==f"100644 blob {h}","wrong reviewed V4 product blob")
 need(not git("status","--porcelain","--untracked-files=all"),"dirty/untracked product source");check_controls()
 need(not any(e.get(k) for k in ("GH_TOKEN","GITHUB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")),"auth/signing environment forbidden")
 return {"sourceSha":merge,"sourceTree":tree,"prHead":head,"base":BASE,"productFixTree":PRODUCT_FIX_TREE,"prNumber":pr["number"],"repository":repo["full_name"],"run":int(e["GITHUB_RUN_ID"]),"attempt":1}
def scope(e=os.environ):
 source=source_identity(e);report,_=actual_ignored();need(report["qualified"],"unexpected or unsafe ignored product path")
 return source
def plain_directory(p):
 s=p.lstat();need(p.resolve(strict=True)==p and stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid() and s.st_mode&0o077==0,"wrong private directory")
def read_held(p,limit,links=(1,)):
 need(p.resolve(strict=True)==p,"not exact canonical path")
 fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
 try:
  a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_nlink in links and 0<a.st_size<=limit,"not exact bounded regular source")
  with os.fdopen(fd,"rb",closefd=False) as f:b=f.read(a.st_size+1)
  c=os.fstat(fd);d=p.lstat();key=lambda x:(x.st_dev,x.st_ino,x.st_size,x.st_mode,x.st_mtime_ns,x.st_nlink)
  need(key(a)==key(c)==key(d) and len(b)==a.st_size,"held source changed");return b
 finally:os.close(fd)
def exclusive(p,b,mode):
 with p.open("xb") as f:f.write(b)
 p.chmod(mode)
def executable_bytes(p,limit,links=(1,)):
 b=read_held(p,limit,links);need(b[:6]==b"\x7fELF\x02\x01" and b[18:20]==b"\x3e\x00","wrong Linux x64 executable");return b
def runtime():
 def digest(p):
  p=pathlib.Path(p).resolve(strict=True);f=p.open("rb")
  with f:
   a=os.fstat(f.fileno());need(stat.S_ISREG(a.st_mode) and a.st_size<=MAX_APP,"wrong runtime executable")
   h=hashlib.file_digest(f,"sha256").hexdigest();b=os.fstat(f.fileno());need((a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns)==(b.st_dev,b.st_ino,b.st_size,b.st_mtime_ns),"runtime changed")
   return h
 def txt(*args):return command(*args).decode().strip()
 return {"rustc":txt("rustc","-Vv"),"cargo":txt("cargo","-V"),"rustcSha256":digest(txt("rustup","which","rustc")),"cargoSha256":digest(txt("rustup","which","cargo")),"node":txt("node","--version"),"pnpm":txt("pnpm","--version"),"webkitDriverSha256":digest("/usr/bin/WebKitWebDriver"),"osReleaseSha256":digest("/etc/os-release"),"dpkgRosterSha256":sha(command("dpkg-query","-W","-f=${Package}:${Architecture}=${Version}\\n")),"imageOS":os.environ["ImageOS"],"imageVersion":os.environ["ImageVersion"]}
def driver_registration():
 raw=command("cargo","install","--list");need(len(raw)<=65536,"wrong bounded installed tool roster")
 lines=raw.decode("utf8").splitlines()
 positions=[i for i,v in enumerate(lines) if v.startswith("tauri-driver ")]
 need(len(positions)==1,"wrong tauri-driver cargo registration count")
 i=positions[0];need(lines[i]=="tauri-driver v2.1.0:" and i+1<len(lines) and lines[i+1]=="    tauri-driver","wrong actual installed tauri-driver registration")
 need(i+2==len(lines) or not lines[i+2].startswith(" "),"unexpected driver binary registration")
 return "\n".join(lines[i:i+2])
def roots():
 temp=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
 return temp/"ge-current-native-product-build",temp/"ge-current-native-product-sealed"
def audit_path():
 return pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)/"ge-current-native-product-audit"
def write_output(name,value):
 with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a") as out:out.write(name+"="+value+"\n")
def capture_audit(phase,source,report):
 p=audit_path()
 if phase=="before":
  p.mkdir(mode=0o700);write_output("audit_created","true")
 plain_directory(p)
 exclusive(p/(phase+".json"),(json.dumps({"phase":phase,"source":source,"ignoredAudit":report},sort_keys=True)+"\n").encode(),0o400)
def config():
 source=source_identity();report,_=actual_ignored();capture_audit("before",source,report);need(report["qualified"],"unexpected prebuild ignored product path");work,stage=roots();need(not work.exists() and not stage.exists(),"producer already exists")
 work.mkdir(mode=0o700);exclusive(work/"test-config.json",CONFIG,0o400)
 return work/"test-config.json"
def build():
 # This is the single normal Native app build for the exact genuine product
 # PR. The existing normal job installs driver once before this step.
 cfg=config();subprocess.run(["pnpm","tauri","build","--no-bundle","--config",str(cfg)],cwd=ROOT,env={**os.environ,"VITE_GITDESKTOP_FORK_STABLE":"1"},check=True)
 return seal()
def seal():
 source=source_identity();report,unknown=actual_ignored();capture_audit("after",source,report)
 work,stage=roots();plain_directory(work);need(read_held(work/"test-config.json",4096)==CONFIG,"config changed")
 # No consumer can read quarantine as the normal sealed directory.
 if not report["qualified"]:
  need(not report["unsafeKnownGenerated"] and quarantine_safe(unknown),"unexpected postbuild ignored path; no candidate copied")
  q=stage.parent/"ge-current-native-product-quarantine";q.mkdir(mode=0o700);plain_directory(q)
  seal_bytes(source,q,quarantine=True);write_output("quarantine_created","true")
  raise ValueError("generated parent-collapse diagnostic only; quarantine not eligible for native launch")
 stage.mkdir(mode=0o700);plain_directory(stage)
 return seal_bytes(source,stage)
def seal_bytes(source,stage,quarantine=False):
 app=executable_bytes(ROOT/"src-tauri/target/release/gitdesktop",MAX_APP,(1,2))
 driver_path=pathlib.Path.home()/".cargo/bin/tauri-driver"
 need(command("which","tauri-driver").decode().strip()==str(driver_path),"wrong installed driver path")
 driver=executable_bytes(driver_path,MAX_DRIVER)
 files={"gitdesktop":app,"tauri-driver":driver,"test-config.json":CONFIG}
 for name,b in files.items():exclusive(stage/name,b,0o400)
 manifest={"schemaVersion":1,"source":source,"productionPackage":False,"historicalAdmission":False,"runtime":runtime(),"build":{"flavor":"Linux x64 profile-neutral Native no-bundle","configSha256":sha(CONFIG),"cargoLock":sha((ROOT/"src-tauri/Cargo.lock").read_bytes()),"pnpmLock":sha((ROOT/"pnpm-lock.yaml").read_bytes()),"driverRegistration":driver_registration()},"files":{n:{"size":len(b),"sha256":sha(b)} for n,b in files.items()}}
 if quarantine:manifest.update({"quarantineOnly":True,"nativeLaunchAuthorized":False})
 raw=(json.dumps(manifest,sort_keys=True,separators=(",",":"))+"\n").encode();exclusive(stage/"manifest.json",raw,0o400)
 return sha(raw)
def verify_stage(expected_digest):
 source=scope();work,stage=roots();plain_directory(stage);need(set(p.name for p in stage.iterdir())=={"gitdesktop","tauri-driver","test-config.json","manifest.json"},"wrong sealed roster")
 need(all(stat.S_IMODE((stage/n).lstat().st_mode)==0o400 for n in ("gitdesktop","tauri-driver","test-config.json","manifest.json")),"wrong sealed member mode")
 raw=read_held(stage/"manifest.json",65536);need(sha(raw)==expected_digest,"sealed manifest changed")
 m=json.loads(raw);need(set(m)=={"schemaVersion","source","productionPackage","historicalAdmission","runtime","build","files"} and m["schemaVersion"]==1,"wrong exact manifest schema");need(m["source"]==source and m["runtime"]==runtime() and m["productionPackage"] is False and m["historicalAdmission"] is False,"source/runtime changed")
 need(set(m["build"])=={"flavor","configSha256","cargoLock","pnpmLock","driverRegistration"} and m["build"]["flavor"]=="Linux x64 profile-neutral Native no-bundle" and m["build"]["driverRegistration"]==driver_registration() and m["build"]["configSha256"]==sha(CONFIG) and m["build"]["cargoLock"]==sha((ROOT/"src-tauri/Cargo.lock").read_bytes()) and m["build"]["pnpmLock"]==sha((ROOT/"pnpm-lock.yaml").read_bytes()),"build inputs changed")
 files={"gitdesktop":executable_bytes(stage/"gitdesktop",MAX_APP),"tauri-driver":executable_bytes(stage/"tauri-driver",MAX_DRIVER),"test-config.json":read_held(stage/"test-config.json",4096)}
 need(files["test-config.json"]==CONFIG and m["files"]=={n:{"size":len(b),"sha256":sha(b)} for n,b in files.items()},"sealed bytes changed")
 return files
def upload_identity(expected_digest,e=os.environ):
 aid=e.get("GE_CURRENT_PRODUCT_ARTIFACT_ID","");digest=e.get("GE_CURRENT_PRODUCT_ARTIFACT_DIGEST","")
 need(re.fullmatch(r"[1-9][0-9]{0,17}",aid) and re.fullmatch(r"[0-9a-f]{64}",digest) and re.fullmatch(r"[0-9a-f]{64}",expected_digest),"wrong actual upload outputs")
 source=scope(e)
 return {"artifactId":int(aid),"artifactDigest":digest,"artifactName":f"e2e-current-linux-native-product-retained-{source['run']}-attempt-{source['attempt']}","manifestSha256":expected_digest,"source":source}
def bind_upload(expected_digest):
 verify_stage(expected_digest)
 work,_=roots();plain_directory(work)
 receipt=upload_identity(expected_digest)
 exclusive(work/"upload-receipt.json",(json.dumps(receipt,sort_keys=True,separators=(",",":"))+"\n").encode(),0o400)
 return receipt
def verify_upload(expected_digest):
 work,_=roots();plain_directory(work)
 p=work/"upload-receipt.json";need(stat.S_IMODE(p.lstat().st_mode)==0o400,"wrong upload receipt mode")
 actual=json.loads(read_held(p,65536));expected=upload_identity(expected_digest)
 need(actual==expected,"actual early upload receipt changed")
 return expected
def consume(dest,expected_digest):
 need(re.fullmatch(r"[0-9a-f]{64}",expected_digest),"wrong manifest digest")
 root=pathlib.Path(dest);plain_directory(root)
 need(root.parent==pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True) and re.fullmatch(r"ge-native-e2e\.[A-Za-z0-9]+",root.name),"wrong native fixture")
 verify_upload(expected_digest);files=verify_stage(expected_digest)
 for n in ("gitdesktop","tauri-driver"):
  exclusive(root/n,files[n],0o500);need(executable_bytes(root/n,MAX_APP if n=="gitdesktop" else MAX_DRIVER)==files[n],"launch copy differs")
def main():
 if sys.argv[1:]==["build"]:
  digest=build();print("manifest_sha256="+digest)
  with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a") as out:out.write("manifest_sha256="+digest+"\n")
 elif len(sys.argv)==3 and sys.argv[1]=="bind":print(json.dumps(bind_upload(sys.argv[2]),sort_keys=True))
 elif len(sys.argv)==4 and sys.argv[1]=="consume":consume(sys.argv[2],sys.argv[3])
 else:raise ValueError("wrong producer/consumer command")
if __name__=="__main__":main()
