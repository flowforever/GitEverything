"""One-time exact evidence-only Mac integrated restart signed ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="0239ca0ae7d945330c0ec2f26d6e601eda1e831b"
TREE="8f9de3c7d138a0e58bf30d3dff3ccd6f395516cf"
BRANCH="test/e2e-historical-signed-core-macos-restart-windows-sync"
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-signed-macos-restart-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml",".github/workflows/preview-updater-check.yml"}
MARKER=b"__MAC_SCOPE_SHA__"
PINS={'.github/workflows/e2e-catalog.yml': '76383d421490146ef6abf9bd9cd88f5efc62509965ab39f22bf98a2ac64ed0b2', '.github/workflows/e2e-regression.yml': '62470bfc41c55386d2bedcf037097e48b21d98de6ba6030b6945283d7a2c75f3', '.github/workflows/preview-updater-check.yml': '0842952825e3434d2d67b66c7896e266f592cb6bd2909819ae1c3d1ddf43092e', '.github/workflows/push-preview.yml': 'cc5041f867683dee1f0191eda4985a8e8bb3a77073aef88693665f108d5487e6', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '83d74647c0c3382160772d549e9f0f270f514bae25814495f647f1732f6061c4', 'scripts/e2e-historical-admissions.mjs': 'a50dc03342a2197e7a3a863f9c19b8fdca0a618e0183a87ca92ade7f2655d2ae', 'scripts/e2e-historical-admissions.test.mjs': '4a233bb4b1b9a6de8af619549ee3d71c2baf70efa564479e48e4907c717024ae', 'scripts/e2e-historical-ledger-audit.py': '999865e07c19fdd8551b8ab4ad1cdad24fb681d4591d3e335dc89131751858e3', 'scripts/e2e-historical-ledger-audit.test.py': '584907b7612f90118c0d7dbfae19fcc8b462c7c0ab312f13758a1303561d9f39', 'scripts/e2e-post369-retained-dmg.py': '2d3902a1a5dffb5ab13cfa7d089ce1c05b237864163255322cde1a52ed003e64', 'scripts/e2e-post369-retained-dmg.test.py': '9f5c4aef8fd29b75fa9cac361bac0256e0e27c38bbba33bfad2abce05a33fd6d', 'scripts/e2e-signed-macos-restart-historical.py': '7601baff54995c8f1f97f8ffbe4c46f28cba8396ab82beefc3159ebe4b87b387', 'scripts/e2e-signed-macos-restart-historical.test.py': 'fc148bc7a21451e96756f046cfd255bcde7a9157131fd3a4091429f548ae8f69', 'scripts/e2e-signed-macos-restart-scope.test.py': '04033f4d29c095465314c57d80cb07d62a36a664a575afdca6cd55d9b6112eb0', 'scripts/e2e-signed-windows-index-historical.test.py': '889f9ce3b236c4f5c953e7dbeca016751a54237076a458338fe21f94879f9b95', 'scripts/e2e-signed-windows-restart-historical.py': '19fd98fbf678bfca543f1d4c42afb4de48a2ffe4eb5acc030bd4cb34b9884372', 'scripts/e2e-signed-windows-restart-historical.test.py': '98bc0cdc847a4afc016549473800e779b240f21b46b3a4df6ea9c1a434c2b4ec', 'scripts/e2e-signed-windows-sync-historical.py': '25dd0a93ac906b091b09949fb02b801629971ff28723c2de42b2d87a86c6a428', 'scripts/e2e-signed-windows-sync-historical.test.py': '89e8ccf629cd74604289ae6d813a6db991fd20a28a6059a27d2b6184579c5ef7', 'test/e2e/catalog/historical-signed-macos-restart-proof.json': '255c3b5819aa41a71fc91269604979093e5facdce4752ea95369c8d889931e87', 'test/e2e/catalog/historical-signed-windows-restart-proof.json': '545601c9f3f3d3e18dc938169f4ec9d66ccf1b9643365d203beccba7a21fc5aa', 'test/e2e/catalog/historical-signed-windows-sync-proof.json': '2bfa8c836af4e1a04828bc2b30460d6ea84f08e56ed46beaca472208a1092ea2', 'test/e2e/catalog/signed-core.json': '5ec2805fd3ee450ca88af9a9cbaa13ffc37c4e2f71c2333243179c27762dc5e6'}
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
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact signed Mac restart PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_signed_mac_restart="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactSignedMacRestart":result,"caseAdmitted":False,"productBuild":False}))
