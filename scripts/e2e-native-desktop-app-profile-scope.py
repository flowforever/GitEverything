"""Exact two-platform no-build legacy profile batch. Raw proof is non-admission."""
import hashlib,json,os,re,runpy,subprocess,sys
from datetime import datetime
from pathlib import Path
HERE=Path(__file__).resolve().parent
desktop=runpy.run_path(str(HERE/'e2e-native-frozen-desktop.py'))
damage=runpy.run_path(str(HERE/'e2e-native-app-settings-damage-scope.py'))
PARENT='2d67a2e553e1795c6203976b393cb7790d3a8a8a'
TREE='5f89280972215b5f207f880fb27da1ce7e726ebc'
SCENARIO='desktop-app-profile-batch'
MODES=('missing','empty','mixed','damage')
SOURCE_BLOBS={
    ".github/workflows/e2e-regression.yml":"956a065c33bf16106df017d29e949b8403078f09",
    "scripts/e2e-native-desktop-app-profile.mjs":"71c3bdcc35b1b329cb899c02e9588cf64b44bcc3",
    "scripts/e2e-native-desktop-app-profile.test.mjs":"7409e0e6f45867b7d96059cc95f0c8733955367f",
    "scripts/e2e-native-frozen-desktop.py":"2e3fea686ef263101f6cc52f9799d00849165886",
    "scripts/e2e-native-frozen-reuse.test.py":"548d7cc5b7c74c29db6b88c3c3685ed6c8d2fb22",
    "scripts/e2e-native-macos-frozen.sh":"181d7816d3c830c496cf9603b24ff227d138167f",
    "scripts/e2e-native-windows-frozen.ps1":"7de8a2724ed01bcd326e214c02d3fdde3af32712",
    "scripts/e2e-native-windows-diagnostic-owner.ps1":"d5803082893b0caff5e5f23c123beed5546d52d5",
}
CI={'scripts/e2e-native-desktop-app-profile-scope.py','scripts/e2e-native-desktop-app-profile-scope.test.py'}
UNCHANGED={
    "test/e2e/native/frozen-desktop-build-pins.json":"93a0a58a0ff26866bed8485e58a69802e5a327e2",
    "scripts/e2e-native-app-global.mjs":"38ff162956f5b4f1a4aac3251bb77ac26d9c5348",
    "scripts/e2e-native-app-optional.mjs":"48414533d3a1262fe0684fa90d3604771e046668",
    "scripts/e2e-native-app-optional-scope.py":"dfdb8d66482d8216a3d0bee45a622d2f39ca8262",
    "scripts/e2e-native-app-settings-damage-scope.py":"5cb85ff17429794eb1d27390d2adf6bce2ce1de3",
}
BAD={'path':42,'mainPath':None,'at':'invalid','sentinel':'retain byte-equivalent record'}
def req(v,msg):
    if not v:raise ValueError(msg)
def git(*a):return subprocess.check_output(['git',*a],text=True,cwd=HERE.parent).strip()
def scope(ctx,head,parents,tree,dirty,entries,scenario):
    req(head==ctx['source'] and parents==PARENT and tree==TREE and not dirty and scenario in (SCENARIO,None),'wrong exact clean source/parent/scenario')
    req(set(entries)==set(SOURCE_BLOBS)|CI,'wrong exact reviewed path roster')
    for p,b in SOURCE_BLOBS.items():req(entries[p]==f'100644 blob {b}\t{p}','wrong reviewed blob '+p)
    for p in CI:req(re.fullmatch(r'100644 blob [a-f0-9]{40}\t'+re.escape(p),entries[p]) is not None,'wrong regular CI file')
def source(p=None):
    ctx=desktop['current'](p);paths=git('diff','--name-only','--no-renames',PARENT,'HEAD').splitlines();req(len(paths)==len(set(paths)),'duplicate paths');git('diff','--check',PARENT,'HEAD')
    scope(ctx,git('rev-parse','HEAD'),git('show','-s','--format=%P','HEAD'),git('rev-parse',PARENT+'^{tree}'),git('status','--porcelain','--untracked-files=no'),{x:git('ls-tree','HEAD','--',x) for x in paths},os.environ.get('GE_FROZEN_DESKTOP_SCENARIO'))
    for x,b in UNCHANGED.items():req(git('ls-tree','HEAD','--',x)==f'100644 blob {b}\t{x}','prior exact inputs changed '+x)
    req(all(desktop['read_plan']()[x]['mode']=='reuse' for x in ('windows','macos')),'prior immutable artifact required; no build')
    return ctx
sha=lambda x:hashlib.sha256(x).hexdigest()
def norm(p,platform):
    req(isinstance(p,str),'invalid native path')
    return p.replace('\\','/').lower().rstrip('/') if platform=='windows' else p.rstrip('/')
def memory(raw,s,upper,final,p):
    n=lambda v:norm(v,p)
    def row(r,w,main):
        return isinstance(r,dict) and set(r)=={'path','mainPath','at'} and n(r['path'])==n(w) and n(r['mainPath'])==n(main) and type(r['at']) is int and s['start']<=r['at']<=upper
    req(isinstance(raw,dict) and row(raw.get(s['identity']),s['repo'],s['repo']),'wrong primary native optional record')
    sib=s['sibling']
    if sib:
        req(set(raw)=={s['identity'],sib['id'],'fixture-malformed-record'} and raw['fixture-malformed-record']==BAD,'lost or altered mixed optional data')
        req(row(raw[sib['id']],sib['linked'],sib['main']) if final else raw[sib['id']]==sib['entry'],'wrong remembered sibling record')
    else:req(set(raw)=={s['identity']},'unexpected optional records')
def verify_old(v,s,p,after):
    n=lambda x:norm(x,p);rows=v['recent'];paths=[n(x['path']) for x in rows];sib=s['sibling'];wanted={n(s['repo'])}|({n(sib['main'])} if sib else set())
    req(len(paths)==len(set(paths)) and wanted<=set(paths)<=wanted|({n(sib['linked'])} if after and sib else set()),'wrong exact legacy repository paths')
    req(any(n(r['path'])==n(s['repo']) and r.get('alias')=='Legacy Fixture Alias' and r.get('pinned') is True for r in rows),'legacy alias or pin lost')
    if sib:req(any(n(r['path'])==n(sib['main']) and r.get('alias')=='Legacy Sibling Alias' for r in rows),'legacy sibling alias lost')
    req(v['retained']=={'sentinel':'retain-exact'} and v['theme']=='dark' and v['language']=='en' and v['analytics'] is False and {x.strip() for x in v['watch'] if isinstance(x,str) and x.strip()}=={'https://gitlab.e2e.test/team/project/-/merge_requests/4'},'legacy settings/watch lost')
    req(v['hashes']=={x:s['otherHashes'][x] for x in ('pr-review-drafts.json','mr-chats.json')},'legacy draft/chat bytes changed')
def validate(ctx,p,mode,r,provenance,s,v,c,pin):
    req(mode in MODES and r['mode']==s['mode']==v['mode']==c['mode']==mode and r['scenario']==provenance['scenario']==SCENARIO and r['platform']==provenance['platform']==p and r['layer']=='native','wrong exact platform/mode')
    req(r['sourceSha']==ctx['source'] and r['sourceTree']==ctx['tree'] and r['sourceIdentity']==ctx['sourceIdentity'] and str(r['githubRunId'])==str(ctx['run']) and str(r['attempt'])==str(ctx['attempt']) and r['outcome']=='subchecks-passed','foreign or failed native report')
    req(provenance['currentTest']==ctx and provenance['scope']==desktop['SCOPE'] and provenance['caseResultsReused'] is False and provenance['signedReleaseClaim'] is False and provenance['currentBuildByteEquivalenceClaim'] is False,'wrong immutable provenance')
    h=provenance['historicalBuild'];prod=h['producer'];a=h['artifact'];req(all(prod[k]==pin[k] for k in ('run','attempt','source','tree')) and h['job']['jobId']==pin['jobId'] and a['artifactId']==pin['artifactId'] and a['metadataSize']==pin['size'] and a['sha256']==pin['sha256'] and h['manifestSha256']==pin['manifestSha256'] and h['binarySha256']==pin['binarySha256'] and pin['mode']=='reuse','wrong pinned historical producer')
    n=lambda x:norm(x,p);root=n(s['root']);repo=n(s['repo']);profile=n(s['profile']);req(re.search(r'/ge-native-e2e-[a-f0-9]{32}$' if p=='windows' else r'/ge-native-mac\.[a-zA-Z0-9]+$',root) and repo==root+'/home/fixturecheckout' if p=='windows' else re.search(r'/ge-native-mac\.[a-zA-Z0-9]+$',root) and repo==root+'/home/FixtureCheckout','wrong owned fixture root/repo')
    req(profile==root+'/profile' and n(s['identity'])==repo+'/.git' and n(c['root'])==root and c['removedExactFixture'] is True and c['ownedAppExited'] is True,'wrong actual profile/cleanup identity')
    if p=='windows':req(c.get('tokenOwnerRestored') is True,'private Windows process token owner not restored')
    rt=r['runtime'];req(type(rt['pid']) is int and rt['pid']>1 and rt['sha256']==pin['binarySha256'] and rt['listener']=='127.0.0.1:4444','wrong actual runtime identity')
    if p=='windows':req(n(rt['path'])==root+'/gitdesktop.exe' and n(rt['profile'])==profile and n(rt['webview2'])==root+'/webview2','wrong actual Windows profile')
    sib=s['sibling'];req(bool(sib)==(mode=='mixed'),'wrong sibling fixture')
    if sib:
        req(n(sib['main'])==root+('/home/fixturesibling' if p=='windows' else '/home/FixtureSibling') and n(sib['linked'])==root+('/home/fixturesiblinglinked' if p=='windows' else '/home/FixtureSiblingLinked') and n(sib['id'])==n(sib['main'])+'/.git','wrong independent sibling identity')
        req(s['memoryHash']==sha(json.dumps({sib['id']:sib['entry'],'fixture-malformed-record':BAD},ensure_ascii=False,separators=(',',':')).encode()),'wrong old mixed bytes')
    elif mode=='missing':req(s['memoryHash'] is None,'missing optional state invented')
    elif mode=='empty':req(s['memoryHash']==sha(b''),'wrong empty optional bytes')
    else:req(s['memoryHash']==sha(b'{"damaged":'),'wrong damaged optional bytes')
    upper=int(datetime.fromisoformat(r['completedAt'].replace('Z','+00:00')).timestamp()*1000)
    if mode!='damage':
        memory(v['loaded'],s,upper,False,p);memory(v['final'],s,upper,bool(sib),p);req(v['damageReceipt'] is None,'foreign damage result')
    else:
        d=v['damageReceipt'];badsha=sha(b'{"settings":{"fixture-deliberately-truncated":')
        req(v['loaded'] is None and v['final'] is None and d['deliberateDamage']==d['failed']==badsha and d['before']!=badsha and d['after'] not in (badsha,d['before']) and d['optionalHash']==s['memoryHash'] and d['error'].startswith("Couldn't save settings:") and 'Your changes are still here. Save again to retry.' in d['error'] and d['explicitFixtureRestore'] is True and d['explicitRetry'] is True,'wrong exact real refusal/retry evidence')
    verify_old(v['initial'],s,p,False);verify_old(v['old'],s,p,bool(sib));req(v['initial']['hideAi'] is False and v['old']['hideAi'] is (mode=='damage'),'wrong actual disk Hide AI explicit save distinction')
    expected={'primary':s['primaryGit']}
    if sib:expected.update(main=sib['mainGit'],linked=sib['linkedGit'])
    req(v['gitSnapshots']==expected and v['actualSeededRegistrationOpened'] is True and v['actualRememberedSiblingOpened'] is bool(sib),'wrong actual data/Git landing proof')
    req(r['checks']==[{'id':'GE-APP-002','name':'actual desktop retained legacy profile '+mode,'details':{'partial':True,'mode':mode,'actualNativeWebView':True,'notInstaller':True,'seededRegistrationOnly':True,'gitUnchanged':True},'result':'passed'}],'wrong exact native marker')
    return root,rt['pid']
def raw(p,out,ctx=None):
    ctx=ctx or source(p);mode=out.name;req(mode in MODES,'unknown mode')
    base=Path(os.environ['RUNNER_TEMP']).resolve()/('ge-native-frozen-'+p+'-'+SCENARIO+'-evidence');req(out.resolve()==out and out.parent.resolve()==base.resolve() and not out.is_symlink(),'wrong exact evidence path')
    def read(n):
        f=out/n;req(f.is_file() and not f.is_symlink() and f.resolve()==f and f.stat().st_size<4_000_000,'unsafe raw file '+n);return f.read_bytes()
    names=['native-case-evidence.json','frozen-desktop-provenance.json','desktop-profile-seed.json','desktop-profile-result.json','desktop-profile-cleanup.json']
    pin=desktop['read_plan']()[p];r,prov,s,v,c=(json.loads(read(n)) for n in names);root,pid=validate(ctx,p,mode,r,prov,s,v,c,pin)
    req(not Path(c['root']).exists(),'owned private fixture still exists')
    req(sha(read('frozen-desktop-manifest.json'))==pin['manifestSha256'],'historical manifest bytes differ')
    images=['desktop-profile-legacy-owner.png']+(['desktop-profile-sibling-hint.png','desktop-profile-sibling-open.png'] if mode=='mixed' else ['desktop-profile-damage-refused.png','desktop-profile-damage-retry.png'] if mode=='damage' else [])
    for name in images:req(read(name).startswith(b'\x89PNG\r\n\x1a\n'),'actual screenshot absent')
    if mode=='damage':damage['validate_observations'](json.loads(read('desktop-profile-damage-states.json')))
    runtime=r['runtime'];webview=norm(runtime['webview2'],p) if p=='windows' else read('test-webview-id.txt').decode().strip()
    if p=='macos':
        req(re.fullmatch('[a-f0-9]{32}',webview) is not None and ('GE_NATIVE_WEBVIEW_ID_APPLIED='+webview).encode() in read('app-seeded.log') and ('GE_NATIVE_RUNTIME_PROFILE_APPLIED='+s['profile']).encode() in read('app-seeded.log'),'actual Mac WKWebView private identity absent')
    print('Exact '+p+'/'+mode+' legacy native marker, data and cleanup verified; NON-ADMISSION')
    return root,pid,webview
def batch(p,base):
    ctx=source(p);req(set(x.name for x in base.iterdir() if x.is_dir())==set(MODES),'missing or extra independent mode')
    rows=[raw(p,base/m,ctx) for m in MODES]
    req(all(len(set(row[i] for row in rows))==4 for i in (0,1,2)),'reused private profile, PID or WebView identity')
    (base/'desktop-profile-batch-verified.json').write_text(json.dumps({'source':ctx,'platform':p,'modes':list(MODES),'actualUniqueFixtures':True,'actualUniqueWebViews':True,'caseAdmitted':False,'newBuild':False},indent=2)+'\n')
if __name__=='__main__':
    if sys.argv[1:]==['source']:print(json.dumps(source(),sort_keys=True))
    elif len(sys.argv)==4 and sys.argv[1] in ('raw','batch'):globals()[sys.argv[1]](sys.argv[2],Path(sys.argv[3]).resolve())
    else:raise ValueError('unknown operation')
