"""Exact current source guard; no app or artifact execution authority."""
import hashlib,importlib.util,json,os,pathlib,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
MANIFEST="scripts/current-native-forward/control.json"
SELF="scripts/e2e-current-native-forward-source.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
MANIFEST_SHA="c18facd32a8a855f5f7d5ba14ee931073530ece2c750a2b28275e3ec158965a1"
WORKFLOW_NORMALIZED_SHA="63fe2bdd572697fd06e5370b829f33efdf9f0c24b7387391d500734d1ea6879f"
BASE="c93e12e7f69605f8c0b6f54a551969469971a1ce"
TREE="eb666eefccda6119383b02f05f05236fba5480eb"
BRANCH="refs/heads/test/e2e-current-app006-app008-retained-failed-only"
PRIOR="16aea77a1ead74a9f55185d0f51626430755fcf2"
PRIOR_TREE="97c07dd0ba1c739ac418b34a063ac75678d25b1b"
ROWS={"repo-dock":("app-window-handoff","dock"),"app008":("current-app008",None)}
def need(v,m):
 if not v:raise ValueError(m)
def sha(v):return hashlib.sha256(v).hexdigest()
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=60)
def scope(e=os.environ):
 need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64","wrong exact hosted runner")
 need(e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_REF")==BRANCH and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GE_CURRENT_FORWARD_PROFILE")=="refactor-baseline","wrong current dedicated workflow scope")
 need(ROOT==pathlib.Path(e["GITHUB_WORKSPACE"]).resolve(),"wrong workspace")
 head=git("rev-parse","HEAD").decode().strip();tree=git("rev-parse","HEAD^{tree}").decode().strip()
 need(head==e.get("GITHUB_SHA") and git("show","-s","--format=%P",head).decode().strip()==PRIOR and git("rev-parse",PRIOR+"^{tree}").decode().strip()==PRIOR_TREE and git("show","-s","--format=%P",PRIOR).decode().strip()==BASE and git("rev-parse",BASE+"^{tree}").decode().strip()==TREE,"wrong current exact source ancestry")
 need(not git("status","--porcelain","--untracked-files=no"),"dirty tracked source")
 raw=(ROOT/MANIFEST).read_bytes();need(sha(raw)==MANIFEST_SHA,"wrong exact control manifest")
 plan=json.loads(raw);need(set(plan)=={"schemaVersion","files","changedPaths"} and plan["schemaVersion"]==1,"wrong source manifest")
 actual=set(git("diff","--name-only","--no-renames",BASE,head).decode().splitlines())
 need(actual==set(plan["changedPaths"])|{MANIFEST,SELF,WORKFLOW},"unexpected current product or control delta")
 for name in (MANIFEST,SELF,WORKFLOW):need(git("ls-tree",head,"--",name).decode().startswith("100644 blob "),"wrong special control mode")
 for name,pin in plan["files"].items():
  p=ROOT/name;need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink(),"unsafe reviewed control file")
  need(git("ls-tree",head,"--",name).decode().startswith(pin["mode"]+" blob ") and sha(p.read_bytes())==pin["sha256"],"wrong pinned control bytes/mode: "+name)
 w=(ROOT/WORKFLOW).read_bytes();selfhash=sha((ROOT/SELF).read_bytes()).encode();need(w.count(selfhash)==2 and sha(w.replace(selfhash,b"__SOURCE_SHA__"))==WORKFLOW_NORMALIZED_SHA,"wrong normalized workflow source")
 row=e.get("GE_CURRENT_FORWARD_ROW")
 if row is not None:need(row in ROWS and (e.get("GE_NATIVE_SCENARIO"),e.get("GE_CURRENT_NATIVE_RETURN_MODE"))==ROWS[row],"wrong exact current row")
 p=ROOT/"scripts/current-native-forward/scope.py";s=importlib.util.spec_from_file_location("product_scope",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
 proof=m.replay(git);need(proof["sourceEquivalentOnly"] and not proof["artifactAuthorization"],"wrong exact producer product source relation")
 return {"sourceSha":head,"sourceTree":tree,"currentProductSha":BASE,"currentProductTree":TREE,"producerArtifactId":18145295730,"row":row,"historicalAdmission":False,"productionPackage":False,"artifactAuthorization":False,"nativeLaunch":False}
if __name__=="__main__":print(json.dumps(scope(),sort_keys=True))
