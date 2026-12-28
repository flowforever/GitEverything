"""Exact branch-local signed Win/macOS restart-only scope, no product build."""
import hashlib,importlib.util,json,os,pathlib,subprocess
BASE="8b16d732dda3f451af3515d6e32c820e8d59bbe7"
TREE="3042f31d938a3ebc3e2cd6f439d394413d88dc58"
SELF="scripts/e2e-signed-winmac-open-restart-scope.py"
FILES={'.github/workflows/e2e-regression.yml': 'b9a24cf1ccfc5b99cc0c05414c977924de1d8126b5bb0ba354182a63618566a9', 'scripts/e2e-packaged-windows-ui.ps1': 'd85541fe062766403204fe1c75e5423e7271422f2b264994f3f55b605077311a', 'scripts/e2e-packaged-macos-portable-delivery.py': 'ce4415f17ff158527cb0c13503b759f0e6dbb29dc904dd35aa891f299dd76dff', 'scripts/e2e-packaged-macos-open-restart.py': '164b3c3f5ec10e2b1839032dad350ba7a7bc542fc94eba01b9285f48615816c6', 'scripts/e2e-signed-winmac-open-restart-proof.py': '1188ee25b7fcfacf7c0593422133fc41a3037c5deb2310044f6f7d2db3caba92', 'scripts/e2e-signed-winmac-open-restart-proof.test.py': 'bb371565dc4b80fc0569c6aa76c0c97a58b13cb3b3e2fcda9aeb04677393a529', 'test/e2e/packaged/signed-macos-normal-quit.swift': '43a54203c2825a7fa47f2eb2c76e5f02cf21b25dd812bb58e23c3b5d5edb0336'}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def validate_delta(paths):
    require(set(paths)==set(FILES)|{SELF} and len(paths)==len(FILES)+1,"unexpected exact WinMac test-only scope")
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
    return {"sourceSha":context["source"],"sourceTree":g("rev-parse","HEAD^{tree}"),"parent":BASE,"parentTree":TREE,"scenarios":["windows/core-open-restart","macos/core-open-restart"],"productBuild":False,"caseAdmitted":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path(__file__).resolve().parent.parent,os.environ),indent=2))
