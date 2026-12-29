"""One-time exact evidence-only Mac signed index-only historical ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="c93e12e7f69605f8c0b6f54a551969469971a1ce"
TREE="eb666eefccda6119383b02f05f05236fba5480eb"
BRANCH="test/e2e-historical-signed-macos-index"
PRIOR_HEAD="465b9659f44805f2c236325a3c8de421d218d411"
PRIOR_TREE="f4bd0cc1801b344c767b485808e44bc628f07dbf"
PRIOR_PR=379
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-post378-signed-evidence-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml",".github/workflows/preview-updater-check.yml"}
MARKER=b"__POST378_SIGNED_SCOPE_SHA__"
PINS={'.github/workflows/e2e-catalog.yml': '248ffed3dd7a9b759aade01a6ba62d5b147872e0ecc65658ecb171b7063bd8a5', '.github/workflows/e2e-regression.yml': '1a08e5d10d4bf93255a30f3098377f39a74ff5446893379ee8f782003f35857c', '.github/workflows/preview-updater-check.yml': '320aaabea42932ad452e256c1b364b6aa205aa8958d4f706346fc67ce27e380a', '.github/workflows/push-preview.yml': '0ead563df07c767fa2b6cea8fa2332ef5d84df5c89daf4e1406c317ba88b567c', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': 'bdf7f13ac6320d55731c12f4e97490726ecd0b35f8b7f22594d90df3dee3e8e4', 'scripts/e2e-historical-admissions.mjs': '0a5d603cb4ebc1ce0f4ddd91e565e6b6b0a3f8286d9b1fe71d452e9a676581ca', 'scripts/e2e-historical-admissions.test.mjs': '5d6cf24b7bf059058f99b0cbb239c300a043358d59eb2df0780c119be64f13d3', 'scripts/e2e-historical-ledger-audit.py': '77a738037bcd76e806b3eabbecba0d1cd3a7dc6a91e0d27c13b6c572047f1eee', 'scripts/e2e-historical-ledger-audit.test.py': '9b1de2c1ebf4747b907b7d917eb684e514b57e646aca31eac761ad767c7a65a7', 'scripts/e2e-post375-sec002-audit.test.py': 'af6112165804e98fae752014f693e5db565b0d70f9b9bff568ebf689d5e87f08', 'scripts/e2e-post376-int003-audit.test.py': '9d2e1aac555da8c1e5b4b1c7d2470e986e57e454db3579ddc5d7254d8e10445f', 'scripts/e2e-post378-signed-evidence-scope.test.py': 'cef3bd7ef3f0a0ecd2f1f8f051887058d15ccd4e83071c8ab9dda1e02b0e7808', 'scripts/e2e-post378-signed-retained-dmg.py': '4116cd97066f6f8452318bed2850f6385c7997b7ee7e3608980b991c4ed111c8', 'scripts/e2e-post378-signed-retained-dmg.test.py': '0c0586a6b395952f9ff23bd1c55121765199d690e74fb1c2643fc53bf12ade7b', 'scripts/e2e-post378-signed-retained-regression.py': '241ce754010757d23fbc78a5d88475659c7cc6c53b0e34a70a13d70c9304d774', 'scripts/e2e-post378-signed-retained-regression.test.py': '5c2f44cc0a8bca410506e8a7a95a07106d8093ae0abd7327e98cc3f6c90a6508', 'scripts/e2e-signed-index-test-snapshot.py': '3d349e3803742fcc11471b40568812d80a0777bd211bca4349d23936378a2ceb', 'scripts/e2e-signed-macos-index-historical.py': '77b8291fd168821472a37ef6fea5ce20b07e23bc752ef6514a88c2e80015300c', 'scripts/e2e-signed-macos-index-historical.test.py': '585366cfe7a82dbc7d0bed1f8ed1243c8a164365cac46fca7768ade5459938d7', 'scripts/e2e-signed-macos-restart-historical.test.py': 'bfdcf25dcec4a818e70293fccd7cbcec3858d9bee843946eed4ee3295f16cd86', 'scripts/e2e-signed-mr-review-diff-historical.test.py': 'e5e919268a0eea194bade56adb7dfbc2c70b4645a61a2f995e2591f262c19123', 'scripts/e2e-signed-windows-index-historical.test.py': 'cf9748f225cf622ae32e4bc47084a1bf9886e2991ed5a476ac4a2ec4088f162b', 'scripts/e2e-signed-windows-sync-historical.test.py': 'dcc1a7b306077966643518c07287298f5ded0c483d3e7c7e3f830b3f9b470d6b', 'test/e2e/catalog/historical-signed-macos-index-proof.json': 'b0cb3890aa4c8c5ae2f2f65c3fb33d9124af60a3cde65bf80a4038682fb47f27', 'test/e2e/catalog/signed-core.json': '77be53c26ab641fc180e925f4b2025ffd4eae4ffd77a3b8ed9afb5b095b4579b'}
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
        req(event.get("number")==PRIOR_PR and pr.get("number")==PRIOR_PR and parents==[BASE,pr["head"]["sha"]],"wrong exact correction PR ancestry")
        req(git(root,"rev-parse",PRIOR_HEAD+"^{tree}").decode().strip()==PRIOR_TREE and git(root,"show","-s","--format=%P",PRIOR_HEAD).decode().split()==[BASE],"wrong immutable prior reviewed public head")
        req(git(root,"show","-s","--format=%P",pr["head"]["sha"]).decode().split()==[PRIOR_HEAD],"wrong exact nonforce corrective child ancestry")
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
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact post378_signed cohort PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_post378_signed_evidence="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactPost378SignedEvidence":result,"caseAdmitted":False,"productBuild":False}))
