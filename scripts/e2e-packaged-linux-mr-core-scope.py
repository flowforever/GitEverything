"""Exact reviewed dedicated signed private Forge route; never merge this workflow."""
import hashlib,json,os,pathlib,stat,subprocess
BASE="f39151bc84371196bb53b79e520cf946179209c9"
TREE="4eb9b9804b86354eb9a4747a32ecf23e16e15a8f"
AUTH_PARENT="50bf81720b4e7ac94d0d45d90488eddeb29450e8"
AUTH_PARENT_TREE="cc0dd0eeabd0732e21f2026f7ac08cd4814941c9"
PREVIOUS="f15f67dbf1dfbd5e194ecb24cb7a88e1012e70e7"
PREVIOUS_TREE="86401466181a10092b47395f86292987f373a961"
ROW_PARENT="d4bfff97aa412de203410751700677a76e0f0800"
ROW_PARENT_TREE="2f2c9c49f5cbb0ec01051098d1845ecb94501bb6"
ROW_PARENT_PINS={"scripts/e2e-packaged-linux-mr-core.py":"f38abc9871e0f50c37942c3d36e2144e7bb45880","scripts/e2e-packaged-linux-mr-core.test.py":"4fd830aa7e288b850ec5523ecb832caea02e4145","scripts/e2e-packaged-linux-mr-core-scope.py":"28634e114e216b4926ead93d9436b1f728c504a2"}
VISUAL_PARENT="34ef2d0581b5826e6597020e66c58195811c2388"
VISUAL_PARENT_TREE="7eaeb76542d31ac5ab84b631e47ad584108b1465"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520"
FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
FROZEN_ROW_PINS={"src/features/pulls/PullRequestsPanel.tsx":"539024fbc90e925a76a5567a9795b18d95ba2320","src/features/conversations/ConversationListPanel.tsx":"95635c9d39dcf4e55b43642b46f8106619f9b686","src/features/mywork/WorkMrStatuses.tsx":"0653e31e9e22f72eabbfe7109c145b528d15ae96","src/features/mywork/WorkItemMetadata.tsx":"517c2c8628477fe9abbee4295675966449b0d6ec","src/components/relative-time.tsx":"9a4837feacf8e062bc0379ff158aefcd0e10f3e7"}
GUARD="scripts/e2e-packaged-linux-mr-core-scope.py"
BRANCH="test/e2e-signed-linux-core-mr"
REF="refs/heads/"+BRANCH
WORKFLOW=".github/workflows/e2e-regression.yml"
EXECUTABLE="scripts/e2e-packaged-linux-ui.sh"
PINS={
  ".github/workflows/e2e-regression.yml": "f208a5706a34e3a8869203c0d1423189a310ab08b49417b14cd2ed3f0dddad97",
  "scripts/e2e-packaged-linux-ui.sh": "912f166626047eb7967fe268ea3cd886cdcfcd14a737f6b3f03438ddb7d5110a",
  "scripts/e2e-packaged-pilot-dispatch.py": "cf9891f898a6a4ff0ebb14f9cf2c3401844473ae1e758adff92e7810acde36c1",
  "test/e2e/packaged/Dockerfile": "025c796978e9cd5ed5eb4c44ebcb8d058cbf36b0066d757660955c6a595f39f2",
  "scripts/e2e-packaged-linux-mr-fixture.py": "deffa8519a4f3198889bc5733e2d45caff45c5c74203f6e8fb819e99b74f2d69",
  "scripts/e2e-packaged-linux-mr-core.py": "88438791f9e2e8def109df07dd11b3f0e78dfaa25d88009bb8ef84292c5ee44c",
  "scripts/e2e-packaged-linux-mr-core.test.py": "011f9844e07769df949a8a37231890c67ea4868a82944693648ebfff97c7a276"
}
FILES=set(PINS)|{GUARD}
CORRECTION_FILES={GUARD,"scripts/e2e-packaged-linux-mr-core.py","scripts/e2e-packaged-linux-mr-core.test.py"}
AUTH_FILES=CORRECTION_FILES|{"scripts/e2e-packaged-linux-mr-fixture.py"}
PRIOR_ROW_SOURCE={"scripts/e2e-packaged-linux-mr-core.py":"fa06dbecd4dccc27a71819de38e174d2fe1b303d","scripts/e2e-packaged-linux-mr-core.test.py":"15753d3465f1d4e5f8a5ed9c1ef46ffc3a2464b7",GUARD:"187275aabbefb54d54d86a136d7129b915bb49b4"}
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
    'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7',
    'test/e2e/packaged/fork-updater-public-key.b64': '804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91',
    'test/e2e/catalog/cases.json': '0d4197c56256f4ff57ab670add1c2a8eb63e88be93eca5e9fe87901c7c24351a',
    '.node-version': '68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53',
}

def need(ok,msg):
    if not ok:raise ValueError(msg)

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
    need(all(env.get(k)==v for k,v in expected.items()) and env.get("GITHUB_WORKFLOW_SHA")==env.get("GITHUB_SHA"),"wrong dedicated Linux MR scope environment")


def exact_gui_route(workflow):
    # The literal fixture-host argument must occur only in the actual signed GUI
    # consumer, never in the skipped upgrade/rollback or foreign OS jobs.
    marker="      - name: Actual released Linux GUI with owned external AT-SPI and real pointer\n"
    need(workflow.count(marker)==1,"missing/duplicate actual GUI job step")
    prefix,tail=workflow.split(marker)
    marker_end="      - uses: actions/upload-artifact@"
    need(marker_end in tail,"missing actual GUI upload boundary")
    body,suffix=tail.split(marker_end,1)
    host="--add-host gitlab.e2e.test:127.0.0.1"
    need(workflow.count(host)==1 and host not in prefix and host not in suffix and
         body.count("docker run --rm --network none "+host)==1 and
         body.count('if: runner.os == \'Linux\' && matrix.scenario != \'upgrade-rollback\'')==1 and
         body.count('$GE_SIGNED_MR_CLI:/fixture-bin:ro')==1 and
         body.count('e2e-packaged-linux-mr-fixture.py:/mr-fixture.py:ro')==1,
         "fixture host/binary/mount not bound to exact active GUI consumer")
    return True
def verify(root,env):
    validate_scope_route(env)
    def git(*a):return subprocess.check_output(["git","-C",str(root),*a],text=True).strip()
    need(git("rev-parse","HEAD")==env["GITHUB_SHA"] and git("rev-parse",BASE+"^{tree}")==TREE and git("show","-s","--format=%P","HEAD")==VISUAL_PARENT and git("rev-parse",VISUAL_PARENT+"^{tree}")==VISUAL_PARENT_TREE and git("show","-s","--format=%P",VISUAL_PARENT)==ROW_PARENT and git("rev-parse",ROW_PARENT+"^{tree}")==ROW_PARENT_TREE and git("show","-s","--format=%P",ROW_PARENT)==PREVIOUS and git("rev-parse",PREVIOUS+"^{tree}")==PREVIOUS_TREE and git("show","-s","--format=%P",PREVIOUS)==AUTH_PARENT and git("rev-parse",AUTH_PARENT+"^{tree}")==AUTH_PARENT_TREE and git("show","-s","--format=%P",AUTH_PARENT)==BASE and git("rev-parse",FROZEN+"^{tree}")==FROZEN_TREE and not git("status","--porcelain","--untracked-files=all"),"wrong exact signed MR source")
    paths=git("diff","--name-only","--no-renames",BASE,"HEAD").splitlines()
    need(set(paths)==FILES and len(paths)==len(FILES),"unexpected dedicated signed MR delta")
    delta=git("diff","--name-only","--no-renames",VISUAL_PARENT,"HEAD").splitlines()
    need(set(git("diff","--name-only","--no-renames",ROW_PARENT,VISUAL_PARENT).splitlines())==CORRECTION_FILES,"wrong exact prior native text correction delta")
    need(set(delta)==CORRECTION_FILES and len(delta)==len(CORRECTION_FILES),"unexpected exact MR receipt correction delta")
    earlier=git("diff","--name-only","--no-renames",PREVIOUS,ROW_PARENT).splitlines()
    need(set(earlier)==CORRECTION_FILES and len(earlier)==len(CORRECTION_FILES),"wrong historical MR row correction roster")
    for name,blob in ROW_PARENT_PINS.items():need(git("rev-parse",ROW_PARENT+":"+name)==blob,"wrong exact #301 row source "+name)
    auth=git("diff","--name-only","--no-renames",AUTH_PARENT,PREVIOUS).splitlines()
    need(set(auth)==AUTH_FILES and len(auth)==len(AUTH_FILES),"wrong historical authentication correction roster")
    for name,blob in PRIOR_ROW_SOURCE.items():need(git("rev-parse",PREVIOUS+":"+name)==blob,"wrong exact prior row source "+name)
    for name,blob in FROZEN_ROW_PINS.items():
        data=regular_bytes(root,name)
        need(hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()==blob and git("rev-parse","HEAD:"+name)==git("rev-parse",FROZEN+":"+name)==blob,"wrong frozen row source "+name)
    for name in FILES-CORRECTION_FILES:need(git("ls-tree",ROW_PARENT,"--",name)==git("ls-tree","HEAD","--",name),"unrelated signed MR route changed")
    validate_pins(root,PINS);validate_pins(root,INPUT_PINS)
    for name in sorted(FILES|set(INPUT_PINS)):
        data=regular_bytes(root,name)
        entry=git("ls-tree","HEAD","--",name)
        need(entry==("100755" if name==EXECUTABLE else "100644")+" blob "+hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()+"\t"+name,"checkout bytes/mode differ from Git object "+name)
        if name in INPUT_PINS:need(git("ls-tree",BASE,"--",name)==entry,"retained source input changed "+name)
    need(git("rev-parse","--show-toplevel")==str(root),"wrong canonical checkout root")
    workflow=regular_bytes(root,WORKFLOW).decode()
    need(workflow.count("scenario: core-mr-review-diff, caseFile: e2e-packaged-linux-mr-core.py, axScenario: core-mr-review-diff")==1 and workflow.count("if: ${{ false }}")>=2 and exact_gui_route(workflow) and not any(marker in workflow for marker in ("pnpm tauri build","cargo build","pnpm build","tauri-plugin-wdio-webdriver")),"wrong no-build single signed MR route")
    return {"sourceSha":env["GITHUB_SHA"],"sourceTree":git("rev-parse","HEAD^{tree}"),"parent":VISUAL_PARENT,"parentTree":VISUAL_PARENT_TREE,"originalParent":BASE,"originalParentTree":TREE,"scenario":"linux/core-mr-review-diff","productBuild":False,"caseAdmitted":False,"realAccount":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path.cwd().resolve(),os.environ),sort_keys=True))
