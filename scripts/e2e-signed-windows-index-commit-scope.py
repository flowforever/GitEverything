"""Dedicated Windows signed index/commit non-admission gate. Never general CI."""
import hashlib,importlib.util,json,os,pathlib,stat,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
P=pathlib.Path
BASE="95edcb7bc5f69e87f2b2d4ac5c6bdf0460b1e875"
BASE_TREE="827b484d48aa2bc49f404e97e7f274b44371b7e0"
INERT_TREE="098a8fe16582f41fdc378f6616d639aa84b269fc"
GUARD="scripts/e2e-signed-windows-index-commit-scope.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
INERT={"scripts/e2e-packaged-windows-ui.ps1","scripts/e2e-signed-windows-index-commit.ps1","scripts/e2e-signed-windows-index-commit.py","scripts/e2e-signed-windows-index-commit.test.py"}
ACTIVE={WORKFLOW,"scripts/e2e-packaged-pilot-dispatch.py","scripts/e2e-packaged-pilot-artifacts.py","scripts/e2e-signed-windows-index-commit.py","scripts/e2e-signed-windows-index-commit.test.py","scripts/e2e-packaged-pilot-artifacts.test.py","scripts/e2e-packaged-external-native-proof.test.py",GUARD}
INPUTS={"scripts/e2e-packaged-external-native-proof.py","scripts/e2e-signed-winmac-open-restart-proof.py","scripts/e2e-native-build-shadow-artifacts.py","scripts/e2e-packaged-signature-proof.py","scripts/e2e-offline-updater-signatures.py","scripts/e2e-renderer-shadow-artifacts.py","scripts/e2e-source-identity.mjs","test/e2e/packaged/releases.json","test/e2e/packaged/fork-updater-public-key.b64","test/e2e/catalog/cases.json",".node-version"}
PINS={'.github/workflows/e2e-regression.yml': '99816cf516499ededc0e641d8ec274501ea54b7e757b53c83d179223b94935c2', '.node-version': '68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53', 'scripts/e2e-native-build-shadow-artifacts.py': '8f0a8253861003c1692c211029bbaa675d84e72c5f7a72f71d5d972a8d314080', 'scripts/e2e-offline-updater-signatures.py': '4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88', 'scripts/e2e-packaged-external-native-proof.py': '17ed4ef065ffb6cdb44dcd64918ce17eade0033576a402ccc6a57ba101a5189c', 'scripts/e2e-packaged-external-native-proof.test.py': '0955b5a1197922adb58f089f5fcaa498fa6da60ca743b025cce1f1ab8b37f9f9', 'scripts/e2e-packaged-pilot-artifacts.py': 'f89eac6a07c1ba61eaecfda8313d75066a95203b0959a51bea7f67da7d6b8b7c', 'scripts/e2e-packaged-pilot-artifacts.test.py': 'ddf469276989628ecfed3169b6839c2a6eb1a66a4361de7259f9f9fd1c357182', 'scripts/e2e-packaged-pilot-dispatch.py': 'b1c67a46b73cc8fcc1ad53535a73548254e1055a54860aa9cc798eed3007fbf9', 'scripts/e2e-packaged-signature-proof.py': '874a0574762f10c7851ed3ebdb32748b30f793148dfb066ab2b94ea4497ab5a2', 'scripts/e2e-packaged-windows-ui.ps1': '4aae93ea8d91c739bed5f59717f37d4808b3005048244ed5aed704706c4dcac4', 'scripts/e2e-renderer-shadow-artifacts.py': '09483e84ddd0994c3505c5903e0776b44225f8bd693127c61eb143b5bca3fa76', 'scripts/e2e-signed-windows-index-commit.ps1': 'b1a5d10d70222749824ca6632768740d64a2ca41aedd5aee74d22f6c05ad7dfa', 'scripts/e2e-signed-windows-index-commit.py': '08776060dd7d81ec52dae3be94f1ddca75c8e911d129f7b249c5e9b4899fd462', 'scripts/e2e-signed-windows-index-commit.test.py': '1dd022f5e9ed5630f96fa8355a1f646442cc99900dc0978091e772cc8259e71b', 'scripts/e2e-signed-winmac-open-restart-proof.py': '94706e3a73647dec222ae0f821bcbc5becee62a512623c18f75c445a2266395e', 'scripts/e2e-source-identity.mjs': '7fb42754152790ad916e76c0214eb48657beb5a6a01b285c4582ba525664a8a4', 'test/e2e/catalog/cases.json': '0d4197c56256f4ff57ab670add1c2a8eb63e88be93eca5e9fe87901c7c24351a', 'test/e2e/packaged/fork-updater-public-key.b64': '804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91', 'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def regular(root,name):
    p=root/name;need(root.resolve(strict=True)==root and p.resolve(strict=True)==p and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)(),"redirected reviewed path")
    def key(x):return (x.st_dev,x.st_ino,x.st_mode,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
    info=p.lstat()
    def safe(x):return stat.S_ISREG(x.st_mode) and x.st_nlink==1 and not (getattr(x,"st_file_attributes",0)&getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0)) and 0<x.st_size<=4*1024*1024
    need(safe(info),"nonregular/aliased/oversized reviewed file")
    if os.name!="nt":need(info.st_uid==os.geteuid() and stat.S_IMODE(info.st_mode)==0o644,"reviewed file mode/owner mismatch")
    flags=os.O_RDONLY|getattr(os,"O_BINARY",0)|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_CLOEXEC",0)|getattr(os,"O_NONBLOCK",0)
    fd=os.open(p,flags)
    try:
        need(safe(os.fstat(fd)) and key(os.fstat(fd))==key(info),"reviewed file identity changed")
        with os.fdopen(fd,"rb",closefd=False) as f:data=f.read(info.st_size+1)
        need(len(data)==info.st_size and key(os.fstat(fd))==key(p.lstat())==key(info) and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)(),"reviewed file changed")
        return data
    finally:os.close(fd)
def verify(root,env):
    root=root.resolve(strict=True)
    def raw(*args):return subprocess.check_output(["git","-C",str(root),*args],timeout=15)
    def git(*args):return raw(*args).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py")
    dispatch=importlib.util.module_from_spec(spec);spec.loader.exec_module(dispatch)
    event=json.loads(P(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf8"));ctx=dispatch.exact_dispatch(event,env)
    need(env.get("GITHUB_REPOSITORY_ID")=="1460836179" and ctx["ref"]=="refs/heads/test/e2e-signed-windows-git-core" and env.get("RUNNER_OS") in ("Linux","Windows"),"wrong exact signed Windows lane")
    head=git("rev-parse","HEAD");previous=git("show","-s","--format=%P","HEAD")
    need(head==ctx["source"] and len(previous.split())==1 and git("rev-parse",previous+"^{tree}")==INERT_TREE and git("show","-s","--format=%P",previous)==BASE and git("rev-parse",BASE+"^{tree}")==BASE_TREE and not git("status","--porcelain","--untracked-files=all"),"wrong exact Windows activation ancestry or dirty source")
    need(git("rev-parse","--show-toplevel").replace("\\","/").lower()==str(root).replace("\\","/").lower(),"wrong checkout root")
    need(set(git("diff","--name-only","--no-renames",BASE,previous).splitlines())==INERT and set(git("diff","--name-only","--no-renames",previous,head).splitlines())==ACTIVE and set(git("diff","--name-only","--no-renames",BASE,head).splitlines())==INERT|ACTIVE,"wrong exact source cohort")
    expected=INERT|ACTIVE|INPUTS
    need(set(PINS)==expected-{GUARD},"incomplete reviewed SHA roster")
    for name in sorted(expected):
        current=regular(root,name);canonical=raw("cat-file","blob",head+":"+name)
        # Windows checkout CRLF conversion only, never arbitrary normalization.
        need(current==canonical or env["RUNNER_OS"]=="Windows" and b"\r" not in canonical and current==canonical.replace(b"\n",b"\r\n"),"reviewed working bytes differ")
        need(git("ls-tree",head,"--",name)=="100644 blob "+hashlib.sha1(b"blob "+str(len(canonical)).encode()+b"\0"+canonical).hexdigest()+"\t"+name,"wrong exact Git mode/object")
        if name!=GUARD:need(sha(canonical)==PINS[name],"wrong reviewed file SHA")
        if name in INPUTS:need(git("ls-tree",BASE,"--",name)==git("ls-tree",head,"--",name),"retained source differs")
    return {"sourceSha":head,"sourceTree":git("rev-parse","HEAD^{tree}"),"inertTree":INERT_TREE,"base":BASE,"baseTree":BASE_TREE,"scenario":"windows/core-index-commit","profile":ctx["profile"],"caseAdmitted":False,"productBuild":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),indent=2))
