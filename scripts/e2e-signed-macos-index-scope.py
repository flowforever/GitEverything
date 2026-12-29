"""Exact dedicated signed Mac index/commit test-only branch scope."""
import hashlib,importlib.util,json,os,pathlib,subprocess
BASE="ab20e9da5347d6c4dda0341feed928bfc677d7be"
TREE="4268638f713c39668584f2c1c8e27f256d341408"
PREVIOUS="393ffdded774df30eefc1ae1ec8ab3a1eca468d6"
PREVIOUS_TREE="9b0936137c872e5cb6a59a168dfd84f87c2e7a05"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520"
SELF="scripts/e2e-signed-macos-index-scope.py"
PINS={'.github/workflows/e2e-regression.yml': 'aac8bb4bf41c4063a24d2845c51a367fe0cf03c8abea819a5b02276775d56799', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'a056a6d85fbe1a22e95d51370aee95d1a0f9b30d66ba2d763ae6daa0fbdc4be8', 'scripts/e2e-packaged-macos-index-commit.py': '1b41688bc69ff368ad18daded8462c380ae0f2858e0637f926487854142a010b', 'scripts/e2e-signed-macos-index-proof.py': 'e9247e07780a325f1eb2bced7286dfab9ec6778366fc9c43f1261a4db75cf5f2', 'scripts/e2e-signed-macos-index-proof.test.py': '419d042f1bfcbbd5ed76f367a9eb7dc960e0dfd2e06f851e851c292974fc97c1'}
UNCHANGED={'scripts/e2e-signed-winmac-open-restart-scope.py': '571b7c1339371bf671feadd37356a1d9dc3a978d5fa9b7ca79c1c09ce88e21fd', 'scripts/e2e-packaged-macos-open-restart.py': '5c307d4437673a95fbc22b1f778aa7a805e23167a3ca104c7baafb1bbc42cf29', 'scripts/e2e-signed-macos-core-kernel-proof.py': 'a4e108ad00e06cafce521782758dd280334e03c97f4de0c44579bb975b6f4be6', 'scripts/e2e-signed-winmac-open-restart-proof.py': '6987678518f90bdaa6e79631ece314b81d7c8ceea7f15e552cfc546ec770f646', 'scripts/e2e-packaged-macos-portable-delivery.py': '717d2fe385841b817c88337afa0ddb56603da109f48869321afd220bacc33519', 'scripts/e2e-packaged-pilot-dispatch.py': '4dfc47ca4ceb96162b613e4cbf78257b70c4bc32f6d316b227082ca528d64774', 'scripts/e2e-packaged-pilot-artifacts.py': '816b31cb2b8610d2b5bbcab29c9ae5c59982bb2d6d36a1df2f1d1b9798c819d9', 'scripts/e2e-packaged-external-native-proof.py': '17ed4ef065ffb6cdb44dcd64918ce17eade0033576a402ccc6a57ba101a5189c', 'scripts/e2e-packaged-macos-startup-diagnostic.py': 'fd0b20d340ae5a410d2fa5a1ce59a30304a7b3def1ce110596c34e66fdf96218', 'test/e2e/packaged/signed-macos-diagnostic-identity.h': '9b2f083d9de3955c6068d4a857c0634c4abfb1864a444c72a57be1948e77cb8b', 'scripts/e2e-packaged-windows-ui.ps1': '7bbed94692a3b991d42564d8e576bbdd68a8e9e13201d46c35e64d411ca40ba9', 'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7'}
PRODUCT={'src/features/repository/ChangesPanel.tsx': 'a2fc50edbdc4b05957df13417407b5463c42dd07623bba82f94f50b01b0319b4', 'src/features/commit/CommitBox.tsx': 'b2b7cc861c40416b44314d9253d07e6f7320d14931faf035e0b5bd62703b863f', 'src/features/commit/useCommitSubmit.ts': '32e1ae739d7c62b6f5391ac473631008936eadd639deb120ea52d6dd4248c7e9', 'src/features/repository/RepoList.tsx': 'd104d8409c88ec1ffd930efa10f41257981063032b0fd83ab82814c961cde131', 'src/features/welcome/repositories-workbench.css': 'a6442f8e68b08d3f7317eb75206e3d5aca809ca7b2644631378034ddb80f8285', 'src-tauri/src/git/commit.rs': '52c672cb2a89be1b24a79326172e940a5746c1f8f2e46e63010a8905d1b53f22'}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def validate_paths(paths):
    require(set(paths)==set(PINS)|{SELF} and len(paths)==len(PINS)+1,"non-reviewed Mac Git scope")
CORRECTION=(set(PINS)|{SELF})-{".github/workflows/e2e-regression.yml"}
def verify(root,env):
    root=pathlib.Path(root).resolve(strict=True)
    def git(*args):return subprocess.check_output(["git","-C",str(root),*args])
    def g(*args):return git(*args).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py")
    d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
    context=d.exact_dispatch(json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text()),env)
    require(g("rev-parse","HEAD")==context["source"] and g("show","-s","--format=%P","HEAD")==PREVIOUS and g("rev-parse",PREVIOUS+"^{tree}")==PREVIOUS_TREE and g("show","-s","--format=%P",PREVIOUS)==BASE and g("rev-parse",BASE+"^{tree}")==TREE and g("show","-s","--format=%P",BASE)=="4371c54d4ba4ca40f58bb1e2f6e3dfc5f14edaf3","wrong exact actual prior Mac scope")
    require(not g("status","--porcelain","--untracked-files=no"),"tracked source changed")
    paths=g("diff","--no-renames","--name-only",BASE,"HEAD").splitlines();validate_paths(paths);g("diff","--check",BASE,"HEAD")
    delta=g("diff","--no-renames","--name-only",PREVIOUS,"HEAD").splitlines()
    require(set(delta)==CORRECTION and len(delta)==len(CORRECTION),"unexpected exact All files correction delta")
    require(g("ls-tree",PREVIOUS,"--",".github/workflows/e2e-regression.yml")==g("ls-tree","HEAD","--",".github/workflows/e2e-regression.yml"),"prior signed route changed")
    def digest(value):return hashlib.sha256(value).hexdigest()
    for name,pin in PINS.items():
        p=root/name;raw=git("show","HEAD:"+name)
        require(p.is_file() and not p.is_symlink() and p.resolve(strict=True)==p and p.read_bytes()==raw and digest(raw)==pin,"wrong exact fixture input "+name)
    p=root/SELF;require(p.is_file() and not p.is_symlink() and p.resolve(strict=True)==p and p.read_bytes()==git("show","HEAD:"+SELF),"wrong scope source")
    for name,pin in UNCHANGED.items():
        require(digest(git("show","HEAD:"+name))==digest(git("show",BASE+":"+name))==pin,"wrong retained scope or producer "+name)
    for name,pin in PRODUCT.items():
        require(digest(git("show",FROZEN+":"+name))==digest(git("show","HEAD:"+name))==pin,"wrong exact released product source "+name)
    require(g("rev-parse","HEAD:src")==g("rev-parse",BASE+":src") and all(p.startswith("src/test/") for p in g("diff","--no-renames","--name-only",FROZEN,BASE,"--","src").splitlines()) and g("rev-parse","HEAD:src-tauri")==g("rev-parse",BASE+":src-tauri")==g("rev-parse",FROZEN+":src-tauri"),"product source changed")
    return {"sourceSha":context["source"],"sourceTree":g("rev-parse","HEAD^{tree}"),"parent":PREVIOUS,"parentTree":PREVIOUS_TREE,"originalParent":BASE,"originalParentTree":TREE,"scenarios":["macos/core-git-index-commit"],"productBuild":False,"caseAdmitted":False,"baselineAdmission":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path(__file__).resolve().parent.parent,os.environ),indent=2))
