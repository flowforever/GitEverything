"""Exact reviewed V11 test-only correction after the authenticated V10 successor. The six retained
raw slots belong to prior b722 only; no fresh build, binary identity,
physical/historical or release claim. Fresh C/R and ordinary CI are required.
"""
import hashlib, importlib.util, json, os, pathlib, re, subprocess, sys

ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; REPO_ID=1460836179; OWNER=1191872
PR=382; BRANCH="refactor/plugin-platform-unified"
BASE="35f84849b3ca238ba59034f79a433469867f7860"
PRIOR_HEAD="b7221abe1ff64eafc452f18c4acce1e8a843d638"
PRIOR_PARENT="e2ca62ac3c89ba1aca40293eb442e38d1efe479f"
PRIOR_SOURCE="367a3d986355027432b9e2682d8fa571d010563e"
PRIOR_TREE="c8eb116e201c5047d70b2d579da3f61cadf28629"
RUN=52763501282
CURRENT_HEAD="2a6df21ce43179dfe11db0a23e4eb29ffe8a7d88"
CURRENT_SOURCE="fae3410342a054e844743f788829e6b15f0f1c7b"
CURRENT_TREE="a309fba651620157102213220a9bbf81955af0eb"
CURRENT_RUN=52866653978
CURRENT_SOURCE_ONLY="7602095aad7601ab04606a82586a16c0121ff378"
CURRENT_SCOPE_DELTA=[".github/scripts/fork-stable-worker-custody.mjs",".github/workflows/e2e-regression.yml",".github/workflows/rust-tests.yml","packages/plugin-sdk/pi-native-repo-context.mjs","packages/plugin-sdk/pi-native-repo-context.test.mjs","scripts/e2e-pr382-exact-retention-pins.json","scripts/e2e-pr382-exact-retention.py","scripts/e2e-pr382-exact-retention.test.py","scripts/fork-stable-worker-custody.test.mjs","scripts/pr382-windows-native-shell-link-fixture.py","scripts/pr382-windows-native-shell-link-fixture.test.py","scripts/pr382-windows-ordinary-nextest-loader.py","scripts/pr382-windows-ordinary-nextest-loader.test.py","scripts/windows-native-shell-link-fixture/Cargo.lock","scripts/windows-native-shell-link-fixture/Cargo.toml","scripts/windows-native-shell-link-fixture/src/main.rs","scripts/windows-native-shell-link-fixture/src/windows_shell_link_fixture.rs","src-tauri/src/git/ops.rs"]
CURRENT_DIRECT=set([".github/workflows/e2e-regression.yml","scripts/e2e-historical-proof-scope.test.py","scripts/e2e-pr382-exact-retention-pins.json","scripts/e2e-pr382-exact-retention.py","scripts/e2e-pr382-exact-retention.test.py","scripts/pr382-windows-ordinary-nextest-loader.py","scripts/pr382-windows-ordinary-nextest-loader.test.py"])
CURRENT_CONTEXT={"run":CURRENT_RUN,"attempt":1,"head":CURRENT_HEAD,"source":CURRENT_SOURCE}
WORKFLOW=".github/workflows/e2e-regression.yml"
SCRIPT="scripts/e2e-pr382-exact-retention.py"
TEST="scripts/e2e-pr382-exact-retention.test.py"
PINS="scripts/e2e-pr382-exact-retention-pins.json"
TEST_SHA="ec28645939897f7e9f3e76f7e44f24fd0f3699cfc42484a5110824cd534af44e"; PINS_SHA="f44e03a15677ffc35b74a407184203ae5830cf670f9f88c24420c2602bb58906"; NORMAL_WORKFLOW="e8840487bae029289c260541e1ce965c3e161d7049692ca7bbbb9a0207fcbda5"
OLD_WORKFLOW="30c2a31f3fa042381eec2172c5381d450263e820"
AUDIT="scripts/e2e-historical-proof-primitives.py"
AUDIT_SHA="8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a"
OLD_HELPER="scripts/e2e-pr380-successor-retention.py"
OLD_HELPER_SHA="440cfd709c0d584a3dbbb59ddb312f7eed57f832ac1d467258832b41a376946e"
ZIP_HELPER="scripts/e2e-pr380-v7-test-only-retention.py"
ZIP_HELPER_SHA="5c595455a40c0a3c6aec04d8df4633ab18b90bb4fe654f44d8a34ccc1929fdc8"
# Exact V10 V3 isolated test-only and developer SDK/custody source pins.
SOURCE_DELTA={
 "src-tauri/src/git/ops.rs":("bef3badc60b91458bcc836848dd460f74fb96bc6","e63b9059bb5e7655b355daed36092486ef25f741","d4df2c977f3e9bcaf3b553ec541f8c31973da3e4ee6c4c49f6b49ce7a62a489e",1177726),
 "scripts/pr382-windows-ordinary-nextest-loader.py":("e67c907825c05e1704e004ff29a04d9d7011e7b8","9ace51e6f518110893f734358a60e22867e19ef2","21e9323af48a4a0f91d241023859517ed550523ec2fc3576bd314a47c701ccb4",54479),
 "scripts/pr382-windows-ordinary-nextest-loader.test.py":("174427bf3a2918d342fe5eb5a6cc84ca43967382","de68b08d632c0e2aa35d7b0ed3a36283147d4354","11d391947f7ecc2bee57247e62118822eed65de3ef33e8cb3f5a93f48d49168e",28446),
 ".github/workflows/rust-tests.yml":("a25c8f08e97bed106433c79508812ad74263ae5f","3e9006f5f029db6cc817037ddcc079c8664b4def","4612cd45e79ff6067527007850790c8abeb0937cb455e3d8308fae7dbb5b369e",26192),
 "scripts/pr382-windows-native-shell-link-fixture.py":(None,"7821bbab8636ebcb30870a7eb4bf24b2bd3ef16b","6e897d889f65184da45968125f9adba3fe737aadf3863cee392b6a7af8558c6b",17954),
 "scripts/pr382-windows-native-shell-link-fixture.test.py":(None,"522b5f37792b351adcc720f9e04e259660a55e32","9ef84825b107eb0e870b047955a5e871ab5c441b07ec3c73e0bff159b2887f25",8195),
 "scripts/windows-native-shell-link-fixture/src/main.rs":(None,"f547c3c56b72a6ef6b2c1a395ca74dad89733965","10df906074ba8057d62f4108539a3cac7394d1a69f44c92ccabd8cc2bb22f0c4",3783),
 "scripts/windows-native-shell-link-fixture/Cargo.toml":(None,"75ec7a55ee4c0a67fc0f5b6a5f3dde1b7b9748fc","cdfc604b4ee9a795fa01a0f893a39b9000ace5ac32cdc92b10d334aa5cb20a9a",259),
 "scripts/windows-native-shell-link-fixture/Cargo.lock":(None,"cff347be362a6e2075374c2849ca522d474f9e53","cbee23447c438ae3a4a7414289f658b37ce9b027de4cb3387ab27c70cfe08e23",3900),
 "scripts/windows-native-shell-link-fixture/src/windows_shell_link_fixture.rs":(None,"a86b40cfb65c2794383456f01a0afbb77b39c507","a01f5d58da60660379a6560e764a59d7f368749b9aad93ce69efbe5f8ec05420",5098),
 "packages/plugin-sdk/pi-native-repo-context.mjs":(None,"44cfffbf6895e85e9d40f10f56a6bd813258e1d1","b368ad6484be52628ad6e5be077a266a200ed10b54cab0b5b348c76c0f9d857e",8472),
 "packages/plugin-sdk/pi-native-repo-context.test.mjs":(None,"47cc7c4a0c7ccf2cac3a611b809df69aec340757","ad80d3345581cd25b152c23a9193dfe5a31ba6a6150879f2a18331de7eee01f1",10517),
 ".github/scripts/fork-stable-worker-custody.mjs":("b6bbe694b0e4f39bfefd49ef1f44e7f74e54ba32","fd4d01b8d3259b024bbec457bb9444099708ae14","b5e038ffa62ca308de7eb15b003d05fbb48744904fa8e24a58f3efa6f37561ac",25332),
 "scripts/fork-stable-worker-custody.test.mjs":("82e9347d69fdc3e3ff14be00cf5c17cf49cc5d09","e21c5a1ef8a6e34d9964d070da6cff36ff1cc659","e7e6af93f0692d9ecab120d6bebc1b6b1bd2d6ed0b2ce8be5ec50e879f27a37a",16283),
 "scripts/e2e-historical-proof-scope.test.py":("c36923c2bb5049dbab8302b7899bdcf65107531c","8d31c893a024046c3833029fd8ba002ee1877995","3bc2ba2776a8c4f737d70637fafb087830e80d325e3b907c8b1e134de16b74b8",13445),
}
REVIEWED=True
FINAL_QUALIFIER_RECEIPT={"nativeShellLink":{"run":52857970896,"job":163632092778,"head":"04ebb790e6bcdba813d07cf1db4457b3b9b10498","tree":"bc9537845987898fb1fdf0e57e6d461ab1619e1d","artifact":18284618189,"zipSha256":"002f1eda5141f5c9df4e805ae3c69a741ed0064e4ae8d2954c11854446936caf","memberSha256":"de7812440ea39b211ff0118ac61efa6a9ec4c488f50e92ef884a4ce7ea98846c","helperSha256":"a01f5d58da60660379a6560e764a59d7f368749b9aad93ce69efbe5f8ec05420","manifestSha256":"cdfc604b4ee9a795fa01a0f893a39b9000ace5ac32cdc92b10d334aa5cb20a9a","lockSha256":"cbee23447c438ae3a4a7414289f658b37ce9b027de4cb3387ab27c70cfe08e23","actualNativeShellLink":True,"ordinaryRustCompiled":False},"windows2022Environment":{"run":52860489966,"job":163640582527,"head":"b4e33ffeed807e22f1817d297c272a09d9ff8ef4","tree":"e259b83dc41eed066caee3dfd9acb70c78f377a5","artifact":18286666802,"zipSha256":"016af653ea611a7116d2c66eb32d4f9553d99f9602f4e955519e2f06b39f5bac","memberSha256":"2d4b7658a7758c2908f2bfaed5d7712fbf470502787cae92e09d9da780627bd1","image":"20261213.394.1","build":20348,"actualPowerShellEnvironmentRelay":True,"actualProductRustLauncher":False,"windows2025Coverage":False},"freshOrdinaryRustRequired":True}
FINAL_SOURCE_TREE="d9fc7858fd02b80f6d74df4674a428d75e0d716d"
FINAL_LEAVES=4291
OPS="src-tauri/src/git/ops.rs"
MARK=b"#[cfg(test)]\nmod tests {"
PROTECTED={"package.json":"d33fbcaa2fde1ab51fd11a389be8bced564c9bf2","packages/plugin-sdk/distribution.mjs":"6c3675c0154231b14e5aa2338bbe2e9eb38fa29d","packages/plugin-sdk/index.mjs":"e73783d54a431296cfb90f5b3f5e795c93f49e26","packages/plugin-sdk/package.json":"d05ec0b046db2b966d838397cff99aeb30b71a6d","pnpm-lock.yaml":"e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7","pnpm-workspace.yaml":"d87c4d7f4b594c61f982598c9415dd5042ff9b99","src-tauri/Cargo.lock":"430fdd83159ea46a392586d8dc3e7900ea2e3b9e","src-tauri/Cargo.toml":"23ea0743b3ec9b6f7758e14d66e0b2b3fc07646e","src-tauri/build.rs":"7840cd3333193f9e1eae025a0218af060dbfb2b7","src-tauri/capabilities/default.json":"8fbb437e8b54fd2430422d675e8305430cff5990","src-tauri/src/extensions/broker/worker_provenance/installed_resources.rs":"8a55828685a130e4a0db6424f8c1c3aebdcc9e72","src-tauri/src/lib.rs":"ba886329123eb8a4f20da8c41db0c82e6fafc003","src-tauri/tauri.conf.json":"9b674eb6f396bbba9ad5193ef4ce1b26a79cba15","tsconfig.app.json":"d249efd0d0394340a9859202517649ced311c0b1","tsconfig.node.json":"5a66f0e59c7aaccdab70c92d4f8b8ceb87d6a872","vite.config.ts":"7837fb23d9df64d98053acd13d920d117bb97b98",".github/workflows/frontend.yml":"4d7b5af0008c909ce4df6295ff16c27a26006349"}
BUILD_CALLERS={"scripts/e2e-native-linux.sh":"195e623fd938dbb0357623b4a2a40e7dc7007e78","scripts/e2e-native-windows.ps1":"2b63b906ac8700d17a93c7df3e70385019ad4fb2","scripts/e2e-native-macos.sh":"92b93937b1a2f4a372319114f53c818eefc5484c","scripts/e2e-pr-package-candidate.sh":"4fcd288bad61650be5bc9d3fdf4dc2bfd50ee7b2","scripts/e2e-prepare-embedded.py":"a9d6c4eb9b34b1ea6b6f1865d956e4ca59c72c26"}
ABSENT_ROOT_CARGO={"Cargo.toml","Cargo.lock"}
SHELL_FIXTURE_PREFIX="scripts/windows-native-shell-link-fixture/"
ORDINARY_TESTS={"scripts/pr382-windows-ordinary-nextest-loader.py","scripts/pr382-windows-ordinary-nextest-loader.test.py",".github/workflows/rust-tests.yml"}
INSTRUMENTED_PATHS={"src-tauri/Cargo.lock","src-tauri/Cargo.toml","src-tauri/capabilities/default.json","src-tauri/src/lib.rs"}
DIRECT=set(SOURCE_DELTA)|{WORKFLOW,SCRIPT,TEST,PINS}
SLOTS=("native-linux","native-windows","native-macos","packaged-linux","packaged-windows","packaged-macos")
CONTEXT={"run":RUN,"attempt":1,"head":PRIOR_HEAD,"source":PRIOR_SOURCE}
OID=re.compile(r"[a-f0-9]{40}\Z"); SHA=re.compile(r"[a-f0-9]{64}\Z")

def need(value,message):
    if not value: raise ValueError(message)
def digest(raw): return hashlib.sha256(raw).hexdigest()
def git(*args):
    env={k:v for k,v in os.environ.items() if not k.startswith("GIT_") and k not in ("GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN")}
    return subprocess.check_output(["git","-c","core.fsmonitor=false","-C",str(ROOT),*args],env=env,timeout=90)
def commit(ref):
    need(OID.fullmatch(ref),"wrong exact commit ID")
    h=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
    t=[x[5:].decode("ascii") for x in h if x.startswith(b"tree ")]
    p=[x[7:].decode("ascii") for x in h if x.startswith(b"parent ")]
    need(git("cat-file","-t",ref).strip()==b"commit" and len(t)==1 and all(OID.fullmatch(x) for x in t+p),"wrong raw commit headers")
    return ref,t[0],p
def tree(ref):
    out={}
    for row in git("ls-tree","-rz",ref).split(b"\0")[:-1]:
        meta,path=row.split(b"\t",1);mode,kind,oid=meta.decode("ascii").split();p=path.decode("utf8")
        need(mode in ("100644","100755","120000","160000") and kind in ("blob","commit") and OID.fullmatch(oid) and p not in out,"wrong tree row")
        out[p]=(mode,oid)
    return out
def exact_event(e,event):
    expected={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_EVENT_NAME":"pull_request","GITHUB_JOB":"pr382_exact_retention","GITHUB_REPOSITORY":REPO,"GITHUB_REPOSITORY_ID":str(REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":str(OWNER),"GITHUB_HEAD_REF":BRANCH,"GITHUB_BASE_REF":"master","GITHUB_REF":"refs/pull/382/merge","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":REPO+"/"+WORKFLOW+"@refs/pull/382/merge","RUNNER_OS":"Linux","RUNNER_ARCH":"X64"}
    need(all(e.get(k)==v for k,v in expected.items()),"wrong exact hosted #382 identity")
    p=event["pull_request"];r=event["repository"]
    need(event["number"]==p["number"]==PR and r["id"]==REPO_ID and r["full_name"]==REPO and r["owner"]["id"]==OWNER and p["base"]["ref"]=="master" and p["base"]["sha"]==BASE and p["head"]["ref"]==BRANCH,"wrong exact #382 base or branch")
    need(all(x["repo"]["id"]==REPO_ID and x["repo"]["full_name"]==REPO and x["repo"]["owner"]["id"]==OWNER for x in (p["head"],p["base"])),"foreign repo identity")
    need(p["merged"] is False and p["state"]=="open","wrong exact open #382")
    need(not any(e.get(k) for k in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","GLAB_TOKEN","GITLAB_TOKEN","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")),"ambient provider/signing forbidden")
    h=p["head"]["sha"];s=e["GITHUB_SHA"]
    need(OID.fullmatch(h) and OID.fullmatch(s) and e.get("GITHUB_WORKFLOW_SHA")==s and h not in (PRIOR_HEAD,CURRENT_HEAD) and re.fullmatch(r"[1-9][0-9]*",e.get("GITHUB_RUN_ID","")) and e["GITHUB_RUN_ID"] not in (str(RUN),str(CURRENT_RUN)),"wrong successor identity")
    return h,s
def normalized_workflow(raw,own):
    need(raw.count(own)==1,"wrong single reciprocal workflow script pin")
    return digest(raw.replace(own,b"__PR382_GUARD_SHA__"))
def checked_module(name,path,pin):
    p=ROOT/path
    need(p.resolve(strict=True)==p and digest(p.read_bytes())==pin,"wrong existing exact helper: "+path)
    spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def tree_oid(rows):
    t={}
    for path,entry in rows.items():
        parts=path.split("/")
        root=t
        for name in parts[:-1]:
            root=root.setdefault(name,{})
        need(parts[-1] not in root,"duplicate exact leaf")
        root[parts[-1]]=entry
    def visit(node):
        out=[]
        for name,v in node.items():
            if isinstance(v,dict):
                mode,oid,sort="40000",visit(v),name+"/"
            else:
                mode,oid=v;sort=name
            out.append((sort.encode(),mode.encode()+b" "+name.encode()+b"\0"+bytes.fromhex(oid)))
        raw=b"".join(x[1] for x in sorted(out))
        return hashlib.sha1(b"tree "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
    return visit(t)
def ops_test_only(old,new):
    need(old.count(MARK)==new.count(MARK)==1,"wrong sole Rust final test module marker")
    a,b=old.split(MARK,1);c,d=new.split(MARK,1)
    need(a==c and b.rstrip().endswith(b"}") and d.rstrip().endswith(b"}"),"Rust production prefix drift")
def exact_delta(old,new,tested):
    need(REVIEWED is True and isinstance(FINAL_LEAVES,int) and OID.fullmatch(FINAL_SOURCE_TREE or "") and isinstance(FINAL_QUALIFIER_RECEIPT,dict),"unsealed private V10 draft")
    need(new==tested and len(old)==4283 and len(new)==FINAL_LEAVES+3,"wrong exact old/new tested roster")
    changed={p for p in old.keys()|new.keys() if old.get(p)!=new.get(p)}
    need(changed==DIRECT and all(new[p][0]=="100644" for p in DIRECT),"wrong exact reviewed source/control scope")
    need(old[WORKFLOW]==("100644",OLD_WORKFLOW) and not any(p in old for p in (SCRIPT,TEST,PINS)),"wrong exact old control scope")
    for p,(before,after,_,_) in SOURCE_DELTA.items():
        need(old.get(p)==(("100644",before) if before else None) and new[p]==("100644",after),"wrong exact reviewed source blob: "+p)
    need(not ABSENT_ROOT_CARGO.intersection(old) and not ABSENT_ROOT_CARGO.intersection(new),"root Cargo workspace appeared")
    need(OPS in SOURCE_DELTA and ORDINARY_TESTS.issubset(SOURCE_DELTA) and any(p.startswith(SHELL_FIXTURE_PREFIX) for p in SOURCE_DELTA),"missing exact isolated native fixture")
    need(all(p not in SOURCE_DELTA and old.get(p)==new.get(p)==("100644",oid) for p,oid in PROTECTED.items()),"embedded App or build inputs changed")
    q=FINAL_QUALIFIER_RECEIPT["nativeShellLink"]
    for path,key in (("src/windows_shell_link_fixture.rs","helperSha256"),("Cargo.toml","manifestSha256"),("Cargo.lock","lockSha256")):
        need(SOURCE_DELTA[SHELL_FIXTURE_PREFIX+path][2]==q[key],"qualified mini fixture source mismatch")
    need(all(p not in SOURCE_DELTA and p in old and old[p]==new.get(p) and old[p][1]==oid for p,oid in BUILD_CALLERS.items()),"actual prior E2E build callers changed")
    need(all(p not in SOURCE_DELTA and old.get(p)==new.get(p) and p in old for p in INSTRUMENTED_PATHS),"instrumented Native input bytes changed")
    projected=dict(new)
    for p in (SCRIPT,TEST,PINS):del projected[p]
    projected[WORKFLOW]=old[WORKFLOW]
    need(len(projected)==FINAL_LEAVES and tree_oid(projected)==FINAL_SOURCE_TREE,"wrong exact reviewed source-only tree")
    return changed
def check_source(e,event):
    need(REVIEWED is True,"private conditional draft cannot grant retention")
    h,s=exact_event(e,event)
    for previous in (PRIOR_SOURCE,CURRENT_SOURCE):
        try: git("cat-file","-e",previous+"^{commit}")
        except subprocess.CalledProcessError: git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",previous)
    need(commit(PRIOR_HEAD)==(PRIOR_HEAD,PRIOR_TREE,[PRIOR_PARENT]) and commit(PRIOR_SOURCE)==(PRIOR_SOURCE,PRIOR_TREE,[BASE,PRIOR_HEAD]),"wrong exact prior current ancestry")
    need(commit(CURRENT_HEAD)==(CURRENT_HEAD,CURRENT_TREE,[PRIOR_HEAD]) and commit(CURRENT_SOURCE)==(CURRENT_SOURCE,CURRENT_TREE,[BASE,CURRENT_HEAD]),"wrong exact intermediate tested ancestry")
    hc=commit(h);need(hc[2]==[CURRENT_HEAD] and commit(s)==(s,hc[1],[BASE,h]) and git("rev-parse","HEAD").decode().strip()==s,"wrong exact successor synthetic ancestry")
    old=tree(PRIOR_HEAD);need(old==tree(PRIOR_SOURCE),"prior actual tested tree differs")
    current=tree(CURRENT_HEAD);need(current==tree(CURRENT_SOURCE) and tree_oid(current)==CURRENT_TREE,"wrong actual intermediate tested tree")
    new=tree(h);changed=exact_delta(old,new,tree(s))
    need({p for p in current.keys()|new.keys() if current.get(p)!=new.get(p)}==CURRENT_DIRECT,"wrong exact seven-path intermediate successor")
    need(not git("status","--porcelain","--untracked-files=all").strip() and not git("status","--porcelain","--ignored","--untracked-files=normal").strip(),"unexpected dirty/ignored scope")
    for p in changed:
        f=ROOT/p;need(f.resolve(strict=True)==f and f.read_bytes()==git("show",h+":"+p),"wrong exact checked-out bytes")
    for p,(_,_,sha,size) in SOURCE_DELTA.items():
        raw=(ROOT/p).read_bytes();need(len(raw)==size and digest(raw)==sha,"wrong exact reviewed source bytes")
    ops_test_only(git("show",PRIOR_HEAD+":"+OPS),(ROOT/OPS).read_bytes())
    for p in PROTECTED.keys()|INSTRUMENTED_PATHS|BUILD_CALLERS.keys():
        raw=(ROOT/p).read_bytes();need(raw==git("show",PRIOR_HEAD+":"+p) and raw==git("show",h+":"+p),"wrong actual held protected input bytes: "+p)
    need(digest((ROOT/TEST).read_bytes())==TEST_SHA and digest((ROOT/PINS).read_bytes())==PINS_SHA,"wrong reviewed test or evidence manifest bytes")
    own=digest((ROOT/SCRIPT).read_bytes()).encode()
    need(normalized_workflow((ROOT/WORKFLOW).read_bytes(),own)==NORMAL_WORKFLOW,"wrong exact reciprocal workflow")
    return {"head":h,"sourceSha":s,"sourceTree":hc[1],"reviewedSourceOnlyTree":FINAL_SOURCE_TREE,"base":BASE,"priorHead":PRIOR_HEAD,"priorSource":PRIOR_SOURCE,"priorTree":PRIOR_TREE,"intermediateHead":CURRENT_HEAD,"intermediateSource":CURRENT_SOURCE,"intermediateTree":CURRENT_TREE,"sourceDelta":sorted(changed),"reviewedNormalBuildInputsUnchanged":True,"byteIdenticalNewBinaryProved":False,"rawSourceTreeUnchanged":False,"retainedSlotsFreshBuild":False,"retainedSlotsFreshNativeLaunch":False,"historicalAdmission":False,"productionRelease":False,"priorFixtureQualifier":FINAL_QUALIFIER_RECEIPT}
def member(z,name,pin):
    need(SHA.fullmatch(pin),"wrong exact member pin")
    raw=z.read(name);need(digest(raw)==pin,"wrong exact raw member: "+name)
    return json.loads(raw)
def file_sha(z,name):
    with z.open(name) as f:return hashlib.file_digest(f,"sha256").hexdigest()
def step(job,name):
    row=[s for s in job["steps"] if s["name"]==name]
    need(len(row)==1 and row[0]["status"]=="completed" and row[0]["conclusion"]=="success","missing exact successful prior step: "+name)
def passed_checks(r,n):
    need(len(r["checks"])==n and all(x["result"]=="passed" for x in r["checks"]),"wrong exact prior check roster")
def source_report(r,platform,layer,tree_required=True):
    need(r["schemaVersion"]==1 and r["platform"]==platform and r["layer"]==layer and r["githubRunId"]==str(RUN) and r["sourceSha"]==PRIOR_SOURCE,"wrong exact prior report scope")
    if tree_required: need(r["sourceTree"]==PRIOR_TREE,"wrong exact prior report tree")
def read_artifact(api,old,ziphelper,get,artifacts,log,pin,context=CONTEXT):
    aid,size,sha,count=pin["zip"]
    expected={"artifactId":aid,"metadataSize":size,"sha256":sha,"name":pin["name"]}
    a=api.exact_one(artifacts,pin["name"],"exact prior artifact");b=json.loads(get(f"actions/artifacts/{aid}"))
    need(api.validate_artifact(a,pin["name"],context)==api.validate_artifact(b,pin["name"],context)==expected and a["workflow_run"]["head_repository_id"]==b["workflow_run"]["head_repository_id"]==REPO_ID,"wrong exact prior artifact metadata")
    old.upload(log,pin["name"],aid,size,sha)
    return ziphelper.stream_archive(pin["zip"])
def verify_native(z,platform,pin):
    reports=pin["reports"]
    need({n for n in z.namelist() if n.endswith("case-evidence.json")}==set(reports),"wrong exact native report roster")
    total=0
    for n,record in reports.items():
        need(z.getinfo(n).file_size==record["bytes"],"wrong exact prior native report size")
        r=member(z,n,record["sha256"]);source_report(r,platform,"native")
        need(r["outcome"]=="subchecks-passed","wrong prior native outcome");passed_checks(r,record["count"]);need(all(isinstance(x["details"],dict) for x in r["checks"]),"wrong native check details");total+=record["count"]
        i=r["sourceIdentity"]
        need(i["sourceSha"]==PRIOR_SOURCE and i["sourceTree"]==PRIOR_TREE and i["productEquivalent"] is False and i["releaseVerified"] is False,"wrong native current-vs-historical boundary")
        need(platform in ("linux","windows","macos"),"wrong native slot")
    need(total==19,"wrong native roster count")
    return {"checks":19}
def verify_packaged(sealed,consumer,slot,pins):
    name=pins["assetName"]
    need(set(sealed.namelist())=={name,name+".sig","source.json","config.json","pr-candidate-pair.json","candidate.key.pub"},"wrong sealed package roster")
    pair=member(sealed,"pr-candidate-pair.json",pins["pair"]);source=member(sealed,"source.json",pins["source"])
    r=member(consumer,f"packaged-{slot}-evidence.json",pins["report"]);source_report(r,slot,"packaged-pr-candidate",False)
    need((slot=="windows" and r["outcome"]=="subchecks-passed") or (slot!="windows" and "outcome" not in r),"wrong package result schema")
    passed_checks(r,pins["checks"])
    common={"sourceSha":PRIOR_SOURCE,"sourceTree":PRIOR_TREE,"headSha":PRIOR_HEAD,"baseSha":BASE,"prNumber":PR,"runId":str(RUN),"attempt":"1","job":"packaged-"+slot,"platform":slot,"releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
    need(all(pair[k]==source[k]==v for k,v in common.items()) and pair==member(consumer,"pr-candidate-pair.json",pins["pair"])==r["packagePair"]["pair"] and r["packagePair"]["candidate"] is True,"wrong actual package pair/source")
    need(pair["candidateAsset"]=={"name":name,"bytes":sealed.getinfo(name).file_size,"sha256":file_sha(sealed,name),"signatureSha256":file_sha(sealed,name+".sig")},"wrong exact package payload")
    need(pair["signing"]=={"oldStableSignatureVerified":True,"ephemeralCandidateSignatureVerified":True,"candidatePublicKeySha256":file_sha(sealed,"candidate.key.pub"),"candidateConfigSha256":file_sha(sealed,"config.json")} and source["configDigest"]==file_sha(sealed,"config.json"),"wrong exact signature/config receipt")
    identity=member(consumer,"source-identity.json",pins["consumerSource"])
    need(identity["sourceSha"]==PRIOR_SOURCE and identity["sourceTree"]==PRIOR_TREE,"wrong consumer source")
    profiles=[member(consumer,"profile-preservation-"+x+".json",pins["profiles"][x]) for x in ("old","upgrade","rollback")]
    need(all(sum(v is True for v in p.values())==7 for p in profiles) and len({p["sessionSha256"] for p in profiles})==1,"wrong exact prior installed profile preservation")
    return {"checks":pins["checks"],"freshPackageBuild":False,"freshConsumer":False}
def verify_artifact_roster(rows,pins):
    expected={x["id"]:x for x in pins["artifactMetadata"]}
    need(len(expected)==len(rows)==len(pins["artifactIds"])==11 and set(expected)==set(pins["artifactIds"])=={x["id"] for x in rows},"wrong exact prior artifact roster")
    for a in rows:
        p=expected[a["id"]];w=a["workflow_run"]
        need((a["name"],a["size_in_bytes"],a["digest"],a["expires_at"],a["expired"])==(p["name"],p["size"],p["digest"],p["expiry"],False)
             and (w["id"],w["repository_id"],w["head_repository_id"],w["head_sha"],w["head_branch"])==(RUN,REPO_ID,REPO_ID,PRIOR_HEAD,BRANCH),
             "wrong actual prior artifact metadata on full roster")
def verify_prior(pins,api,old,ziphelper,get,logs):
    need(isinstance(pins.get("artifactIds"),list) and len(pins["artifactIds"])==11 and
         len(set(pins["artifactIds"]))==11 and all(type(x) is int and x>0 for x in pins["artifactIds"]),
         "actual complete old artifact roster not sealed")
    r=json.loads(get(f"actions/runs/{RUN}"))
    need((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"].split("@")[0],r["status"],r["conclusion"])==(RUN,1,PRIOR_HEAD,BRANCH,"pull_request",WORKFLOW,"completed","success") and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact successful prior terminal workflow")
    rows=api.listed(get,f"actions/runs/{RUN}/attempts/1/jobs","jobs")
    expected=pins["jobs"];need({str(x["id"]) for x in rows}==set(expected) and len(rows)==len(expected),"wrong exact prior job roster")
    active={}
    for j in rows:
        p=expected[str(j["id"])];name=p["name"];conclusion=p["conclusion"]
        need((j["name"],j["status"],j["conclusion"],j["run_id"],j["run_attempt"])==(name,"completed",conclusion,RUN,1),"wrong exact prior job status")
        need([[s["name"],s["status"],s["conclusion"]] for s in j.get("steps",[])]==p["stepRoster"],"wrong exact prior job step roster")
        if conclusion=="skipped":
            need(not j["steps"],"unexpected skipped job execution");continue
        need(conclusion=="success","unexpected prior job status")
        api.validate_job(j,name,CONTEXT)
        for n in p["requiredSteps"]:step(j,n)
        if name in ("contract","renderer"):continue  # Fresh reruns on successor, never retained.
        raw=logs(f"actions/jobs/{j['id']}/logs").replace(b"\r\n",b"\n")
        need(len(raw)==p["logBytes"] and digest(raw)==p["logSha256"],"wrong exact canonical prior job log: "+name)
        old.checkout_log(raw,PRIOR_SOURCE)
        active[name]=raw
    need(set(active)==set(SLOTS)|{"proof_scope"} and set(pins["slots"])==set(SLOTS),"wrong exact prior six-slot success roster")
    artifacts=api.listed(get,f"actions/runs/{RUN}/artifacts","artifacts")
    verify_artifact_roster(artifacts,pins)
    result={}
    for name in SLOTS:
        p=pins["slots"][name];log=active[name]
        if name.startswith("packaged-"):
            with read_artifact(api,old,ziphelper,get,artifacts,log,p["sealed"]) as sealed:
                with read_artifact(api,old,ziphelper,get,artifacts,log,p["consumer"]) as consumer:
                    result[name]=verify_packaged(sealed,consumer,name.removeprefix("packaged-"),p)
        else:
            with read_artifact(api,old,ziphelper,get,artifacts,log,p) as z:
                result[name]=verify_native(z,name.removeprefix("native-"),p)
    return result
def verify_intermediate_receipt(r,pins):
    # Current 2a6d run proved fresh C/R but retained six *b722* raw slots.
    # Never represent these as a new package/native run on 2a6d or this successor.
    scope=r["scope"]
    exact={"head":CURRENT_HEAD,"sourceSha":CURRENT_SOURCE,"sourceTree":CURRENT_TREE,
           "reviewedSourceOnlyTree":CURRENT_SOURCE_ONLY,"base":BASE,"priorHead":PRIOR_HEAD,
           "priorSource":PRIOR_SOURCE,"priorTree":PRIOR_TREE,"sourceDelta":CURRENT_SCOPE_DELTA,
           "reviewedNormalBuildInputsUnchanged":True,"byteIdenticalNewBinaryProved":False,
           "rawSourceTreeUnchanged":False,"retainedSlotsFreshBuild":False,
           "retainedSlotsFreshNativeLaunch":False,"historicalAdmission":False,"productionRelease":False,
           "priorFixtureQualifier":FINAL_QUALIFIER_RECEIPT}
    need(scope==exact,"wrong intermediate exact scope/old attribution")
    need(r["schemaVersion"]==1 and r["priorRun"]==RUN and r["priorAttempt"]==1
         and r["freshContractRequired"] is True and r["freshRendererRequired"] is True
         and r["historicalAdmission"] is False and r["productionRelease"] is False
         and r["retainedSlotsFreshBuild"] is False and r["retainedSlotsFreshNativeLaunch"] is False
         and r["artefactPins"]==pins["artifactIds"] and set(r["slots"])==set(SLOTS),
         "wrong intermediate retained-only evidence boundary")
    expected={name:({"checks":19} if name.startswith("native-") else
                   {"checks":pins["slots"][name]["checks"],"freshPackageBuild":False,"freshConsumer":False})
              for name in SLOTS}
    need(r["slots"]==expected,"wrong intermediate six old slot counts")
    return r["slots"]
def verify_intermediate(pins,api,old,ziphelper,get,logs):
    q=pins["intermediate"]
    need((q["run"],q["head"],q["source"],q["tree"])==(CURRENT_RUN,CURRENT_HEAD,CURRENT_SOURCE,CURRENT_TREE)
         and q["freshContractRenderer"]["retainedInSuccessor"] is False,"wrong exact intermediate receipt pins")
    r=json.loads(get(f"actions/runs/{CURRENT_RUN}"))
    need((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"].split("@")[0],r["status"],r["conclusion"])==(CURRENT_RUN,1,CURRENT_HEAD,BRANCH,"pull_request",WORKFLOW,"completed","success")
         and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact intermediate terminal workflow")
    rows=api.listed(get,f"actions/runs/{CURRENT_RUN}/attempts/1/jobs","jobs");expected=q["jobs"]
    need(len(rows)==len(expected)==15 and {str(j["id"]) for j in rows}==set(expected),"wrong complete intermediate job roster")
    success={"proof_scope","contract","renderer","pr382_exact_retention","pr382_retained_readiness"}
    active={}
    logs_expected={"proof_scope","pr382_exact_retention","pr382_retained_readiness"}
    need(set(q["logs"])==logs_expected,"wrong intermediate canonical log roster")
    for j in rows:
        p=expected[str(j["id"])];name=p["name"]
        conclusion="success" if name in success else "skipped"
        need((j["name"],j["status"],j["conclusion"],j["run_id"],j["run_attempt"])==(name,"completed",conclusion,CURRENT_RUN,1)
             and p["conclusion"]==conclusion
             and [[x["name"],x["status"],x["conclusion"]] for x in j.get("steps",[])]==p["stepRoster"],"wrong intermediate job/step status")
        if conclusion=="skipped":
            need(not j.get("steps"),"unexpected old slot execution")
            continue
        api.validate_job(j,name,CURRENT_CONTEXT)
        if name not in logs_expected:continue  # Current C/R are fresh metadata only; new C/R must rerun.
        pin=q["logs"][name];need(pin["id"]==j["id"],"wrong intermediate canonical log ID")
        raw=logs(f"actions/jobs/{j['id']}/logs").replace(b"\r\n",b"\n")
        need(len(raw)==pin["bytes"] and digest(raw)==pin["sha256"],"wrong exact intermediate canonical log: "+name)
        if name!="pr382_retained_readiness":old.checkout_log(raw,CURRENT_SOURCE)
        active[name]=raw
    need(set(active)==logs_expected and {j["name"] for j in rows if j["conclusion"]=="success"}==success,"wrong exact intermediate success/skip roster")
    artifacts=api.listed(get,f"actions/runs/{CURRENT_RUN}/artifacts","artifacts")
    expected={x["id"]:x for x in q["artifactMetadata"]}
    need(len(artifacts)==len(expected)==3 and {a["id"] for a in artifacts}==set(expected),"wrong intermediate complete artifact roster")
    for a in artifacts:
        p=expected[a["id"]];w=a["workflow_run"]
        need((a["name"],a["size_in_bytes"],a["digest"],a["expires_at"],a["expired"])==(p["name"],p["size"],p["digest"],p["expiry"],False)
             and (w["id"],w["repository_id"],w["head_repository_id"],w["head_sha"],w["head_branch"])==(CURRENT_RUN,REPO_ID,REPO_ID,CURRENT_HEAD,BRANCH),"wrong intermediate artifact metadata")
    pin=q["receipt"]
    need(pin["name"]=="pr382-exact-current-product-retention-"+str(CURRENT_RUN)+"-attempt-1" and pin["member"]=="pr382-exact-retention.json","wrong intermediate receipt name")
    with read_artifact(api,old,ziphelper,get,artifacts,active["pr382_exact_retention"],pin,CURRENT_CONTEXT) as z:
        need(z.namelist()==[pin["member"]] and z.getinfo(pin["member"]).file_size==pin["memberBytes"],"wrong intermediate receipt sole member")
        receipt=member(z,pin["member"],pin["memberSha256"])
    need(pin["memberSha256"].encode() in active["pr382_exact_retention"] and
         ("Exact prior six current-product Native/package slots retained: "+pin["memberSha256"]).encode() in active["pr382_retained_readiness"],
         "wrong exact intermediate receipt/aggregate log join")
    need(receipt==pin["expected"],"wrong exact intermediate parsed raw receipt")
    return verify_intermediate_receipt(receipt,pins)
def main():
    e=os.environ;event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes())
    scope=check_source(e,event)
    # Existing reviewed GET/log/stream ZIP helpers, no mutation, no provider.
    audit=checked_module("pr382_audit",AUDIT,AUDIT_SHA)
    old=checked_module("pr382_old",OLD_HELPER,OLD_HELPER_SHA)
    ziphelper=checked_module("pr382_zip",ZIP_HELPER,ZIP_HELPER_SHA)
    pins=json.loads((ROOT/PINS).read_bytes())
    nested=verify_intermediate(pins,audit.api,old,ziphelper,audit.api.github_get,audit.github_get)
    slots=verify_prior(pins,audit.api,old,ziphelper,audit.api.github_get,audit.github_get)
    need(nested==slots,"intermediate receipt mismatch with independently reauthenticated b722 raw")
    receipt={"schemaVersion":1,"freshContractRequired":True,"freshRendererRequired":True,"scope":scope,"priorRun":RUN,"priorAttempt":1,"verifiedIntermediateRun":CURRENT_RUN,"verifiedIntermediateReceiptSha256":pins["intermediate"]["receipt"]["memberSha256"],"intermediateCFresh":True,"intermediateRFresh":True,"intermediateCRetained":False,"intermediateRRetained":False,"slots":slots,"artefactPins":pins["artifactIds"],"historicalAdmission":False,"productionRelease":False,"retainedSlotsFreshBuild":False,"retainedSlotsFreshNativeLaunch":False}
    raw=(json.dumps(receipt,sort_keys=True,separators=(",",":"))+"\n").encode()
    out=pathlib.Path(e["RUNNER_TEMP"])/"pr382-exact-retention.json";need(not out.exists(),"retention receipt already exists")
    with out.open("xb") as f:f.write(raw)
    with pathlib.Path(e["GITHUB_OUTPUT"]).open("a") as f:f.write("retained=true\nreceipt_sha="+digest(raw)+"\n")
    print("Exact prior current-product six Native/package slots authenticated; no fresh build or launch for retained slots. Receipt SHA256 "+digest(raw))
if __name__=="__main__":main()
