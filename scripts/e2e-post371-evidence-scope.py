"""One-time exact evidence-only Contract and Renderer historical ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="4f96949d91202bbd7b57c26a2caee21fad082305"
TREE="4282a65ae5e4cf75a166e3fc62720219f68278ba"
BRANCH="test/e2e-historical-contract-renderer-closure"
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-post371-evidence-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml",".github/workflows/preview-updater-check.yml"}
MARKER=b"__POST371_SCOPE_SHA__"
PINS={'.github/workflows/e2e-catalog.yml': '0ba59086a6281cba09569d74ee82cbcfdf181193ead30f335deb040e6bf6d73a', '.github/workflows/e2e-regression.yml': 'a9f6fb90a8356cfb986a3f488f213127952cc06799f3f78d6e5460ddaf28883a', '.github/workflows/preview-updater-check.yml': 'da0becf34f61c2c7205c52e7d1074d2ee424b450696fea9084b7193763bbb20d', '.github/workflows/push-preview.yml': 'bd74dcf16df802ba75daf3c4449aa2c4159ce7ffd097c6a2bec11d2d310eb7ed', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '3d828810a4c5d2ade2fde4903165605177ebd3ff94bebb6e2b885777b0afd764', 'scripts/e2e-historical-ag002-renderer-audit.py': '521c075c36268ceb727adad289cb51a512c7f767e0fb454171c3cbf9f9f0f0ba', 'scripts/e2e-historical-ag002-renderer-audit.test.py': '13cb3ecb26916a1ccae638fa5694afdf781b5347290daaef62b4bc247f198ac8', 'scripts/e2e-historical-contract-closure-audit.py': '483c4cc6c8d26e94d1bf2d25d655eedcb902402810c4e3ebf5df6c63b7f35fb9', 'scripts/e2e-historical-contract-closure-audit.test.py': '0faaa3563ac760d3047e2ac29a29a68548e3f1d9d02fa23a6403518bed7910c6', 'scripts/e2e-historical-renderer-remaining-audit.py': '38c5b011778153dd7192c67f4437b57c7315ed52129e68a6ad5b87e414433509', 'scripts/e2e-historical-renderer-remaining-audit.test.py': 'c5ee2b0754045322e7432e521f30e66eec49b144d75d4e65d298f7808aaee0bb', 'scripts/e2e-post371-evidence-scope.test.py': '12fc4017ad4e89628d0ef462add91ab180deac63c1e9cc04f1872cd3ce224d1a', 'scripts/e2e-post371-fixture-predecessor.py': '767f5e950fd2b4d9cc5329fc1138338b0a4f22732ff086850b85c0c986fc2bd3', 'scripts/e2e-post371-fixture-predecessor.test.py': '99bc347f2824350d69d32e1fb6f710b671ba0e8ca6db07c3edde6d5663ef7e30', 'scripts/e2e-post371-functional-closure-audit.py': 'e91983942940c97bfbdda4ba00db0852fce4ac2c447c84af7b364ebbc43f7d9b', 'scripts/e2e-post371-functional-closure-audit.test.py': 'a38397fdb7ca6611c06d4652f38868e3df2d4712c0145ca443379703332d52ff', 'scripts/e2e-post371-retained-dmg.py': 'd385467ff94d0b1508e41cf36cccef8103337d7346689936aec5b961fe0e64f5', 'test/e2e/catalog/historical-ag002-renderer-proof.json': '32f73e0c5222e325742a82643ec213dbc8a92eabc5fdadc009d4e20ca4afe3dd', 'test/e2e/catalog/historical-contract-closure-proof.json': '596abc04c418a7bc1bd1630ae28ea1b542ff6204f28f376f7643c4015ccf5a7f', 'test/e2e/catalog/historical-functional-closure-candidates.json': '3caa1f2970930fcf8d5e4bd3e30945d0678ba300123399aaa64fda1dcdb45543', 'test/e2e/catalog/historical-functional-ledger.json': '4ce0f423ffb97d012e1883d61ca0044520987010d788828f65eff02786efa0c0', 'test/e2e/catalog/historical-renderer-remaining-audit.json': '004293fbdf460a7f946ee6a8f8805c81a11ad5079782e918dc2a94316d4e03b0'}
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
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact post371 cohort PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_post371_evidence="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactPost371Evidence":result,"caseAdmitted":False,"productBuild":False}))
