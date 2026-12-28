"""Exact branch-local signed Windows restart correction and macOS startup diagnostic-only scope, no product build."""
import hashlib,importlib.util,json,os,pathlib,subprocess
BASE="db6ab823a3956aff1d26be96de1f5716b3968209"
TREE="323801633628868b89e0884e4ea8258463325f6d"
SELF="scripts/e2e-signed-winmac-open-restart-scope.py"
FILES={'scripts/e2e-packaged-macos-startup-diagnostic.py': 'fd0b20d340ae5a410d2fa5a1ce59a30304a7b3def1ce110596c34e66fdf96218', 'scripts/e2e-packaged-windows-ui.ps1': '2a276a720bce30d9f50a7a586773d84b54d495d00d56c10fa048e3b9929465a5', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': '26888ec7ee60a982248610d14f4d1134515ca32db6274e31a22e056c9fe0c39d', 'scripts/e2e-signed-winmac-open-restart-proof.py': 'e55ace9053f2f9c15990fa5ce8f0236acd9efaabb7841ef4ce76df85616d5bef', 'scripts/e2e-signed-winmac-open-restart-proof.test.py': '59f71368de789a0037269504cd8db2e0f7b8d114feee31434f4af315ee9555ea', 'test/e2e/packaged/signed-macos-diagnostic-identity.h': '5190d9cd0e07d376ffd1671e2b973824bc0404d414988d7d79c71d2240589d33', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'df7b131905a3ce97a5bdc9c37276f18e17b156ea58735b6f51babe11d2546009'}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def validate_delta(paths):
    require(set(paths)==set(FILES)|{SELF} and len(paths)==len(FILES)+1,"unexpected exact Windows correction / Mac diagnostic scope")
def verify(root,env):
    root=pathlib.Path(root).resolve(strict=True)
    def git(*args):return subprocess.check_output(["git","-C",str(root),*args])
    def g(*args):return git(*args).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py")
    d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
    context=d.exact_dispatch(json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf8")),env)
    require(g("rev-parse","HEAD")==context["source"] and g("show","-s","--format=%P","HEAD")==BASE and g("rev-parse",BASE+"^{tree}")==TREE and not g("status","--porcelain","--untracked-files=no"),"wrong exact source, single parent or checkout")
    validate_delta(g("diff","--name-only","--no-renames",BASE,"HEAD").splitlines())
    for name,pin in FILES.items():
        path=root/name;require(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink(),"aliased reviewed test source")
        canonical=git("cat-file","blob","HEAD:"+name);raw=path.read_bytes()
        require(hashlib.sha256(canonical).hexdigest()==pin and (raw==canonical or env.get("RUNNER_OS")=="Windows" and b"\r" not in canonical and raw==canonical.replace(b"\n",b"\r\n")),"reviewed test bytes differ "+name)
    return {"sourceSha":context["source"],"sourceTree":g("rev-parse","HEAD^{tree}"),"parent":BASE,"parentTree":TREE,"scenarios":["windows/core-open-restart","macos/core-open-restart-diagnostic"],"productBuild":False,"caseAdmitted":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path(__file__).resolve().parent.parent,os.environ),indent=2))
