"""Exact branch-local signed Windows and macOS actual core restart scope, no product build."""
import hashlib,importlib.util,json,os,pathlib,subprocess
BASE="290ce7b7b422b9bf7b32d0adc91079617db55158"
TREE="04888f295610764652d2533ebf1e3381551479bc"
SELF="scripts/e2e-signed-winmac-open-restart-scope.py"
PREVIOUS="d29edf3b2b3837119780bb05fd7bb5d2259779b7"
PREVIOUS_TREE="477c77a16c8924629cb40f965ad27bdbb6e286d9"
PREVIOUS_PINS={'.github/workflows/e2e-regression.yml': '23bcf4eb93c0bb4b8f3ad9658c75b432c8077db7a0c9e6766c5ccb02fd358c65', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': 'a967c5f04929d537e85464195a62b74fc30aa1ab88d4bf0d9438941fa6a4d0ad', 'scripts/e2e-signed-winmac-open-restart-scope.py': 'b9f1f14e3788ae0dc968de6b4909dc557d813f609c7f63c37d0af85eca0c0063'}
CORRECTION_PATHS=set(PREVIOUS_PINS)
WORKFLOW_CORRECTION=b"      - name: Pinned offline signature verifier only (scope gate)\n        run: python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0\n"
FILES={'.github/workflows/e2e-regression.yml': 'f0cd75276ca179c659deee256c83c4a16a1ff3b0e450bf094d681801820e7952', 'scripts/e2e-packaged-external-native-proof.test.py': '07ed6170a8d3c2b63f3ab28acd2460be67faaaf311ee55b46bf785ea14602ec9', 'scripts/e2e-packaged-macos-open-restart.py': '060d043f21b640f10ab804b12bd3ab5221fb55783144a878a7e39462ce4aea1d', 'scripts/e2e-packaged-windows-ui.ps1': '7bbed94692a3b991d42564d8e576bbdd68a8e9e13201d46c35e64d411ca40ba9', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': 'c0cec53bea3316a434a73b66b7852152c771c43e4264b5c1a6e76a0e6ba194da', 'scripts/e2e-signed-macos-core-kernel-proof.py': 'fbb6bb36d24e2680799373cd9dd5d66855d09c0a254ded4ec455baffc20ce675', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': '64048e1be84ff5425f61376687fd455e7dcfab7cc668b1e058191a012800dadd', 'scripts/e2e-signed-winmac-open-restart-proof.py': '94706e3a73647dec222ae0f821bcbc5becee62a512623c18f75c445a2266395e', 'scripts/e2e-signed-winmac-open-restart-proof.test.py': '20e67322a4aaec3dce9520fe47daedf428cf9b73b7412aabf24291f00282cf14', 'test/e2e/packaged/signed-macos-normal-quit.swift': '89cdc9fe63ffb9b5e5efb03c89b96ba83ac94f7fff34a1c59172886572527f85', 'test/e2e/packaged/signed-windows-roster-245.raw.json': '0ceb32ddaf025ea3786930ff4becb35a5b29a45d9c5fa7d908c717e22139bd51'}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def validate_delta(paths):
    require(set(paths)==set(FILES)|{SELF} and len(paths)==len(FILES)+1,"unexpected exact Windows and Mac core correction scope")
def validate_correction_delta(paths):
    require(set(paths)==CORRECTION_PATHS and len(paths)==len(CORRECTION_PATHS),"foreign exact scope gate dependency correction paths")
def verify(root,env):
    root=pathlib.Path(root).resolve(strict=True)
    def git(*args):return subprocess.check_output(["git","-C",str(root),*args])
    def g(*args):return git(*args).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py")
    d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
    context=d.exact_dispatch(json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf8")),env)
    require(g("rev-parse","HEAD")==context["source"] and g("show","-s","--format=%P","HEAD")==PREVIOUS and g("rev-parse",PREVIOUS+"^{tree}")==PREVIOUS_TREE and g("show","-s","--format=%P",PREVIOUS)==BASE and g("rev-parse",BASE+"^{tree}")==TREE and not g("status","--porcelain","--untracked-files=no"),"wrong exact source, single parent or checkout")
    validate_delta(g("diff","--name-only","--no-renames",BASE,"HEAD").splitlines())
    validate_delta(g("diff","--name-only","--no-renames",BASE,PREVIOUS).splitlines())
    validate_correction_delta(g("diff","--name-only","--no-renames",PREVIOUS,"HEAD").splitlines())
    for name,pin in PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",PREVIOUS+":"+name)).hexdigest()==pin,"previous scope gate bytes differ "+name)
    old=git("cat-file","blob",PREVIOUS+":.github/workflows/e2e-regression.yml")
    marker=b"      - name: Local offline receipt validation only\n"
    require(old.count(marker)==1 and git("cat-file","blob","HEAD:.github/workflows/e2e-regression.yml")==old.replace(marker,WORKFLOW_CORRECTION+marker,1),"unexpected workflow change outside pinned scope dependency")
    for name,pin in FILES.items():
        path=root/name;require(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink(),"aliased reviewed test source")
        canonical=git("cat-file","blob","HEAD:"+name);raw=path.read_bytes()
        require(hashlib.sha256(canonical).hexdigest()==pin and (raw==canonical or env.get("RUNNER_OS")=="Windows" and b"\r" not in canonical and raw==canonical.replace(b"\n",b"\r\n")),"reviewed test bytes differ "+name)
    return {"sourceSha":context["source"],"sourceTree":g("rev-parse","HEAD^{tree}"),"parent":PREVIOUS,"parentTree":PREVIOUS_TREE,"originalParent":BASE,"originalParentTree":TREE,"scenarios":["windows/core-open-restart","macos/core-open-restart"],"productBuild":False,"caseAdmitted":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path(__file__).resolve().parent.parent,os.environ),indent=2))
