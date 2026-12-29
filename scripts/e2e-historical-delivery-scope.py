"""Exact held reviewed test-only source; no product build or admission."""
import hashlib,json,os,pathlib,re,stat,subprocess,types
P=pathlib.Path
ROOT=P(__file__).resolve().parent.parent
BASE="a8220cf23d38dd769e7c304b55a9a25945bc9aed";BASE_TREE="b5d32a2d7e7d0389eee72048072de0946da9a7a9"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520";FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
SELF="scripts/e2e-historical-delivery-scope.py"
PINS={'scripts/e2e-historical-performance-pair.py': '9aee2094f4d5391c10f49a608759e79b31297f7792bf079d808c92bfd39ce462', 'scripts/e2e-historical-delivery-scope.test.py': '1276f1565691d86f204495f9e7020744d69d620a632eae536af08eea680e6beb'}
RETAINED={'.node-version': '68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53', 'scripts/e2e-packaged-signature-proof.py': '874a0574762f10c7851ed3ebdb32748b30f793148dfb066ab2b94ea4497ab5a2', 'scripts/e2e-offline-updater-signatures.py': '4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88', 'scripts/e2e-native-build-shadow-artifacts.py': '8f0a8253861003c1692c211029bbaa675d84e72c5f7a72f71d5d972a8d314080', 'scripts/e2e-renderer-shadow-artifacts.py': '09483e84ddd0994c3505c5903e0776b44225f8bd693127c61eb143b5bca3fa76', 'scripts/e2e-source-identity.mjs': '7fb42754152790ad916e76c0214eb48657beb5a6a01b285c4582ba525664a8a4', 'scripts/e2e-packaged-pilot-artifacts.test.py': 'ddf469276989628ecfed3169b6839c2a6eb1a66a4361de7259f9f9fd1c357182', 'scripts/e2e-packaged-ui-driver.py': '913f9378f0f215eeb3a3d8abb8f0db4e13e038401c55aba4ca6d4de589b95e59', 'scripts/e2e-packaged-diff-ax.py': '0028f2ba3f5b07f7130cf785f15311d0a6cfd8f1ceb33286184ffc2c81c1d39d', 'scripts/e2e-packaged-ax-core.py': 'e9ffa93e614c889b9546c5a74b62870bdc178c702fad7cadab68f156657e334d', 'scripts/e2e-packaged-linux-open-restart.py': 'c5f966c142b3b3864c6f0dc90d91e259856dfa9013e097b52bace5e3abe957c7', 'test/e2e/packaged/Dockerfile': '290e5a3e07c3e231ff843da99da9fee4652e7f11e1ba44c70deea1ea17260c5d', 'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7', 'test/e2e/packaged/fork-updater-public-key.b64': '804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91', 'test/e2e/catalog/cases.json': '0d4197c56256f4ff57ab670add1c2a8eb63e88be93eca5e9fe87901c7c24351a', 'scripts/e2e-packaged-pilot-dispatch.py': '6594d370493ea94b81811657c77d9c65b1a486199d7ca2fe1fb3cd10d86fbe7d', 'scripts/e2e-packaged-pilot-artifacts.py': 'c38c1ea9c0c9e6ab97c0632e01a0db8f52d83eed753897a25b3c25bbac97d1a6', 'scripts/e2e-historical-delivery-negative.py': '4b0405feebb5ffc0b47ff71516436243a4d693da3b1f9cb9511eb047727a6975', '.github/workflows/e2e-regression.yml': '611ba1040c8a118e443f54b94beb7c0e7cb0b9524a890522215fd5f89829cf21'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def validate_paths(paths):
    need(len(paths)==len(set(paths)) and set(paths)==set(PINS)|{SELF},"unexpected exact signed delivery/perf test change cohort")
def verify_env(env,dispatch,event):
    ctx=dispatch.exact_dispatch(event,env)
    need(env.get("GITHUB_REPOSITORY_ID")=="1460836179","foreign repository identity")
    lane=env.get("GE_DELIVERY_PERF_PLATFORM")
    need(env.get("RUNNER_OS")=="Linux" and lane in (None,"linux"),"wrong exact hosted delivery/perf lane")
    need(all(env.get(k) is None for k in ("GE_PACKAGED_CONTAINER","GE_SIGNED_NATIVE_UI","GE_UI_CASE","GE_UI_ROOT")),"unexpected native activation at source scope")
    return ctx
def validate_workflow(w):
    need(w.count("workflow_dispatch:")==1 and w.count("download-prior")==1 and w.count("docker run --rm --init --network none")==1 and w.count("docker build --build-arg GE_AX_DEPS=1")==1 and w.count("python3 -B /perf-pair.py")==1,"wrong exact manual reused-release topology")
    need("refs/heads/test/e2e-signed-delivery-perf" in w and "max-parallel: 1" in w and "fail-fast: false" in w and w.count("- {platform:")==1 and "platform: linux, runner: ubuntu-24.04" in w and "platform: macos" not in w and "historical-performance-single" in w and "e2e-historical-delivery-negative.py" not in w,"wrong exact independent platform roster")
    need(set(re.findall(r"(?m)^  ([a-z-]+):$",w.split("jobs:\n",1)[1]))=={"signed-pilot-scope","signed-package-consumer"},"unexpected jobs")
    need(not any(x in w for x in ("schedule:","pull_request:","  push:","tauri build","cargo build","pnpm build","publish-release","--privileged","--network host","/var/run/docker.sock")),"unexpected build, default workflow or host authority")
    need("matrix.platform == 'linux' && steps.prior.outcome == 'success' && steps.runtime.outcome == 'success'" in w and "$GE_PACKAGED_DIR:/packages:ro" in w and "$GE_E2E_OUTPUT_DIR:/evidence" in w,"wrong native performance package/scope")
def verify(root,env):
    root=P(root).resolve(strict=True)
    def raw(*args):return subprocess.check_output(["git","-C",str(root),*args],timeout=30)
    def git(*args):return raw(*args).decode().strip()
    head=git("rev-parse","HEAD");tree=git("rev-parse","HEAD^{tree}")
    need(head==env.get("GITHUB_SHA") and git("show","-s","--format=%P","HEAD")==BASE and git("rev-parse",BASE+"^{tree}")==BASE_TREE and git("rev-parse",FROZEN+"^{tree}")==FROZEN_TREE,"wrong reviewed parent/release")
    need(P(git("rev-parse","--show-toplevel")).resolve(strict=True)==root and not git("status","--porcelain","--untracked-files=all"),"dirty/foreign reviewed checkout")
    validate_paths(git("diff","--name-only","--no-renames",BASE,head).splitlines());git("diff","--check",BASE,head)
    def held(name):
        path=root/name
        need(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink(),"wrong reviewed source path "+name)
        expected=raw("cat-file","blob",head+":"+name)
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
        try:
            a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and stat.S_IMODE(a.st_mode)==0o644 and a.st_uid==os.geteuid() and a.st_nlink==1 and 0<a.st_size<=4*1024*1024,"wrong held reviewed metadata")
            with os.fdopen(fd,"rb",closefd=False) as f:data=f.read(4*1024*1024+1)
            key=lambda s:(s.st_dev,s.st_ino,s.st_mode,s.st_nlink,s.st_uid,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
            need(key(a)==key(os.fstat(fd))==key(path.lstat()) and data==expected,"reviewed exact source changed")
        finally:os.close(fd)
        digest=hashlib.sha256(data).hexdigest()
        if name in PINS:need(digest==PINS[name],"changed source pin differs "+name)
        if name in RETAINED:need(digest==RETAINED[name] and data==raw("cat-file","blob",BASE+":"+name),"retained source differs "+name)
        need(git("ls-tree",head,"--",name)=="100644 blob "+hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()+"\t"+name,"wrong exact source object")
        return data
    data={name:held(name) for name in sorted(set(PINS)|set(RETAINED)|{SELF})}
    dispatch=types.ModuleType("reviewed_delivery_dispatch")
    exec(compile(data["scripts/e2e-packaged-pilot-dispatch.py"],"<held reviewed source>","exec"),dispatch.__dict__)
    ctx=verify_env(env,dispatch,json.loads(P(env["GITHUB_EVENT_PATH"]).read_text()))
    need(dispatch.PRIOR_CONTEXT["run"]==52100149088 and dispatch.PRIOR_CONTEXT["ref"]=="refs/heads/test/e2e-signed-package-pilot" and dispatch.PRIOR_TREE=="26b35425cf22c51585f0449e1569716400f05898","wrong immutable producer")
    validate_workflow(data[".github/workflows/e2e-regression.yml"].decode())
    # Signed release commits independently authenticated in the immutable prior
    # producer; exact old list ID and new grid ID sources, plus tab IDs.
    for commit,repo_blob,tab_blob in (("0bb96913c5fab7bff92aeb100b486742067f3d68","63642aea0d8c0dc1e251c3317d5cc2fd4bb5c6a0","278bc7123ddf8c45f7405fcf1ee1ce339de4ff00"),(FROZEN,"dd3d8c6de352056cc06809415b6f58891efd8746","e37a1eac11b8bbe6d220b554e7d244f8a655c6d7")):
        need(git("rev-parse",commit+":src/features/repository/RepoList.tsx")==repo_blob and git("rev-parse",commit+":src/features/mywork/WorkDocumentBar.tsx")==tab_blob,"wrong exact release-specific Repo selector source")
        for p,object_id in (("src/lib/hotkeys/registry.ts","d6df60452bcdbca54246cc2bc62c418d621dd478"),("src/lib/hotkeys/hotkeys.tsx","d920ffd71f77cf75f01fae07ecdd60623c0c827f"),("src/lib/hotkeys/binding.ts","1c18f4f7fcc93c188f21a95e463f9d1a46950f60")):
            need(git("rev-parse",commit+":"+p)==object_id,"wrong exact release-specific focus shortcut source")
    need(git("rev-parse",head+":src")==git("rev-parse",BASE+":src") and all(p.startswith("src/test/") for p in git("diff","--no-renames","--name-only",FROZEN,BASE,"--","src").splitlines()) and git("rev-parse",head+":src-tauri")==git("rev-parse",BASE+":src-tauri")==git("rev-parse",FROZEN+":src-tauri"),"product source changed")
    return {"sourceSha":head,"sourceTree":tree,"parent":BASE,"parentTree":BASE_TREE,"frozen":FROZEN,"lane":env.get("GE_DELIVERY_PERF_PLATFORM"),"priorRun":52100149088,"productBuild":False,"caseAdmitted":False,"baselineAdmission":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),indent=2))
