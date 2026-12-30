"""One-time exact evidence-only Mac signed Beta/Cancel composite historical ledger scope, no generic exemption."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="c329954d38b851d22cd8e932d3fbde5263aef755"
TREE="cefacad67a1a5b572d1fd0b8a76071b7e03c6392"
BRANCH="test/e2e-historical-signed-macos-beta-cancel"
PR=381;PRIOR_HEAD="a71644124756a717c813f674f688109bc47fd778";PRIOR_TREE="8ffc825b745edf153857cb9f9c1915bb63ba7a16"
REPO="flowforever/GitEverything";REPO_ID=1460836179
SELF="scripts/e2e-post379-mac-signed-evidence-scope.py"
WORKFLOWS={".github/workflows/e2e-catalog.yml",".github/workflows/e2e-regression.yml",".github/workflows/push-preview.yml",".github/workflows/preview-updater-check.yml"}
MARKER=b"__POST379_SIGNED_SCOPE_SHA__"
PINS={".github/workflows/e2e-catalog.yml":"ee57340045297a9b6a253e45fe465f97e3826ddccb1057f2000c9df2858d9d39",".github/workflows/e2e-regression.yml":"c68f4cf03149baec2ebbd1bf8c35b796e07519deba926dea25cb4d5c5e726c7f",".github/workflows/preview-updater-check.yml":"e8bc078017f50cad523daa5645ff95686732438726d6d04e60bcfeb1a0e97d19",".github/workflows/push-preview.yml":"d054e02afb4d59c7bf2866faa9ad16fe07acf545ea1a1ce45435528b029d10f3","scripts/e2e-historical-admissions.mjs":"d6385dedde4d6de1c2ee0215bbe3eb8def47c62ad407b8dea62228335f903b7d","scripts/e2e-historical-admissions.test.mjs":"1dd2533534ce071468ee8bbb1091872b9d2838b3687afda7506bce4dd4ce2706","scripts/e2e-historical-ledger-audit.py":"a2a52585689ff75d8014a85a82bd5447719818f1087c8556fffa95368da24c1e","scripts/e2e-historical-ledger-audit.test.py":"d3ba8de11002126bc445b77c780d2c4724ab0cbab8e0d80f42d970b3d216af7e","scripts/e2e-post378-signed-retained-dmg.test.py":"03c144fd11ad3fd289fa55afbb8f04ceb32008cb42313e5ddb24358daa071d69","scripts/e2e-post379-mac-signed-evidence-scope.test.py":"31cab88b53f72256d0cfefa3fb0583729087f330bf1c00653fbd5f97252b64ca","scripts/e2e-post379-mac-signed-retained-dmg.py":"ade774b2ab941e85789618aefb04303950e637a9d4dec9819f81ab787dfbac17","scripts/e2e-post379-mac-signed-retained-dmg.test.py":"0a11ec776f6718ecbf292dd4ebfed5320074c0ea8736cf24c2ddb2cf460faa2c","scripts/e2e-post379-mac-signed-retained-regression.py":"b5ac40f5299bab22098ae672cd2fd0ab7fb0feccfc57dbcf7673abf534c2c229","scripts/e2e-post379-mac-signed-retained-regression.test.py":"6e4d09e9f7c9051ede34484bb0eb0b7787afd542e4f3b8e511fee847a7b295da","scripts/e2e-signed-index-test-snapshot.py":"995a4e4df07cdcb5623c834c8013da0b9dfdb45f5b4e99e9235c3cc341d031e9","scripts/e2e-signed-macos-beta-cancel-historical.py":"c54e1ab003af41f295bc0d809f4e056dade917fce38e29b3e91b0df65dfda407","scripts/e2e-signed-macos-beta-cancel-historical.test.py":"124732f64ceb038ce2ffc6f76ddb34a4b938ac437fb9cd19a9ae6ec83cde994a","scripts/e2e-signed-macos-index-historical.test.py":"e1b3b1525a2ecd88da9f767ff633623a3af973db6ddb39c181d0743950d087bb","scripts/e2e-signed-windows-sync-historical.test.py":"2bdc792c58dc90bcd574c02d4fee7d9de2f3b82b7bc846ff2bfcba078ce3e421","test/apple-review-browser/check-preferences.mjs":"a334e9d34a5db79476d2607295757eb68b321dbe1cb04e74160498f567030e5d","test/apple-review-browser/markdown-quiet.test.mjs":"d2f1c813556ffadc209ee9b9b6760ab56470f05f11b8963f8c517f35fcd962a7","test/e2e/catalog/historical-signed-macos-beta-cancel-proof.json":"8e8ac69e8c86ed92cd39af471087cdba5b9ca326130d7872811d30e28dfab8d1","test/e2e/catalog/signed-core.json":"4b2d8e5194b5982b80f9c6d0d5f9fdc0300088a4d04373c6ce807b47b1772a5d"}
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
    req(re.fullmatch('[a-f0-9]{40}',BASE) and re.fullmatch('[a-f0-9]{40}',TREE) and PINS,'unreviewed fresh base or incomplete exact evidence roster')
    event_name=env.get("GITHUB_EVENT_NAME")
    if event_name not in ("pull_request","push"):return False
    req(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872","foreign hosted route")
    head=git(root,"rev-parse","HEAD").decode().strip();req(env.get("GITHUB_SHA")==head,"wrong actual checkout")
    event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text())
    req(event["repository"]["id"]==REPO_ID and event["repository"]["full_name"]==REPO and event["repository"]["owner"]["id"]==1191872,"wrong exact repository")
    parents=git(root,"show","-s","--format=%P",head).decode().split()
    if event_name=="pull_request":
        pr=event["pull_request"]
        if pr["head"]["ref"]!=BRANCH:return False
        req(pr["base"]["sha"]==BASE and pr["base"]["ref"]=="master" and pr["base"]["repo"]["id"]==REPO_ID and pr["head"]["repo"]["id"]==REPO_ID and pr["head"]["repo"]["full_name"]==REPO and env.get("GE_E2E_PR_BASE")==BASE,"wrong exact same-repo PR branch/base")
        req(type(event.get('number')) is int and event['number']==PR and event['number']==pr.get('number') and parents==[BASE,pr['head']['sha']],'wrong exact same-repo one-child PR ancestry')
        req(env.get('GITHUB_HEAD_REF')==BRANCH and env.get('GITHUB_BASE_REF')=='master' and env.get('GITHUB_REF')==f"refs/pull/{event['number']}/merge",'wrong exact hosted PR refs')
        req(git(root,'show','-s','--format=%P',pr['head']['sha']).decode().split()==[PRIOR_HEAD],'wrong exact sole successor ancestry')
        req(git(root,'show','-s','--format=%P',PRIOR_HEAD).decode().split()==[BASE] and git(root,'rev-parse',PRIOR_HEAD+'^{tree}').decode().strip()==PRIOR_TREE,'wrong exact prior reviewed #381 ancestry/tree')
        req(git(root,'rev-parse',head+'^{tree}')==git(root,'rev-parse',pr['head']['sha']+'^{tree}'),'wrong exact PR head/merge tree equivalence')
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
    if sys.argv[1:]==["require-pr"]:req(result and os.environ.get("GITHUB_EVENT_NAME")=="pull_request","exact post379_signed cohort PR proof-only route required")
    elif sys.argv[1:]==["preview"]:
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:f.write("exact_post379_signed_evidence="+str(result).lower()+"\n")
    else:raise ValueError("unknown scope operation")
    print(json.dumps({"exactPost379SignedEvidence":result,"caseAdmitted":False,"productBuild":False}))
