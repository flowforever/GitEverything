"""One-time exact evidence-only Mac integrated restart signed ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="5cb85acaaee1ef2204e9c26391fd0bbc492223a4"
TREE="14938a79680577505db71d089ec4a9892b650db1"
BRANCH="test/e2e-historical-signed-mr-native-cohort"
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-post370-evidence-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml",".github/workflows/preview-updater-check.yml"}
MARKER=b"__POST370_SCOPE_SHA__"
PINS={'.github/workflows/e2e-catalog.yml': '74e2711f47110de9b892985c05639f91443ce9fef14099898a75eca1a64271c3', '.github/workflows/e2e-regression.yml': 'a07504313a667e36bedcbfe18a49a391389cb5278da7783323279834c08c73c2', '.github/workflows/preview-updater-check.yml': 'fc40af21f9a2f4e32c771f15b8e1c3ff37ceb1877a779e9cb94ba86005a060ba', '.github/workflows/push-preview.yml': 'c0fd1f5231e46fc9978991676651c62f04943c248855cae77a91d667c5b67009', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '9a578437528f29e4427f74004b3bf098861090d1fcd0e6c277c605a74abf70bc', 'scripts/e2e-historical-admissions.mjs': '8f311f8651b8d9a4636b1099020d937404cbb64bfc89c2c5262e0c51b2c9ade7', 'scripts/e2e-historical-admissions.test.mjs': '6d90a7aabc0b607e973c45e2f0419bf52211f9a26c3c189325583eaf1509ca70', 'scripts/e2e-historical-ledger-audit.py': '844c0e7b352216c42a0fb77d854761100af9da75cb74f70318530d2cab189ee7', 'scripts/e2e-historical-ledger-audit.test.py': '4176c115afbb7fcb4ab2e463bf608d44cb12520c3a4a07df8ec155e059f74b4a', 'scripts/e2e-historical-native-app002-cohort-audit.py': 'dc1f7b3d2c1946ecaade8e69526e88da3d3a60bcc887a4c2b17e39e3b0bab615', 'scripts/e2e-historical-native-app002-cohort-audit.test.py': '6e882ab7742afee8d5ad718925602ac1ad27f9c1bfbead2522fdde318e5498f8', 'scripts/e2e-post370-evidence-scope.test.py': '781ab8191374ca36a208780456e34647c836edde767400ba77f01fdd7ab447c1', 'scripts/e2e-post370-retained-dmg.py': 'cf22d570bcabc3aa976060b9426fa12ce84b2e6d5cb8b515eb7b83d9781bb75d', 'scripts/e2e-post370-retained-dmg.test.py': '1fc3a9610b42ba9fcde5bf773c79a1a7010f27573f903966208d5edd5a26825f', 'scripts/e2e-signed-macos-restart-historical.test.py': 'd8d8817f2f012756594e314dbb0d51040bd9b21be805de84ae58a980f008145a', 'scripts/e2e-signed-mr-review-diff-historical.py': '546fe63120dcd477c7325b40701a80afa923aba85d661a277ddca976ce0301b6', 'scripts/e2e-signed-mr-review-diff-historical.test.py': 'ab1cb49f61eb88d5ca565552de8aafb9a5a75e67d224cd56ab56f334f92c9adf', 'scripts/e2e-signed-windows-index-historical.test.py': '7ef1aad84bc192f734a2ee3bdac253c871debddee0b894966630cf8259f626cb', 'scripts/e2e-signed-windows-sync-historical.test.py': 'f5e56394b547056ce3acac3cece5383068175e730643df3efbde8328bd723790', 'test/e2e/catalog/historical-native-app002-cohort-proof.json': 'bc37e0f18d4e2738976079c4b6e8d1f995782c0c35fed3beeb4cd8a7873ed335', 'test/e2e/catalog/historical-native.json': '1677d12f8a990fea14d8121d9ed596477e0f02224d439063a3d88a57302485cb', 'test/e2e/catalog/historical-signed-mr-review-diff-proof.json': '84dc80ccfc03d2cbbdfc82a71b471a17a5c0168774619fcefb8c9f12646354e2', 'test/e2e/catalog/signed-core.json': 'b26646153f22b3b1682c6ea8e4cd4453dd8500eb57f8ac355c34bd9252718afb'}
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
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact post370 cohort PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_post370_evidence="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactPost370Evidence":result,"caseAdmitted":False,"productBuild":False}))
