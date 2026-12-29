"""Exact private signed Linux non-admission lane only; never merge this workflow."""
import hashlib,json,os,pathlib,stat,subprocess
BASE="8b16d732dda3f451af3515d6e32c820e8d59bbe7"
TREE="3042f31d938a3ebc3e2cd6f439d394413d88dc58"
CORRECTION_PARENT="9e739c9f92fe3b7b518996f9e6a26793052ec62d"
CORRECTION_TREE="20c2f42be8318c8eeb29ebce7944844229f8e551"
CORRECTION_PINS={'.github/workflows/e2e-regression.yml': 'fd9945b007080daae6f642d587df6ec9afe19d565e22a6c7a93ebf63f5647c19', 'scripts/e2e-packaged-linux-agent-session-scope.py': 'dcd929dc7fe7098bf543133856bd08af55589b5a49927903c1731880a9b1e458', 'scripts/e2e-packaged-linux-agent-session.test.py': 'e23420b39d2024bf71eb02d3c8f4c30b6177fb7995fa30a4f1ad3066ad25d002'}
DEPENDENCY_MARKER=b'      - name: Local signed Linux Agent Session guard (UT only)\n'
DEPENDENCY_INSERT=b'      - name: Install pinned offline signature verifier dependency (scope gate)\n        run: "python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0"\n'
FILES={".github/workflows/e2e-regression.yml","scripts/e2e-packaged-linux-ui.sh","scripts/e2e-packaged-linux-agent-session.py","scripts/e2e-packaged-linux-agent-session.test.py","scripts/e2e-packaged-linux-agent-session-scope.py","scripts/e2e-packaged-pilot-dispatch.py","scripts/e2e-packaged-pilot-artifacts.py"}
GUARD="scripts/e2e-packaged-linux-agent-session-scope.py"
BRANCH="test/e2e-signed-linux-agent-session"
REF="refs/heads/"+BRANCH
WORKFLOW=".github/workflows/e2e-regression.yml"
EXECUTABLE="scripts/e2e-packaged-linux-ui.sh"
PINS={
    '.github/workflows/e2e-regression.yml': '8292dc64b1571a2eb258fb738b49ba21e3284ecce9d2a489236118416cb1eed0',
    'scripts/e2e-packaged-linux-ui.sh': 'af810fe5cac79aff93d9e203888cf509400f31aa28abe09346176c82ff464f8c',
    'scripts/e2e-packaged-linux-agent-session.py': 'e45c6ff8d082253ea7b9cfb76094cb9f60929cdee3f18a684f78ff4fe4bf9e55',
    'scripts/e2e-packaged-linux-agent-session.test.py': '7ea0b676dda930916ca5efa5a9b908cd9e7488359b2cf99d05c29b45608ce2f7',
    'scripts/e2e-packaged-pilot-dispatch.py': 'c6e559e20d034db33cd7e5cf18836d9c0b6c6eb50afe35932cf6b7b86744f3c9',
    'scripts/e2e-packaged-pilot-artifacts.py': 'b97ac71683ab6d978ebad6c22ec8a3e05c9e67f3f96bf1a3f23d888d8c8d128f',
}
INPUT_PINS={
    'scripts/e2e-packaged-ui-driver.py': '913f9378f0f215eeb3a3d8abb8f0db4e13e038401c55aba4ca6d4de589b95e59',
    'scripts/e2e-packaged-diff-ax.py': '0028f2ba3f5b07f7130cf785f15311d0a6cfd8f1ceb33286184ffc2c81c1d39d',
    'scripts/e2e-packaged-ax-core.py': 'e9ffa93e614c889b9546c5a74b62870bdc178c702fad7cadab68f156657e334d',
    'scripts/e2e-packaged-diff-external.py': '58f656e7d9e3afd7509f6441d8a771ebe1d644c8149ce7aae3eb05cc97ca5b7a',
    'scripts/e2e-packaged-ai-provider.py': '01885f82e73f105e43b1553c7a89d84fc0dbc8f619dfe6381a11e6643d5e750c',
    'scripts/e2e-packaged-linux-git-case.py': '3da7ea8d91925274ea31627ecf795d473cff7899f39e8de0c407dda8b6a3de58',
    'scripts/e2e-packaged-pilot-artifacts.test.py': 'dccebefd8bfd5816fb4e3aa07ee824780ca0310948df82a7ae2f383bdad0ec62',
    'scripts/e2e-native-build-shadow-artifacts.py': '8f0a8253861003c1692c211029bbaa675d84e72c5f7a72f71d5d972a8d314080',
    'scripts/e2e-packaged-signature-proof.py': '874a0574762f10c7851ed3ebdb32748b30f793148dfb066ab2b94ea4497ab5a2',
    'scripts/e2e-offline-updater-signatures.py': '4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88',
    'scripts/e2e-renderer-shadow-artifacts.py': '09483e84ddd0994c3505c5903e0776b44225f8bd693127c61eb143b5bca3fa76',
    'scripts/e2e-source-identity.mjs': '7fb42754152790ad916e76c0214eb48657beb5a6a01b285c4582ba525664a8a4',
    'test/e2e/packaged/Dockerfile': '290e5a3e07c3e231ff843da99da9fee4652e7f11e1ba44c70deea1ea17260c5d',
    'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7',
    'test/e2e/packaged/fork-updater-public-key.b64': '804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91',
    'test/e2e/catalog/cases.json': '0d4197c56256f4ff57ab670add1c2a8eb63e88be93eca5e9fe87901c7c24351a',
    '.node-version': '68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53',
}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def validate_delta(paths):
    need(set(paths)==FILES and len(paths)==len(FILES),"unexpected signed Agent Session delta")
def validate_correction_delta(paths):
    need(set(paths)==set(CORRECTION_PINS) and len(paths)==len(CORRECTION_PINS),"unexpected exact dependency correction paths")
def validate_correction_workflow(old,current):
    need(old.count(DEPENDENCY_MARKER)==1 and DEPENDENCY_INSERT not in old and current==old.replace(DEPENDENCY_MARKER,DEPENDENCY_INSERT+DEPENDENCY_MARKER,1),"foreign dependency workflow change")
def regular_bytes(root,name):
    p=root/name
    need(root.is_absolute() and root.resolve(strict=True)==root and root in p.parents and p.resolve(strict=True)==p and not p.is_symlink(),"redirected checkout file "+name)
    def key(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
    info=p.lstat()
    need(stat.S_ISREG(info.st_mode) and info.st_uid==os.geteuid() and info.st_nlink==1 and stat.S_IMODE(info.st_mode)==(0o755 if name==EXECUTABLE else 0o644) and 0<info.st_size<=4*1024*1024,"wrong regular checkout file "+name)
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
    try:
        need(key(os.fstat(fd))==key(info),"checkout identity changed "+name)
        with os.fdopen(fd,"rb",closefd=False) as f:b=f.read(info.st_size+1)
        need(len(b)==info.st_size and key(os.fstat(fd))==key(p.lstat())==key(info),"checkout bytes changed "+name)
        return b
    finally:os.close(fd)

def validate_pins(root,pins):
    for name,digest in pins.items():
        need(hashlib.sha256(regular_bytes(root,name)).hexdigest()==digest,"wrong reviewed checkout SHA256 "+name)

def validate_scope_route(env):
    expected={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":REF,"GITHUB_REF_NAME":BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+WORKFLOW+"@"+REF}
    need(all(env.get(k)==v for k,v in expected.items()) and env.get("GITHUB_WORKFLOW_SHA")==env.get("GITHUB_SHA"),"wrong dedicated Linux Agent scope environment")

def verify(root,env):
    validate_scope_route(env)
    def git(*a):return subprocess.check_output(["git","-C",str(root),*a],text=True).strip()
    need(git("rev-parse","HEAD")==env["GITHUB_SHA"] and git("rev-parse",BASE+"^{tree}")==TREE and git("show","-s","--format=%P","HEAD")==CORRECTION_PARENT and git("rev-parse",CORRECTION_PARENT+"^{tree}")==CORRECTION_TREE and git("show","-s","--format=%P",CORRECTION_PARENT)==BASE and not git("status","--porcelain","--untracked-files=no"),"wrong exact signed test-only source")
    validate_delta(git("diff","--name-only","--no-renames",BASE,"HEAD").splitlines())
    validate_delta(git("diff","--name-only","--no-renames",BASE,CORRECTION_PARENT).splitlines())
    validate_correction_delta(git("diff","--name-only","--no-renames",CORRECTION_PARENT,"HEAD").splitlines())
    def prior_blob(name):return subprocess.check_output(["git","-C",str(root),"show",CORRECTION_PARENT+":"+name])
    for name,pin in CORRECTION_PINS.items():need(hashlib.sha256(prior_blob(name)).hexdigest()==pin,"wrong exact prior dependency input "+name)
    need(set(PINS)==FILES-{GUARD},"incomplete exact SHA256 roster")
    validate_pins(root,PINS)
    validate_pins(root,INPUT_PINS)
    for name in sorted(FILES|set(INPUT_PINS)):
        data=regular_bytes(root,name)
        entry=git("ls-tree","HEAD","--",name)
        need(entry==("100755" if name==EXECUTABLE else "100644")+" blob "+hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()+"\t"+name,"checkout bytes/mode differ from Git object "+name)
        if name in INPUT_PINS:need(git("ls-tree",BASE,"--",name)==entry,"retained input differs from exact predecessor "+name)
    need(git("rev-parse","--show-toplevel")==str(root),"wrong canonical checkout root")
    old=git("show",BASE+":.github/workflows/e2e-regression.yml")
    replacements=[("Local signed Linux lifecycle guard (UT only)","Local signed Linux Agent Session guard (UT only)"),("scripts/e2e-packaged-linux-open-restart.test.py","scripts/e2e-packaged-linux-agent-session.test.py"),("Exact reviewed Linux-only scenario scope","Exact reviewed Linux Agent Session scenario scope"),("scripts/e2e-packaged-linux-open-restart-scope.py","scripts/e2e-packaged-linux-agent-session-scope.py"),("scenario: core-open-restart, caseFile: e2e-packaged-linux-open-restart.py, axScenario: core-open-restart","scenario: core-agent-session, caseFile: e2e-packaged-linux-agent-session.py, axScenario: core-agent-session")]
    for a,b in replacements:
        need(old.count(a)==1,"wrong reviewed signed scope source");old=old.replace(a,b)
    a='''      - name: Local signed Linux Agent Session guard (UT only)
        run: python -B scripts/e2e-packaged-linux-agent-session.test.py
      - name: Exact reviewed Linux Agent Session scenario scope
        run: python -B scripts/e2e-packaged-linux-agent-session-scope.py'''
    b='''      - name: Exact reviewed Linux Agent Session scenario scope
        run: python -B scripts/e2e-packaged-linux-agent-session-scope.py
      - name: Local signed Linux Agent Session guard (UT only)
        run: |
          python -B scripts/e2e-packaged-linux-agent-session.test.py
          python -B scripts/e2e-packaged-pilot-artifacts.test.py'''
    need(old.count(a)==1,"wrong exact scope guard order")
    old=old.replace(a,b)
    a="      - name: Prepare exact isolated package evidence paths (Unix)"
    old=old.replace(a,"      - name: Recheck exact reviewed Linux Agent Session checkout before consumer\n        run: python -B scripts/e2e-packaged-linux-agent-session-scope.py\n"+a,1)
    need(prior_blob(WORKFLOW).decode().strip()==old,"foreign prior signed workflow change")
    validate_correction_workflow(prior_blob(WORKFLOW),regular_bytes(root,WORKFLOW))
    old=git("show",BASE+":scripts/e2e-packaged-linux-ui.sh")
    a='    core-local-diff) test "$GE_UI_CASE" = diff-core ;;'
    need(old.count(a)==1,"wrong launcher scope")
    old=old.replace(a,a+'\n    core-agent-session) test "$GE_UI_CASE" = core-agent-session ;;')
    a='python3 /case.py --seed\nasset='
    need(old.count(a)==1,"wrong seed scope")
    old=old.replace(a,'python3 /case.py --seed\nif test "$GE_UI_CASE" = core-agent-session; then\n  test -x "$HOME/.local/bin/codex"\n  export PATH="$HOME/.local/bin:$PATH"\n  test "$(command -v codex)" = "$HOME/.local/bin/codex"\nfi\nasset=')
    need((root/"scripts/e2e-packaged-linux-ui.sh").read_text().strip()==old,"foreign signed launcher change")
    return {"sourceSha":env["GITHUB_SHA"],"sourceTree":git("rev-parse","HEAD^{tree}"),"parent":CORRECTION_PARENT,"parentTree":CORRECTION_TREE,"originalParent":BASE,"originalParentTree":TREE,"scenario":"linux/core-agent-session","productBuild":False,"caseAdmitted":False,"realProvider":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path(__file__).resolve().parent.parent,os.environ),indent=2))
