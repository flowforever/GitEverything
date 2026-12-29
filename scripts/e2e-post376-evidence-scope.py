"""One-time exact evidence-only INT003 Linux native historical ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="5108d272ac14c80ab342eb407f22e95d151c1232"
TREE="735ff4227da2945d51bcc707c15a01dd0587e8df"
BRANCH="test/e2e-historical-int003-linux-closure"
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-post376-evidence-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml",".github/workflows/preview-updater-check.yml"}
MARKER=b"__POST376_SCOPE_SHA__"
PINS={'.github/workflows/e2e-catalog.yml': 'bf479e326ff439b5c03e985a25fc23761f0475232390b34b0bc173f39a73e5dc', '.github/workflows/e2e-regression.yml': 'f2a1959ff33f7f5ccc7a9e7884e847a1b1fb504bff83864011a45eaa6f3d4b5f', '.github/workflows/preview-updater-check.yml': 'a03d75ad22b9c9ec26ccbf0ea3d250c6bf839612f22be04a64f4df5f31b9c5f3', '.github/workflows/push-preview.yml': 'a44fc632821a78a60043732455036f3c01d3b414e9c6955ddda5747cc13bde2d', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': 'ab4f8fd3c065286679e8b42355f5b9a5623e0b89e40a1c8755fb3a7eef9adfff', 'scripts/e2e-historical-admissions.mjs': '2c7c1118227c1eff65991b4226f800e837ffe5f24d59dd00907cc0d17beddc1e', 'scripts/e2e-historical-admissions.test.mjs': 'e64ac75c5924ca6226621ab5dd8477ae981afca3e916df27186cf03b3971af03', 'scripts/e2e-historical-ledger-audit.py': '6a61ef70d0b504173037a6599170ea2db6d5a55b7dd2323e55385e3dcaa9aa04', 'scripts/e2e-historical-ledger-audit.test.py': '5c3dc39227e5b41c70946378b9b70dad1e3fcf2c89749122271b2b4ace4c2f9d', 'scripts/e2e-historical-native-app002-cohort-audit.test.py': 'bac8c7edd96d5288269dd07ca210e542a1a3baf693de513b8ece1f88822966eb', 'scripts/e2e-historical-native-int003-linux-audit.py': '60c24a0a9ec45888966875cdd43b5a95978d896fbf9dc11657c37cdf89dfcc64', 'scripts/e2e-historical-native-int003-linux-audit.test.py': '08f262af1f213fffcd8e967b557cd5b57ac7f9e8c316ce60294bbf5e0b3cbb93', 'scripts/e2e-post376-evidence-scope.test.py': '0140be876d816cb7d64c37750863db8317d00f59cad5b34e8b59e712076d8ddd', 'scripts/e2e-post376-int003-audit.py': '8ff768b083f95484c991156cb385da877ae4238cc3ef8902f9f694966d68622e', 'scripts/e2e-post376-int003-audit.test.py': '7e0ed359c1bbebba7695ea48ea1f5c93430f8e61482c0ee7bf7141b96b0ea901', 'scripts/e2e-post376-retained-regression.py': '8fe7dd920428c7e3d55220342519661f891699475b53412dbede080f2230f507', 'scripts/e2e-post376-retained-regression.test.py': '8733de4025112c751f4f2c5582a40f2a915de3276d11703b9f73ed5525f0bcc1', 'scripts/e2e-post376-retained-dmg.py': '8eafdf927fdf8298ce630d8a77b4de3a84f092f17751705e242e28c0339c2ada', 'scripts/e2e-post376-retained-dmg.test.py': '10825d6ed8d09b74226004bf98f98d64755b2ef3b7c8f31684d98ede20fbb1fd', 'test/e2e/catalog/historical-functional-ledger-post376.json': '03cfd192138ade80a3b04b00f5c287fa9ab98eaa8bf96f740081c69af340260b', 'test/e2e/catalog/historical-native-int003-linux-proof.json': '05469625ad3ef6969090e920f1ff134ed87b42723175dbb48fdddb861a72c60e', 'test/e2e/catalog/historical-native.json': '959b10ce9c185cf545b3595c4d0d8f878e19e2aa88040ee5191e74a6659af11c', 'scripts/e2e-post375-sec002-audit.test.py': '422d9a40793d3e976bdfed589cc4f84cd60524f411f8b0441ddae49689b0a458'}
def req(ok,msg):
    if not ok:raise ValueError(msg)
def git(root,*args):return subprocess.check_output(["git","-C",str(root),*args],timeout=30)
def paths(root,base,head):return set(git(root,"diff","--name-only","--no-renames","-z",base,head).decode().split("\0"))-{""}
def normalized(name,data,self_hash):
    if name not in WORKFLOWS:return data
    needle=self_hash.encode()+b"  "+SELF.encode()
    req(data.count(needle)==1,"missing/duplicate scope checksum in workflow")
    return data.replace(needle,MARKER+b"  "+SELF.encode())
def payload(root,base,head):
    req(base==BASE and git(root,"rev-parse",base+"^{tree}").decode().strip()==TREE,"foreign exact historical base")
    req(paths(root,base,head)==set(PINS)|{SELF},"unexpected evidence-only source roster")
    own=(root/SELF);req(own.is_file() and not own.is_symlink(),"scope source missing/aliased")
    self_hash=hashlib.sha256(own.read_bytes()).hexdigest()
    for n in (*PINS,SELF):
        p=root/n;b=git(root,"show",head+":"+n)
        req(p.is_file() and not p.is_symlink() and p.resolve()==p and p.read_bytes()==b,"dirty exact evidence source")
        req(git(root,"ls-tree",head,"--",n).decode().strip()=="100644 blob "+hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()+"\t"+n,"wrong evidence Git mode/object")
        if n!=SELF:req(hashlib.sha256(normalized(n,b,self_hash)).hexdigest()==PINS[n],"reviewed evidence bytes changed: "+n)
    req(not git(root,"status","--porcelain","--untracked-files=all").strip(),"dirty evidence checkout")
def classify(root,env):
    event_name=env.get("GITHUB_EVENT_NAME")
    if event_name not in ("pull_request","push"):return False
    req(env.get("GITHUB_ACTIONS")=="true" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872","foreign hosted route")
    head=git(root,"rev-parse","HEAD").decode().strip();req(env.get("GITHUB_SHA")==head,"wrong actual checkout")
    event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text())
    req(event["repository"]["id"]==REPO_ID and event["repository"]["full_name"]==REPO and event["repository"]["owner"]["id"]==1191872,"wrong exact repository")
    parents=git(root,"show","-s","--format=%P",head).decode().split()
    if event_name=="pull_request":
        pr=event["pull_request"]
        if pr["head"]["ref"]!=BRANCH:return False
        req(pr["base"]["sha"]==BASE and pr["base"]["ref"]=="master" and pr["base"]["repo"]["id"]==REPO_ID and pr["head"]["repo"]["id"]==REPO_ID and pr["head"]["repo"]["full_name"]==REPO and env.get("GE_E2E_PR_BASE")==BASE,"wrong exact same-repo PR branch/base")
        req(parents==[BASE,pr["head"]["sha"]] and git(root,"show","-s","--format=%P",pr["head"]["sha"]).decode().split()==[BASE],"wrong exact reviewed one-commit PR ancestry")
    else:
        if env.get("GITHUB_REF")!="refs/heads/master" or event.get("ref")!="refs/heads/master" or event.get("before")!=BASE:return False
        req(event.get("after")==head and not event.get("forced",False) and not event.get("deleted",False),"wrong actual push head")
        # Ordinary/mixed pushes keep their normal packaging. Only the exact
        # one-time reviewed source cohort can use this special route.
        if paths(root,BASE,head)!=set(PINS)|{SELF}:return False
        req(parents==[BASE],"wrong actual squash parent")
    payload(root,BASE,head);return True
if __name__=="__main__":
    result=classify(ROOT,os.environ)
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact post376 cohort PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_post376_evidence="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactPost376Evidence":result,"caseAdmitted":False,"productBuild":False}))
