"""Exact private candidate closure audit; no Cargo build/check/test or App launch.
A successful graph comparison is evidence for review, not retention admission.
"""
import argparse, copy, hashlib, json, os, pathlib, re, subprocess, tempfile, tomllib

ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="b7221abe1ff64eafc452f18c4acce1e8a843d638"
BASE_TREE="c8eb116e201c5047d70b2d579da3f61cadf28629"
BASE_PARENT="e2ca62ac3c89ba1aca40293eb442e38d1efe479f"
SOURCE_TREE="b62dce5590d44350750bdb19c1c6cbc489780c2e"
BRANCH="test/pr382-release-input-closure-validation-20261230"
SCRIPT="scripts/pr382-release-input-closure.py"
TEST="scripts/pr382-release-input-closure.test.py"
WORKFLOW=".github/workflows/pr382-release-input-closure.yml"
PATCH_WINDOWS="scripts/pr382-release-input-closure-old-windows.patch"
PATCH_MAC="scripts/pr382-release-input-closure-old-macos.patch"
PATCH_PINS={PATCH_WINDOWS:"ce3ce1a616e71d807efb6a9d566f193501aef64ce2daa94f8633954014cd7ae7",PATCH_MAC:"0331a62e1c03166161a6f1be2f221638b482b604c735cce5c62c0648a0575587"}
TEST_SHA="897dd7893cedaa4c7304ba71fd08427ea1425af43819feed5dda68701e18ba9a"
NORMAL_WORKFLOW="aa5e77c0ec382487790211bef94462e25c3ee2a8bc94b08153a5340c7c29b15a"
ROWS=[["src-tauri/src/git/ops.rs","bef3badc60b91458bcc836848dd460f74fb96bc6","1ac4f98195ed419e319081e139f3e8b28545486c","8dc5768bfd21061e8fee2f3d77b9de90f1488bafbbb38785ed4eb1a5d5440fd3",1176440],["src-tauri/src/git/windows_shell_link_fixture.rs",None,"a86b40cfb65c2794383456f01a0afbb77b39c507","a01f5d58da60660379a6560e764a59d7f368749b9aad93ce69efbe5f8ec05420",5098],["src-tauri/Cargo.toml","23ea0743b3ec9b6f7758e14d66e0b2b3fc07646e","e84accca1e1e38a7132a35e0604daefd6e5c41dd","fae12dfa5c132e220f4ddc3099f968e50a56852c8b79b79e45d13415bb6fdc30",6818],["src-tauri/Cargo.lock","430fdd83159ea46a392586d8dc3e7900ea2e3b9e","5551a8130643d822da48201be23bea8d938d2cf3","71d563023adf4c86dba02c76113517f31bc1487e580214b85c7afeac5c355761",163074],["scripts/pr382-windows-ordinary-nextest-loader.py","e67c907825c05e1704e004ff29a04d9d7011e7b8","a63b776db7acb8b5d87c5f539902aa6c378e116f","1356b1719dc4abbe43522e730c203a90c25a29eda1fa9f18baab8c2d7d73a20c",45662],["scripts/pr382-windows-ordinary-nextest-loader.test.py","174427bf3a2918d342fe5eb5a6cc84ca43967382","7d2987ee31eca4c61b5982e54612419324e6f9ed","b9b7bd86fa90a1c9d665f177ec691fd83b0518a60bea98e578eb9098f3cc3f77",22706],["packages/plugin-sdk/pi-native-repo-context.mjs",None,"44cfffbf6895e85e9d40f10f56a6bd813258e1d1","b368ad6484be52628ad6e5be077a266a200ed10b54cab0b5b348c76c0f9d857e",8472],["packages/plugin-sdk/pi-native-repo-context.test.mjs",None,"47cc7c4a0c7ccf2cac3a611b809df69aec340757","ad80d3345581cd25b152c23a9193dfe5a31ba6a6150879f2a18331de7eee01f1",10517],[".github/scripts/fork-stable-worker-custody.mjs","b6bbe694b0e4f39bfefd49ef1f44e7f74e54ba32","fd4d01b8d3259b024bbec457bb9444099708ae14","b5e038ffa62ca308de7eb15b003d05fbb48744904fa8e24a58f3efa6f37561ac",25332],["scripts/fork-stable-worker-custody.test.mjs","82e9347d69fdc3e3ff14be00cf5c17cf49cc5d09","e21c5a1ef8a6e34d9964d070da6cff36ff1cc659","e7e6af93f0692d9ecab120d6bebc1b6b1bd2d6ed0b2ce8be5ec50e879f27a37a",16283],[".github/workflows/rust-tests.yml","a25c8f08e97bed106433c79508812ad74263ae5f","60b61baa2e5de333a6fb2e05ed059c8b54c93949","579bd84ebe0d1568aceaea49ac0fa7caca06f83d9f7b80c7ff1ac3edce13bdb9",23820]]
OVERLAY=[{"platform":"windows","side":"old","files":{"src-tauri/Cargo.lock":{"bytes":169099,"sha256":"8553d2efde05ebd35589cb74e9f8f6cf7ecef557ec3472184861e759084225f9","git":"54294c9ab0ed97ea938c617b2e2581761dae6229"},"src-tauri/Cargo.toml":{"bytes":6626,"sha256":"5e42125f1d8e35390ddd764406d7b30b8e7cbfc26eb08f6dcf3f9a678af71a83","git":"d4b1d61d3764ef7d5a22c038971d7f4d68f49de9"},"src-tauri/capabilities/default.json":{"bytes":1801,"sha256":"07a5a94cee69131cbd4e95294c78dc8e1d15d1e38d55e31ffe34c8f2972ec681","git":"e27dadf77ec5fa0b37ef93f4abfa85d8063c16d7"},"src-tauri/src/lib.rs":{"bytes":48709,"sha256":"580bf1822755a32940b527df2a4980f0600170df8ad6724d13113400653ac7ea","git":"081a567ae6562170aef54dd0d84243766ed4a6be"}}},{"platform":"windows","side":"new","files":{"src-tauri/Cargo.lock":{"bytes":169111,"sha256":"2658e184c58b1ab1812851e1a73036f55fac872f039ebcb98ec04135b52d4812","git":"aaf95add0f9df8af99b99c366aa393762f3c049a"},"src-tauri/Cargo.toml":{"bytes":6857,"sha256":"8bbaae0ab4687a55318a1df0856f79d2496c05498dce58b0eddca1c163883c42","git":"a180833b143a751b851f5812f284affd83add532"},"src-tauri/capabilities/default.json":{"bytes":1801,"sha256":"07a5a94cee69131cbd4e95294c78dc8e1d15d1e38d55e31ffe34c8f2972ec681","git":"e27dadf77ec5fa0b37ef93f4abfa85d8063c16d7"},"src-tauri/src/lib.rs":{"bytes":48709,"sha256":"580bf1822755a32940b527df2a4980f0600170df8ad6724d13113400653ac7ea","git":"081a567ae6562170aef54dd0d84243766ed4a6be"}}},{"platform":"macos","side":"old","files":{"src-tauri/Cargo.lock":{"bytes":169099,"sha256":"8553d2efde05ebd35589cb74e9f8f6cf7ecef557ec3472184861e759084225f9","git":"54294c9ab0ed97ea938c617b2e2581761dae6229"},"src-tauri/Cargo.toml":{"bytes":6626,"sha256":"5e42125f1d8e35390ddd764406d7b30b8e7cbfc26eb08f6dcf3f9a678af71a83","git":"d4b1d61d3764ef7d5a22c038971d7f4d68f49de9"},"src-tauri/capabilities/default.json":{"bytes":1801,"sha256":"07a5a94cee69131cbd4e95294c78dc8e1d15d1e38d55e31ffe34c8f2972ec681","git":"e27dadf77ec5fa0b37ef93f4abfa85d8063c16d7"},"src-tauri/src/lib.rs":{"bytes":49530,"sha256":"cf0cb6a3e7726281c07a236434273d8f93c62ba76e3d0bfc73fb124e457a47e7","git":"7ce8454d73ebb0cecd5823ef2b389e0619647edb"}}},{"platform":"macos","side":"new","files":{"src-tauri/Cargo.lock":{"bytes":169111,"sha256":"2658e184c58b1ab1812851e1a73036f55fac872f039ebcb98ec04135b52d4812","git":"aaf95add0f9df8af99b99c366aa393762f3c049a"},"src-tauri/Cargo.toml":{"bytes":6857,"sha256":"8bbaae0ab4687a55318a1df0856f79d2496c05498dce58b0eddca1c163883c42","git":"a180833b143a751b851f5812f284affd83add532"},"src-tauri/capabilities/default.json":{"bytes":1801,"sha256":"07a5a94cee69131cbd4e95294c78dc8e1d15d1e38d55e31ffe34c8f2972ec681","git":"e27dadf77ec5fa0b37ef93f4abfa85d8063c16d7"},"src-tauri/src/lib.rs":{"bytes":49530,"sha256":"cf0cb6a3e7726281c07a236434273d8f93c62ba76e3d0bfc73fb124e457a47e7","git":"7ce8454d73ebb0cecd5823ef2b389e0619647edb"}}}]
TARGETS={"Linux":("x86_64-unknown-linux-gnu",["x86_64-unknown-linux-gnu"]),"Windows":("x86_64-pc-windows-msvc",["x86_64-pc-windows-msvc"]),"macOS":("x86_64-apple-darwin",["x86_64-apple-darwin","aarch64-apple-darwin"])}
CARGO_FEATURES="tauri/custom-protocol"
OID=re.compile(r"[a-f0-9]{40}\Z")
HEX=re.compile(r"[a-f0-9]{64}\Z")
CONTROLS={SCRIPT,TEST,WORKFLOW,PATCH_WINDOWS,PATCH_MAC}
DEV={"windows":{"version":"=0.62.2","features":["Win32_System_Com","Win32_UI_Shell","Win32_Storage_FileSystem"]}}
OVERLAY_PATHS={"src-tauri/Cargo.toml","src-tauri/Cargo.lock","src-tauri/src/lib.rs","src-tauri/capabilities/default.json"}
def need(x,msg):
    if not x: raise ValueError(msg)
def sha(b): return hashlib.sha256(b).hexdigest()
def blob(b): return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
def canon(v):return (json.dumps(v,sort_keys=True,separators=(",",":"),ensure_ascii=False)+"\n").encode()
def command(args,cwd=ROOT,env=None,limit=100*1024*1024,timeout=600):
    p=subprocess.run(args,cwd=cwd,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
    need(p.returncode==0, "command failed: "+str(args[0])+": "+p.stderr[-2000:].decode("utf8","replace"))
    need(len(p.stdout)<=limit,"bounded command output exceeded")
    return p.stdout
def git(*args,cwd=ROOT):
    env={k:v for k,v in os.environ.items() if not k.startswith("GIT_") and k not in ("GH_TOKEN","GITHUB_TOKEN")}
    return command(["git","-c","core.fsmonitor=false","-c","core.autocrlf=false","-c","core.longpaths=true",*args],cwd,env,timeout=120)
def git_ref(ref):
    h=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
    t=[x[5:].decode() for x in h if x.startswith(b"tree ")]
    p=[x[7:].decode() for x in h if x.startswith(b"parent ")]
    need(len(t)==1 and all(OID.fullmatch(v) for v in t+p),"commit identity")
    return t[0],p
def tree(ref):
    result={}
    for r in git("ls-tree","-rz",ref).split(b"\0")[:-1]:
        meta,path=r.split(b"\t",1);mode,kind,oid=meta.decode().split();p=path.decode("utf8")
        need(p not in result and mode in ("100644","100755","120000","160000") and kind in ("blob","commit") and OID.fullmatch(oid),"tree row")
        result[p]=(mode,oid)
    return result
def delta(a,b):return {p for p in a.keys()|b.keys() if a.get(p)!=b.get(p)}
def read(ref,path):return git("show",ref+":"+path)
def check_exact_rows(a,b,source):
    need(len(a)==4283 and len(b)==4286 and delta(a,b)=={r[0] for r in ROWS},"exact 11 path scope")
    for p,old,new,digest,size in ROWS:
        need(a.get(p)==(("100644",old) if old else None) and b[p]==("100644",new),"old/new blob "+p)
        raw=read(source,p);need(len(raw)==size and sha(raw)==digest and blob(raw)==new,"source bytes "+p)
def one(b,a,c):
    need(b.count(a)==1,"unique exact anchor");return b.replace(a,c,1)
def require_dev_only(old_toml,new_toml,old_lock,new_lock):
    old=tomllib.loads(old_toml.decode());new=tomllib.loads(new_toml.decode())
    need(new["target"]["cfg(windows)"].pop("dev-dependencies")==DEV and old==new,"non-dev manifest changed")
    a=tomllib.loads(old_lock.decode());b=tomllib.loads(new_lock.decode())
    row=[p for p in b["package"] if p["name"]=="gitdesktop" and p.get("source") is None]
    need(len(row)==1 and row[0]["dependencies"].count("windows")==1,"root dev lock edge")
    row[0]["dependencies"].remove("windows")
    need(a==b,"non-dev lock package/edge/checksum changed")
def source_scope():
    e=os.environ;ev=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes())
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_REF")=="refs/heads/"+BRANCH and e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@refs/heads/"+BRANCH,"host event scope")
    need(ev["created"] is True and ev["deleted"] is False and ev["forced"] is False and ev["before"]=="0"*40 and ev["ref"]==e["GITHUB_REF"] and ev["repository"]["id"]==1460836179 and ev["repository"]["owner"]["id"]==1191872 and ev["repository"]["full_name"]=="flowforever/GitEverything","exact one creation")
    head=e["GITHUB_SHA"];need(ev["after"]==head and e.get("GITHUB_WORKFLOW_SHA")==head and git("rev-parse","HEAD").decode().strip()==head,"head identity")
    ht,parents=git_ref(head);need(len(parents)==1,"sole validator parent");source=parents[0]
    need(git_ref(source)==(SOURCE_TREE,[BASE]) and git_ref(BASE)==(BASE_TREE,[BASE_PARENT]),"exact source ancestry")
    a,b,c=tree(BASE),tree(source),tree(head);check_exact_rows(a,b,source)
    need(len(c)==4291 and delta(b,c)==CONTROLS and all(p not in b and c[p][0]=="100644" for p in CONTROLS),"exact control-only child")
    need(not git("status","--porcelain","--untracked-files=all").strip(),"dirty validator checkout")
    for p in CONTROLS:
        raw=(ROOT/p).read_bytes();need(raw==read(head,p) and blob(raw)==c[p][1],"control bytes")
    need(sha((ROOT/TEST).read_bytes())==TEST_SHA and all(sha((ROOT/p).read_bytes())==v for p,v in PATCH_PINS.items()),"test/actual patch pins")
    wf=(ROOT/WORKFLOW).read_bytes();own=sha((ROOT/SCRIPT).read_bytes()).encode()
    need(wf.count(own)==1 and sha(wf.replace(own,b"__GUARD_SHA__"))==NORMAL_WORKFLOW,"reciprocal workflow")
    marker=b"#[cfg(test)]\nmod tests {"
    o,n=read(BASE,"src-tauri/src/git/ops.rs"),read(source,"src-tauri/src/git/ops.rs")
    need(o.count(marker)==n.count(marker)==1 and o.split(marker)[0]==n.split(marker)[0],"non-test ops changed")
    require_dev_only(read(BASE,"src-tauri/Cargo.toml"),read(source,"src-tauri/Cargo.toml"),read(BASE,"src-tauri/Cargo.lock"),read(source,"src-tauri/Cargo.lock"))
    return source,head
def normalize_string(s,checkout):
    # Replace only this exact checkout root in plain path/URI encodings. No
    # generic drive/user/cache/registry/source/version/feature normalization.
    variants={str(checkout),checkout.as_posix(),checkout.as_uri()}
    for x in sorted(variants,key=len,reverse=True):
        s=re.sub(re.escape(x)+r"(?=$|[/\\#\s)])","<checkout>",s)
    return s
def norm(x,checkout):
    if isinstance(x,str):return normalize_string(x,checkout)
    if isinstance(x,list):return [norm(v,checkout) for v in x]
    if isinstance(x,dict):return {k:norm(v,checkout) for k,v in x.items()}
    return x
def graph(meta,lock,checkout):
    need(meta["version"]==1 and meta["resolve"] is not None,"actual cargo metadata")
    packages={p["id"]:p for p in meta["packages"]}
    nodes={n["id"]:n for n in meta["resolve"]["nodes"]}
    need(len(packages)==len(meta["packages"]) and len(nodes)==len(meta["resolve"]["nodes"]),"duplicate metadata package")
    root=meta["resolve"]["root"];need(root in packages and packages[root]["name"]=="gitdesktop","exact App root package")
    lock_map={(p["name"],p["version"],p.get("source")):p for p in lock["package"]}
    need(len(lock_map)==len(lock["package"]),"duplicate lock identities")
    pending=[root];visited=set();result=[]
    while pending:
        k=pending.pop()
        if k in visited:continue
        visited.add(k);need(k in packages and k in nodes,"missing reachable metadata")
        p=copy.deepcopy(packages[k]);n=nodes[k]
        l=lock_map.get((p["name"],p["version"],p["source"]));need(l is not None,"reachable dependency not locked")
        need(p["source"] is None or HEX.fullmatch(l.get("checksum","")),"unpinned external dependency")
        edges=[]
        for dep in n["deps"]:
            kinds=[]
            for dk in dep["dep_kinds"]:
                need(dk["kind"] in (None,"build","dev"),"unknown dependency kind")
                if dk["kind"]!="dev":kinds.append(dk)
            if kinds:
                edges.append({"name":dep["name"],"pkg":dep["pkg"],"kinds":sorted(kinds,key=lambda d:canon(d))})
                pending.append(dep["pkg"])
        p["dependencies"]=[d for d in p["dependencies"] if d["kind"]!="dev"]
        rec={"package":p,"checksum":l.get("checksum"),"resolvedFeatures":sorted(n["features"]),"edges":sorted(edges,key=lambda d:canon(d))}
        result.append(norm(rec,checkout))
    return sorted(result,key=lambda r:r["package"]["id"])
def compare_graph(a,b):
    need(a==b,"non-dev reachable package/feature/edge/checksum graph differs")
def build_source_references(meta,checkout,cargo_home):
    wanted={"tauri","tauri-build","tauri-utils","tauri-codegen","tauri-macros","tauri-winres"}
    terms=re.compile(r"Cargo\\.toml|Cargo\\.lock|dev[_-]dependencies|manifest\\.(?:dependencies|build_dependencies|package)|include_(?:str|bytes)!|include!")
    rows=[]
    cargo_home=pathlib.Path(cargo_home).resolve()
    for p in meta["packages"]:
        if p["name"] not in wanted:continue
        root=pathlib.Path(p["manifest_path"]).resolve().parent
        need(cargo_home in root.parents,"expected pinned registry source in private cargo home")
        for f in sorted(root.rglob("*.rs")):
            need(f.is_file() and not f.is_symlink() and f.stat().st_size<=4*1024*1024,"bounded build source file")
            b=f.read_bytes();lines=[(i+1,l) for i,l in enumerate(b.decode("utf8").splitlines()) if terms.search(l)]
            if lines:rows.append({"package":p["name"],"version":p["version"],"source":p["source"],"file":f.relative_to(root).as_posix(),"sha256":sha(b),"lines":lines})
    need(rows,"pinned build source references absent")
    return rows
def cargo_graph(checkout,target,cargo,env,out,key):
    common=["--locked","--manifest-path",str(checkout/"src-tauri/Cargo.toml"),"--features",CARGO_FEATURES]
    raw_tree=command([cargo,"tree",*common,"--target",target,"--package","gitdesktop","--edges","normal,build","--format","{p}|{f}","--charset","ascii","--color","never"],checkout,env)
    raw_meta=command([cargo,"metadata",*common,"--format-version","1","--filter-platform",target],checkout,env)
    meta=json.loads(raw_meta);lock=tomllib.loads((checkout/"src-tauri/Cargo.lock").read_text(encoding="utf8"))
    tree_bytes=normalize_string(raw_tree.decode("utf8"),checkout).encode()
    g=graph(meta,lock,checkout)
    build_sources=build_source_references(meta,checkout,env["CARGO_HOME"])
    for name,data in [("tree.raw",raw_tree),("tree.normal",tree_bytes),("metadata.raw.json",raw_meta),("reachable.json",canon(g)),("build-source-references.json",canon(build_sources))]:
        with (out/(key+"-"+name)).open("xb") as f:f.write(data)
    return tree_bytes,g
def lock_edge(raw):
    s=raw.decode();start=s.index('[[package]]\nname = "gitdesktop"\n');end=s.index('[[package]]',start+11)
    st=s[start:end];need(' "windows",\n' not in st,"unexpected dev lock edge")
    need(st.count(' "windows-sys 0.61.2",')==1,"exact lock anchor")
    st=st.replace(' "windows-sys 0.61.2",',' "windows",\n "windows-sys 0.61.2",',1)
    return (s[:start]+st+s[end:]).encode()
def instrument(old,new,platform):
    patch=ROOT/(PATCH_WINDOWS if platform=="windows" else PATCH_MAC)
    git("apply","--check","--binary",str(patch),cwd=old);git("apply","--binary",str(patch),cwd=old)
    # Copy exact old proven non-dev overlay bytes; add only the already
    # reviewed candidate dev edge to lock and fixed plugin line to manifest.
    for p in OVERLAY_PATHS:
        b=(old/p).read_bytes()
        if p.endswith("Cargo.toml"):
            b=one((new/p).read_bytes(),b"[dependencies]\n",b'[dependencies]\ntauri-plugin-wdio-webdriver = "=1.5.1"\n')
        elif p.endswith("Cargo.lock"): b=lock_edge(b)
        (new/p).write_bytes(b)
    for side,root in [("old",old),("new",new)]:
        expected=next(x["files"] for x in OVERLAY if x["platform"]==platform and x["side"]==side)
        need(set(expected)==OVERLAY_PATHS,"exact overlay roster")
        for p,v in expected.items():
            b=(root/p).read_bytes();need(len(b)==v["bytes"] and sha(b)==v["sha256"] and blob(b)==v["git"],"exact instrumented file "+p)
        changed=set(git("diff","--name-only","--no-renames","HEAD",cwd=root).decode().splitlines())
        need(changed==OVERLAY_PATHS and not git("ls-files","--others","--exclude-standard",cwd=root).strip(),"instrumented source path drift")
def scan(ref):
    # Preserve all exact matching lines for independent source review. Avoid
    # broad source claims based merely on paths or package metadata.
    args=["git","grep","-I","-n","-E","(Cargo\\.lock|Cargo\\.toml|dev-dependencies|fork-stable-worker-custody|pi-native-repo-context|windows_shell_link_fixture|import\\.meta\\.glob|include_(str|bytes|dir)!|include!)",ref,"--","src-tauri","src","plugin-host","packages/plugin-sdk",".github/workflows",".github/scripts","scripts","vite.config.ts","package.json","tsconfig.app.json","tsconfig.node.json","tsconfig.test.json","pnpm-workspace.yaml"]
    p=subprocess.run(args,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=90)
    need(p.returncode in (0,1) and len(p.stdout)<=16*1024*1024,"source scan unavailable")
    return p.stdout
def main():
    parser=argparse.ArgumentParser();parser.add_argument("phase",choices=("scope","graph"));parser.add_argument("out");args=parser.parse_args()
    source,head=source_scope();out=pathlib.Path(args.out).resolve()
    need(pathlib.Path(os.environ["RUNNER_TEMP"]).resolve() in out.parents and not out.exists(),"private output root")
    out.mkdir(mode=0o700)
    receipt={"source":source,"sourceTree":SOURCE_TREE,"prior":BASE,"priorTree":BASE_TREE,"validator":head,"historicalAdmission":False,"newBinaryBuilt":False,"retentionAuthorized":False}
    if args.phase=="scope":
        for tag,ref in [("old",BASE),("new",source)]:
            (out/(tag+"-source-scan.txt")).write_bytes(scan(ref))
        receipt["sourceScopeExact"]=True
    else:
        os_name=os.environ["RUNNER_OS"];host,targets=TARGETS[os_name]
        rust=command(["rustup","run","1.101.0","rustc","-vV"]).decode().replace("\r\n","\n")
        need("release: 1.101.0\n" in rust and f"host: {host}\n" in rust and "commit-date: 2026-12-22\n" in rust and re.search(r"commit-hash: 4fe83d837[0-9a-f]{31}\n",rust),"exact rust host/toolchain")
        cargo=command(["rustup","which","--toolchain","1.101.0","cargo"]).decode().strip()
        rustc=command(["rustup","which","--toolchain","1.101.0","rustc"]).decode().strip()
        version=command([cargo,"-V"]).decode().replace("\r\n","\n");need(version=="cargo 1.101.0 (6b5fa4792 2026-12-16)\n","exact official Cargo bundle binary release/commit/date")
        with tempfile.TemporaryDirectory(prefix="pr382-closure-",dir=os.environ["RUNNER_TEMP"]) as td:
            tmp=pathlib.Path(td).resolve();old=tmp/"old";new=tmp/"new";home=tmp/"cargo-home";home.mkdir()
            env={k:v for k,v in os.environ.items() if not k.startswith(("CARGO_","RUST_","RUSTC_","RUSTUP_","GIT_")) and k not in ("RUSTFLAGS","GH_TOKEN","GITHUB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")}
            env.update(CARGO_HOME=str(home),CARGO_TERM_COLOR="never",RUSTC=rustc)
            git("worktree","add","--detach",str(old),BASE)
            try:
                git("worktree","add","--detach",str(new),source)
                try:
                    results=[]
                    def measure(mode,target):
                        a,ag=cargo_graph(old,target,cargo,env,out,mode+"-"+target+"-old")
                        b,bg=cargo_graph(new,target,cargo,env,out,mode+"-"+target+"-new")
                        need(a==b,"actual locked normal/build feature tree mismatch")
                        compare_graph(ag,bg)
                        results.append({"mode":mode,"target":target,"treeSha256":sha(a),"reachableSha256":sha(canon(ag)),"packageCount":len(ag)})
                    for target in targets:measure("release",target)
                    for root in (old,new):need(not git("status","--porcelain","--untracked-files=all",cwd=root).strip(),"release graph modified source")
                    if os_name in ("Windows","macOS"):
                        platform="windows" if os_name=="Windows" else "macos"
                        instrument(old,new,platform);measure("native-instrumented",host)
                        for side,root in [("old",old),("new",new)]:
                            expected=next(x["files"] for x in OVERLAY if x["platform"]==platform and x["side"]==side)
                            for p,v in expected.items():need(sha((root/p).read_bytes())==v["sha256"],"locked instrumented graph modified source")
                    receipt.update({"rust":rust,"cargo":version,"host":host,"observedGraphs":results,"actualNormalBuildGraphCompared":True})
                finally: git("worktree","remove","--force",str(new))
            finally: git("worktree","remove","--force",str(old))
    (out/"closure.json").write_bytes(canon(receipt))
if __name__=="__main__":main()
