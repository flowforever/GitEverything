"""Actual external Linux V2 declarative UI, no DOM/IPC/provider/network."""
import hashlib,importlib.util,json,os,subprocess,sys,time
from pathlib import Path
ID='io.github.flowforever.giteverything.refactor-preview'
STABLE='io.github.flowforever.gitdesktop'
VERSION='3.33.1'
SOURCE='752f285af02d3e268664fa3895fd2b4a2c553ba2'
INSTALLER='GitEverything Refactor Preview_3.33.1_amd64.AppImage'
INSTALLER_SHA='72e47b0d1adcb005d654efaf964fb6fd24891c9f1a1edd4b22ac1484bd08535e'
MANIFEST_SHA='60356cf2ad636a357f4faa7a77ae4bdca35c7fa6037e521b859d44a4824a8b03'
FIXTURES={
 'example.repo-dashboard':('DashboardFixture','/dashboard-manifest.json','c00c823b73ae88ec577a95e54a2cf352861444b631f85000fca1fec87c3e0fd2'),
 'example.review-skill-pack':('ReviewSkillFixture','/review-manifest.json','6f564558fcf069bc3c5e01c79b1cbb9a6f3a8f538626e729d32c267cec4fa1e1'),
}
TITLE='Fixture Local Request'
def need(ok,msg):
    if not ok:raise ValueError(msg)
def hashbytes(raw):return hashlib.sha256(raw).hexdigest()
def filehash(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def regular(p):
    need(p.is_file() and not p.is_symlink() and p.resolve(strict=True)==p,'wrong exact owned regular file');return p
def jsonread(p):return json.loads(regular(p).read_bytes())
def write(p,value):
    with p.open('x',encoding='utf8') as f:json.dump(value,f,indent=2)
def context():
    need(os.environ.get('GE_PACKAGED_CONTAINER')=='offline-fixture' and {p.name for p in Path('/sys/class/net').iterdir()}=={'lo'},'not exact offline UI container')
    root=Path(os.environ['GE_UI_ROOT']);profile=Path(os.environ['GE_UI_PROFILE']);repo=Path(os.environ['GE_UI_REPO']);out=Path('/evidence')
    need(root.parent==Path('/tmp') and root.name.startswith('ge-packaged-ui.') and root.resolve(strict=True)==root and root.stat().st_mode&0o077==0,'unsafe fixture root')
    need(profile==root/'data'/ID and repo==root/'FixtureRepo' and profile.resolve(strict=True)==profile and repo.resolve(strict=True)==repo and not (root/'data'/STABLE).exists(),'wrong independent profile/repo')
    need(os.environ.get('HOME')==str(root/'home') and os.environ.get('GIT_CONFIG_GLOBAL')==str(root/'gitconfig') and os.environ.get('GIT_CONFIG_NOSYSTEM')=='1' and os.environ.get('GIT_ALLOW_PROTOCOL')=='file','Git/profile isolation missing')
    p=jsonread(out/'plugin-ui-input-provenance.json');c=p['consumer'];v=p['preview']
    need(c['source']==os.environ['GITHUB_SHA']==c['head'] and str(c['run'])==os.environ['GITHUB_RUN_ID'] and str(c['attempt'])==os.environ['GITHUB_RUN_ATTEMPT'],'wrong immutable consumer')
    need(p['packageBuildExecuted'] is False and p['caseResultsReused'] is False and p['stableAppLaunched'] is False,'wrong UI-only provenance')
    m=v['manifest'];scope=m['productScope']
    need(v['productSource']['source']==SOURCE and v['productSource']['version']==VERSION and v['producer']['artifactId']==17994051550 and m['commit']==SOURCE and m['identifier']==ID and m['signing']=='unsigned' and m['updaterEnabled'] is False and m['externalRegistrationsEnabled'] is False and m['packageEvidence']['workerExecutableAbsent'] is True and scope['workerIncluded'] is False and scope['executablePluginActivation'] is False and scope['existingProviderTransportUnchanged'] is True,'wrong exact package/runtime scope')
    target=regular(Path('/preview')/INSTALLER);need(filehash(target)==INSTALLER_SHA and target.stat().st_size==105945592 and filehash(regular(Path('/preview')/'gitdesktop-preview-build.json'))==MANIFEST_SHA,'wrong exact existing AppImage bytes')
    need(set(v['nativeQualityGuards'])=={'linux','windows'} and v['nativeQualityGuards']['linux']['result']['passed']==36 and v['nativeQualityGuards']['windows']['result']['passed']==33,'wrong native guard proof')
    return root,repo,profile,out,target
def fixture_raw(id,path):
    raw=regular(path).read_bytes();need(hashbytes(raw)==FIXTURES[id][2],'fixture manifest exact digest mismatch')
    m=json.loads(raw);need(m['id']==id and m['version']=='1.0.0' and m['runtime']=={'kind':'declarative'} and m['activationEvents']==[] and m['permissions']==[],'fixture not inert declarative')
    return raw
def digest_manifest(raw):
    n=b'manifest.json';return hashbytes(len(n).to_bytes(8,'big')+n+len(raw).to_bytes(8,'big')+raw)
def validate_registry(value,expected,raws,dev=True):
    need(set(value)=={'schemaVersion','developerMode','packages'} and value['schemaVersion']==1 and value['developerMode'] is dev and len(value['packages'])==len(expected),'wrong actual registry mode/package count')
    seen={}
    for row in value['packages']:
        need(set(row)=={'snapshot','enabledForAppVersion'},'unexpected source/executable registry data')
        snapshot=row['snapshot'];id=json.loads(snapshot['manifestJson'])['id']
        need(id not in seen and id in expected,'wrong/duplicate installed plugin')
        raw=raws[id]
        need(snapshot=={'manifestJson':raw.decode('utf8'),'docs':{},'digest':digest_manifest(raw)} and row['enabledForAppVersion']==(VERSION if expected[id] else None),'actual exact snapshot/enable state mismatch')
        seen[id]=row
    need(set(seen)==set(expected),'missing exact installed package')
def git(repo,*args):
    need(args[0] in {'rev-parse','status','ls-files','for-each-ref','remote'},'only read-only Git oracle allowed after fixture seed')
    return subprocess.check_output(['git','--no-optional-locks','-C',str(repo),*args],text=True,timeout=20).strip()
def repo_state(repo):
    return {'head':git(repo,'rev-parse','HEAD'),'branch':git(repo,'rev-parse','--abbrev-ref','HEAD'),'refs':git(repo,'for-each-ref','--format=%(refname) %(objectname)'),'index':git(repo,'ls-files','--stage'),'status':git(repo,'status','--porcelain=v1'),'fileSha256':filehash(regular(repo/'fixture.txt')),'remotes':git(repo,'remote')}
def provider_state(profile):
    s=jsonread(profile/'settings.json')['settings']
    return {k:s.get(k) for k in ('ai','reviewAi','hideAi','agent','agentProvider','agentHarness')}
def provider_quiescence(profile):
    deadline=time.monotonic()+30;last=None;since=None
    while time.monotonic()<deadline:
        now=time.monotonic();current=provider_state(profile)
        if current!=last:since=now;last=current
        if now-since>=3:return current
        time.sleep(.25)
    raise ValueError('provider settings did not settle before plugin UI actions')
def seed():
    root,repo,profile,out,target=context()
    need(not list(profile.iterdir()),'profile not fresh')
    raws={}
    for id,(name,mount,_) in FIXTURES.items():
        raw=fixture_raw(id,Path(mount));folder=root/name;folder.mkdir(mode=0o700)
        (folder/'manifest.json').write_bytes(raw);raws[id]=hashbytes(raw)
    write(profile/'settings.json',{'settings':{'recentRepos':[{'path':str(repo),'name':repo.name,'lastOpenedAt':'2026-12-25T00:00:00Z'}],'analyticsEnabled':False,'recordReplay':False,'seenAnalyticsNotice':True,'autoCheckUpdates':False,'autoFetch':False,'closeToTray':False,'theme':'light','uiLanguage':'en','hideAi':False}})
    state=repo_state(repo);need(state['remotes']=='' and state['status']=='' and state['branch']=='FixtureReview','wrong local fixture')
    write(out/'plugin-ui-seed.json',{'repository':state,'fixtureDigests':raws,'noProviderConfiguredByFixture':True,'stableProfileAbsent':True})
    print(target)
def wait_state(expected,phase,root,profile,out,dev=True):
    raws={id:fixture_raw(id,root/name/'manifest.json') for id,(name,_,_) in FIXTURES.items()}
    reg=profile/'extensions-v1'/'registry.json'
    deadline=time.monotonic()+25;reason=''
    while time.monotonic()<deadline:
        need(not (root/'data'/STABLE).exists(),'stable profile created unexpectedly')
        try:
            raw=regular(reg).read_bytes();v=json.loads(raw);validate_registry(v,expected,raws,dev)
            write(out/('registry-'+phase+'.json'),{'registry':v,'sha256':hashbytes(raw),'exactPreviewVersion':VERSION,'stableProfileAbsent':True});return
        except (OSError,ValueError,KeyError) as e:reason=str(e);time.sleep(.2)
    raise ValueError('Actual GUI registry phase not observed: '+phase+': '+reason)
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
def driver(out,phase):
    from ui_driver import ExternalUIDriver
    evidence=out/phase;evidence.mkdir(mode=0o755);evidence.chmod(0o755) # synthetic evidence only; hosted uploader must read
    return ExternalUIDriver(os.environ['GE_UI_WINDOW_ID'],os.environ['GE_UI_PID'],os.environ['GE_UI_EXE'],evidence,'preview-v2-plugin-ui')
def settings_ext(d):
    d.keys('ctrl+comma')
    # Exact visible rail anchor proved in previous V2 actual run; scope avoids
    # duplicate body/title and never guesses a control coordinate.
    w,h=d.geometry();a=d.expect_text('Appearance',region=(0,0,w//3,h))
    rail=(0,0,min(w//3,a[2]+38),h)
    d.click_text('Extensions',region=rail)
    d.expect_text('Extension platform');d.expect_text('Install from folder')
def click_developer(d):
    from diff_ax import AccessibilityObserver,Unavailable
    roles=('switch','toggle button','check box')
    try:
        a=AccessibilityObserver(d);a.find('Developer mode',roles,timeout=4,positive=('ENABLED','SENSITIVE'))
    except Unavailable as e:
        # Explicit visible HTML label associated with real switch (not an
        # inferred icon position). The actual persisted registry decides.
        w,h=d.geometry();d.click_text('Developer mode',region=(w//6,0,w,h))
        return {'modality':'actual visible associated label + X11 click; no AX assertion','axUnavailable':str(e)}
    return {'modality':'actual AX exact control + X11', 'target':a.click('Developer mode',roles)}
def exact_chooser_clipboard(actual,folder,sentinel):
    need(isinstance(actual,bytes) and actual!=sentinel and actual==str(folder).encode('utf8'),'native chooser selection does not equal exact private fixture path')
def exact_footer_tokens(left,right):
    # Tesseract may include border glyphs, which are not control labels.
    # Match exactly one individual visible label in each crop, no fuzzy,
    # case-folding, or arbitrary alternate button.
    need(left.split().count('Cancel')==1 and not any(x in left.split() for x in ('Open','Select','Choose')),'Exact left GTK Cancel control not observed')
    valid=[x for x in right.split() if x in ('Open','Select','Choose')]
    need(len(valid)==1 and 'Cancel' not in right.split(),'Exact right GTK folder action not observed')
    return {'cancel':'Cancel','confirm':valid[0]}
def footer_control_crops(screenshot):
    """OCR only the actual owned GTK chooser's footer buttons.
    Normalized geometry from authenticated #128 screenshot 1096x822
    (left 90x40+910+780, right 90x40+1000+780). No coordinate clicks.
    """
    size=subprocess.check_output(['identify','-format','%w %h',str(screenshot)],text=True,timeout=15)
    w,h=map(int,size.split())
    need(w>=400 and h>=200,'invalid actual chooser dimensions')
    width=round(w*90/1096);x=w-round(w*186/1096);y=h-round(h*42/822);height=round(h*40/822)
    crops=[]
    for name,x0 in [('cancel',x),('confirm',x+width)]:
        need(0<=x0<x0+width<=w and 0<=y<y+height<=h,'footer crop outside actual screenshot')
        geometry=f'{width}x{height}+{x0}+{y}'
        path=screenshot.with_name(screenshot.stem+'-footer-'+name+'.png')
        need(not path.exists(),'duplicate footer evidence')
        subprocess.run(['convert',str(screenshot),'-crop',geometry,'+repage','-resize','400%',str(path)],check=True,timeout=15)
        ocr=subprocess.check_output(['tesseract',str(path),'stdout','--psm','7'],text=True,stderr=subprocess.DEVNULL,timeout=15)
        path.with_suffix('.txt').write_text(ocr)
        crops.append({'file':path.name,'sha256':filehash(path),'geometry':geometry,'ocr':ocr})
    return {'actualDimensions':[w,h],'crops':crops}
def native_extension_picker(d,root,folder):
    """Exact active owned GTK dialog; actual native selection clipboard readback.
    No injected UI state/DOM, clipboard paste or fuzzy OCR.
    """
    def cmd(*args):return subprocess.check_output(args,text=True,timeout=15).strip()
    title='Choose extension directory';dialog=None;deadline=time.monotonic()+15
    while time.monotonic()<deadline:
        active=int(cmd('xdotool','getactivewindow'))
        if active!=d.window_id:dialog=active;break
        time.sleep(.2)
    need(dialog is not None,'Native chooser did not become active')
    def verify():
        need(Path(f'/proc/{d.pid}/exe').resolve(strict=True)==d.exe and int(cmd('xdotool','getactivewindow'))==dialog and int(cmd('xdotool','getwindowpid',str(dialog)))==d.pid and cmd('xdotool','getwindowname',str(dialog))==title,'Native chooser exact owner, foreground or title changed')
    def key(*keys):
        verify();subprocess.run(['xdotool','key','--clearmodifiers',*keys],check=True,timeout=15)
    def capture(suffix):
        verify();p=d.evidence/f'{d.index:04d}-native-dialog-{dialog}-{suffix}.png';need(not p.exists(),'duplicate actual chooser evidence')
        subprocess.run(['import','-window',str(dialog),str(p)],check=True,timeout=15)
        need(p.is_file() and p.stat().st_size>0,'no actual dialog screenshot')
        ocr=subprocess.check_output(['tesseract',str(p),'stdout','--psm','11'],text=True,stderr=subprocess.DEVNULL,timeout=15)
        p.with_suffix('.txt').write_text(ocr)
        return {'name':p.name,'sha256':filehash(p),'ocr':p.with_suffix('.txt').name},ocr
    initial,text=capture('initial')
    verify()
    footer=footer_control_crops(d.evidence/initial['name'])
    verify()
    # Preserve both exact crop/raw text even on failure, then require controls.
    write(d.evidence/f'{d.index:04d}-native-dialog-{dialog}-footer.json',footer)
    labels=exact_footer_tokens(*(x['ocr'] for x in footer['crops']))
    need(folder.resolve(strict=True)==folder and root in folder.parents and folder.is_dir(),'private folder outside fixture')
    # Prime clipboard with a DIFFERENT inert sentinel, never with the desired
    # path. Ctrl+C must replace it via the actual native focused entry.
    sentinel=('GE_PRIVATE_CHOOSER_SENTINEL_'+str(d.pid)+'_'+str(d.index)).encode('utf8')
    verify();subprocess.run(['xclip','-selection','clipboard','-in'],input=sentinel,check=True,timeout=15)
    need(subprocess.check_output(['xclip','-selection','clipboard','-out'],timeout=15)==sentinel,'clipboard sentinel not established')
    key('ctrl+l');verify()
    subprocess.run(['xdotool','type','--clearmodifiers','--',str(folder)],check=True,timeout=15)
    typed,_=capture('typed');key('ctrl+a','ctrl+c');verify()
    deadline=time.monotonic()+4;actual=sentinel
    while time.monotonic()<deadline:
        verify();actual=subprocess.check_output(['xclip','-selection','clipboard','-out'],timeout=15)
        if actual!=sentinel:break
        time.sleep(.1)
    selected,_=capture('selected')
    write(d.evidence/f'{d.index:04d}-native-dialog-{dialog}-readback.json',{'exactPath':str(folder),'actualSelectedTextSha256':hashbytes(actual),'actualSelectedTextBytes':len(actual),'matchesExactPath':actual==str(folder).encode('utf8'),'differentFromSentinel':actual!=sentinel,'dialog':dialog,'ownerPid':d.pid,'actualSource':'native Ctrl+A Ctrl+C; read clipboard only'})
    exact_chooser_clipboard(actual,folder,sentinel)
    key('Return');time.sleep(.7);receipts=[initial,typed,selected]
    if int(cmd('xdotool','getactivewindow'))==dialog:
        entered,ocr=capture('entered');receipts.append(entered)
        need(folder.name in ocr.split(),'Second chooser confirmation lacks exact visible folder')
        key('Return')
    deadline=time.monotonic()+15
    while time.monotonic()<deadline:
        if int(cmd('xdotool','getactivewindow'))==d.window_id:break
        time.sleep(.2)
    d.verify()
    return {'screenshots':receipts,'exactFooterLabels':labels,'footer':footer,'exactReadbackSha256':hashbytes(actual),'exactReadbackBytes':len(actual),'ownerPid':d.pid,'dialog':dialog}
def install(d,id,root,profile,out,current):
    name=FIXTURES[id][0]
    d.click_text('Install from folder')
    receipt=native_extension_picker(d,root,root/name)
    d.expect_text('Review extension before installing')
    d.click_text('Install disabled')
    current[id]=False;wait_state(current,name+'-disabled',root,profile,out)
    d.expect_text(id)
    d.click_text('Enable')
    current[id]=True;wait_state(current,name+'-enabled',root,profile,out)
    d.screenshot(name+'-enabled');return receipt
def open_repo(d):
    d.open_repositories()
    d.expect_text('All worktrees');d.click_text('FixtureRepo');d.expect_text('Changes')
def dashboard(d):
    open_repo(d);d.click_text('Extensions')
    d.expect_text('Repository extensions')
    d.expect_text('Project guide');d.expect_text('Review policy')
    d.expect_text('Runtime status')
    d.screenshot('actual-static-dashboard')
def records(value):
    if isinstance(value,dict):
        yield value
        for v in value.values():yield from records(v)
    elif isinstance(value,list):
        for v in value:yield from records(v)
def local_pr(d,profile):
    open_repo(d);d.keys('ctrl+k');d.type_text('Create local pull request');d.click_text('Create local pull request')
    d.expect_text('New local pull request');d.expect_text('1 commit to merge.')
    d.click_text('Summarize the change');d.type_text(TITLE);d.click_text('Create local PR')
    deadline=time.monotonic()+25;row=None
    while time.monotonic()<deadline:
        try:
            rows=[r for r in records(jsonread(profile/'local-prs.json')) if r.get('title')==TITLE and r.get('head')=='FixtureReview' and r.get('base')=='main']
            need(len(rows)<=1,'duplicate actual local PR')
            if rows:row=rows[0];break
        except OSError:pass
        time.sleep(.2)
    need(row is not None and row['status']=='open' and row['comments']==[],'actual local PR identity wrong')
    d.expect_text(TITLE);d.click_text('Review');d.expect_text('Quick Run');d.expect_text('Extension review profiles');d.expect_text('Use profile')
    # Exact source LocalPrView supplies no comparisonKey. A real disabled AX
    # node is useful if available; otherwise do not pretend OCR proves state.
    from diff_ax import AccessibilityObserver,Unavailable
    try:
        a=AccessibilityObserver(d);observation=a.expect('Use profile',('push button','button'),negative=('ENABLED',))
    except Unavailable as e:observation={'actualVisibleText':True,'disabledAxUnverified':str(e)}
    d.screenshot('actual-local-review-profile-discoverable')
    return {'localPrId':row['id'],'extensionProfileVisible':True,'localProfileUseNotClaimed':True,'knownSourceGap':'LocalPrView omits immutable comparisonKey required by reviewProfileScope','actualDisabledObservation':observation,'remoteMrNotTested':True}
def exact_no_review(profile):
    p=profile/'pr-reviews.json'
    if p.exists():
        need(not any(r.get('kind')=='local' and isinstance(r.get('text'),str) and r['text'] for r in records(jsonread(p))),'unexpected local provider review run')
def inspect_baseline(repo,profile,out):
    need(repo_state(repo)==jsonread(out/'plugin-ui-seed.json')['repository'],'fixture Git state changed')
    need(provider_state(profile)==jsonread(out/'provider-baseline.json'),'existing provider settings changed')
    exact_no_review(profile)
def first():
    root,repo,profile,out,_=context();d=driver(out,'install-use')
    d.wait_ready();write(out/'provider-baseline.json',provider_quiescence(profile))
    settings_ext(d);receipt=click_developer(d);wait_state({},'developer-on',root,profile,out)
    current={};receipts={}
    for id in FIXTURES:receipts[id]=install(d,id,root,profile,out,current)
    dashboard(d);review=local_pr(d,profile)
    inspect_baseline(repo,profile,out)
    write(out/'actual-install-use.json',{'developer':receipt,'pickers':receipts,'dashboardRendered':True,'review':review,'providerSettingsUnchanged':True,'noLocalReviewResult':True,'repositoryUnchanged':True})
def restart_remove():
    root,repo,profile,out,_=context();d=driver(out,'restart-remove')
    d.wait_ready();current={id:True for id in FIXTURES};wait_state(current,'both-after-restart',root,profile,out)
    dashboard(d);settings_ext(d)
    # Registry sorts IDs. Each explicit disable/uninstall is checked against
    # exact package identity before another action, never optimistic state.
    for id,(name,_,_) in FIXTURES.items():
        d.expect_text(id);d.click_text('Disable');current[id]=False;wait_state(current,name+'-revoked',root,profile,out)
        d.click_text('Uninstall');title=d.expect_text('Uninstall extension?')
        w,h=d.geometry();region=(max(0,title[0]-40),title[3],min(w,title[2]+260),min(h,title[3]+260))
        d.click_text('Uninstall',region=region)
        del current[id];wait_state(current,name+'-uninstalled',root,profile,out)
    d.expect_text('No extensions installed')
    open_repo(d)
    w,h=d.geometry()
    for _ in range(3):
        need(not d._observe('Extensions',(0,0,w,h)),'removed dashboard still visible')
        time.sleep(.2)
    inspect_baseline(repo,profile,out)
    write(out/'actual-restart-removal.json',{'bothEnabledAfterRestart':True,'dashboardAgainRendered':True,'bothExplicitlyDisabledAndUninstalled':True,'dashboardTabAbsentAfterRemoval':True,'providerSettingsUnchanged':True,'noLocalReviewResult':True,'repositoryUnchanged':True,'stableProfileAbsent':True,'noWorkerExecutionClaim':True})
if __name__=='__main__':
    op=sys.argv[1]
    if op=='seed':seed()
    elif op=='install-use':first()
    elif op=='restart-remove':restart_remove()
    else:raise ValueError('wrong exact operation')
