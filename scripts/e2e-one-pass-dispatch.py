"""One-time exact immutable observed-host Linux retained APP008-only dispatch.
No master/product/ref change, no packaging/build, no canonical or historical admission.
"""
import hashlib,json,os,pathlib,subprocess,sys,urllib.error,urllib.parse,urllib.request
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"
PARENT="e8bbc5c983421d96f52da8076fc903ea77e4402c"
PARENT_TREE="d1a80624dd5c4a49caa88575d9b6ad9935122921"
REF="refs/heads/test/e2e-current-linux-fresh-host-app008-47b85579-shell-v6-dispatch-20261230"
TARGET="test/e2e-current-linux-fresh-host-app008-47b85579-shell-v6"
TARGET_SHA="e0d3b1be79f5aad867fa5edd0113a0aad3cf21e4"
TARGET_TREE="cf6436964bc5a6a51491b69e32b8d6b7a8d522e6"
PRODUCER="70072f20e7290b45b2196c8e273547212b9d658d"
PRODUCT_TREE="21eaf800770ddc2695283ce17c9cd9e896dc22cf"
PR_HEAD="47b85579cc170c0932b02409cdd92df1eb5ddd08"
PR_BRANCH="fix/mr-close-reopen-selection-retention"
# Prior authenticated actual V2 evidence is provenance only. It does not
# qualify the new host or count native business success; do not refetch or
# require old transient runtime parity for the current observed-host rows.
PRIOR_V2=json.loads(r'''{"run":52680920499,"sourceSha":"9f4317eb63b3734fa4fdd2f91a359acc46603335","sourceTree":"3bbfd0d6427708d9979f00ad04d77aaf85e89871","actualSetupQualifiedBoth":true,"retainedStagedAndUnchangedBoth":true,"prelaunchFailure":"loader-output-grammar","nativeLaunch":false,"caseAdmission":false,"artifacts":[{"id":18210899109,"sha256":"8760334cfdaec63490d316fe39da6a51f815c8057d894238cf1993fac247e664"},{"id":18211752987,"sha256":"77343765216019976cb6be152665879536bec4a113bc188270e85d81e4962370"}]}''')
# Prior observed-host result is immutable provenance only, no future case admission.
PRIOR_LEAN_V3=json.loads(r'''{"run":52688047760,"sourceSha":"6dd1908a89a481c712b816d6d17fd650303327a3","sourceTree":"c7062d86ef45ddbb3ead2c73dc9ba462903b116c","repoDock":{"job":163057944732,"artifact":18215460041,"sha256":"297fa1ded20f633c016a707b2b4d9b9f89e82d54ad16bb84bad4f5e11445eff9","crc":26,"conclusion":"success","notRerun":true},"app008":{"job":163057944790,"artifact":18215395212,"sha256":"04d397076851314def2a1584bf14fcf0b70e3e08c38091ac30b7ef920f85acb0","crc":17,"conclusion":"failure","actualNativeLaunch":true,"pointerKindUnknown":true},"caseAdmission":false,"currentBranchEquivalent":false}''')
PRIOR_POINTER_V4=json.loads(r'''{"run":52690895542,"sourceSha":"32128fb43c66d9b4a961ab367ed1b2908a8ee515","sourceTree":"3e8f93750f11f807fa0358d6e7e179d021a6f9d4","job":163067339726,"artifact":18215312808,"sha256":"59bca9cc5c7688f0f4b09ded05c393e589609c50578763da6e4dfe502b3c1b17","CRC":21,"actualNativeLaunch":true,"rowActualHit":true,"codePaneCount":2,"codeFailure":"exact nested product DOM marker ambiguity before glyph","caseAdmission":false}''')
PRIOR_PANE_V5=json.loads(r'''{"run":52693125376,"sourceSha":"bbbd5183cca7d9378fed4327b3945f1d37eb228e","sourceTree":"6e7bd991a95d8f56d8c8cfcfaf1232409213aca2","job":163074598163,"artifact":18215479553,"sha256":"eff36a37b122541fdcc635e2888c8ed0ab883717dd87be98cc57351fe853eda9","CRC":21,"actualNativeLaunch":true,"rowActualHit":true,"codePaneCount":2,"shellCount":1,"groupCount":0,"codeFailure":"incidental ARIA group missing in actual active unstaged shell","caseAdmission":false}''')
PRODUCER_JOB=162964867330
PRODUCER_RUN=52659722116
REPO_ID=1460836179;OWNER_ID=1191872
WORKFLOW=".github/workflows/e2e-one-pass-dispatch.yml"
SELF="scripts/e2e-one-pass-dispatch.py";TEST="scripts/e2e-one-pass-dispatch.test.py"
FILES={WORKFLOW,SELF,TEST}
TEST_SHA="8c9cebd5c1908f54ac30ede0d6a6eb005a26c6fc7c9c494888df7cb47845c67c"
WORKFLOW_NORMALIZED_SHA="ee5110f734adc9f2dd0fced1e57fc7783d654ce0eb65e6dca7a88d3c4c685525"
TARGET_PINS=json.loads(r'''{"scripts/app008-native-driver.mjs":["100644","d2af8fb18f7b654d4769a2f3dd4051ffd50f6998"],"scripts/app008-native-driver.test.mjs":["100644","a292c4cedc3108ed2963dc90e9d41835256e1662"],"scripts/e2e-native-app-global.mjs":["100644","397f178861fe7fd6dfc135b977f60ff01b4a5b9f"],"scripts/e2e-native-app-preferences.mjs":["100644","536a31d2c6344fc2f2adad21df56e75b82d64b58"],"scripts/e2e-native-build-shadow-launch.py":["100644","06bf305a1a2b7e6a10ebca88e07befe5b38c6a69"],"scripts/e2e-native-click.mjs":["100644","71aa48bc477a44d4a7c47c688e45e3be5286b1eb"],"scripts/e2e-native-current-app006-repo-session.mjs":["100644","f431746a196af262a285f3e759110c4d79d848bc"],"scripts/e2e-native-current-app008-session.mjs":["100644","ba186871fe926b91de9328b49364baec8fa4062c"],"scripts/e2e-native-display-ready.py":["100644","fde121a799f1c790d0e9174895ef9e7f2b2f0ce4"],"scripts/e2e-native-linux-display.sh":["100644","3897be83255c818b379647af35c6c4ca6339dd11"],"scripts/e2e-native-network-namespace.py":["100644","cee2743e8bc3cd6f5005cc0af30e133c626f84d7"],"scripts/e2e-native-profile-restart.mjs":["100644","531fcc0eb3e0f5d9064bb2832eda4a3a32126600"],"scripts/e2e-source-identity.mjs":["100644","d385bfb9731d0795bc8e816aa5ad9eee61affacc"],"scripts/current-native-forward-namespace.test.py":["100644","4154153b0c5323dd04fd7422af5322efa0623783"],"scripts/e2e-current-native-forward.sh":["100755","385bbaccafc8954aed627c99db9fe4ccfc813131"],"scripts/e2e-current-native-normal-forward-proof.py":["100644","1cc457f95b1243e2b29cf66aaddeadbe2c413794"],"scripts/e2e-current-native-normal-forward-proof.test.py":["100644","f1166701fb70914b2eca22498b98600ab6198839"],"scripts/app008-native-driver-pure.test.mjs":["100644","5ffeb7546304743f74e75db38a75288f224b364b"],"scripts/e2e-current-native-normal-retained.py":["100644","dce8cb20284d32a88086577aabb887d8499ed6f0"],"scripts/e2e-current-native-normal-retained.test.py":["100644","250aa72595fe97ff1849bb6f5b6427ff7e11d00d"],"scripts/e2e-current-native-normal-runtime-setup.py":["100644","960295e5a7902aabbb9503adb24018fcb5fbb531"],"scripts/e2e-current-native-normal-runtime-setup.test.py":["100644","273eba2e955eeb240f4a3aa356deecfbb96f5006"],"test/e2e/current-native-normal-runtime-dpkg-roster.txt":["100644","1ddfb1bdab516c107c44016585f5fbf1c5199b4c"],"scripts/e2e-current-native-forward-source.test.py":["100644","af9237740d2a97174992a7aae9f11560a57f399e"],"scripts/e2e-current-native-fresh-host-observe.py":["100644","f006eff87938353a9fa6178de8faeef6eefe46b6"],"scripts/e2e-current-native-fresh-host-observe.test.py":["100644","6b48c7516cf5e73d6c7c632424728f076ccbda57"],"scripts/current-native-forward/control.json":["100644","a07d7994545bdddb76390bf6a8beb7703ee6a355"],"scripts/e2e-current-native-forward-source.py":["100644","a97fac25fe2339f6975d663378da10b82958f206"],".github/workflows/e2e-regression.yml":["100644","60afbd4447608e543e8ae1384114cd173b8838d4"]}''')
TARGET_DELTA=json.loads(r'''{".github/workflows/e2e-regression.yml":[["100644","4eb7f4559c6f8716c83ee9235c523c1c881b2620"],["100644","60afbd4447608e543e8ae1384114cd173b8838d4"]],"scripts/app008-native-driver-pure.test.mjs":[null,["100644","5ffeb7546304743f74e75db38a75288f224b364b"]],"scripts/app008-native-driver.mjs":[null,["100644","d2af8fb18f7b654d4769a2f3dd4051ffd50f6998"]],"scripts/app008-native-driver.test.mjs":[null,["100644","a292c4cedc3108ed2963dc90e9d41835256e1662"]],"scripts/current-native-forward-namespace.test.py":[null,["100644","4154153b0c5323dd04fd7422af5322efa0623783"]],"scripts/current-native-forward/control.json":[null,["100644","a07d7994545bdddb76390bf6a8beb7703ee6a355"]],"scripts/e2e-current-native-forward-source.py":[null,["100644","a97fac25fe2339f6975d663378da10b82958f206"]],"scripts/e2e-current-native-forward-source.test.py":[null,["100644","af9237740d2a97174992a7aae9f11560a57f399e"]],"scripts/e2e-current-native-forward.sh":[null,["100755","385bbaccafc8954aed627c99db9fe4ccfc813131"]],"scripts/e2e-current-native-fresh-host-observe.py":[null,["100644","f006eff87938353a9fa6178de8faeef6eefe46b6"]],"scripts/e2e-current-native-fresh-host-observe.test.py":[null,["100644","6b48c7516cf5e73d6c7c632424728f076ccbda57"]],"scripts/e2e-current-native-normal-forward-proof.py":[null,["100644","1cc457f95b1243e2b29cf66aaddeadbe2c413794"]],"scripts/e2e-current-native-normal-forward-proof.test.py":[null,["100644","f1166701fb70914b2eca22498b98600ab6198839"]],"scripts/e2e-current-native-normal-retained.py":[["100644","3151ea72ef34350be67e9eaea94df50c4f1bd3db"],["100644","dce8cb20284d32a88086577aabb887d8499ed6f0"]],"scripts/e2e-current-native-normal-retained.test.py":[["100644","783834c9844c1a2655e4b81a858ff6cd98c5d235"],["100644","250aa72595fe97ff1849bb6f5b6427ff7e11d00d"]],"scripts/e2e-current-native-normal-runtime-setup.py":[["100644","e1b75556e83f3a310a138fd7bd0e28fe1bea01ed"],["100644","960295e5a7902aabbb9503adb24018fcb5fbb531"]],"scripts/e2e-current-native-normal-runtime-setup.test.py":[["100644","e2029e17bf6d8f96b4ed2f4358f19e05def6721b"],["100644","273eba2e955eeb240f4a3aa356deecfbb96f5006"]],"scripts/e2e-native-app-global.mjs":[null,["100644","397f178861fe7fd6dfc135b977f60ff01b4a5b9f"]],"scripts/e2e-native-app-preferences.mjs":[null,["100644","536a31d2c6344fc2f2adad21df56e75b82d64b58"]],"scripts/e2e-native-build-shadow-launch.py":[null,["100644","06bf305a1a2b7e6a10ebca88e07befe5b38c6a69"]],"scripts/e2e-native-current-app006-repo-session.mjs":[null,["100644","f431746a196af262a285f3e759110c4d79d848bc"]],"scripts/e2e-native-current-app008-session.mjs":[null,["100644","ba186871fe926b91de9328b49364baec8fa4062c"]],"scripts/e2e-native-display-ready.py":[null,["100644","fde121a799f1c790d0e9174895ef9e7f2b2f0ce4"]],"scripts/e2e-native-linux-display.sh":[null,["100644","3897be83255c818b379647af35c6c4ca6339dd11"]],"scripts/e2e-native-network-namespace.py":[null,["100644","cee2743e8bc3cd6f5005cc0af30e133c626f84d7"]],"scripts/e2e-native-profile-restart.mjs":[null,["100644","531fcc0eb3e0f5d9064bb2832eda4a3a32126600"]],"scripts/e2e-source-identity.mjs":[["100644","f6ea65adff04e313ea9df6d116faaa5bcda77287"],["100644","d385bfb9731d0795bc8e816aa5ad9eee61affacc"]]}''')
TARGET_CHANGED=set(json.loads(r'''[".github/workflows/e2e-regression.yml","scripts/app008-native-driver-pure.test.mjs","scripts/app008-native-driver.mjs","scripts/app008-native-driver.test.mjs","scripts/current-native-forward-namespace.test.py","scripts/current-native-forward/control.json","scripts/e2e-current-native-forward-source.py","scripts/e2e-current-native-forward-source.test.py","scripts/e2e-current-native-forward.sh","scripts/e2e-current-native-fresh-host-observe.py","scripts/e2e-current-native-fresh-host-observe.test.py","scripts/e2e-current-native-normal-forward-proof.py","scripts/e2e-current-native-normal-forward-proof.test.py","scripts/e2e-current-native-normal-retained.py","scripts/e2e-current-native-normal-retained.test.py","scripts/e2e-current-native-normal-runtime-setup.py","scripts/e2e-current-native-normal-runtime-setup.test.py","scripts/e2e-native-app-global.mjs","scripts/e2e-native-app-preferences.mjs","scripts/e2e-native-build-shadow-launch.py","scripts/e2e-native-current-app006-repo-session.mjs","scripts/e2e-native-current-app008-session.mjs","scripts/e2e-native-display-ready.py","scripts/e2e-native-linux-display.sh","scripts/e2e-native-network-namespace.py","scripts/e2e-native-profile-restart.mjs","scripts/e2e-source-identity.mjs"]'''))
ARTIFACTS=json.loads(r'''{"18204081796":["e2e-current-linux-native-product-retained-52659722116-attempt-1",31397770,"af653fd0057bd034ed9686a2b4fcfb8de3e8c4ce35f09f6a1b081e2d736631a7",52659722116,"47b85579cc170c0932b02409cdd92df1eb5ddd08","fix/mr-close-reopen-selection-retention"],"18203997005":["e2e-current-linux-native-generated-audit-52659722116-attempt-1",1048,"d3e26e83751150770fb4dc72ff1621f1ee9fd3be9a70e5576c7dc9ed42d888f8",52659722116,"47b85579cc170c0932b02409cdd92df1eb5ddd08","fix/mr-close-reopen-selection-retention"],"18204111013":["e2e-current-linux-native-mr-close-52659722116-attempt-1",804756,"f672fa41006d223814daf4c21ddc93eb03656e4e2fbdb073d2f20b1f7ad85ea4",52659722116,"47b85579cc170c0932b02409cdd92df1eb5ddd08","fix/mr-close-reopen-selection-retention"],"18204121061":["e2e-native-linux-52659722116-attempt-1",1422359,"117ee113317f164e3aea7d86ea3b7362f777cd341b28bcac7b7dcaf5cc181792",52659722116,"47b85579cc170c0932b02409cdd92df1eb5ddd08","fix/mr-close-reopen-selection-retention"]}''')
PRODUCER_STEPS=json.loads(r'''{"18":["Build once exact current Native product fix and seal app plus existing driver","success"],"19":["Upload bounded current Native generated-path diagnostic","success"],"20":["Upload inert exact generated-parent-collapse quarantine (never consumer)","skipped"],"21":["Upload exact Native app and driver BEFORE any consumer","success"],"22":["Bind actual early upload outputs to same-host sealed manifest","success"],"23":["Actual Tauri GUI plus native folder picker from exact same retained producer","success"],"24":["Actual Tauri GUI + native folder picker and isolated Git index","skipped"],"25":["Actual current MR affirmative close then reopen from same sealed Native producer","success"],"26":["Require actual exact fresh affirmative close/reopen proof","success"],"27":["Upload separate current MR-close native evidence","success"],"28":["Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success"]}''')
API="https://api.github.com/repos/"+REPO
DISPATCH="/actions/workflows/e2e-regression.yml/dispatches"
ALL_ZERO="/actions/runs?"+urllib.parse.urlencode({"head_sha":TARGET_SHA,"per_page":2})
MANUAL_ZERO="/actions/workflows/e2e-regression.yml/runs?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":TARGET_SHA,"per_page":2})
TARGET_REF="/git/ref/heads/"+TARGET
COMMITS={PARENT:(PARENT_TREE,["c93e12e7f69605f8c0b6f54a551969469971a1ce"]),PRODUCER:(PRODUCT_TREE,[PARENT,PR_HEAD]),TARGET_SHA:(TARGET_TREE,[PRODUCER])}
TREES=(PRODUCT_TREE,TARGET_TREE)
GETS={"",TARGET_REF,ALL_ZERO,MANUAL_ZERO,f"/actions/runs/{PRODUCER_RUN}",f"/actions/jobs/{PRODUCER_JOB}"}|{"/git/commits/"+k for k in COMMITS}|{"/git/trees/"+k+"?recursive=1" for k in TREES}|{"/actions/artifacts/"+str(k) for k in ARTIFACTS}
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
def verify_workflow_branch(workflow):
    need(REF=="refs/heads/"+TARGET+"-dispatch-20261230","wrong exact coordinator/target branch relation")
    branch=REF.removeprefix("refs/heads/")
    trigger=("    branches: ["+branch+"]").encode()
    guard=("github.ref == '"+REF+"'").encode()
    need(workflow.splitlines().count(trigger)==1 and workflow.count(guard)==2 and workflow.count(branch.encode())==3,"wrong exact coordinator trigger or event guard branch")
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
    verify_workflow_branch(workflow)
    git("diff","--check",PARENT,head)
    print(json.dumps({"exactScope":True,"target":TARGET_SHA,"candidateEvidenceOnly":True,"currentBranchEquivalent":False,"producerRuntimeEquivalent":False,"appBuild":False,"canonicalAdmission":False}),flush=True)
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
def live_scope(request):
    r=get(request,"")
    need(r.get("id")==REPO_ID and r.get("owner",{}).get("id")==OWNER_ID and r.get("full_name")==REPO and r.get("default_branch")=="master","wrong live canonical repository")
    ref_pin(request,TARGET_REF,"refs/heads/"+TARGET,TARGET_SHA)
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
    a,t=(full_tree(request,k) for k in TREES)
    need(len(a)==3677 and len(t)==3698 and delta(a,t)==TARGET_DELTA and set(TARGET_DELTA)==TARGET_CHANGED and len(TARGET_CHANGED)==27 and len(TARGET_PINS)==29 and all(t.get(k)==v for k,v in TARGET_PINS.items()),"wrong exact target fixture/control scope")
def verify_artifacts(request):
    for id,(name,size,digest,run,head,branch) in ARTIFACTS.items():
        a=get(request,"/actions/artifacts/"+str(id));w=a.get("workflow_run",{})
        need(a.get("id")==int(id) and a.get("name")==name and a.get("size_in_bytes")==size and a.get("digest")=="sha256:"+digest and a.get("expired") is False and w.get("id")==run and w.get("head_sha")==head and w.get("head_branch")==branch and w.get("repository_id")==REPO_ID and w.get("head_repository_id")==REPO_ID,"wrong live retained artifact metadata")
def verify_producer_context(request):
    r=get(request,f"/actions/runs/{PRODUCER_RUN}")
    need(r.get("id")==PRODUCER_RUN and r.get("head_sha")==PR_HEAD and r.get("head_branch")==PR_BRANCH and r.get("run_attempt")==1 and r.get("event")=="pull_request" and r.get("path")==".github/workflows/e2e-regression.yml" and r.get("workflow_id")==469074850 and r.get("status") in ("in_progress","completed") and r.get("repository",{}).get("id")==REPO_ID and r.get("head_repository",{}).get("id")==REPO_ID,"wrong actual fresh producer context")
    j=get(request,f"/actions/jobs/{PRODUCER_JOB}")
    need(j.get("id")==PRODUCER_JOB and j.get("run_id")==PRODUCER_RUN and j.get("run_attempt")==1 and j.get("head_sha") in (PR_HEAD,PRODUCER) and j.get("name")=="native-linux" and j.get("status")=="completed" and j.get("conclusion")=="success","wrong actual native producer job")
    rows=j.get("steps",[]);by={str(x["number"]):x for x in rows};need(len(by)==len(rows),"duplicate producer step")
    for n,(name,state) in PRODUCER_STEPS.items():
        row=by.get(n,{});need(row.get("name")==name and row.get("status")=="completed" and row.get("conclusion")==state,"wrong current producer build/upload/ordinary/MR boundary")
def zero(request):
    for path in (ALL_ZERO,MANUAL_ZERO):
        r=get(request,path);need(r.get("total_count")==0 and r.get("workflow_runs")==[],"existing or unavailable target dispatch; no repeat")
def preflight(request):
    live_scope(request);verify_trees(request);verify_artifacts(request);verify_producer_context(request);zero(request)
def dispatch_once(request=api):
    # Full immutable evidence once; repeat canonical repository/target pins and both zero
    # queries immediately before the single POST. Never retry ambiguity.
    preflight(request)
    live_scope(request);zero(request)
    try:status,_=request(DISPATCH,BODY)
    except (OSError,TimeoutError,ValueError) as exc:
        print(json.dumps({"requested":False,"ambiguous":True,"errorType":type(exc).__name__}),flush=True);raise ValueError("dispatch unverified; inspect exact runs, no retry") from None
    receipt={"target":TARGET_SHA,"profile":"refactor-baseline","httpStatus":status,"requested":status==204,"ambiguous":status==429 or status>=500,"candidateProductSha":PRODUCER,"producerSourceSha":PRODUCER,"immutableProducerPRHead":PR_HEAD,"currentBranchEquivalent":False,"producerRuntimeEquivalent":False,"candidateEvidenceOnly":True,"masterProductEquivalent":False,"futureFixEquivalent":False,"historicalAdmission":False,"productionPackage":False,"producerMRNativeJobSuccess":True,"MRTargetVerified":False,"actualExecutionNotYetVerified":True,"appBuild":False,"priorV2Provenance":PRIOR_V2}
    print(json.dumps(receipt),flush=True);need(status==204,"dispatch not verified; inspect exact runs, no retry")
def main():
    need(sys.argv[1:] in (["scope"],["dispatch"]),"wrong sole mode")
    verify_scope()
    if sys.argv[1]=="dispatch":dispatch_once()
if __name__=="__main__":main()
