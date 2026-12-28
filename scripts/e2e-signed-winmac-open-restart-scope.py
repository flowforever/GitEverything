"""Exact branch-local signed Windows restart correction and macOS startup diagnostic-only scope, no product build."""
import hashlib,importlib.util,json,os,pathlib,subprocess
BASE="fd20def21bff8b2acf0370bdc6277d47dc45300f"
TREE="3e0e40d483de9112b258e9a0cb204d23bdc48186"
SELF="scripts/e2e-signed-winmac-open-restart-scope.py"
FILES={'.github/workflows/e2e-regression.yml': '540907254c828b336363410adfeefc0d1cced9ced8bf0be987564a2b8f381935', 'scripts/e2e-packaged-macos-portable-delivery.py': '717d2fe385841b817c88337afa0ddb56603da109f48869321afd220bacc33519', 'scripts/e2e-packaged-macos-startup-diagnostic.py': '580de1e344cdf02de9f667f82daa3938d77546c73449e8d5669c74239b5468c9', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': 'ed8a556118589e1a059786c4fd02ecd0c672577a2d98077ac54b6f38c9936abc', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'ba40ec6918a10f8164410e55abfb9b28481dfe98a48d6c3d872f7a5673858d33', 'scripts/e2e-packaged-windows-ui.ps1': '93c0c4b524b78f49a32bdcd747e5cfe29a1b0f414085fc6987398b436907438e', 'scripts/e2e-signed-winmac-open-restart-proof.py': '1e7850e0ca66c36a9f6c3d34860325ecf821f9c9afd1afc5919a2c08e244a1af', 'scripts/e2e-signed-winmac-open-restart-proof.test.py': '3a3d9c41157fb1b80961b38158096ab03c966e03d8bcc31ecfe1fd69fadf6acc'}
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
