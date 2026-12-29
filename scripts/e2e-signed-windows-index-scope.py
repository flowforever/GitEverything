"""One-time exact evidence-only Windows and Linux Agent signed ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="01b577d0e39114ec5ea545b752c4f714f1284dab"
TREE="3bd541df12f79d39d0349ca8aec65117424b199a"
BRANCH="test/e2e-historical-signed-core-windows-agent"
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-signed-windows-index-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml"}
MARKER=b"__WINDOWS_SCOPE_SHA__"
PINS={'.github/workflows/e2e-catalog.yml': '0d6fdded03f28041ebb43c2c3a95902e1b1fb18074121cb3a1f2cb9c1f962baf', '.github/workflows/e2e-regression.yml': 'f9657b8b19d1d16979754412751852f57873a3bd3e8c5aa228f21a009c7c8f05', '.github/workflows/push-preview.yml': 'f88b7958d164ef9a90df04b6ae1fd2b627edca6a5abf0387c7ee7cf6f94fdea6', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '721b3fbbe717cfb2613ed8f5283367db35fd210bc067732131fc1d673afd538e', 'scripts/e2e-historical-admissions.mjs': '54566ad67418da449a3a9b063d1d5c0f898a23017771f4e8318fc88e0d106ce9', 'scripts/e2e-historical-admissions.test.mjs': '32edbe22a8ca2f5bee539d02cc003cea62ddd6541d2519442072eeaf8c8b8c75', 'scripts/e2e-historical-ledger-audit.py': '8d3207634d80b03c51195c11b5ceae90d5b78de067fbcaeb85da996a3e3fa38c', 'scripts/e2e-historical-ledger-audit.test.py': '9483c071bd8b8ee876369f16ae738a70e39098e95f5af0f1772dcaf2d6231757', 'scripts/e2e-signed-agent-session-historical.py': '5bc0db58b644dd2aba8239c14a8c2baacaaf5530aeea60d7c90833513bcc0163', 'scripts/e2e-signed-agent-session-historical.test.py': 'b2ff9152e995cb76f2e3c43e1265d9294325875f8c39a631036d2f32c4bef17e', 'scripts/e2e-signed-windows-index-historical.py': '48d3443af8f9c4a4ccdbd847518467354673e4ceb98e8c278301b3ebb4d44cf6', 'scripts/e2e-signed-windows-index-historical.test.py': 'e20ba4d11b566c991a67f7e0de3ee1870f8a8fd8af301463d14ba8c5418de415', 'scripts/e2e-signed-windows-index-scope.test.py': '6026cd4dfcce1c24c862aaaead4f2e98301461138ca18a8f8d9d9b9e63f57732', 'test/e2e/catalog/historical-signed-agent-session-proof.json': 'f726f95c83be731ac379bc970815c5a8009b630fba4642bdeab1e088bd4a3a79', 'test/e2e/catalog/historical-signed-windows-index-proof.json': 'ed478d8f8341fa41ea058ff81a3dbfa1f4a7726647bdffa6fe880979c9c24cc8', 'test/e2e/catalog/signed-core.json': 'd13e35c9347bd19a0b6b8b9e7ac34f1e41d0d92108a2004bf1b2b9c1b159c262'}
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
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact signed Windows PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_signed_windows="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactSignedWindows":result,"caseAdmitted":False,"productBuild":False}))
