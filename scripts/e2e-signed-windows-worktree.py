"""Independent read-only Git oracle and non-admitting native worktree receipts."""
import hashlib,importlib.util,json,math,ntpath,os,pathlib,re,shutil,subprocess,sys
P=pathlib.Path
spec=importlib.util.spec_from_file_location('restart',P(__file__).with_name('e2e-signed-winmac-open-restart-proof.py'))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
NAMES=('FixtureRepo','FixtureBeta','FixtureLinkedAlpha','FixtureLinkedBeta')
BRANCH='FixtureWorktree';FILE='fixture.txt'
BYTES=(b'synthetic signed restart fixture\n',b'synthetic independent beta fixture\n')
def need(ok,msg):
    if not ok:raise ValueError(msg)
def norm(s):return ntpath.normcase(ntpath.normpath(s))
def sha(b):return hashlib.sha256(b).hexdigest()
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
def tree(b):
    entry=b'100644 '+FILE.encode()+b'\0'+bytes.fromhex(blob(b));return hashlib.sha1(b'tree '+str(len(entry)).encode()+b'\0'+entry).hexdigest()
def expected_pair(name):return (NAMES[0],NAMES[2],BYTES[0]) if name in (NAMES[0],NAMES[2]) else (NAMES[1],NAMES[3],BYTES[1])
def check_root(root):
    need(isinstance(root,str) and re.fullmatch(r'[A-Za-z]:[\\/].+[\\/]ge-signed-win-ui-[a-f0-9]{32}',root) and norm(root)==norm(ntpath.abspath(root)),'nonprivate fixture root')
def validate_git(rows,root):
    check_root(root);need(set(rows)==set(NAMES),'wrong exact checkout roster')
    for name,s in rows.items():
        owner,linked,b=expected_pair(name);common=ntpath.join(root,owner,'.git');is_link=name==linked
        need(set(s)=={'root','common','gitdir','head','tree','branch','status','remotes','history','refs','index','trackedSha256','worktrees'},'wrong Git snapshot schema')
        need(norm(s['root'])==norm(ntpath.join(root,name)) and norm(s['common'])==norm(common) and norm(s['gitdir'])==norm(ntpath.join(common,'worktrees',linked) if is_link else common),'wrong worktree ownership')
        need(s['branch']==(BRANCH if is_link else 'main') and s['status']==s['remotes']=='' and s['history']=='1' and re.fullmatch('[a-f0-9]{40}',s['head']) and s['tree']==tree(b) and s['trackedSha256']==sha(b) and s['index']==f'100644 {blob(b)} 0\t{FILE}','wrong fixture Git objects or clean state')
        need(set(s['refs'].splitlines())=={f'{s["head"]} refs/heads/main',f'{s["head"]} refs/heads/{BRANCH}'},'wrong exact same-branch refs')
        w=s['worktrees'];need(isinstance(w,list) and len(w)==2 and all(set(x)=={'path','head','branch'} for x in w),'wrong worktree inventory')
        need({(norm(x['path']),x['head'],x['branch']) for x in w}=={(norm(ntpath.join(root,owner)),s['head'],'refs/heads/main'),(norm(ntpath.join(root,linked)),s['head'],'refs/heads/'+BRANCH)},'wrong exact linked worktree inventory')
        need(s['head']==rows[owner]['head']==rows[linked]['head'],'linked and primary HEAD mismatch')
    need(rows[NAMES[0]]['head']!=rows[NAMES[1]]['head'] and rows[NAMES[0]]['common']!=rows[NAMES[1]]['common'],'same-branch other repo not distinct')
def snapshot(root):
    need(os.name=='nt' and os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('RUNNER_ENVIRONMENT')=='github-hosted' and os.environ.get('RUNNER_OS')=='Windows' and os.environ.get('GITHUB_REF')=='refs/heads/test/e2e-signed-windows-core-matrix' and os.environ.get('GE_SIGNED_NATIVE_UI')=='core-worktree-repo' and os.environ.get('GIT_ALLOW_PROTOCOL')=='file' and os.environ.get('GIT_CONFIG_NOSYSTEM')=='1','wrong native Git oracle route')
    root=P(root).resolve(strict=True);temp=P(os.environ['RUNNER_TEMP']).resolve(strict=True);check_root(str(root));need(root.parent==temp and not root.is_symlink() and not root.is_junction(),'wrong fixture parent')
    exe=shutil.which('git');need(exe,'Git missing')
    rows={}
    for name in NAMES:
        p=root/name;need(p.resolve(strict=True)==p and p.is_dir() and not p.is_symlink() and not p.is_junction(),'aliased checkout')
        owner,linked,b=expected_pair(name);main=root/owner/'.git';actual=main if name==owner else main/'worktrees'/linked
        for item in (main,actual,p/'.git',p/FILE):
            need(item.resolve(strict=True)==item and not item.is_symlink() and not item.is_junction(),'aliased fixed Git item')
        def g(*args):return subprocess.check_output([exe,'--no-optional-locks','-C',str(p),*args],timeout=15)
        def t(*args):return g(*args).decode('utf8').rstrip('\r\n')
        need((p/FILE).read_bytes()==g('show','HEAD:'+FILE)==g('show',':'+FILE)==b and g('stash','list')==b'','unexpected tracked bytes/stash')
        raw=t('worktree','list','--porcelain');blocks=raw.split('\n\n');worktrees=[]
        for block in blocks:
            lines=block.splitlines();need(len(lines)==3 and lines[0].startswith('worktree ') and lines[1].startswith('HEAD ') and lines[2].startswith('branch '),'unreviewed worktree inventory')
            worktrees.append({'path':lines[0][9:],'head':lines[1][5:],'branch':lines[2][7:]})
        rows[name]={'root':t('rev-parse','--show-toplevel'),'common':t('rev-parse','--path-format=absolute','--git-common-dir'),'gitdir':t('rev-parse','--absolute-git-dir'),'head':t('rev-parse','HEAD'),'tree':t('rev-parse','HEAD^{tree}'),'branch':t('branch','--show-current'),'status':t('status','--porcelain=v1','--untracked-files=all'),'remotes':t('remote'),'history':t('rev-list','--count','HEAD'),'refs':t('show-ref'),'index':t('ls-files','--stage'),'trackedSha256':sha(b),'worktrees':worktrees}
    validate_git(rows,str(root));return rows
def verify_receipts(out):
    def read(n):return r.read(out/n)
    base=read('wt-baseline.json');root=base['root'];git=base['git'];validate_git(git,root)
    need(base['registration']==[] and base['nativeShellVerb']=='"'+ntpath.join(root,'installed','gitdesktop-flowforever.exe')+'" --open-folder "%1\\."','wrong actual native shell registration')
    first=read('wt-first.json');second=read('wt-second.json');exit=read('wt-exit.json');cleanup=read('wt-cleanup.json')
    for rec in (first,second,exit):need(rec['actualGit']==git,'protected Git changed across actual journey')
    def registrations(rows,names):
        need(isinstance(rows,list) and len(rows)==len(names) and {(x['name'],norm(x['path'])) for x in rows}=={(x,norm(ntpath.join(root,x))) for x in names},'wrong exact actual registration list')
    registrations(first['registration'],NAMES[:1]);registrations(second['registration'],NAMES[:2]);need(exit['registration']==second['registration'],'registration changed on close')
    a,b=first['runtime'],second['runtime'];package=read('native-ui-package-proof.json');asset_name,asset_size,asset_digest=r.SLOTS['windows'];producer=r.PRODUCERS['windows']
    need(package['platform']=='windows' and package['version']=='0.15.111' and package['releaseCommit']==r.BASE and package['asset']=={'name':asset_name,'bytes':asset_size,'digest':asset_digest} and tuple(package['producer'][k] for k in ('jobId','artifactId','metadataSize','sha256'))==producer,'wrong signed package')
    for runtime in (a,b):
        need(runtime['platform']=='windows' and runtime['version']=='0.15.111' and runtime['packageUnchanged'] is True and runtime['sourceAssetSha256']==asset_digest[7:] and re.fullmatch('[a-f0-9]{64}',runtime['exeSha256']) and norm(runtime['exe'])==norm(ntpath.join(root,'installed','gitdesktop-flowforever.exe')) and r.positive(runtime['pid']) and r.positive(runtime['window']) and runtime['start'] and runtime['webviewDescendantIds'],'wrong actual native signed runtime')
    need(a['pid']!=b['pid'] and a['start']!=b['start'] and a['exeSha256']==b['exeSha256'] and a['profile']==b['profile'] and exit['runtime']==b and exit['signedAssetUnchanged'] is True and exit['baselineAdmission'] is False,'wrong actual separate native app lifetime')
    display=read('wt-desktop-before.json');restore=read('wt-desktop-after.json');wide=read('wt-window-widen.json')
    active_desk=display['desktop']
    need(display==restore and set(display)=={'desktop','monitorCount','noDisplayChange','baselineAdmission'} and display['monitorCount']==1 and display['noDisplayChange'] is True and display['baselineAdmission'] is False and r.win_positive(active_desk),'actual unchanged hosted desktop not established')
    def inside(inner,outer):
        return r.win_positive(inner) and outer['left']<=inner['left']<inner['right']<=outer['right'] and outer['top']<=inner['top']<inner['bottom']<=outer['bottom']
    old=read('wt-beta-window-frame-after.json')
    need(set(wide)=={'pid','window','start','before','after','desktop','work','requested','once','baselineAdmission'} and wide['pid']==b['pid'] and wide['window']==b['window'] and wide['start']==b['start'] and wide['once'] is True and wide['baselineAdmission'] is False and wide['desktop']==active_desk and old['pid']==b['pid'] and old['hwnd']==b['window'] and wide['before']==old['afterVisible'] and inside(wide['before'],active_desk) and inside(wide['work'],active_desk) and inside(wide['after'],wide['work']),'wrong exact owned window resize')
    w=wide['work'];f=wide['after'];request=wide['requested']
    need(request=={'left':w['left']+2,'top':w['top']+2,'width':w['right']-w['left']-4,'height':w['bottom']-w['top']-4} and request['width']>=1000 and request['height']>=680 and f['right']-f['left']>=wide['before']['right']-wide['before']['left']+12 and f['bottom']-f['top']>=wide['before']['bottom']-wide['before']['top'],'insufficient exact wide owned frame')
    def normal(ex,runtime):
        need(ex=={'pid':runtime['pid'],'window':runtime['window'],'normalRequest':'CloseMainWindow','exitCode':0,'exactPidAbsent':True,'exactWindowAbsent':True,'ownedInstanceAbsent':True,'forcedTermination':False},'wrong exact normal close')
    normal(first['exit'],a);normal(exit['exit'],b)
    def owned(c,rt,role,enabled=True):
        need(c['pid']==rt['pid'] and c['window']==rt['window'] and c['uiaPid'] in rt['webviewDescendantIds'] and c['role']==role and c.get('enabled',True) is enabled and isinstance(c['runtimeId'],list) and 0<len(c['runtimeId'])<=32 and all(type(x) is int for x in c['runtimeId']) and len(c['bounds'])==4 and c['bounds'][0]<c['bounds'][2] and c['bounds'][1]<c['bounds'][3],'wrong actual native control identity')
    def selected(s,rt,name,phase):
        owned(s,rt,'ControlType.TabItem');need(s['id']==r.ids(ntpath.join(root,name),'windows')['tab'] and s['foregroundOwned'] is s['nativeAccessibility'] is s['selected'] is True and s['screenshot']==phase+'-selected.png' and r.png(out/s['screenshot'])['sha256']==s['screenshotSha256'],'wrong actual selected checkout')
    selected(first['selected'],a,NAMES[0],'wt-primary-alpha');selected(second['selected'],b,NAMES[1],'wt-primary-beta')
    expected=[('first-normal-close',a),('wt-alpha-repositories',b),('wt-alpha-manage',b),('wt-alpha-open',b),('wt-alpha-selected',b),('wt-beta-all',b),('wt-beta-open',b),('wt-beta-selected',b),('restored-normal-close',b)]
    fp=out/'restart-window-rosters.jsonl';need(fp.is_file() and not fp.is_symlink() and fp.resolve(strict=True)==fp and fp.stat().st_size<=4_000_000,'missing raw native roster')
    rows=[json.loads(x) for x in fp.read_text(encoding='utf-8-sig').splitlines()];need(len(rows)==len(expected),'wrong native action roster count');frames={}
    for row,(stage,rt) in zip(rows,expected):
        desk=r.win_rect(row['desktop']);windows=row['windows'];kinds=[r.win_classify(w,desk) for w in windows];possible=[w['hwnd'] for w,k in zip(windows,kinds) if k in ('onscreen','unknown')]
        need(row['stage']==stage and row['pid']==rt['pid'] and row['expectedHwnd']==rt['window'] and r.win_positive(desk) and 0<len(windows)<=128 and len({w['hwnd'] for w in windows})==len(windows) and all(w['pid']==rt['pid'] and w['classification']==k for w,k in zip(windows,kinds)) and possible==row['possibleOnscreen']==[rt['window']] and all(kinds.count(k)<=1 for k in ('proven-helper-single-instance','proven-helper-tao-event-target')),'foreign or extra actual native HWND')
        frames[stage]=next(w['frame'] for w in windows if w['hwnd']==rt['window'] and w['classification']=='onscreen')
        need(desk==active_desk and (rt==a or frames[stage]==wide['after']),'actual native roster desktop or wide owned window drift')
    def within(c,stage):
        f=frames[stage];x,y,X,Y=c['bounds'];need(f['left']<=x<X<=f['right'] and f['top']<=y<Y<=f['bottom'],'native action outside owned frame')
    for phase,label,id,op,role in [('alpha-repositories','Repositories','work-tab-repositories','SelectionItemPattern','ControlType.TabItem'),('alpha-manage','Manage all worktrees',None,'InvokePattern','ControlType.Button'),('beta-all','Worktrees','work-tab-all-worktrees','SelectionItemPattern','ControlType.TabItem')]:
        loc=read('wt-'+phase+'-locator.json');act=read('wt-'+phase+'-action.json');owned(loc,b,role);within(loc,'wt-'+phase);need(loc['name']==label and (id is None or loc['id']==id) and act=={'control':loc,'operation':op,'once':True,'noFallback':True},'wrong one-shot native navigation')
    for phase,linked in [('alpha',NAMES[2]),('beta',NAMES[3])]:
        loc=read('wt-'+phase+'-row-locator.json');act=read('wt-'+phase+'-row-action.json');need(act=={**loc,'operation':'InvokePattern','once':True,'noFallback':True} and loc['target']==linked and len(loc['rows'])==2 and {w['linked'] for w in loc['rows']}==set(NAMES[2:]),'same-branch target ambiguous or changed')
        need(loc['actualGit']==git and loc['registration']==second['registration'] and loc['sourceMappingScope']=='frozen-all-worktrees-entry-to-exact-private-git-row','exact independent row Git/registration mapping absent')
        shot=loc['pathScreenshot'];need(shot['file']=='wt-'+phase+'-rows.png' and r.png(out/shot['file'])['sha256']==shot['sha256'],'actual row screenshot absent')
        rowids=set();controls=set();allleaves=set()
        for w in loc['rows']:
            owner,target,_=expected_pair(w['linked']);need(w['owner']==owner and w['branch']==BRANCH and w['kind']=='Linked' and w['ownerCount']==w['branchCount']==w['linkedCount']==1 and type(w['ancestorDepth']) is int and 1<=w['ancestorDepth']<=60 and isinstance(w['pathParts'],list) and w['pathClass'] in ('exact-split','exact-full','native-pattern-exact','source-git-unique'),'wrong exact linked row path/owner')
            owned(w['row'],b,'ControlType.ListItem')
            frame=frames['wt-'+phase+'-open'];l,t,R,B=w['row']['bounds']
            need(all(type(v) in (int,float) and math.isfinite(v) for v in (l,t,R,B)) and frame['left']<=l<frame['right'] and frame['top']<=t<B<=frame['bottom'] and (R<=frame['right'] or (R-l==1072 and 0<R-frame['right']<=128)),'wrong structural row-only right clipping')
            visible=[l,t,min(R,frame['right']),B];need(w['rowVisibleIntersection']==visible,'wrong computed visible row intersection')
            def inside_visible(c):
                x,y,X,Y=c['bounds'];need(visible[0]<=x<X<=visible[2] and visible[1]<=y<Y<=visible[3],'native action/text outside exact visible row intersection')
            leaves=w['textLeaves'];need(isinstance(leaves,list) and 1<=len(leaves)<=30,'missing bounded native text roster')
            texts=[]
            for leaf in leaves:
                need(set(leaf)=={'control','ancestorChain'},'wrong native text receipt');c=leaf['control'];need(type(c['enabled']) is bool,'wrong native text enabled state');owned(c,b,'ControlType.Text',c['enabled']);within(c,'wt-'+phase+'-open')
                rid=tuple(c['runtimeId']);need(rid not in allleaves and rid not in (tuple(w['row']['runtimeId']),tuple(w['control']['runtimeId'])),'duplicate/cross-row native text identity');allleaves.add(rid)
                need(isinstance(c['name'],str) and len(c['name'])<=1024,'invalid bounded native row text');texts.append(c['name'])
                chain=leaf['ancestorChain'];need(isinstance(chain,list) and 1<=len(chain)<=60,'missing native text ancestor chain');keys=[]
                for ancestor in chain:
                    need(set(ancestor)=={'uiaPid','role','runtimeId'} and ancestor['uiaPid'] in b['webviewDescendantIds'] and isinstance(ancestor['runtimeId'],list) and 0<len(ancestor['runtimeId'])<=32 and all(type(x) is int for x in ancestor['runtimeId']) and re.fullmatch(r'ControlType\.[A-Za-z]{1,40}',ancestor['role']),'foreign native text ancestor');keys.append(tuple(ancestor['runtimeId']))
                need(len(set(keys))==len(keys) and rid not in keys and all(x['role']!='ControlType.ListItem' for x in chain[:-1]) and chain[-1]=={k:w['row'][k] for k in ('uiaPid','role','runtimeId')},'native text belongs to different row')
                inside_visible(c)
            otherowner=NAMES[1] if owner==NAMES[0] else NAMES[0];otherlinked=NAMES[3] if target==NAMES[2] else NAMES[2]
            need(texts.count(owner)==texts.count(BRANCH)==texts.count('Linked')==1 and not any(text.lower()==otherowner.lower() or otherlinked.lower() in text.lower() for text in texts),'native row owner/branch/linked ambiguity')
            dirs=[x for x in texts if x.replace('/','\\').lower()==root.replace('/','\\').lower()];tails=[x for x in texts if x.replace('/','\\')=='\\'+target];full=[x for x in texts if x.replace('/','\\').lower()==ntpath.join(root,target).lower()]
            patterns=w['patternEvidence'];need(isinstance(patterns,list) and 1<=len(patterns)<=3 and patterns[0]['kind']=='row-name' and len({x['kind'] for x in patterns})==len(patterns),'wrong native row aggregate roster')
            for x in patterns:
                need(set(x)=={'kind','length','exact','pathLike'} and x['kind'] in ('row-name','text-pattern','value-pattern') and type(x['length']) is int and 0<=x['length']<=1024 and type(x['exact']) is type(x['pathLike']) is bool and (not x['exact'] or x['pathLike']) and (not x['pathLike'] or x['exact']),'contradictory native aggregate path')
            m=w['sourceMapping'];need(m=={'owner':owner,'repoPath':git[owner]['root'],'commonDir':git[owner]['common'],'linkedCheckout':git[target]['root'],'branch':BRANCH} and norm(m['linkedCheckout'])==norm(ntpath.join(root,target)) and norm(m['commonDir'])==norm(git[target]['common']),'wrong exact source/Git linked checkout mapping')
            if w['pathClass']=='exact-split':
                need(dirs+tails==w['pathParts'] and len(dirs)==len(tails)==1 and not full,'raw native split path mismatch')
            elif w['pathClass']=='exact-full':
                need(full==w['pathParts'] and len(full)==1 and not dirs and not tails,'raw native full path mismatch')
            else:
                leaf_path_like=any('/' in x or '\\' in x or any(n.lower() in x.lower() for n in NAMES[2:]) or ntpath.basename(root).lower() in x.lower() or '…' in x or '...' in x for x in texts)
                need(not leaf_path_like and not dirs and not tails and not full,'source mapping cannot ignore exposed/contradictory native path')
                if w['pathClass']=='native-pattern-exact':
                    need(any(x['exact'] for x in patterns) and len(w['pathParts'])==1 and norm(w['pathParts'][0])==norm(m['linkedCheckout']),'wrong native aggregate path proof')
                else:
                    need(not any(x['exact'] or x['pathLike'] for x in patterns) and w['pathParts']==[],'source mapping cannot claim or ignore native path')

            own=w['control']['enabled'];need(type(own) is bool and (not own or w['invokeAvailable'] is True) and (w['linked']!=linked or own),'selected row disabled or missing native Invoke');owned(w['row'],b,'ControlType.ListItem');owned(w['control'],b,'ControlType.Button',own)
            chain=w['buttonAncestorChain'];need(isinstance(chain,list) and len(chain)==w['ancestorDepth'],'missing exact button ancestor chain')
            keys=[]
            for ancestor in chain:
                need(set(ancestor)=={'uiaPid','role','runtimeId'} and ancestor['uiaPid'] in b['webviewDescendantIds'] and isinstance(ancestor['runtimeId'],list) and 0<len(ancestor['runtimeId'])<=32 and all(type(x) is int for x in ancestor['runtimeId']) and re.fullmatch(r'ControlType\.[A-Za-z]{1,40}',ancestor['role']),'foreign native button ancestor');keys.append(tuple(ancestor['runtimeId']))
            need(len(set(keys))==len(keys) and tuple(w['control']['runtimeId']) not in keys and all(x['role']!='ControlType.ListItem' for x in chain[:-1]) and chain[-1]=={k:w['row'][k] for k in ('uiaPid','role','runtimeId')},'native button belongs to different row')
            within(w['control'],'wt-'+phase+'-open');inside_visible(w['control']);need(w['control']['name']=='Open worktree' and tuple(w['row']['runtimeId'])!=tuple(w['control']['runtimeId']),'wrong row action');rowids.add(tuple(w['row']['runtimeId']));controls.add(tuple(w['control']['runtimeId']))
        need(len(rowids)==len(controls)==2,'same-branch rows share identity');obs=read('wt-'+phase+'-selected.json');need(obs['actualGit']==git and obs['linked']==linked and obs['baselineAdmission'] is False,'actual Git changed on linked selection');selected(obs['selected'],b,linked,'wt-'+phase);within(obs['selected'],'wt-'+phase+'-selected')
        other=obs['otherSelection'];othername=NAMES[3] if phase=='alpha' else NAMES[2];count=0 if phase=='alpha' else 1
        need(other['id']==r.ids(ntpath.join(root,othername),'windows')['tab'] and other['selected'] is False and other['count']==len(other['controls'])==count,'other same-branch tab improperly selected/opened')
        for c in other['controls']:
            owned(c,b,'ControlType.TabItem');within(c,'wt-'+phase+'-selected');need(c['id']==other['id'] and c['selectionItemIsSelected'] is False,'other exact tab identity or native selection state changed')
    need(cleanup=={'fixtureRemoved':True,'profileRemoved':True,'bundleOrInstallRemoved':True,'noFixtureAppRunning':True,'forcedCleanup':False,'baselineAdmission':False},'exact cleanup absent')
    return {'linkedCheckoutIdentity':True,'sameBranchOtherRepositoryIsolated':True,'bothNativeLinkedOpen':True,'signedAssetSha256':b['sourceAssetSha256'],'gitUnchanged':True,'baselineAdmission':False,'caseAdmitted':False,'worktreeCreationViaUIClaim':False}
if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='snapshot':print(json.dumps(snapshot(sys.argv[2]),sort_keys=True))
    elif len(sys.argv)==3 and sys.argv[1]=='verify':print(json.dumps(verify_receipts(P(sys.argv[2]).resolve(strict=True)),sort_keys=True))
    else:raise SystemExit('exact snapshot or verify only')
