"""Exact dedicated hosted non-admitting Windows signed Worktree source gate."""
import hashlib,importlib.util,json,os,pathlib,subprocess
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
BASE='ad64c9ea06b4367b54e7a03f44b5321f786b0c23';TREE='37c7e83475abf9e9e1324a6e89a16d7c5fceddec'
GUARD='scripts/e2e-signed-windows-worktree-scope.py'
PARENT='14013e6181320a8053c2aefa3d484eb04c58726c';PARENT_TREE='9de9aa2dd5341a78c4f7643869acf50b33f64f0f'
CORRECTION={GUARD,'scripts/e2e-signed-windows-worktree.ps1','scripts/e2e-signed-windows-worktree.test.py'}
PREVIOUS='78cb39e993ce7c5441ae22f9e26b0968e1bbeb78';PREVIOUS_TREE='4bd71375032324b6420dac9ee86d1533137061c7'
WIDE_CORRECTION=CORRECTION|{'scripts/e2e-signed-windows-worktree.py'}
CHANGED={'scripts/e2e-signed-windows-worktree.py','scripts/e2e-signed-windows-worktree.ps1','scripts/e2e-signed-windows-worktree.test.py',GUARD,'scripts/e2e-packaged-windows-ui.ps1','scripts/e2e-packaged-pilot-dispatch.py','scripts/e2e-packaged-pilot-artifacts.test.py','scripts/e2e-packaged-external-native-proof.test.py','.github/workflows/e2e-regression.yml'}
RETAINED={'scripts/e2e-signed-windows-index-commit-scope.py','scripts/e2e-signed-winmac-open-restart-proof.py','scripts/e2e-packaged-pilot-artifacts.py','scripts/e2e-packaged-external-native-proof.py','scripts/e2e-native-build-shadow-artifacts.py','scripts/e2e-packaged-signature-proof.py','scripts/e2e-offline-updater-signatures.py','scripts/e2e-renderer-shadow-artifacts.py','scripts/e2e-source-identity.mjs','test/e2e/packaged/releases.json','test/e2e/packaged/fork-updater-public-key.b64','docs/quality/baseline/manifest.json','.node-version','test/e2e/catalog/cases.json'}
PINS={'.github/workflows/e2e-regression.yml': '3e0ca372e2c82c2032148122b2ca48bf7c0bf19e8a5a381cb7e47d09002db407', '.node-version': '68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53', 'docs/quality/baseline/manifest.json': '3e3d30519c616a68e8af5a5a6d49159faa900432b629ca7c4e1b823188471a8f', 'scripts/e2e-native-build-shadow-artifacts.py': '8f0a8253861003c1692c211029bbaa675d84e72c5f7a72f71d5d972a8d314080', 'scripts/e2e-offline-updater-signatures.py': '4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88', 'scripts/e2e-packaged-external-native-proof.py': '17ed4ef065ffb6cdb44dcd64918ce17eade0033576a402ccc6a57ba101a5189c', 'scripts/e2e-packaged-external-native-proof.test.py': '7d00b7566ec0bdb784a7fca99a9000a97934ff071e34dcdc82afcdffc2a7e90d', 'scripts/e2e-packaged-pilot-artifacts.py': 'f89eac6a07c1ba61eaecfda8313d75066a95203b0959a51bea7f67da7d6b8b7c', 'scripts/e2e-packaged-pilot-artifacts.test.py': '678d52489b05204ef70b9387b1d3ff11a76ae17fcbf501f172c5a7bdc84d8e48', 'scripts/e2e-packaged-pilot-dispatch.py': 'a4ac21c73ac820d6dc5679b71473dc9be65faa795f47f1bd82054fc2155ed97a', 'scripts/e2e-packaged-signature-proof.py': '874a0574762f10c7851ed3ebdb32748b30f793148dfb066ab2b94ea4497ab5a2', 'scripts/e2e-packaged-windows-ui.ps1': '7ab8643504984295bc93c3484ebad70773f7f67906b5eccaaf8fe08a6e8f4f56', 'scripts/e2e-renderer-shadow-artifacts.py': '09483e84ddd0994c3505c5903e0776b44225f8bd693127c61eb143b5bca3fa76', 'scripts/e2e-signed-windows-index-commit-scope.py': 'e921db42fce0c9ee4217081dd3442d28b841ad0d8f7c3ca7f2e04632e47fe3bb', 'scripts/e2e-signed-windows-worktree.ps1': '9f996104878e40df22eca01ef7e7b1bb7e87b9eb96ea222e2396769870a606d1', 'scripts/e2e-signed-windows-worktree.py': 'f4537f754a95611265e322090cfdc09c2cc03a0d94a263140ff6f74a6fbd33f0', 'scripts/e2e-signed-windows-worktree.test.py': '87014c8c4deae028ca34e93c3ca32fb2721baadcbf05528c0415bb294024c365', 'scripts/e2e-signed-winmac-open-restart-proof.py': '94706e3a73647dec222ae0f821bcbc5becee62a512623c18f75c445a2266395e', 'scripts/e2e-source-identity.mjs': '7fb42754152790ad916e76c0214eb48657beb5a6a01b285c4582ba525664a8a4', 'test/e2e/catalog/cases.json': '0d4197c56256f4ff57ab670add1c2a8eb63e88be93eca5e9fe87901c7c24351a', 'test/e2e/packaged/fork-updater-public-key.b64': '804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91', 'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/f'{name}.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def verify(root,env):
    root=root.resolve(strict=True)
    def raw(*args):return subprocess.check_output(['git','-C',str(root),*args],timeout=15)
    def git(*args):return raw(*args).decode().strip()
    head=git('rev-parse','HEAD');tree=git('rev-parse','HEAD^{tree}');dispatch=load('e2e-packaged-pilot-dispatch')
    ctx=dispatch.exact_dispatch(json.loads(P(env['GITHUB_EVENT_PATH']).read_text(encoding='utf8')),env)
    need(env.get('GITHUB_REPOSITORY_ID')=='1460836179' and ctx['ref']=='refs/heads/test/e2e-signed-windows-worktree-core' and env.get('RUNNER_OS') in ('Linux','Windows') and head==ctx['source'],'wrong exact signed Worktree lane')
    need(git('show','-s','--format=%P','HEAD')==PREVIOUS and git('rev-parse',PREVIOUS+'^{tree}')==PREVIOUS_TREE and git('show','-s','--format=%P',PREVIOUS)==PARENT and git('rev-parse',PARENT+'^{tree}')==PARENT_TREE and git('show','-s','--format=%P',PARENT)==BASE and git('rev-parse',BASE+'^{tree}')==TREE and not git('status','--porcelain','--untracked-files=all'),'wrong exact source parent or dirty source')
    need(set(git('diff','--name-only','--no-renames',BASE,head).splitlines())==CHANGED,'wrong exact changed cohort')
    need(set(git('diff','--name-only','--no-renames',PARENT,PREVIOUS).splitlines())==CORRECTION,'wrong exact first correction cohort')
    need(set(git('diff','--name-only','--no-renames',PREVIOUS,head).splitlines())==WIDE_CORRECTION,'wrong exact wide correction cohort')
    need(set(PINS)==(CHANGED|RETAINED)-{GUARD},'wrong reviewed pins')
    safe=load('e2e-signed-windows-index-commit-scope')
    for name in sorted(CHANGED|RETAINED):
        current=safe.regular(root,name);canonical=raw('cat-file','blob',head+':'+name)
        need(current==canonical or env['RUNNER_OS']=='Windows' and b'\r' not in canonical and current==canonical.replace(b'\n',b'\r\n'),'actual reviewed working bytes differ')
        need(git('ls-tree',head,'--',name)=='100644 blob '+hashlib.sha1(b'blob '+str(len(canonical)).encode()+b'\0'+canonical).hexdigest()+'\t'+name,'wrong Git mode/object')
        if name!=GUARD:need(hashlib.sha256(canonical).hexdigest()==PINS[name],'reviewed exact file drift')
        if name in RETAINED:need(git('ls-tree',BASE,'--',name)==git('ls-tree',head,'--',name),'retained exact source drift')
        if name not in WIDE_CORRECTION:need(git('ls-tree',PREVIOUS,'--',name)==git('ls-tree',head,'--',name),'wide correction changed retained source')
    return {'sourceSha':head,'sourceTree':tree,'base':BASE,'baseTree':TREE,'correctionParent':PARENT,'correctionParentTree':PARENT_TREE,'wideCorrectionParent':PREVIOUS,'wideCorrectionParentTree':PREVIOUS_TREE,'scope':'windows/core-worktree-repo','profile':ctx['profile'],'caseAdmitted':False,'productBuild':False}
if __name__=='__main__':print(json.dumps(verify(ROOT,os.environ),indent=2))
