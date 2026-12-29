"""Dedicated exact hosted Mac profile native partial test scope; no admission."""
import hashlib,json,os,pathlib,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
PARENT="8293521f41191dad54faecc152bf8aa1d4967093"
TREE="61ed97825fc8ce1e0a90ad80a434b1101210e5f9"
CORRECTION_PARENT="59f0753e00ffa855767a2f824a85e18a7288164d"
CORRECTION_TREE="e1c62582b96800a96e1af0b1261fd651c9ce4864"
BRANCH="test/e2e-native-macos-profile-concurrent"
REF="refs/heads/"+BRANCH
SELF="scripts/e2e-native-macos-profile-concurrent-scope.py"
WF=".github/workflows/e2e-regression.yml"
PINS={'scripts/e2e-native-macos-profile-concurrent-frozen.py': 'a4e398670427a93688a69655e08fe6fd02a77e61395e2debc8b9594108996c1c', 'scripts/e2e-native-macos-profile-concurrent-run.mjs': 'b60876df33ac6731795f96207e59fc490c186fee94fe4b8df2cccdb69b1bab1e', 'scripts/e2e-native-macos-profile-concurrent.test.mjs': '2ab6168f15e578c2fd5e656ea551f093920fb27b07171aa968de313bbc297c3a', 'scripts/e2e-native-macos-profile-concurrent.mjs': 'fee2abedb290ddb15d4122bee9501ca37edaafabb8bf91aa567932c2387b4fd3', '.github/workflows/e2e-regression.yml': '5e3832a75089319935ff478647271e481d1c5f30ccc09a8b2762aa778256f021', 'test/e2e/native/portable/e2e-native-macos-profile-concurrent-observer.swift': 'f15994e710ca51285586065dd228bcba8473f416ec32ba6ef27174557748248f', 'test/e2e/native/portable/e2e-native-macos-profile-concurrent-observer.h': '51acdfa044d570c7a0ccab28532948379c994996998b608bb0db47bdc69b9f98'}
RETAIN={'scripts/e2e-native-frozen-desktop.py': '212c1b5954bfc97d11243a8759ac5eeddc69309b40f18af94fe1d77c345edd9d', 'scripts/e2e-native-frozen-reuse.py': 'ef5be9dc9a2c6ff4b16cc96ec20acfce32ab0345a3a52758afff71a14962a614', 'scripts/e2e-prepare-embedded.py': 'dd0f7015d59309aba0d0bdbb4d3d4d07bdcc1b288df55b6ed75be1996f905797', 'scripts/e2e-native-build-shadow-artifacts.py': '8f0a8253861003c1692c211029bbaa675d84e72c5f7a72f71d5d972a8d314080', 'scripts/e2e-source-identity.mjs': '4124d1897f196b9209935f442088a8335770213e96d575dc42a35f83a0151c6e', 'test/e2e/native/frozen-desktop-build-pins.json': 'e4d2c0794ce5ead5197d8503a14ec0e09e50a51c16a83078f88be08d2e561af9'}
def require(v,m):
    if not v:raise ValueError(m)
def raw(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=35)
def text(*args):return raw(*args).decode().strip()
def digest(v):return hashlib.sha256(v).hexdigest()
def scope(phase):
    e=os.environ; require(phase in ("scope","row"),"wrong phase")
    require(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")==("Linux" if phase=="scope" else "macOS") and e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REF")==REF and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WF+"@"+REF,"wrong exact hosted scope")
    require(e.get("GITHUB_JOB")==("scope" if phase=="scope" else "native"),"wrong exact job")
    event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes())
    require(event["repository"]["id"]==1460836179 and event["repository"]["full_name"]=="flowforever/GitEverything" and event["repository"]["owner"]["id"]==1191872 and event.get("ref") in (REF,BRANCH) and event.get("inputs")=={"profile":"daily"},"wrong exact dispatch event")
    if phase=="row": require(e.get("GE_MAC_PROFILE_CONCURRENT")=="1" and e.get("GE_MAC_RUNTIME_REUSE_PILOT")=="true" and e.get("GE_FROZEN_DESKTOP_SCENARIO")=="desktop-profile-concurrent","wrong exact row")
    h=text("rev-parse","HEAD");require(h==e.get("GITHUB_SHA")==e.get("GITHUB_WORKFLOW_SHA") and text("show","-s","--format=%P",h)==CORRECTION_PARENT and text("rev-parse",CORRECTION_PARENT+"^{tree}")==CORRECTION_TREE and text("show","-s","--format=%P",CORRECTION_PARENT)==PARENT and text("rev-parse",PARENT+"^{tree}")==TREE,"wrong exact source parent")
    require(set(text("diff","--name-only","--no-renames",CORRECTION_PARENT,h).splitlines())=={WF,SELF,"scripts/e2e-native-macos-profile-concurrent-run.mjs"},"wrong exact helper timeout correction")
    require(set(text("diff","--name-only","--no-renames",PARENT,h).splitlines())==set(PINS)|{SELF} and not text("status","--porcelain","--untracked-files=all"),"wrong exact changed roster or dirty checkout")
    own=(ROOT/SELF);require(own.is_file() and not own.is_symlink() and own.resolve()==own and text("ls-tree",h,"--",SELF).startswith("100644 blob ") and own.read_bytes()==raw("show",h+":"+SELF),"wrong exact scope source");self_sha=digest(own.read_bytes())
    for n,wanted in PINS.items():
        f=ROOT/n;b=raw("show",h+":"+n)
        require(f.is_file() and not f.is_symlink() and f.resolve()==f and f.read_bytes()==b and text("ls-tree",h,"--",n).startswith("100644 blob "),"wrong exact fixture source")
        if n==WF:
            needle=self_sha.encode()+b"  "+SELF.encode();require(b.count(needle)==2,"wrong exact guard link")
            b=b.replace(needle,b"__SCOPE_SHA__  "+SELF.encode())
        require(digest(b)==wanted,"wrong exact reviewed payload: "+n)
    for n,sha in RETAIN.items():require(digest(raw("show",h+":"+n))==sha==digest((ROOT/n).read_bytes()),"wrong immutable verifier: "+n)
    ident=json.loads(subprocess.check_output(["node",str(ROOT/"scripts/e2e-source-identity.mjs")],cwd=ROOT,timeout=30))
    require(ident["sourceSha"]==h and ident["sourceRelation"]=="exact-product-test-only-delta" and ident["productEquivalent"] is True and ident["nonTestChanges"]==[] and ident["releaseVerified"] is False,"wrong frozen product graph")
    print(json.dumps({"scope":phase,"source":h,"tree":text("rev-parse",h+"^{tree}"),"nativeScenario":"desktop-profile-concurrent","appBuild":False,"caseAdmitted":False}))
if __name__=="__main__":
    require(len(sys.argv)==2,"wrong exact operation");scope(sys.argv[1])
