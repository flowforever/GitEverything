"""One-time exact evidence-only security and accessibility historical ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="a1a6927d75348ce0a128859a5e9cdd9c2df13cbc"
TREE="9a670c2f1fd7ccd627e0ed9ae204574074628e45"
BRANCH="test/e2e-historical-nat008-sec001-closure"
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-post372-evidence-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml",".github/workflows/preview-updater-check.yml"}
MARKER=b"__POST372_SCOPE_SHA__"
PINS={'.github/workflows/e2e-catalog.yml': 'cc04490d281b4f1b7a339e3b7566d2aed747a4736b67958a091e8efee4431068', '.github/workflows/e2e-regression.yml': 'ae9d071e1592209aed6677756ba8e74e410d31d4fd63925e11f2e98ae46542b4', '.github/workflows/preview-updater-check.yml': '17c26d5c04da3803136cc35c09b5fa98ba920469d672067f9f0930bb851d02ce', '.github/workflows/push-preview.yml': '0ab83da18a1a7ed03ca4f6069ae542103d8da28becf18ab7f3722d4041ff2198', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': 'c8a84baa8636f59e9d88159c46935e502f7c139741fc90edb6a5f87795f61e90', 'scripts/e2e-historical-admissions.mjs': '32e704082b35bf760434327463b8272bf850b023f694ecfb2bec306e5d73ad1d', 'scripts/e2e-historical-admissions.test.mjs': '59cf678616419f13c6f47db515db6d6ff05ca031c2b9099888f2f2f07f5fae8b', 'scripts/e2e-historical-ledger-audit.py': 'bc3c2cca53789444597cf4cdadc533c37c7f85424099e678eee5520353b1fd8b', 'scripts/e2e-historical-ledger-audit.test.py': '337289bd4d6f97f9756de93aa2593bc84d0cd8b490c107abafccb56f0f883763', 'scripts/e2e-historical-nat008-renderer-audit.py': 'a0686fb725e152c8efd52ee4337fb3f8fbfb36c5751788d0c21b680b8b597212', 'scripts/e2e-historical-nat008-renderer-audit.test.py': '70b0f42460e76ac7c2514a944bf7b0bd38f51f89fee4c2570f8077fa92b4c413', 'scripts/e2e-historical-native-app002-cohort-audit.test.py': 'ef1529cb1f826558973b78aa67b5ba652eafc85400d669cf73c96fd98168203d', 'scripts/e2e-historical-native-sec001-linux-audit.py': 'a80146576895fe63289ae668d9c01cfd4f38958a33ab602d65e045d410450555', 'scripts/e2e-historical-native-sec001-linux-audit.test.py': 'b82aba502615558f6adea7483083e2e8e273c35718fc670bccd478fbed1e8aa0', 'scripts/e2e-post372-evidence-scope.test.py': '522d959750f102219ac7531d50095cd77e9924bb6b55a713a22e0161d6e5302f', 'scripts/e2e-post372-retained-dmg.py': '819f05d43bfd703adaee737e5c8a0f2eb2769a4755ba0013889b2798ee9b5737', 'scripts/e2e-post372-retained-dmg.test.py': 'c216d19676c2ed0791f544a6e9181f73f302b8dfa495456229cfd00af4e96f98', 'scripts/e2e-post372-security-accessibility-audit.py': '2a8ec7bfae2780e33f005e1250329c55926a282d0c21510b7fdd9d528222e42b', 'scripts/e2e-post372-security-accessibility-audit.test.py': '9a339a16f906da20b13858642bd34e0134375893e1b1db9ded02b2cbaa7aa098', 'test/e2e/catalog/historical-functional-ledger-post372.json': 'df36b16656b71060d6a0d596372e54df9458b39c84ce7c89de6a42f7a4b9df67', 'test/e2e/catalog/historical-nat008-renderer-proof.json': '8d5adb492edc0d429dd77f94f7d5f4de7fb6bc7710b6800629c9343fb8327e13', 'test/e2e/catalog/historical-native-sec001-linux-proof.json': 'f327f79c37f19a2a5e87d0f562740f34874509c698b333a2801b1ec135f01db4', 'test/e2e/catalog/historical-native.json': '80ccc2ba9268b112414c5a847c0b9cbb721e431cb17e8c2c2527641527606285'}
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
    req(env.get("GITHUB_ACTIONS")=="true" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(REPO_ID),"foreign hosted route")
    head=git(root,"rev-parse","HEAD").decode().strip();req(env.get("GITHUB_SHA")==head,"wrong actual checkout")
    event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text())
    req(event["repository"]["id"]==REPO_ID and event["repository"]["full_name"]==REPO,"wrong exact repository")
    parents=git(root,"show","-s","--format=%P",head).decode().split()
    if event_name=="pull_request":
        pr=event["pull_request"]
        if pr["head"]["ref"]!=BRANCH:return False
        req(pr["base"]["sha"]==BASE and pr["base"]["ref"]=="master" and pr["base"]["repo"]["id"]==REPO_ID and pr["head"]["repo"]["id"]==REPO_ID and pr["head"]["repo"]["full_name"]==REPO and env.get("GE_E2E_PR_BASE")==BASE,"wrong exact same-repo PR branch/base")
        req(parents==[BASE,pr["head"]["sha"]] or head==pr["head"]["sha"] and parents==[BASE],"wrong actual merge parents")
    else:
        if env.get("GITHUB_REF")!="refs/heads/master" or event.get("ref")!="refs/heads/master" or event.get("before")!=BASE:return False
        req(event.get("after")==head,"wrong actual push head")
        # Ordinary/mixed pushes keep their normal packaging. Only the exact
        # one-time reviewed source cohort can use this special route.
        if paths(root,BASE,head)!=set(PINS)|{SELF}:return False
        req(parents==[BASE],"wrong actual squash parent")
    payload(root,BASE,head);return True
if __name__=="__main__":
    result=classify(ROOT,os.environ)
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact post372 cohort PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_post372_evidence="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactPost372Evidence":result,"caseAdmitted":False,"productBuild":False}))
