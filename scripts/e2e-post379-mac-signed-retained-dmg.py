"""Exact #378 disposable DMG receipt retained across #379/#380 only.
No product/fixture build, historical Case admission, native or release credit.
"""
import hashlib,importlib.util,json,os,pathlib,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; RID=1460836179
BASE="c329954d38b851d22cd8e932d3fbde5263aef755";TREE="cefacad67a1a5b572d1fd0b8a76071b7e03c6392"
PREVIOUS_MERGED="c93e12e7f69605f8c0b6f54a551969469971a1ce"
PREVIOUS_SOURCE="422313d89d9e6bf0c9464882e0c7846e2bfbb3ca";PREVIOUS_TREE="eb666eefccda6119383b02f05f05236fba5480eb"
BRANCH="test/e2e-historical-signed-macos-beta-cancel"
WF=".github/workflows/preview-updater-check.yml"
SCOPE="scripts/e2e-post379-mac-signed-evidence-scope.py"
OLD="scripts/e2e-post378-signed-retained-dmg.py"
MODULE_PINS={"scripts/e2e-post378-signed-retained-dmg.py":"4116cd97066f6f8452318bed2850f6385c7997b7ee7e3608980b991c4ed111c8","scripts/e2e-post378-signed-retained-regression.py":"241ce754010757d23fbc78a5d88475659c7cc6c53b0e34a70a13d70c9304d774","scripts/e2e-post378-signed-evidence-scope.py":"f692f2b76ad2fd7648a24ac0cc3ba9637d20cfff38ccc51ca75c8d03d2b8d0a1","scripts/e2e-post371-fixture-predecessor.py":"767f5e950fd2b4d9cc5329fc1138338b0a4f22732ff086850b85c0c986fc2bd3","scripts/post367-retain/prior.py":"7d0aed20ce70c777a0578be6b97020ecbf1213f1e65e73046d2768c0daf7ffc7","scripts/e2e-historical-scope-audit.py":"0da3e201b7c574ed9733d060a04067cc073f2eecb4226629718fb3f2c8e5dff6","scripts/post367-retain/dmg.py":"ef78b1d4dd63ede8774f22f98e91bc54edde697652f88d01e3eb03f2752174fc","scripts/e2e-historical-proof-primitives.py":"8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a","scripts/e2e-signed-core-historical.py":"49b925ed90ba659e41161730efcd6f51b369b1c1da99d2daf6b2678801864a2a"}
PROTECTED=("src-tauri","package.json","pnpm-lock.yaml","pnpm-workspace.yaml","vite.config.ts","vitest.config.ts","index.html","Cargo.toml","Cargo.lock","build.rs",".cargo","tsconfig*.json",".node-version","patches","biome.json",".npmrc","site","public",".gitignore",".github/scripts",".github/actions",".github/test-fixtures")
# Independently read exact prior/current critical fixture Git blobs.
INPUT_BLOBS={"src-tauri/src/preview_update.rs":"3764c30326e78abe12a82144d324c8c2da950e85","src-tauri/build.rs":"72ee445a91089b1efe13022c8023b87ef36d95be","src-tauri/tauri.conf.json":"9b674eb6f396bbba9ad5193ef4ce1b26a79cba15","package.json":"d33fbcaa2fde1ab51fd11a389be8bced564c9bf2","pnpm-lock.yaml":"e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",".node-version":"a45fd52cc5891570d6299fab38643103c3955474",".github/scripts/check-preview-macos-dmg.sh":"73c6120704aab5f8ef7dbdc78dd5a751bf99b009",".github/scripts/preview-macos-fixture-feed.mjs":"86e4bc64aeb8b3b6ec96fd6e069f488fd9a06fb2"}
# These eight exact MR-only TypeScript files changed in #380. The fixture
# compiles Rust using a generated dummy dist/index.html; it never bundles
# app TypeScript, and neither the Rust tree nor fixture/dependency inputs changed.
TS_BLOBS={
 "src/features/pulls/RemotePrView.tsx":"feb615588d5d92d52a949007ca775e6a13085f0e",
 "src/features/pulls/RemotePrViewParts.tsx":"b065ab31e567a65ee8ae3bc8bdccdb424753edea",
 "src/features/repository/RepositoryView.tsx":"bdf62ec3638a4f7bfebff330121bc77a16847e10",
 "src/features/review-windows/DetachedReviewWindow.tsx":"f82685a4d2a155b6cd37f32a7a023026336f1a65",
 "src/features/review-windows/closed-selection.ts":"ad6a1d2de88cd7472bd7f5a9e214983c204058f2",
 "src/lib/i18n/zh-CN.ts":"bd1b134c46d2aabebd9aa79a7fa34c82a1abc5b0",
 "src/test/mr-refresh-retained-comparison.test.tsx":"7d991fa351bba444555981615413829812057b59",
 "src/test/review-window-handoff.test.ts":"8493daf4ae83cbf52aa92cf65e366235843a1f62"}
def req(ok,msg):
 if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=60)
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def check_modules():
 for n,digest in MODULE_PINS.items():
  p=ROOT/n;req(p.is_file() and not p.is_symlink() and p.resolve()==p and sha(p.read_bytes())==digest,"exact prior DMG verifier module changed: "+n)
def fixture_job_equivalent(previous,base,current):
 marker=b"  signed-macos-dmg-fixture:\n"
 guards=[
  b"    if: "+bytes([36])+b"{{ always() && !cancelled() && (needs.dmg_scope.result != 'success' || needs.dmg_scope.outputs.run_dmg != 'false') }}\n",
  b"    if: "+bytes([36])+b"{{ always() && !cancelled() && (github.event_name != 'pull_request' || github.head_ref != 'test/e2e-historical-signed-macos-index') && (needs.dmg_scope.result != 'success' || needs.dmg_scope.outputs.run_dmg != 'false') }}\n",
  b"    if: "+bytes([36])+b"{{ always() && !cancelled() && (github.event_name != 'pull_request' || github.head_ref != 'test/e2e-historical-signed-macos-index') && (github.event_name != 'pull_request' || github.head_ref != 'test/e2e-historical-signed-macos-beta-cancel') && (needs.dmg_scope.result != 'success' || needs.dmg_scope.outputs.run_dmg != 'false') }}\n"]
 req(all(x.count(marker)==1 for x in (previous,base,current)),"actual DMG fixture job roster changed")
 jobs=[x.split(marker,1)[1] for x in (previous,base,current)]
 req(all(j.count(g)==1 for j,g in zip(jobs,guards)) and jobs[0].replace(guards[0],guards[1],1)==jobs[1] and jobs[1].replace(guards[1],guards[2],1)==jobs[2],"actual DMG fixture job changed outside exact two fail-closed exclusions")
def delta(old,new,*paths):
 return set(git("diff","--name-only","--no-renames","-z",old,new,"--",*paths).decode().split("\0"))-{""}
def equivalent():
 req(git("rev-parse",PREVIOUS_MERGED+"^{tree}").decode().strip()==PREVIOUS_TREE and git("rev-parse",BASE+"^{tree}").decode().strip()==TREE,"wrong immutable prior/current DMG base tree")
 fixture_job_equivalent(*(git("show",ref+":"+WF) for ref in (PREVIOUS_MERGED,BASE,"HEAD")))
 req(not delta(PREVIOUS_MERGED,BASE,*PROTECTED) and not delta(BASE,"HEAD",*PROTECTED),"actual DMG Rust/fixture/dependency inputs changed")
 req(delta(PREVIOUS_MERGED,BASE,"src")==set(TS_BLOBS) and not delta(BASE,"HEAD","src"),"unexpected frontend input delta")
 for n,h in INPUT_BLOBS.items():
  for ref in (PREVIOUS_MERGED,BASE,"HEAD"):
   row=git("ls-tree",ref,"--",n).decode().strip()
   req(row=="100644 blob "+h+"\t"+n,"wrong exact DMG input blob: "+n)
 for n,h in TS_BLOBS.items():
  req(git("ls-tree",BASE,"--",n).decode().strip()=="100644 blob "+h+"\t"+n,"wrong reviewed unrelated frontend blob: "+n)
def current_route(e,scope):
 req(e.get("GITHUB_EVENT_NAME")=="pull_request" and e.get("GITHUB_JOB")=="dmg_scope" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_HEAD_REF")==BRANCH and scope.BASE==BASE and scope.TREE==TREE and scope.BRANCH==BRANCH and scope.classify(ROOT,e),"wrong exact retained DMG route")
 event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text());number=event["number"];ref=f"refs/pull/{number}/merge"
 req(type(number) is int and number>380 and e.get("GITHUB_REF")==ref and e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WF+"@"+ref and e.get("GITHUB_WORKFLOW_SHA")==e.get("GITHUB_SHA"),"wrong exact current PR workflow")
 return number
def authenticate_previous(old):
 # Reuse the exact already-reviewed API/PR/job/log parser. It authenticates
 # the actual tested merge and the squash as the same immutable tree.
 req(old.reg.BASE==PREVIOUS_MERGED and old.reg.PREVIOUS_SOURCE==PREVIOUS_SOURCE and old.reg.TREE==PREVIOUS_TREE,"wrong prior actual #378 DMG source binding")
 result=old.verify_previous()
 prior=result["authenticatedActualPreviousFixture"]
 req(prior["source"]==PREVIOUS_SOURCE and prior["tree"]==PREVIOUS_TREE and prior["run"]==52533592765 and prior["job"]==162533170881 and prior["attempt"]==1 and prior["artifactUploaded"] is False and prior["priorHost"]=="macos-26-intel" and prior["normalizedLogSha256"]==old.LOG_SHA and prior["normalizedLogBytes"]==old.LOG_BYTES and result["caseAdmitted"] is False and result["nativeCredit"] is False and result["actualPreviousFixtureRun"] is True and result["actualReadOnlyMountAndDetach"] is True and result["freshDmgFixtureRun"] is False and result["releaseVerified"] is False,"wrong authenticated prior disposable DMG result")
 return result
def main():
 e=os.environ;scope=load("post380_scope",ROOT/SCOPE);number=current_route(e,scope)
 check_modules();old=load("exact_post378_dmg",ROOT/OLD);result=authenticate_previous(old);equivalent()
 receipt={**result,"currentPr":number,"currentSource":e["GITHUB_SHA"],"currentTree":git("rev-parse","HEAD^{tree}").decode().strip(),"currentBase":BASE,"priorMerged":PREVIOUS_MERGED,"priorTree":PREVIOUS_TREE,"unchangedDmgRustFixtureInputs":True,"unrelatedReviewedTsPaths":sorted(TS_BLOBS),"caseAdmitted":False,"freshDmgFixtureRun":False,"releaseVerified":False,"nativeCredit":False,"productBuild":False}
 with (pathlib.Path(e["RUNNER_TEMP"])/"ge-post379-signed-dmg-retained.json").open("x") as out:json.dump(receipt,out,sort_keys=True,indent=2)
 with pathlib.Path(e["GITHUB_OUTPUT"]).open("a") as out:out.write("exact_retained=true\n")
if __name__=="__main__":main()
