"""Exact private manual proof branch only; never merge its workflow into master."""
import hashlib, json, os, pathlib, re, runpy, subprocess, sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
PARENT='84d6c16ebbbcd5b8db42c2984d3f0426ce257152'
TREE='323c828da5bbdb85afc7d4a601d6889964ad2bee'
BRANCH='refs/heads/test/e2e-historical-native-two-proof'
REPOSITORY='flowforever/GitEverything'
REPO_ID=1460836179
WORKFLOW='.github/workflows/e2e-catalog.yml'
SCOPE_FILES={'scripts/e2e-historical-native-two-proof-scope.py','scripts/e2e-historical-native-two-proof-scope.test.py'}
BLOBS={'.github/workflows/e2e-catalog.yml': 'd8663aa3d5d5ec9a83a794e9cde01fa6af0b7504', 'docs/quality/E2E-HISTORICAL-NATIVE-DIF013-WINDOWS.md': '371b38ff5c4904a83108fd27770f31f0df748f60', 'scripts/e2e-historical-native-app-macos-audit.py': '4f2928b0acf6a08c192caff8c2f9d098867d7983', 'scripts/e2e-historical-native-app-macos-audit.test.py': '5eb62bfec0470224697f2b703e6421c7f5c4c3ae', 'scripts/e2e-historical-native-dif013-windows-audit.py': '523f773d042ce81b5e2cefc5e115248a121347c2', 'scripts/e2e-historical-native-dif013-windows-audit.test.py': '70b9845d8a3bc5c389e6f5be3907de23795504cc', 'test/e2e/catalog/historical-native-app-macos-proof.json': '1f398ae01f2393b7a57b324f2ede781a0f38b9c1', 'test/e2e/catalog/historical-native-dif013-windows-candidates.json': '76ecbc678b1dd339d6dff1c41ad3965a77380dd1', 'test/e2e/catalog/historical-native-dif013-windows-proof.json': '3264d76db50269bf5dbea10c2974162fce415261'}
PROOFS={'windows-dif013':('GE-DIF-013','windows','scripts/e2e-historical-native-dif013-windows-audit.py'),'macos-app001':('GE-APP-001','macos','scripts/e2e-historical-native-app-macos-audit.py')}
UNCHANGED={'test/e2e/catalog/cases.json': 'f665104d3254fb705f1b779a2df34ffca3d97c24', 'test/e2e/catalog/historical-native.json': 'dc64caef0241d3b24222f2a34930b1f01f381071', 'test/e2e/catalog/signed-core.json': 'cd9ba672a9dac7d614539b76bbc304fc6ccbcd25', 'test/e2e/catalog/historical-frozen-layers-candidates.json': '4490daf517c1cd23fa1a5ee35c025b23df72ffe3', 'test/e2e/catalog/historical-diff-layers-candidates.json': '05edecd9993d50b8447c5fb18ed294c787500b22', 'test/e2e/catalog/historical-desktop-proof.json': '4f5a61994612559689d7da7848bbd0a345592918', 'scripts/e2e-historical-admissions.mjs': '3cbb500c8b2c0223e40b5235ecb10a80bd82df61', 'scripts/e2e-historical-scope-audit.py': '5e239da7eace8416f14884c27e22109b5b297187', 'scripts/e2e-historical-desktop-audit.py': '4b9bd0ad249a0ff90dee97f8477265ef513a3540', 'scripts/e2e-historical-proof-primitives.py': 'd6de3341e2d992b293a0f06624cc91c2e48deffe', 'scripts/e2e-historical-ledger-audit.py': 'bf280ee5af733a850429e75054fcec39dea113d0', '.github/workflows/e2e-regression.yml': '473c441ded389b685e86b152e2e61f7817a32ef5'}
def req(x,msg):
    if not x:raise ValueError(msg)
def git(*args):return subprocess.check_output(['git','-C',str(ROOT),*args],text=True,timeout=30).strip()
def context(env,event,head,parents,tree,dirty,entries,prior):
    req(env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('RUNNER_OS')=='Linux','wrong exact hosted proof runner')
    req(env.get('GITHUB_REPOSITORY')==REPOSITORY and env.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and env.get('GITHUB_REF')==BRANCH and env.get('GITHUB_WORKFLOW_REF')==REPOSITORY+'/'+WORKFLOW+'@'+BRANCH,'wrong proof-only branch/workflow')
    req(event.get('ref') in (BRANCH,BRANCH.removeprefix('refs/heads/')) and event.get('repository',{}).get('id')==REPO_ID and event.get('repository',{}).get('full_name')==REPOSITORY and event.get('inputs') in (None,{}),'wrong manual proof event')
    req(head==env.get('GITHUB_SHA')==env.get('GITHUB_WORKFLOW_SHA') and re.fullmatch('[a-f0-9]{40}',head) and parents==PARENT and tree==TREE and not dirty,'wrong clean direct-parent source')
    req(set(entries)==set(BLOBS)|SCOPE_FILES,'wrong exact test-only path roster')
    for path,blob in BLOBS.items():req(entries[path]==f'100644 blob {blob}\t{path}','changed exact proof file '+path)
    for path in SCOPE_FILES:req(re.fullmatch(r'100644 blob [a-f0-9]{40}\t'+re.escape(path),entries[path]) is not None,'wrong proof scope file')
    req(prior=={p:f'100644 blob {b}\t{p}' for p,b in UNCHANGED.items()},'old ledger/canonical gate or producer verifier changed')
    req(all(re.fullmatch('[1-9][0-9]*',env.get(k,'')) for k in ('GITHUB_RUN_ID','GITHUB_RUN_ATTEMPT')),'missing exact proof run/attempt')
def source():
    env=os.environ;event=json.loads(pathlib.Path(env['GITHUB_EVENT_PATH']).read_text());paths=git('diff','--name-only','--no-renames',PARENT,'HEAD').splitlines()
    req(len(paths)==len(set(paths)),'duplicate reviewed source paths');git('diff','--check',PARENT,'HEAD')
    context(env,event,git('rev-parse','HEAD'),git('show','-s','--format=%P','HEAD'),git('rev-parse',PARENT+'^{tree}'),git('status','--porcelain'),{p:git('ls-tree','HEAD','--',p) for p in paths},{p:git('ls-tree','HEAD','--',p) for p in UNCHANGED})
    return {'head':git('rev-parse','HEAD'),'tree':git('rev-parse','HEAD^{tree}')}
def receipt(proof,folder):
    id=source();req(proof in PROOFS and folder.parent.resolve()==pathlib.Path(os.environ['RUNNER_TEMP']).resolve() and folder.name=='ge-native-two-proof' and folder.is_dir() and not folder.is_symlink(),'wrong exact proof output')
    case,platform,module=PROOFS[proof];path=folder/(proof+'.json');req(set(x.name for x in folder.iterdir())=={path.name} and path.is_file() and not path.is_symlink(),'unexpected proof output roster')
    raw=path.read_bytes();m=runpy.run_path(str(ROOT/module));out=json.loads(raw);req(out==m['proof'](ROOT) and out['eligible'][0]['caseId']==case and out['eligible'][0]['platform']==platform and out['caseAdmitted'] is False and out['canonicalAdmissionChanged'] is False,'wrong exact whole proof output')
    report={'scope':'historical-proof-only-no-admission','proof':proof,'case':case,'platform':platform,'source':id['head'],'tree':id['tree'],'runId':os.environ['GITHUB_RUN_ID'],'attempt':os.environ['GITHUB_RUN_ATTEMPT'],'manifestSha256':m['SHA'],'outputSha256':hashlib.sha256(raw).hexdigest(),'rawVerified':True,'caseAdmitted':False,'canonicalAdmissionChanged':False}
    (folder/'receipt.json').write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__':
    if sys.argv[1:]==['source']:print(json.dumps(source()))
    elif len(sys.argv)==4 and sys.argv[1]=='receipt':receipt(sys.argv[2],pathlib.Path(sys.argv[3]))
    else:raise SystemExit('exact source or receipt only')
