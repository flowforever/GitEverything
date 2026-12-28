"""Exact source and raw evidence for only the three new optional-store lanes."""
import hashlib,json,os,re,runpy,subprocess,sys
from datetime import datetime
from pathlib import Path
HERE=Path(__file__).resolve().parent
frozen=runpy.run_path(str(HERE/'e2e-native-frozen-reuse.py'))
PARENT='b0584db9d1a6197c038325164a3a134b74b4a061'
TREE='52203df8e950426592886764293a292e93cc8a76'
SCENARIOS={'app-optional-missing','app-optional-empty','app-optional-mixed'}
SOURCE_BLOBS={
    "scripts/e2e-native-app-optional.mjs":"48414533d3a1262fe0684fa90d3604771e046668",
    "scripts/e2e-native-app-optional.test.mjs":"c3f4ed276f621cda148bf5600bb27c8341dd070e",
    "scripts/e2e-native-frozen-reuse.py":"e28dc9b415aa83cd371f012f9a7484adf1c65c51",
    "scripts/e2e-native-linux-frozen.sh":"0a54bc1eef97659286fd166b35c65aff7f550c89",
    "scripts/e2e-native-supplemental.mjs":"94dd1a74e468e2cfcf8b00f7a561ddf433daaae0",
    "scripts/e2e-native-supplemental.test.mjs":"7013ba9d4650cea657f1300d25fb6bc7fb45c475",
}
CI_PATHS={'.github/workflows/e2e-regression.yml','scripts/e2e-native-frozen-reuse.test.py','scripts/e2e-native-app-optional-scope.py','scripts/e2e-native-app-optional-scope.test.py'}
UNCHANGED={
    "scripts/e2e-native-app-global.mjs":"38ff162956f5b4f1a4aac3251bb77ac26d9c5348",
    "scripts/e2e-native-app-global.test.mjs":"67d003ae07ee77a429e665f1ba355dad7306a4d3",
    "scripts/e2e-native-app-settings-damage-scope.py":"5cb85ff17429794eb1d27390d2adf6bce2ce1de3",
    "scripts/e2e-native-app-settings-damage-scope.test.py":"89b8d8ba54307b47eff1c0009e66beb2c50adb31",
}
HEX=re.compile('[a-f0-9]{64}')
MALFORMED_KEY='fixture-malformed-record'
MALFORMED={'path':42,'mainPath':None,'at':'invalid','sentinel':'retain byte-equivalent record'}
def require(v,msg):
    if not v:raise ValueError(msg)
def git(*a):return subprocess.check_output(['git',*a],text=True,cwd=HERE.parent).strip()
def validate_scope(ctx,head,parents,tree,dirty,entries):
    require(head==ctx['source'] and parents==PARENT and tree==TREE and not dirty and ctx['scenario'] in SCENARIOS|{None},'wrong exact clean source or scenario')
    require(set(entries)==set(SOURCE_BLOBS)|CI_PATHS,'wrong exact changed path roster')
    for p,b in SOURCE_BLOBS.items():require(entries[p]==f'100644 blob {b}\t{p}','wrong reviewed blob '+p)
    for p in CI_PATHS:require(re.fullmatch(r'100644 blob [a-f0-9]{40}\t'+re.escape(p),entries[p]) is not None,'wrong CI path mode '+p)
def source():
    ctx=frozen['current_context']();paths=git('diff','--name-only','--no-renames',PARENT,'HEAD').splitlines();require(len(paths)==len(set(paths)),'duplicate paths');git('diff','--check',PARENT,'HEAD')
    validate_scope(ctx,git('rev-parse','HEAD'),git('show','-s','--format=%P','HEAD'),git('rev-parse',PARENT+'^{tree}'),git('status','--porcelain','--untracked-files=no'),{p:git('ls-tree','HEAD','--',p) for p in paths})
    for p,b in UNCHANGED.items():require(git('ls-tree','HEAD','--',p)==f'100644 blob {b}\t{p}','historical #167 evidence source changed')
    return ctx
def memory(data,seed,upper,final):
    def entry(row,p,main):
        return isinstance(row,dict) and set(row)=={'path','mainPath','at'} and row['path']==p and row['mainPath']==main and type(row['at']) is int and seed['start']<=row['at']<=upper
    require(entry(data.get(seed['identity']),seed['repo'],seed['repo']),'wrong actual primary checkout memory')
    s=seed['sibling']
    if s:
        require(set(data)=={seed['identity'],s['id'],MALFORMED_KEY} and data[MALFORMED_KEY]==MALFORMED,'lost or modified malformed/healthy sibling')
        require(entry(data[s['id']],s['linked'],s['main']) if final else data[s['id']]==s['entry'],'wrong exact remembered sibling identity/landing')
    else:require(set(data)=={seed['identity']},'wrong unexpected optional records')
def validate_raw(ctx,report,prov,seed,result,proc,driver,cleanup):
    scenario=ctx['scenario'];require(scenario in SCENARIOS and seed['scenario']==result['scenario']==report['scenario']==scenario,'wrong actual scenario')
    require(report['sourceSha']==ctx['source'] and report['sourceTree']==ctx['tree'] and report['sourceIdentity']==ctx['sourceIdentity'] and str(report['githubRunId'])==str(ctx['run']) and report['outcome']=='subchecks-passed' and report['platform']=='linux' and report['layer']=='native','foreign or failed raw report')
    require(prov['currentTest']==ctx and prov['scope']==frozen['SCOPE'] and prov['caseResultsReused'] is False and prov['signedReleaseClaim'] is False and prov['currentBuildByteEquivalenceClaim'] is False,'wrong current immutable receipt')
    h=prov['historicalBuild'];require(h['context']==frozen['PRIOR'] and h['tree']==frozen['TREE'] and h['job']['jobId']==frozen['JOB'] and h['artifact']['artifactId']==frozen['ARTIFACT'] and h['artifact']['sha256']==frozen['ARCHIVE'] and h['manifestSha256']==frozen['MANIFEST'] and h['binarySha256']==frozen['BINARY'] and h['driverSha256']==frozen['DRIVER'],'wrong original producer')
    root=seed['root'];require(proc['fixtureRoot']==root and re.fullmatch(r'.*/ge-native-e2e\.[a-zA-Z0-9]+',root) and seed['repo']==root+'/home/FixtureCheckout' and seed['profile']==root+'/data/io.github.flowforever.giteverything.e2e' and seed['identity']==seed['repo']+'/.git','wrong exact seed paths')
    state=scenario.removeprefix('app-optional-');require(seed['memoryState']==result['seedMemoryState']==state and type(seed['start']) is int,'wrong initial optional state')
    s=seed['sibling'];mixed=state=='mixed';require(bool(s)==mixed,'wrong sibling scope')
    if mixed:
        require(s['main']==root+'/home/FixtureSibling' and s['linked']==root+'/home/FixtureSiblingLinked' and s['id']==s['main']+'/.git' and s['entry']['path']==s['linked'] and s['entry']['mainPath']==s['main'],'wrong exact independent sibling')
        before=json.dumps({s['id']:s['entry'],MALFORMED_KEY:MALFORMED},ensure_ascii=False,separators=(',',':')).encode()
        require(seed['memoryHash']==hashlib.sha256(before).hexdigest(),'wrong exact seeded mixed bytes')
    else:require(seed['memoryHash']==(None if state=='missing' else hashlib.sha256(b'').hexdigest()),'wrong absent/zero byte initial state')
    upper=int(datetime.fromisoformat(report['completedAt'].replace('Z','+00:00')).timestamp()*1000)
    memory(result['loaded'],seed,upper,False);memory(result['final'],seed,upper,mixed)
    expected={'primary':seed['git']}
    if mixed:expected.update(main=s['mainGit'],linked=s['linkedGit'])
    require(result['gitSnapshots']==expected and result['gitUnchanged'] is True and result['legacyOwnerVisible'] is True and result['legacyReviewChatBytesUnchanged'] is True and result['actualRememberedSiblingOpened'] is mixed,'wrong actual UI/Git evidence')
    for name in ('pr-review-drafts.json','mr-chats.json'):
        require(HEX.fullmatch(seed['otherHashes'][name]) and result['finalOtherHashes'][name]==seed['otherHashes'][name],'legacy draft/chat byte changed')
    settings=result['legacySettings'];rows=settings['recent'];paths=[r['path'] for r in rows];wanted=[seed['repo']]+([s['main']] if mixed else [])
    require(len(paths)==len(set(paths)) and set(wanted)<=set(paths)<=set(wanted+([s['linked']] if mixed else [])),'wrong old registration identity')
    require(any(r['path']==seed['repo'] and r.get('alias')=='Legacy Fixture Alias' and r.get('pinned') is True for r in rows),'old alias/pin lost')
    if mixed:require(any(r['path']==s['main'] and r.get('alias')=='Legacy Sibling Alias' for r in rows),'sibling alias lost')
    require(settings['theme']=='dark' and settings['language']=='en' and settings['analytics'] is False and settings['retained']=={'sentinel':'retain-exact'} and {v.strip() for v in settings['watch'] if isinstance(v,str) and v.strip()}=={'https://gitlab.e2e.test/team/project/-/merge_requests/4'},'wrong old settings/watch preservation')
    exact={'id':'GE-APP-002','name':'actual legacy optional checkout memory '+scenario,'result':'passed','details':{'partial':True,'missingOrEmptyRebuilt':not mixed,'validSiblingRetained':mixed,'malformedRecordRetained':mixed,'legacyReviewChatBytesUnchanged':True,'gitUnchanged':True,'notUpgradeInstaller':True}}
    require([c for c in report['checks'] if c['id']=='GE-APP-002']==[exact],'wrong actual case marker')
    require(proc['sha256']==frozen['BINARY'] and proc['allExited'] is True and proc['binaryUnchanged'] is True and len(proc['launches'])==1 and driver=={'driverSha256':frozen['DRIVER']} and cleanup=={'removedExactFixture':True,'childExitCode':0},'wrong native process or cleanup')
def raw(out):
    c=source();scenario=c['scenario'];require(scenario in SCENARIOS and out==Path(os.environ['RUNNER_TEMP']).resolve()/('ge-native-frozen-'+scenario+'-evidence') and out.resolve()==out and not out.is_symlink(),'wrong exact raw destination')
    def read(n):
        p=out/n;require(p.is_file() and not p.is_symlink() and p.resolve()==p and p.stat().st_size<2_000_000,'unsafe raw member '+n);return p.read_bytes()
    names=['native-case-evidence.json','frozen-build-frozen-provenance.json','native-optional-seed.json','native-optional-result.json','shadow-process-summary.json','shadow-driver-summary.json','shadow-cleanup.json']
    validate_raw(c,*(json.loads(read(n)) for n in names))
    require(hashlib.sha256(read('frozen-build-manifest.json')).hexdigest()==frozen['MANIFEST'],'wrong original manifest bytes')
    for n in ['native-optional-legacy-owner.png']+(['native-optional-remembered-sibling.png','native-optional-sibling-open.png'] if scenario.endswith('-mixed') else []):
        require(read(n).startswith(b'\x89PNG\r\n\x1a\n'),'missing actual screenshot '+n)
    print('Exact '+scenario+' optional legacy marker/producer/data/cleanup verified; NON-ADMISSION')
if __name__=='__main__':
    if sys.argv[1:]==['source']:print(json.dumps(source(),sort_keys=True))
    elif len(sys.argv)==3 and sys.argv[1]=='raw':raw(Path(sys.argv[2]))
    else:raise ValueError('unknown operation')
