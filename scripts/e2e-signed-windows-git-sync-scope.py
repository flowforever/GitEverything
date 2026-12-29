"""New dedicated signed Windows local sync lane; exact prior #280 source."""
import hashlib,importlib.util,json,os,pathlib,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
P=pathlib.Path
BASE="ad64c9ea06b4367b54e7a03f44b5321f786b0c23"
TREE="37c7e83475abf9e9e1324a6e89a16d7c5fceddec"
GUARD="scripts/e2e-signed-windows-git-sync-scope.py"
PARENT="19fc5b949243ba9807281028d964c7987a475d54";PARENT_TREE="6cdfd857f7836de356172451785bd0b7499bd000"
CORRECTION={GUARD,"scripts/e2e-signed-windows-git-sync.py","scripts/e2e-signed-windows-git-sync.test.py"}
CHANGES={"scripts/e2e-signed-windows-git-sync-scope.py","scripts/e2e-signed-windows-git-sync.py","scripts/e2e-signed-windows-git-sync.ps1","scripts/e2e-signed-windows-git-sync.test.py","scripts/e2e-packaged-windows-ui.ps1","scripts/e2e-packaged-pilot-dispatch.py","scripts/e2e-packaged-pilot-artifacts.test.py","scripts/e2e-packaged-external-native-proof.test.py",".github/workflows/e2e-regression.yml"}
PINS={'.github/workflows/e2e-regression.yml': 'b4b13f967038258d9859ca104b045dfd427df1b5c86347ae95aa0953df528b6d', '.node-version': '68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53', 'scripts/e2e-native-build-shadow-artifacts.py': '8f0a8253861003c1692c211029bbaa675d84e72c5f7a72f71d5d972a8d314080', 'scripts/e2e-offline-updater-signatures.py': '4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88', 'scripts/e2e-packaged-external-native-proof.py': '17ed4ef065ffb6cdb44dcd64918ce17eade0033576a402ccc6a57ba101a5189c', 'scripts/e2e-packaged-external-native-proof.test.py': 'c165cb1702a4ec22f9b610e24d5d3d9bdc1ae956797ceec451ec720e6ab4c49e', 'scripts/e2e-packaged-pilot-artifacts.py': 'f89eac6a07c1ba61eaecfda8313d75066a95203b0959a51bea7f67da7d6b8b7c', 'scripts/e2e-packaged-pilot-artifacts.test.py': 'ca0a22f8428e86d9967408becded709d20f5a2f7ff11f9ad7e6c16447dcde1aa', 'scripts/e2e-packaged-pilot-dispatch.py': 'a732032946ac69e7291b0c03ae27ea85807e4c5678bd7b7b4a68aa567daa8a3b', 'scripts/e2e-packaged-signature-proof.py': '874a0574762f10c7851ed3ebdb32748b30f793148dfb066ab2b94ea4497ab5a2', 'scripts/e2e-packaged-windows-ui.ps1': '0c22368a26bbcc0ed56593d9afb1936328f97768f5bff703da10798cc69a911d', 'scripts/e2e-renderer-shadow-artifacts.py': '09483e84ddd0994c3505c5903e0776b44225f8bd693127c61eb143b5bca3fa76', 'scripts/e2e-signed-windows-git-sync.ps1': '26780448c87d28bf6aea5aae91982f4ea1791d90cb9dd62e06b64f85a27b07bd', 'scripts/e2e-signed-windows-git-sync.py': '69537f10021d3b448d42447abaf5ca98192bb75b27f53c2cf09995941e6eeec4', 'scripts/e2e-signed-windows-git-sync.test.py': '1fc8fb1c270c54b58ed27497fe6763284da4d96a6245866346eae21045aefb2c', 'scripts/e2e-signed-windows-index-commit-scope.py': 'e921db42fce0c9ee4217081dd3442d28b841ad0d8f7c3ca7f2e04632e47fe3bb', 'scripts/e2e-signed-windows-index-commit.ps1': '141f95969f6cf9380dec9c4c93aa0f829bc117f0fe0279e8c193de7fb2d183b0', 'scripts/e2e-signed-windows-index-commit.py': '4b10018e0cf7cfe969cbdc71dca04bede85bc8da67a1fc36dbab2ec9d96a63a9', 'scripts/e2e-signed-windows-index-commit.test.py': '4b382b4b54229c773a58a2621e9931e5eebd1ea4bf91747458bafac400edf3da', 'scripts/e2e-signed-winmac-open-restart-proof.py': '94706e3a73647dec222ae0f821bcbc5becee62a512623c18f75c445a2266395e', 'scripts/e2e-source-identity.mjs': '7fb42754152790ad916e76c0214eb48657beb5a6a01b285c4582ba525664a8a4', 'test/e2e/catalog/cases.json': '0d4197c56256f4ff57ab670add1c2a8eb63e88be93eca5e9fe87901c7c24351a', 'test/e2e/packaged/fork-updater-public-key.b64': '804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91', 'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7'} # pinned exact reviewed bytes in candidate, not runtime discovery
def need(ok,msg):
    if not ok:raise ValueError(msg)
def verify(root,env):
    root=root.resolve(strict=True)
    def raw(*args):return subprocess.check_output(["git","-C",str(root),*args],timeout=15)
    def git(*args):return raw(*args).decode().strip()
    def load(name):
        spec=importlib.util.spec_from_file_location(name,root/"scripts"/(name+".py"));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
    dispatcher=load("e2e-packaged-pilot-dispatch")
    prior=load("e2e-signed-windows-index-commit-scope")
    ctx=dispatcher.exact_dispatch(json.loads(P(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf8")),env)
    need(P(git("rev-parse","--show-toplevel")).resolve(strict=True)==root,"wrong exact checkout root")
    head=git("rev-parse","HEAD")
    need(ctx["source"]==head and ctx["ref"]=="refs/heads/test/e2e-signed-windows-git-sync" and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("RUNNER_OS") in ("Linux","Windows"),"wrong exact sync route")
    need(git("show","-s","--format=%P","HEAD")==PARENT and git("rev-parse",PARENT+"^{tree}")==PARENT_TREE and git("show","-s","--format=%P",PARENT)==BASE and git("rev-parse",BASE+"^{tree}")==TREE and not git("status","--porcelain","--untracked-files=all"),"wrong exact #280 ancestry or dirty checkout")
    need(set(git("diff","--name-only","--no-renames",BASE,head).splitlines())==CHANGES,"wrong exact Windows sync source cohort")
    need(set(git("diff","--name-only","--no-renames",PARENT,head).splitlines())==CORRECTION,"wrong exact sync correction cohort")
    expected=set(prior.PINS)|{prior.GUARD}|CHANGES
    need(set(PINS)==expected-{GUARD},"wrong exact sync input pin roster")
    for name in sorted(expected):
        actual=prior.regular(root,name);canonical=raw("cat-file","blob",head+":"+name)
        need(actual==canonical or env["RUNNER_OS"]=="Windows" and b"\r" not in canonical and actual==canonical.replace(b"\n",b"\r\n"),"reviewed sync path bytes differ")
        need(git("ls-tree",head,"--",name)=="100644 blob "+hashlib.sha1(b"blob "+str(len(canonical)).encode()+b"\0"+canonical).hexdigest()+"\t"+name,"wrong reviewed sync blob/mode")
        if name!=GUARD:need(hashlib.sha256(canonical).hexdigest()==PINS[name],"wrong exact sync file SHA")
        if name not in CHANGES:need(git("ls-tree",BASE,"--",name)==git("ls-tree",head,"--",name),"retained #280 source modified")
        if name not in CORRECTION:need(git("ls-tree",PARENT,"--",name)==git("ls-tree",head,"--",name),"correction changed retained source")
    return {"sourceSha":head,"sourceTree":git("rev-parse","HEAD^{tree}"),"priorSource":BASE,"priorTree":TREE,"correctionParent":PARENT,"correctionParentTree":PARENT_TREE,"scenario":"windows/core-git-local-sync","caseAdmitted":False,"productBuild":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),indent=2))
