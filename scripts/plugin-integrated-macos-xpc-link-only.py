#!/usr/bin/env python3
"""Exact source-bound Mac C helper compile/link recovery, not a runtime test."""
import hashlib,importlib.util,json,os,pathlib,plistlib,re,subprocess,sys,tempfile,unittest
P=pathlib.Path; ROOT=P(__file__).resolve().parent.parent
WORKFLOW=".github/workflows/e2e-regression.yml"
SELF="scripts/plugin-integrated-macos-xpc-link-only.py"
PLAN="test/e2e/native/plugin-integrated-macos-xpc-link-only-plan.json"
SERVICE="plugin-host/macos/WorkerService/service.c"
PREVIOUS="18fef51d99671d5247231e7b2e5d63db352dc565"
PREVIOUS_TREE="064dd5561b6374b27a61f79c93055902f2507bbd"
BRANCH="test/plugin-integrated-macos-xpc-link-only"
FILES={WORKFLOW,SELF,PLAN,SERVICE}
PRIOR={"run":52447310176,"job":162244830067,"artifact":18115491060,"archiveBytes":21055,"archiveSha256":"c003684420d9a27d2fd60d469f54c5892ce7431811fd3815b141a160ac15ae68","actualHostTestsPassed":7,"actualRuntimeTestsPassed":5,"actualXpcRustFfiPassed":1,"priorLinkSucceeded":False}
def need(value,message):
    if not value:raise ValueError(message)
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=45)
def rev(*args):return git(*args).decode().strip()
def digest(raw):return hashlib.sha256(raw).hexdigest()
def verify_service(old,new):
    a=b"    xpc_main(^(xpc_connection_t peer){connection(peer);});"
    b=b"    xpc_main(connection);"
    need(old.count(a)==1 and new==old.replace(a,b),"only exact SDK function-pointer callback change permitted")
    need(b"static bool authorized_owner_frame" in new and b"return false;" in new and b'#define GE_WORKER_TEAM_ID ""' in new,"closed production authority changed")
def verify_workflow(text):
    need(text.count("workflow_dispatch:")==1 and set(re.findall(r"(?m)^  ([a-z-]+):$",text.split("jobs:\n",1)[1]))=={"scope","mac-xpc-link","aggregate"},"wrong compile-only job topology")
    need(text.count("          - os: macos-26-intel\n            platform: macos-intel")==1 and "Recreate necessary release archive and compile/link C helper only; no tests or launch" in text,"wrong host or route")
    need(not any(x in text for x in ("  push:","  pull_request:","  schedule:","cargo test","cargo build","tauri build","pnpm build","frontend-sdk:","  worker-synthetic:","--team-id","codesign ")), "unexpected product/test/launch route")
    need('          test "$GATE" = success\n          test "$LINK" = success' in text,"aggregate must fail for either unsuccessful job")
def validate_plan(plan):
    need(plan["previous"]==PREVIOUS and plan["previousTree"]==PREVIOUS_TREE and plan["branch"]==BRANCH and plan["profile"]=="refactor-baseline" and plan["prior"]==PRIOR,"wrong authenticated failure-only scope")
    need(plan["platform"]=="macos-intel" and plan["rust"]=="1.98.0" and plan["executedRustTests"]==0 and all(plan[k] is False for k in ("appPackage","workerLaunch","signing","installation","productionAuthority")),"wrong compile-only authority")
    need(set(plan["pins"])==FILES-{PLAN} and all(re.fullmatch("[a-f0-9]{64}",x) for x in plan["pins"].values()),"wrong exact changed file pins")
    need(set(plan["retained"])=={"scripts/plugin-integrated-hosted-run.py","plugin-host/macos/build-check.sh","plugin-host/macos/WorkerService/Info.plist","plugin-host/macos/WorkerService/WorkerService.entitlements","plugin-host/Cargo.toml","plugin-host/Cargo.lock"},"wrong retained source pins")
def canonical(path,raw):
    st=path.lstat()
    need(path.is_file() and not path.is_symlink() and path.resolve(strict=True)==path and st.st_nlink==1 and path.read_bytes()==raw,"unexpected checked-out source identity")
def scope(phase):
    env=os.environ;p=json.loads((ROOT/PLAN).read_text());validate_plan(p)
    head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    need(head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA") and rev("show","-s","--format=%P",head)==PREVIOUS and rev("rev-parse",PREVIOUS+"^{tree}")==PREVIOUS_TREE and not rev("status","--porcelain","--untracked-files=all"),"wrong exact source or dirty checkout")
    rows=rev("diff","--name-only","--no-renames",PREVIOUS,head).splitlines()
    need(len(rows)==len(FILES) and set(rows)==FILES,"unexpected compile-only source delta")
    verify_service(git("cat-file","blob",PREVIOUS+":"+SERVICE),git("cat-file","blob",head+":"+SERVICE))
    verify_workflow((ROOT/WORKFLOW).read_text())
    for name in FILES|set(p["retained"]):
        raw=git("cat-file","blob",head+":"+name);canonical(ROOT/name,raw)
        if name in p["pins"]:need(digest(raw)==p["pins"][name],"changed reviewed source pin")
        if name in p["retained"]:need(raw==git("cat-file","blob",PREVIOUS+":"+name) and digest(raw)==p["retained"][name],"retained Worker source changed")
    git("diff","--check",PREVIOUS,head)
    need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")=="refs/heads/"+BRANCH and env.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@refs/heads/"+BRANCH,"wrong exact hosted branch")
    event=json.loads(P(env["GITHUB_EVENT_PATH"]).read_text());need(event.get("repository",{}).get("id")==1460836179 and event.get("inputs")=={"profile":"refactor-baseline"},"wrong exact manual profile")
    if phase=="scope":
        need(env.get("RUNNER_OS")=="Linux","wrong scope host")
        with P(env["GITHUB_OUTPUT"]).open("a",encoding="utf-8") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
    else:
        need(phase=="consumer" and env.get("RUNNER_OS")=="macOS" and head==env.get("EXPECTED_SHA") and tree==env.get("EXPECTED_TREE"),"wrong exact consumer source")
    return {"sourceSha":head,"sourceTree":tree,"parent":PREVIOUS,"parentTree":PREVIOUS_TREE,"prior":PRIOR,"executedRustTests":0,"appPackage":False,"workerLaunch":False,"signing":False,"installation":False,"productionAuthority":False}
def archive_report(text,td,target,archive):
    finished=[];artifacts=[]
    for line in text.splitlines():
        if not line.strip():continue
        j=json.loads(line)
        if j.get("reason")=="build-finished":finished.append(j.get("success"))
        if j.get("reason")=="compiler-artifact" and j.get("target",{}).get("name")=="ge_plugin_host" and j.get("profile",{}).get("test") is False:
            if P(j["target"]["src_path"])!=ROOT/"plugin-host/src/lib.rs":continue
            for name in j.get("filenames",[]):
                p=P(name)
                if p==archive or (p.parent==td/target/"release/deps" and re.fullmatch(r"libge_plugin_host-[0-9a-f]+\.a",p.name)):
                    artifacts.append(p)
    need(finished==[True] and len(artifacts)==1,"missing/ambiguous actual release static archive compiler artifact")
    return artifacts[0]
def link(out):
    proof=scope("consumer");out.mkdir(mode=0o700)
    spec=importlib.util.spec_from_file_location("pinned_native_runner",ROOT/"scripts/plugin-integrated-hosted-run.py")
    r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
    private=out.parent/"private-xpc-link-retry";private.mkdir(mode=0o700)
    env,cargo=r.build_env(private,out/"toolchain.json")
    need(sys.platform=="darwin" and env["HOME"]==str(private/"home") and "GE_WORKER_TEAM_ID" not in env,"wrong private Mac compile environment")
    target="x86_64-apple-darwin";td=ROOT/"plugin-host/target"
    need(not td.is_symlink() and td.resolve()==td,"aliased standalone staticlib target directory")
    args=[*cargo,"rustc","--locked","--manifest-path","plugin-host/Cargo.toml","--target",target,"--target-dir",td,"--release","--lib","--crate-type","staticlib","--jobs","2","--message-format=json"]
    need(r.execute(args,out/"staticlib.jsonl",out/"staticlib.stderr",env,timeout=4300)==0,"necessary release static archive compile failed")
    archive=td/target/"release/libge_plugin_host.a"
    need(archive.is_file() and not archive.is_symlink() and archive.resolve(strict=True)==archive,"exact release static archive unavailable")
    compiled=archive_report((out/"staticlib.jsonl").read_text(),td,target,archive)
    need(compiled.is_file() and not compiled.is_symlink() and compiled.resolve(strict=True)==compiled,"reported static archive is not a regular exact file")
    archive_sha=r.file_sha(archive);need(r.file_sha(compiled)==archive_sha,"reported static archive bytes differ from link input")
    with tempfile.TemporaryDirectory(prefix="ge-xpc-link-",dir=private) as tmp:
        helper=P(tmp)/"ge-plugin-worker-xpc"
        cmd=["/usr/bin/clang","-fblocks","-Werror=implicit-function-declaration","-Werror=incompatible-function-pointer-types","-Wall","-Wextra",ROOT/SERVICE,archive,"-framework","CoreFoundation","-framework","Security","-framework","SystemConfiguration","-liconv","-lresolv","-o",helper]
        need(r.execute(cmd,out/"c-link.log",out/"c-link.stderr",env,timeout=300)==0,"exact current SDK C compile/link failed")
        need(helper.is_file() and not helper.is_symlink() and helper.resolve(strict=True)==helper and r.file_sha(archive)==archive_sha,"linked helper or archive identity changed")
        arch=r.tool_query(["/usr/bin/lipo","-archs",helper],env);need(arch=="x86_64","wrong linked C helper architecture")
        need(r.execute(["/usr/bin/plutil","-lint",ROOT/"plugin-host/macos/WorkerService/Info.plist",ROOT/"plugin-host/macos/WorkerService/WorkerService.entitlements"],out/"plist.log",out/"plist.stderr",env,timeout=30)==0,"XPC metadata lint failed")
        bundle=plistlib.loads((ROOT/"plugin-host/macos/WorkerService/Info.plist").read_bytes())
        entitlements=plistlib.loads((ROOT/"plugin-host/macos/WorkerService/WorkerService.entitlements").read_bytes())
        need(bundle["CFBundleIdentifier"]=="io.github.flowforever.gitdesktop.WorkerService" and bundle["CFBundleExecutable"]=="ge-plugin-worker-xpc" and bundle["CFBundlePackageType"]=="XPC!" and bundle["XPCService"]=={"ServiceType":"Application"} and entitlements=={"com.apple.security.app-sandbox":True,"com.apple.security.cs.allow-jit":True},"XPC identity or entitlement changed")
        result={**proof,"linkedArchitecture":arch,"archiveBytes":archive.stat().st_size,"archiveSha256":archive_sha,
            "linkedHelperBytes":helper.stat().st_size,"linkedHelperSha256":r.file_sha(helper),"actualSdk":r.tool_query(["/usr/bin/xcrun","--sdk","macosx","--show-sdk-version"],env),"clang":r.tool_query(["/usr/bin/clang","--version"],env),"cCompileLinkSucceeded":True,"metadataExact":True}
        r.write(out/"xpc-link-result.json",result)
    need(not helper.exists(),"synthetic helper cleanup incomplete")
def test():
    class Checks(unittest.TestCase):
        def test_exact_source(self):
            new=(ROOT/SERVICE).read_bytes();old=new.replace(b"    xpc_main(connection);",b"    xpc_main(^(xpc_connection_t peer){connection(peer);});")
            verify_service(old,new)
            for bad in (old,new+b"\n",new.replace(b"return false;",b"return true;",1),new.replace(b"xpc_main(connection)",b"xpc_main((xpc_connection_handler_t)connection)")):
                with self.assertRaises(ValueError):verify_service(old,bad)
        def test_exact_workflow(self):
            w=(ROOT/WORKFLOW).read_text();verify_workflow(w)
            for bad in (w+"\n  push:\n",w+"\n  cargo test\n",w.replace('          test "$GATE" = success\n          test "$LINK" = success','          test "$GATE" = success && test "$LINK" = success'),w.replace("macos-26-intel","macos-latest")):
                with self.assertRaises(ValueError):verify_workflow(bad)
        def test_exact_cargo_static_archive(self):
            td=ROOT/"plugin-host/target";target="x86_64-apple-darwin";archive=td/target/"release/libge_plugin_host.a"
            row={"reason":"compiler-artifact","target":{"name":"ge_plugin_host","src_path":str(ROOT/"plugin-host/src/lib.rs")},"profile":{"test":False},"filenames":[str(archive)]}
            finish={"reason":"build-finished","success":True}
            raw=lambda *rows:"\n".join(json.dumps(x) for x in rows)
            self.assertEqual(archive_report(raw(row,finish),td,target,archive),archive)
            for invalid in (raw(row,row,finish),raw(row,{**finish,"success":False}),raw({**row,"profile":{"test":True}},finish),raw({**row,"filenames":["/foreign/libge_plugin_host.a"]},finish)):
                with self.assertRaises(ValueError):archive_report(invalid,td,target,archive)
        def test_prior_and_no_runtime_authority(self):
            p=json.loads((ROOT/PLAN).read_text());validate_plan(p)
            for k,v in (("executedRustTests",1),("workerLaunch",True),("appPackage",True),("signing",True),("installation",True),("productionAuthority",True),("platform","linux"),("prior",{})):
                with self.assertRaises(ValueError):validate_plan({**p,k:v})
    result=unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Checks))
    need(result.wasSuccessful(),"offline compile-only scope tests failed")
if __name__=="__main__":
    if sys.argv[1:]==["test"]:test()
    elif sys.argv[1:] in (["scope"],["consumer"]):print(json.dumps(scope(sys.argv[1]),sort_keys=True))
    elif len(sys.argv)==3 and sys.argv[1]=="link":link(P(sys.argv[2]).resolve())
    else:raise ValueError("wrong exact compile-only invocation")
