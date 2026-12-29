"""One-time exact current-candidate Linux retained two-row dispatch.
No master/product/ref change, no packaging/build, no canonical or historical admission.
"""
import hashlib,json,os,pathlib,subprocess,sys,urllib.error,urllib.parse,urllib.request
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"
PARENT="e8bbc5c983421d96f52da8076fc903ea77e4402c"
PARENT_TREE="d1a80624dd5c4a49caa88575d9b6ad9935122921"
REF="refs/heads/test/e2e-current-linux-normal-retained-app006-app008-dispatch-20261230"
TARGET="test/e2e-current-linux-normal-retained-app006-app008"
TARGET_SHA="e44b70386dd0a923d6a6b7cec540da506c49ed1a"
TARGET_TREE="2edd55de0759bdd863cdc3ea3149eaa7619bba68"
PRODUCT="e532c429af8a1e6adc6c31216496d31a6fec4046"
PRODUCT_TREE="849e465a610ec48d012249b3393ef8ae3f9ee1bb"
PRODUCER="9ca5fabdc1c7eccdfd8dbb3d8ca317980371f4ab"
V5="d17e257d801f962f744980d93ff6f7e3594ac07d"
V5_TREE="a501190e146f54d42102190120a142b6d1eb3cf0"
V6="0d162e04bfd5efac0c48f8fc817c6cf3ad287dc7"
V6_TREE="db11d773ea5e78a320d0027f84140ae9a2a11ea1"
PR_BRANCH="fix/mr-close-reopen-selection-retention"
V6_JOB=162897375554
V6_RUN=52639338493
REPO_ID=1460836179;OWNER_ID=1191872
WORKFLOW=".github/workflows/e2e-one-pass-dispatch.yml"
SELF="scripts/e2e-one-pass-dispatch.py";TEST="scripts/e2e-one-pass-dispatch.test.py"
FILES={WORKFLOW,SELF,TEST}
TEST_SHA="fdbde8709114674309b112f7d45ccc3753d23ef9cdadf1293d947f77eea15fb3"
WORKFLOW_NORMALIZED_SHA="d228f47b699ab23fd7e534c08ff5b2c62eea0ee4dc1b0bd563a3b357ade81aa0"
D=json.loads(r'''{"v5":{".github/workflows/e2e-regression.yml":[["100644","69fb5f80efc55013f82c4d3541c75110c2277b55"],["100644","47cce35161ad309907abfe840d9dbf614ff466f0"]],".github/workflows/frontend.yml":[["100644","c407d078b559128db6fd80a2b947edd471573b3c"],["100644","bab6eb32d468c0eeed26b609fbfbf776d1c00327"]],"scripts/e2e-current-native-normal-retained.py":[null,["100644","3151ea72ef34350be67e9eaea94df50c4f1bd3db"]],"scripts/e2e-current-native-normal-retained.test.py":[null,["100644","783834c9844c1a2655e4b81a858ff6cd98c5d235"]],"scripts/e2e-current-native-normal-runtime-setup.py":[null,["100644","dd81a5e3e6d9462f9abb849889a597669ac4d87b"]],"scripts/e2e-current-native-normal-runtime-setup.test.py":[null,["100644","f1fc641344b8eed827d9e484e1e2f1437f408c1a"]],"scripts/e2e-pr380-frontend-retention.py":[["100644","515b41a157c5e87176522f7c1ecd0adb501b90a6"],["100644","b1e6711d37c2b5354dd10f437e3479cf5f6344eb"]],"scripts/e2e-pr380-frontend-retention.test.py":[["100644","8598abaf2297dbf41d1bd3d1909288701d63f274"],["100644","dcf52387e99752ea2f2d2f7b0ea4b82899c41254"]],"scripts/e2e-pr380-retained-native-download.py":[null,["100644","333499dc43bcad2f76ba0e3de7d8c803058418ed"]],"scripts/e2e-pr380-retained-native-download.test.py":[null,["100644","6c326799c68d1efc5d963a5d191ab200bccf36c4"]],"scripts/e2e-pr380-successor-retention.py":[["100644","eb32a2778daa0af8e0c259cf2894d9640860511a"],["100644","de6bc1fc18dbd778e863e106e2c8a53e5d8cc043"]],"scripts/e2e-pr380-successor-retention.test.py":[["100644","31be0154a7fe61592fc4354e75052003f53e60ad"],["100644","70b93673c93838da30385640820121edd8d9c425"]],"test/e2e/current-native-normal-runtime-dpkg-roster.txt":[null,["100644","1ddfb1bdab516c107c44016585f5fbf1c5199b4c"]]},"v6":{".github/workflows/e2e-regression.yml":[["100644","47cce35161ad309907abfe840d9dbf614ff466f0"],["100644","f09f58f7e0d9d011190a346091e68a915d49b9de"]],".github/workflows/frontend.yml":[["100644","bab6eb32d468c0eeed26b609fbfbf776d1c00327"],["100644","169e0a694b1071a0fc9f2cd890e3114115a54f0a"]],"scripts/e2e-current-native-normal-runtime-setup.py":[["100644","dd81a5e3e6d9462f9abb849889a597669ac4d87b"],["100644","e1b75556e83f3a310a138fd7bd0e28fe1bea01ed"]],"scripts/e2e-current-native-normal-runtime-setup.test.py":[["100644","f1fc641344b8eed827d9e484e1e2f1437f408c1a"],["100644","e2029e17bf6d8f96b4ed2f4358f19e05def6721b"]],"scripts/e2e-pr380-frontend-retention.py":[["100644","b1e6711d37c2b5354dd10f437e3479cf5f6344eb"],["100644","17c68de414cfbc205b7cf30430ddad7ceb8ac900"]],"scripts/e2e-pr380-frontend-retention.test.py":[["100644","dcf52387e99752ea2f2d2f7b0ea4b82899c41254"],["100644","93c85fe265674dc184d2d4b27d6c8056f581c890"]],"scripts/e2e-pr380-retained-native-download.py":[["100644","333499dc43bcad2f76ba0e3de7d8c803058418ed"],["100644","ac380f8cae104502c750115256bf8aca48c4e919"]],"scripts/e2e-pr380-retained-native-download.test.py":[["100644","6c326799c68d1efc5d963a5d191ab200bccf36c4"],["100644","40c910be8c738bd76d91051448400ff18285fc67"]],"scripts/e2e-pr380-successor-retention.py":[["100644","de6bc1fc18dbd778e863e106e2c8a53e5d8cc043"],["100644","12c5d0a707ce427c0c654f805729b02b367dde7a"]],"scripts/e2e-pr380-successor-retention.test.py":[["100644","70b93673c93838da30385640820121edd8d9c425"],["100644","4726b6245268296f7bcc6745c50d1a3691f42217"]]},"cumulative":{".github/workflows/e2e-regression.yml":[["100644","69fb5f80efc55013f82c4d3541c75110c2277b55"],["100644","f09f58f7e0d9d011190a346091e68a915d49b9de"]],".github/workflows/frontend.yml":[["100644","c407d078b559128db6fd80a2b947edd471573b3c"],["100644","169e0a694b1071a0fc9f2cd890e3114115a54f0a"]],"scripts/e2e-current-native-normal-retained.py":[null,["100644","3151ea72ef34350be67e9eaea94df50c4f1bd3db"]],"scripts/e2e-current-native-normal-retained.test.py":[null,["100644","783834c9844c1a2655e4b81a858ff6cd98c5d235"]],"scripts/e2e-current-native-normal-runtime-setup.py":[null,["100644","e1b75556e83f3a310a138fd7bd0e28fe1bea01ed"]],"scripts/e2e-current-native-normal-runtime-setup.test.py":[null,["100644","e2029e17bf6d8f96b4ed2f4358f19e05def6721b"]],"scripts/e2e-pr380-frontend-retention.py":[["100644","515b41a157c5e87176522f7c1ecd0adb501b90a6"],["100644","17c68de414cfbc205b7cf30430ddad7ceb8ac900"]],"scripts/e2e-pr380-frontend-retention.test.py":[["100644","8598abaf2297dbf41d1bd3d1909288701d63f274"],["100644","93c85fe265674dc184d2d4b27d6c8056f581c890"]],"scripts/e2e-pr380-retained-native-download.py":[null,["100644","ac380f8cae104502c750115256bf8aca48c4e919"]],"scripts/e2e-pr380-retained-native-download.test.py":[null,["100644","40c910be8c738bd76d91051448400ff18285fc67"]],"scripts/e2e-pr380-successor-retention.py":[["100644","eb32a2778daa0af8e0c259cf2894d9640860511a"],["100644","12c5d0a707ce427c0c654f805729b02b367dde7a"]],"scripts/e2e-pr380-successor-retention.test.py":[["100644","31be0154a7fe61592fc4354e75052003f53e60ad"],["100644","4726b6245268296f7bcc6745c50d1a3691f42217"]],"test/e2e/current-native-normal-runtime-dpkg-roster.txt":[null,["100644","1ddfb1bdab516c107c44016585f5fbf1c5199b4c"]]}}''')
TARGET_PINS=json.loads(r'''{"scripts/app008-native-driver.mjs":["100644","9e163c4cd843ce5aa8726828e2118912415362a3"],"scripts/app008-native-driver.test.mjs":["100644","a292c4cedc3108ed2963dc90e9d41835256e1662"],"scripts/e2e-native-app-global.mjs":["100644","25057d04a3fcf00ea0ddb3442f1d2b5a1fd62cc6"],"scripts/e2e-native-app-preferences.mjs":["100644","536a31d2c6344fc2f2adad21df56e75b82d64b58"],"scripts/e2e-native-build-shadow-launch.py":["100644","06bf305a1a2b7e6a10ebca88e07befe5b38c6a69"],"scripts/e2e-native-click.mjs":["100644","71aa48bc477a44d4a7c47c688e45e3be5286b1eb"],"scripts/e2e-native-current-app006-repo-session.mjs":["100644","7e4878ae6bd7aa2105f4a5185d034b5383a13e94"],"scripts/e2e-native-current-app008-session.mjs":["100644","ed0e3652f50b79df2c7dc57ca175e27e92459abf"],"scripts/e2e-native-display-ready.py":["100644","fde121a799f1c790d0e9174895ef9e7f2b2f0ce4"],"scripts/e2e-native-linux-display.sh":["100644","a4d390bda4e5d10022b79691066d67a66d817280"],"scripts/e2e-native-network-namespace.py":["100644","055e87386f719b419cfdbfcaed2e1ad67da107a4"],"scripts/e2e-native-profile-restart.mjs":["100644","531fcc0eb3e0f5d9064bb2832eda4a3a32126600"],"scripts/e2e-source-identity.mjs":["100644","4c674767788dadeceb9782052480430dc73ab70e"],"scripts/current-native-forward-namespace.test.py":["100644","228e91a01e68d6229100bd4da5bf0e12469c2cfa"],"scripts/e2e-current-native-forward.sh":["100755","4c11ab65ddf4ee1b67880132855c4f3be586c707"],"scripts/e2e-current-native-normal-forward-proof.py":["100644","c00488cead1ff699dca89a5d943aa8b54aa7db89"],"scripts/e2e-current-native-normal-forward-proof.test.py":["100644","dd976d7479e1d06b6b832d9fdcf2c5ee2188b61e"],"scripts/app008-native-driver-pure.test.mjs":["100644","1a51e4a2b65ef96ddfa0dd8e3c4c32002c3016a9"],"scripts/e2e-current-native-normal-retained.py":["100644","3151ea72ef34350be67e9eaea94df50c4f1bd3db"],"scripts/e2e-current-native-normal-retained.test.py":["100644","783834c9844c1a2655e4b81a858ff6cd98c5d235"],"scripts/e2e-current-native-normal-runtime-setup.py":["100644","e1b75556e83f3a310a138fd7bd0e28fe1bea01ed"],"scripts/e2e-current-native-normal-runtime-setup.test.py":["100644","e2029e17bf6d8f96b4ed2f4358f19e05def6721b"],"test/e2e/current-native-normal-runtime-dpkg-roster.txt":["100644","1ddfb1bdab516c107c44016585f5fbf1c5199b4c"],"scripts/e2e-current-native-forward-source.test.py":["100644","b950f43e497c1cd8d29d83c00359bc5a8d97e83c"],".github/workflows/e2e-regression.yml":["100644","ac26fcaaaf33b8d8872f2a79dfd428b2d38fb8af"],"scripts/e2e-current-native-forward-source.py":["100644","0b933b33e025db099c7e5d180b042112a48d463a"],"scripts/current-native-forward/control.json":["100644","9004e2e66932fc8edaf2dc57a2a65e3adfb6a67e"]}''')
TARGET_CHANGED=set(json.loads(r'''[".github/workflows/e2e-regression.yml","scripts/app008-native-driver-pure.test.mjs","scripts/app008-native-driver.mjs","scripts/app008-native-driver.test.mjs","scripts/current-native-forward-namespace.test.py","scripts/current-native-forward/control.json","scripts/e2e-current-native-forward-source.py","scripts/e2e-current-native-forward-source.test.py","scripts/e2e-current-native-forward.sh","scripts/e2e-current-native-normal-forward-proof.py","scripts/e2e-current-native-normal-forward-proof.test.py","scripts/e2e-current-native-normal-retained.py","scripts/e2e-current-native-normal-retained.test.py","scripts/e2e-current-native-normal-runtime-setup.py","scripts/e2e-current-native-normal-runtime-setup.test.py","scripts/e2e-native-app-global.mjs","scripts/e2e-native-app-preferences.mjs","scripts/e2e-native-build-shadow-launch.py","scripts/e2e-native-current-app006-repo-session.mjs","scripts/e2e-native-current-app008-session.mjs","scripts/e2e-native-display-ready.py","scripts/e2e-native-linux-display.sh","scripts/e2e-native-network-namespace.py","scripts/e2e-native-profile-restart.mjs","scripts/e2e-source-identity.mjs","test/e2e/current-native-normal-runtime-dpkg-roster.txt"]'''))
API="https://api.github.com/repos/"+REPO
DISPATCH="/actions/workflows/e2e-regression.yml/dispatches"
ALL_ZERO="/actions/runs?"+urllib.parse.urlencode({"head_sha":TARGET_SHA,"per_page":2})
MANUAL_ZERO="/actions/workflows/e2e-regression.yml/runs?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":TARGET_SHA,"per_page":2})
TARGET_REF="/git/ref/heads/"+TARGET
PR_REF="/git/ref/heads/"+PR_BRANCH
MASTER_REF="/git/ref/heads/master"
COMMITS={PARENT:(PARENT_TREE,["c93e12e7f69605f8c0b6f54a551969469971a1ce"]),PRODUCT:(PRODUCT_TREE,["d2d0d68be456631d250685e11452eb766ed50514"]),PRODUCER:(PRODUCT_TREE,[PARENT,PRODUCT]),V5:(V5_TREE,[PRODUCT]),V6:(V6_TREE,[V5]),TARGET_SHA:(TARGET_TREE,[PRODUCT])}
TREES=(PRODUCT_TREE,V5_TREE,V6_TREE,TARGET_TREE)
ARTIFACTS={
 18191057934:("e2e-current-linux-native-product-retained-52630338797-attempt-1",31398730,"69f1fadca561780cab1ab5e73a96c97dc61b98c7eec86af71aa71abbcecba9fb",52630338797,PRODUCT,PR_BRANCH),
 18194212222:("e2e-current-linux-native-mr-close-retained-52639338493-attempt-1",768685,"19529c941e92d30c76bc6fa87554fac9dba2f3031047c021fe2f6abd930ebb2c",V6_RUN,V6,PR_BRANCH),
 18160449878:("current-native-forward-repo-dock-52563030158-attempt-1",2491,"0ef02d2a91e73deef419ed4618440a98fdbe48684f0d145a79281b2ebb337626",52563030158,"4aa3e299fc66c97345996c164e3da76a0cc40117","test/e2e-current-app006-app008-retained-failed-only"),
 18163470559:("current-native-forward-app008-52563030158-attempt-1",3937,"cd6b293573fe1c468ab3d8e833b08e03b1280a1f66c95b0251cc3e548f33d667",52563030158,"4aa3e299fc66c97345996c164e3da76a0cc40117","test/e2e-current-app006-app008-retained-failed-only")
}
GETS={"",MASTER_REF,PR_REF,TARGET_REF,"/pulls/380",ALL_ZERO,MANUAL_ZERO,f"/actions/runs/{V6_RUN}",f"/actions/jobs/{V6_JOB}"}|{"/git/commits/"+k for k in COMMITS}|{"/git/trees/"+k+"?recursive=1" for k in TREES}|{"/actions/artifacts/"+str(k) for k in ARTIFACTS}
BODY={"ref":TARGET,"inputs":{"profile":"refactor-baseline"}}
def need(ok,why):
    if not ok:raise ValueError(why)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*a):return subprocess.check_output(["/usr/bin/git","-C",str(ROOT),*a],timeout=30).decode().strip()
def verify_event(e,data,head,parents,paths,clean):
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64","wrong exact runner")
    need(e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and e.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER_ID),"wrong canonical owner/repo")
    need(e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_REF")==REF and e.get("GITHUB_REF_TYPE")=="branch" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong unique push event")
    need(e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and e.get("GITHUB_WORKFLOW_SHA")==head==e.get("GITHUB_SHA"),"wrong source/workflow")
    rep=data["repository"];need(rep["id"]==REPO_ID and rep["full_name"]==REPO and rep["owner"]["id"]==OWNER_ID,"wrong event repository")
    need(data["ref"]==REF and data["before"]==PARENT and data["after"]==head and not data.get("created",False) and not data.get("deleted",False) and not data.get("forced",False),"wrong exact seeded nonforce event")
    need(data.get("sender",{}).get("id")==OWNER_ID and e.get("GITHUB_ACTOR_ID")==str(OWNER_ID),"wrong authorized owner actor")
    need(parents==[PARENT] and set(paths)==FILES and len(paths)==len(FILES) and clean,"wrong exact source delta")
def verify_scope():
    e=os.environ;event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes())
    head=git("rev-parse","HEAD");paths=git("diff","--name-only","--no-renames",PARENT,head).splitlines()
    need(ROOT==pathlib.Path(e["GITHUB_WORKSPACE"]).resolve(strict=True) and git("rev-parse",PARENT+"^{tree}")==PARENT_TREE,"wrong canonical parent workspace")
    verify_event(e,event,head,git("show","-s","--format=%P",head).split(),paths,not git("status","--porcelain","--untracked-files=all"))
    for name in FILES:
        p=ROOT/name;need(p.resolve(strict=True)==p and p.is_file() and git("ls-tree",head,"--",name).startswith("100644 blob "),"wrong exact scope file mode")
    need(sha((ROOT/TEST).read_bytes())==TEST_SHA,"wrong exact scope tests")
    own=sha((ROOT/SELF).read_bytes()).encode();workflow=(ROOT/WORKFLOW).read_bytes()
    need(workflow.count(own)==2 and sha(workflow.replace(own,b"__SOURCE_SHA__"))==WORKFLOW_NORMALIZED_SHA,"wrong normalized coordinator workflow")
    git("diff","--check",PARENT,head)
    print(json.dumps({"exactScope":True,"target":TARGET_SHA,"candidateEvidenceOnly":True,"appBuild":False,"canonicalAdmission":False}),flush=True)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**kw):return None
def api(path,body=None):
    need((body is None and path in GETS) or (path==DISPATCH and body==BODY),"unreviewed API path or dispatch body")
    token=os.environ.get("GH_TOKEN","");need(token,"missing job-local Actions token")
    q=urllib.request.Request(API+path,data=None if body is None else json.dumps(body).encode(),headers={"Accept":"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json","User-Agent":"GitEverything-current-candidate-exact-dispatch"},method="GET" if body is None else "POST")
    try:
        with urllib.request.build_opener(NoRedirect).open(q,timeout=35) as r:
            raw=r.read(4*1024*1024+1);need(len(raw)<=4*1024*1024,"oversize exact API response")
            return r.status,json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:return e.code,None
def get(request,path):
    status,obj=request(path);need(status==200 and type(obj) is dict,"exact metadata unavailable: "+path)
    return obj
def ref_pin(request,path,name,head):
    o=get(request,path)
    need(o.get("ref")==name and o.get("object",{}).get("type")=="commit" and o.get("object",{}).get("sha")==head,"reviewed ref moved: "+name)
def live_heads(request):
    r=get(request,"")
    need(r.get("id")==REPO_ID and r.get("owner",{}).get("id")==OWNER_ID and r.get("full_name")==REPO and r.get("default_branch")=="master","wrong live canonical repository")
    ref_pin(request,MASTER_REF,"refs/heads/master",PARENT)
    ref_pin(request,PR_REF,"refs/heads/"+PR_BRANCH,V6)
    ref_pin(request,TARGET_REF,"refs/heads/"+TARGET,TARGET_SHA)
    p=get(request,"/pulls/380");head=p.get("head",{});base=p.get("base",{})
    need(p.get("number")==380 and p.get("state")=="open" and p.get("draft") is False and head.get("sha")==V6 and head.get("ref")==PR_BRANCH and head.get("repo",{}).get("id")==REPO_ID and base.get("sha")==PARENT and base.get("ref")=="master" and base.get("repo",{}).get("id")==REPO_ID,"current PR head/base changed; no stale product claim")
def raw_commit(request,ref):
    o=get(request,"/git/commits/"+ref);tree,parents=COMMITS[ref]
    need(o.get("sha")==ref and o.get("tree",{}).get("sha")==tree and [p["sha"] for p in o.get("parents",[])]==parents,"wrong immutable source parent/tree")
def full_tree(request,ref):
    o=get(request,"/git/trees/"+ref+"?recursive=1");need(o.get("sha")==ref and o.get("truncated") is False,"incomplete source tree")
    result={}
    for x in o["tree"]:
        if x["type"]=="tree":continue
        need(x["type"] in ("blob","commit") and x["path"] not in result,"wrong source tree member")
        result[x["path"]]=[x["mode"],x["sha"]]
    return result
def delta(a,b):return {k:[a.get(k),b.get(k)] for k in a.keys()|b.keys() if a.get(k)!=b.get(k)}
def verify_trees(request):
    for ref in COMMITS:raw_commit(request,ref)
    a,b,c,t=(full_tree(request,k) for k in TREES)
    need(delta(a,b)==D["v5"] and delta(b,c)==D["v6"] and delta(a,c)==D["cumulative"],"current product ancestry not exact control-only")
    need(len(a)==3666 and len(t)==3690 and set(delta(a,t))==TARGET_CHANGED and len(TARGET_CHANGED)==26 and len(TARGET_PINS)==27 and all(t.get(k)==v for k,v in TARGET_PINS.items()),"wrong exact target fixture/control scope")
def verify_artifacts(request):
    for id,(name,size,digest,run,head,branch) in ARTIFACTS.items():
        a=get(request,"/actions/artifacts/"+str(id));w=a.get("workflow_run",{})
        need(a.get("id")==id and a.get("name")==name and a.get("size_in_bytes")==size and a.get("digest")=="sha256:"+digest and a.get("expired") is False and w.get("id")==run and w.get("head_sha")==head and w.get("head_branch")==branch and w.get("repository_id")==REPO_ID and w.get("head_repository_id")==REPO_ID,"wrong live retained artifact metadata")
def verify_v6_context(request):
    r=get(request,f"/actions/runs/{V6_RUN}")
    need(r.get("id")==V6_RUN and r.get("head_sha")==V6 and r.get("head_branch")==PR_BRANCH and r.get("run_attempt")==1 and r.get("event")=="pull_request" and r.get("path")==".github/workflows/e2e-regression.yml" and r.get("status")=="completed" and r.get("conclusion")=="failure" and r.get("repository",{}).get("id")==REPO_ID and r.get("head_repository",{}).get("id")==REPO_ID,"wrong actual V6 context")
    j=get(request,f"/actions/jobs/{V6_JOB}")
    need(j.get("id")==V6_JOB and j.get("run_id")==V6_RUN and j.get("run_attempt")==1 and j.get("head_sha")==V6 and j.get("name")=="native-linux" and j.get("status")=="completed" and j.get("conclusion")=="failure","wrong actual retained job")
    s={x["number"]:x for x in j.get("steps",[])};need(len(s)==len(j.get("steps",[])),"duplicate V6 step")
    pins={17:("Build once exact current Native product fix and seal app plus existing driver","skipped"),32:("Exact bounded prerequisite runtime setup, never app or driver install","success"),33:("Actual retained normal Native product MR affirmative close then reopen (no compile)","failure"),34:("Require actual exact MR close/reopen complete native proof then mark target verified","skipped"),35:("Upload independent retained-only MR target evidence","success")}
    for n,(name,state) in pins.items():
        row=s.get(n,{});need(row.get("name")==name and row.get("status")=="completed" and row.get("conclusion")==state,"wrong V6 runtime/MR boundary")
def zero(request):
    for path in (ALL_ZERO,MANUAL_ZERO):
        r=get(request,path);need(r.get("total_count")==0 and r.get("workflow_runs")==[],"existing or unavailable target dispatch; no repeat")
def preflight(request):
    live_heads(request);verify_trees(request);verify_artifacts(request);verify_v6_context(request);zero(request)
def dispatch_once(request=api):
    # Full immutable evidence once; repeat all live head pins and both zero
    # queries immediately before the single POST. Never retry ambiguity.
    preflight(request)
    live_heads(request);zero(request)
    try:status,_=request(DISPATCH,BODY)
    except (OSError,TimeoutError,ValueError) as exc:
        print(json.dumps({"requested":False,"ambiguous":True,"errorType":type(exc).__name__}),flush=True);raise ValueError("dispatch unverified; inspect exact runs, no retry") from None
    receipt={"target":TARGET_SHA,"profile":"refactor-baseline","httpStatus":status,"requested":status==204,"ambiguous":status==429 or status>=500,"candidateProductSha":PRODUCT,"producerSourceSha":PRODUCER,"testOnlyPRHead":V6,"candidateEvidenceOnly":True,"masterProductEquivalent":False,"futureFixEquivalent":False,"historicalAdmission":False,"productionPackage":False,"MRTargetVerified":False,"actualExecutionNotYetVerified":True,"appBuild":False}
    print(json.dumps(receipt),flush=True);need(status==204,"dispatch not verified; inspect exact runs, no retry")
def main():
    need(sys.argv[1:] in (["scope"],["dispatch"]),"wrong sole mode")
    verify_scope()
    if sys.argv[1]=="dispatch":dispatch_once()
if __name__=="__main__":main()
