"""One-time exact evidence-only SEC002 Linux native historical ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="ab2bbccabc7d3571b821c328023915192dbc4fe6"
TREE="501ace47e6cec8decb670fa1f1c894f548240556"
BRANCH="test/e2e-historical-sec002-linux-closure"
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-post375-evidence-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml",".github/workflows/preview-updater-check.yml"}
MARKER=b"__POST375_SCOPE_SHA__"
PINS={'.github/workflows/e2e-catalog.yml': 'b39ad45e73865f89e01a4b7c07bf4b3e3855abde01d9a51cbdf6da84a507bef5', '.github/workflows/e2e-regression.yml': 'b24253f10eb6c519b0fed3303449f6f7737a572625f6a92ea4d2819663a5fb5a', '.github/workflows/preview-updater-check.yml': 'f6a145722409c3848386a0cbbca12148f06f0904adaa04c12b14b9e9e8452304', '.github/workflows/push-preview.yml': 'ec9ed1d1f9e7079c1e03ca3f132e0177aad915b2292c5e13478dd52962190c75', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': 'd1b2c239b2ef076f6cf980e22143c5bde805b4882744b00929ba85194a106939', 'scripts/e2e-historical-admissions.mjs': 'a9b7cca9eefba37ec8aadad441199855cd02b47faa0cdd86b8adf4a1618d2ea1', 'scripts/e2e-historical-admissions.test.mjs': '0b0548ae908680e2de480c3d26df68b7679973c0a239e0f436ee8cc870e63cd4', 'scripts/e2e-historical-ledger-audit.py': '09126a0a567bce74f3893f4e2545a859b7c40e0fbfe8b58c345fcdad3ef333e1', 'scripts/e2e-historical-ledger-audit.test.py': '673548f5b02ab00586ab27d874f8198e4c294d929663675a55732ffd249efeea', 'scripts/e2e-historical-native-app002-cohort-audit.test.py': 'bcf915a0e54683ad8cced239f06add8ac90dc46ff97ae970a9208fb377738ddb', 'scripts/e2e-historical-native-sec002-linux-audit.py': '0f2aa4af68fe46071db7130ff3a1126a30bb2fbff921d67c631cd4f45f14133f', 'scripts/e2e-historical-native-sec002-linux-audit.test.py': '1064c8b1c0bc0e903064fa888878868d59c7bc4e0aff8ce4e76baf6917b680c6', 'scripts/e2e-post375-evidence-scope.test.py': 'c45d4528de098ac439ae792bbbb4889a269ab19df49187114df46032c5f675ac', 'scripts/e2e-post375-retained-dmg.py': '75f8d6f29d9b444307fac26d025b265c497f3fb3d70de272fdc445ef549978d7', 'scripts/e2e-post375-retained-dmg.test.py': 'c83faff6f173f1c0cc34df5f75ecd2a6142ec9a8cfa9761a1769327816885350', 'scripts/e2e-post375-sec002-audit.py': 'd726aeb1a324c8ae3ab349027aa45faf5096cb359784aec947b225651ce5bbb1', 'scripts/e2e-post375-sec002-audit.test.py': '7e50e39bb8ac7bc965a5e0a675f49f38024c74961f437a8f3950c0060bc636bb', 'test/e2e/catalog/historical-functional-ledger-post375.json': '88c0de68dcefc8c0d3994ae03c33238e18630fb97df6b0a2ecca4b310d5c71ef', 'test/e2e/catalog/historical-native-sec002-linux-proof.json': 'd7088a548bab5db22cefcac1087cc7a3d4a8a8d35bd5f5ef5f59742962262ada', 'test/e2e/catalog/historical-native.json': '930515e55f0572e8365b0b32388eb1d7d0ddabde9adbe3e7cac5f8b869719370', 'scripts/e2e-post375-retained-regression.py': '93af076b385717467eb8297618502c331e2b1c06818018899e13e8c2c42dc719', 'scripts/e2e-post375-retained-regression.test.py': '12e33e8ef10f471664acb64de758dfcd2ec8702bf0de3367cf9577503cd3565b'}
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
        req(parents==[BASE,pr["head"]["sha"]] and git(root,"show","-s","--format=%P",pr["head"]["sha"]).decode().split()==["a0e2241eaada3c6dad0d24d76c087b1004207604"],"wrong exact reviewed two-commit PR ancestry")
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
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact post375 cohort PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_post375_evidence="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactPost375Evidence":result,"caseAdmitted":False,"productBuild":False}))
