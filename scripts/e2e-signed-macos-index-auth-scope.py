"""Exact failed-before-app signed Mac index-only recovery, no package build."""
import hashlib,importlib.util,json,os,pathlib,re,stat,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
PARENT="e9acb9cc80383bc6b50c6528767ca629dcaf719d";PARENT_TREE="54dc46c1261dc2d340d71aa620ca68043e23189a"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520";FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
SELF="scripts/e2e-signed-macos-index-auth-scope.py";WORKFLOW=".github/workflows/e2e-regression.yml"
PINS={WORKFLOW:"03acf7bb8fb17f298996ccf7477a0b1d563a5584697ab82e708accda7dbae9a9","scripts/e2e-packaged-pilot-dispatch.py":"17530dfa9be65b303602930f4a12f1b951958bd71d1e8ac9980e3b922eb4d82d","scripts/e2e-packaged-pilot-artifacts.py":"f3cabbc9fd11c29dec79414001373a429d7997f43e928e8b608c1428a8d507d8","scripts/e2e-packaged-macos-portable-delivery.py":"5738afea8c045c14c2b2cd9132af9bb7d3d1128b18500e2089c7b2c6cfa550e9","test/e2e/packaged/signed-macos-normal-quit.swift":"9c8dc5d86079fe5126d7c233614365a79e6553f387e84318895c18b2bdfd3eb7","scripts/e2e-signed-macos-index-auth-scope.test.py":"f53e232d439a9f7359c723ca37a42c662ccb38558eca4da60c460c1b9a2262f7"}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def verify_env(env,dispatch,event):
    ctx=dispatch.exact_dispatch(event,env)
    need(env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and ctx["attempt"]==1,"foreign repo/owner/attempt")
    lane=env.get("GE_MAC_MATRIX_SCENARIO")
    need((env.get("RUNNER_OS")=="Linux" and lane is None) or (env.get("RUNNER_OS")=="macOS" and lane=="core-git-index-commit"),"wrong exact index scope")
    flags=("GE_MAC_INDEX_ONLY","GE_MAC_INDEX_ACTION_ONLY","GE_MAC_INDEX_CENSUS_ONLY","GE_MAC_SYNC_ONLY","GE_MAC_WORKTREE_ONLY","GE_MAC_MR_ONLY","GE_MAC_AGENT_ONLY")
    need(all(env.get(f) is None for f in flags),"unexpected native action flag in scope")
    return ctx
def verify(root,env):
    root=P(root).resolve(strict=True)
    def raw(*args):return subprocess.check_output(["git","-C",str(root),*args],timeout=30)
    def g(*args):return raw(*args).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py");d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
    ctx=verify_env(env,d,json.loads(P(env["GITHUB_EVENT_PATH"]).read_text()))
    head=g("rev-parse","HEAD");tree=g("rev-parse","HEAD^{tree}")
    need(head==ctx["source"] and g("show","-s","--format=%P",head)==PARENT and g("rev-parse",PARENT+"^{tree}")==PARENT_TREE and g("rev-parse",FROZEN+"^{tree}")==FROZEN_TREE,"wrong exact parent/frozen source")
    need(not g("status","--porcelain","--untracked-files=all"),"dirty exact checkout")
    need(set(g("diff","--no-renames","--name-only",PARENT,head).splitlines())==set(PINS)|{SELF},"wrong exact auth-only control delta")
    need(g("rev-parse","HEAD:src")==g("rev-parse",PARENT+":src") and all(p.startswith("src/test/") for p in g("diff","--no-renames","--name-only",FROZEN,head,"--","src").splitlines()) and g("rev-parse","HEAD:src-tauri")==g("rev-parse",PARENT+":src-tauri")==g("rev-parse",FROZEN+":src-tauri"),"released product source changed")
    for name,pin in PINS.items():
        p=root/name
        need(not p.is_symlink() and p.resolve(strict=True)==p and p.is_file() and stat.S_ISREG(p.stat().st_mode),"aliased reviewed file")
        data=p.read_bytes();need(data==raw("show","HEAD:"+name) and g("ls-tree","HEAD","--",name).startswith("100644 blob "),"wrong checked out bytes")
        if name==WORKFLOW:
            data,n=re.subn(rb'(?m)^          echo "[0-9a-f]{64}  scripts/e2e-signed-macos-index-auth-scope\.py" \| shasum -a 256 -c -$',b'          echo "NORMALIZED  scripts/e2e-signed-macos-index-auth-scope.py" | shasum -a 256 -c -',data)
            need(n==2,"missing workflow scope hash pins")
        need(hashlib.sha256(data).hexdigest()==pin,"wrong reviewed bytes "+name)
    # Previous reviewed Mac index action code, fixture, owner readiness,
    # oracle and signature implementation must remain byte-identical.
    for n in ("scripts/e2e-packaged-macos-index-commit.py","scripts/e2e-packaged-macos-open-restart.py","scripts/e2e-signed-macos-index-proof.py","scripts/e2e-packaged-external-native-proof.py","scripts/e2e-packaged-signature-proof.py","scripts/e2e-native-build-shadow-artifacts.py","scripts/e2e-renderer-shadow-artifacts.py"):
        need(raw("show","HEAD:"+n)==raw("show",PARENT+":"+n),"reviewed action/proof changed")
    return {"sourceSha":head,"sourceTree":tree,"parent":PARENT,"case":"core-git-index-commit","productBuild":False,"caseAdmitted":False,"baselineAdmission":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),sort_keys=True))
