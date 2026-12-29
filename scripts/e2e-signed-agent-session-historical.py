"""Exact signed Linux Agent core #272 only. No functional or provider admission."""
import argparse,ast,hashlib,importlib.util,json,re,struct,subprocess
from pathlib import Path
from urllib.parse import quote
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
h=load('historical',HERE/'e2e-historical-scope-audit.py');s=h.signed
req,sha,parse=h.req,h.sha,h.parse
HEAD='f39151bc84371196bb53b79e520cf946179209c9';TREE='4eb9b9804b86354eb9a4747a32ecf23e16e15a8f'
RUN=52422416475;JOB=162161700262;SCOPE_JOB=162161400420;SKIPPED={162161702610,162161703496}
ARTIFACT=18102098707;SIZE=1226125;DIGEST='72c37fd5432289b47ca13c6f20ac32b3f377218745ecf2791f24ccd3adce1ba9'
NAME=f'nonadmission-signed-package-ui-{RUN}-attempt-1-linux-core-agent-session'
POLICY='signed-agent-session-linux-historical-v1';CORE='core-agent-session'
FILE='test/e2e/catalog/historical-signed-agent-session-proof.json'
PRIOR=ROOT/'docs/quality/baseline/evidence/historical-signature-proof-015110-015111'
PAYLOAD='cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2'
EXE_SHA='47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9'
PRODUCER_NAME=f'nonadmission-signed-package-input-{s.RUN}-attempt-1-linux'
P_JOB,P_ART,P_SIZE,P_DIGEST,*_=s.P['linux'];BRANCH='test/e2e-signed-linux-agent-session'
SOURCE='scripts/e2e-packaged-linux-agent-session.py'
PINS={
 'scripts/e2e-packaged-linux-agent-session.py':'20b0217aebb54b7818d9a1cb7bf75d345198c8d3',
 'scripts/e2e-packaged-linux-agent-session-scope.py':'167bda1247acbadffbf6168bb912c8c6ae6622ce',
 'scripts/e2e-packaged-linux-agent-session.test.py':'0472963ff8301ad35ea8be4475c581c0e8098f76',
 'scripts/e2e-packaged-linux-ui.sh':'9804a89ce6bd3abd239da7a6950d28ace80bcc4c',
 'scripts/e2e-packaged-ax-core.py':'ef6bf2d26424c956ef14443fff88dffcc7f2565d',
 'scripts/e2e-packaged-diff-ax.py':'42355c3757aef8dba8f672ee516f2e0963a8f389',
 '.github/workflows/e2e-regression.yml':'d1e8904559bd0115409bd157900c6f084b245023',
}
NAMES={'actual-app.log','actual-window-identity.json','agent-session-native.json','agent-session-ax-observations.json','agent-session-transcript.json','container-image.txt','core-agent-package.json','download.json','executed-package.json','external-checks.jsonl','external-ui-report.json','extract-ui.log','producer-artifact-provenance.json','producer-signature-verification.json','producer-source-identity.json','source-identity.json','startup/0001-core-ax-observation.png','startup/ready.json','transfer-manifest.json','updater-signature-verification.json','web-process-ui.txt','window-manager.log'}|{f'{i:04d}-core-ax-observation.png' for i in range(1,31)}
def context(run,head,branch=BRANCH):
    return {'attempt':1,'dispatchScope':'dedicated-signed-package-nonadmission','head':head,'profile':'daily','ref':'refs/heads/'+branch,'run':run,'source':head}
def constants(source):
    # Read literals only from the independently pinned test source. No code execution.
    obj=ast.parse(source);keys={'CASE','FIRST','NEXT','THREAD','MODEL','RESULTS','TRACKED'}
    out={n.targets[0].id:ast.literal_eval(n.value) for n in obj.body if isinstance(n,ast.Assign) and len(n.targets)==1 and isinstance(n.targets[0],ast.Name) and n.targets[0].id in keys}
    req(set(out)==keys and out['CASE']==CORE,'source literal roster')
    out['_sourceSha256']=sha(source.encode())
    return out
def verify_cryptography(z,prior):
    prev=parse(z.read('producer-signature-verification.json'));cur=parse(z.read('updater-signature-verification.json'));p=parse(z.read('producer-artifact-provenance.json'));t=parse(z.read('transfer-manifest.json'))
    req(p['context']==context(RUN,HEAD) and p['tree']==TREE and p['platform']=='linux' and p['producerContext']==context(s.RUN,s.HEAD,'test/e2e-signed-package-pilot') and p['producerTree']==s.TREE,'wrong current/original distinct identity')
    req(p['reusePolicy']=='immutable-published-release-prior-producer-v1' and p['consumerSignatureReverified'] is True and p['caseResultsReused'] is False,'cached case or unsigned payload')
    pp=p['producer'];req((pp['jobId'],pp['artifactId'],pp['metadataSize'],pp['sha256'],pp['conclusion'],pp['name'],pp['artifactName'],pp['jobName'])==(P_JOB,P_ART,P_SIZE,P_DIGEST,'success',PRODUCER_NAME,PRODUCER_NAME,'NON-ADMISSION signed package producer (linux)'),'wrong immutable producer')
    req(sha(z.read('transfer-manifest.json'))==p['manifestSha256']=='3c8d3e97787a33aa7d809311e8c3fff9f618caa8c6f60e7ea996d10cd45e7933' and t['context']==p['producerContext'] and t['tree']==s.TREE and t['producerJobId']==P_JOB and t['platform']=='linux','transfer pin')
    for name,key,expected in (
      ('producer-signature-verification.json','producerSignatureProofSha256','39a0a9f22962a871e9c769dd30d06ce62ca5f054326d17d90c28e1377b7ebf61'),
      ('producer-source-identity.json','producerSourceIdentitySha256','6bba20ff91817e48bf5093b143875c167a53c18f0d05bd5b899277191b95f79e'),
      ('updater-signature-verification.json','consumerSignatureProofSha256','be5c20ce1e143e756bf7fa2e401b0a5190403d4c5298a9824ad3fab97750dfea')):
        req(sha(z.read(name))==p[key]==expected,'exact nested proof digest')
    for proof,run,head,tree in ((prev,s.RUN,s.HEAD,s.TREE),(cur,RUN,HEAD,TREE)):
        req(proof['sourceIdentity']==h.ident(head,tree) and proof['githubRunId']==str(run) and proof['githubRunAttempt']==1 and proof['sourceSha']==head and proof['sourceTree']==tree,'signature proof source')
        req(proof['platformsVerified']==['linux'] and proof['platform']=='linux' and proof['outcome']=='subchecks-passed' and proof['caseAdmitted'] is False and proof['osCodeSigningVerified'] is False and proof['updaterInstallVerified'] is False and proof['physicalVerified'] is False,'signature proof scope')
        for key in ('keyId','keySha256','keyProvenance'):req(proof[key]==prior[key],'key provenance mismatch')
        req(len(proof['releases'])==len(prior['releases'])==2,'signature release count')
        for g,past in zip(proof['releases'],prior['releases']):req(g=={**past,'assets':[x for x in past['assets'] if x['platform']=='linux']},'independent cryptographic prior differs')
    req(parse(z.read('executed-package.json'))=={'version':'0.15.111','asset':{'name':'GitDesktop-Flowforever-linux-x86_64.AppImage','bytes':106289656,'digest':'sha256:'+PAYLOAD},'scope':'actual extracted signed release, no FUSE or install claim'},'exact executed published payload')

def verify_producer_raw(raw,prior,public,pins_raw,consumer):
    # Authenticate the original immutable prior-producer archive independently.
    # No extraction, executable launch, or filesystem materialization.
    import base64
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    req(sha(public)=='804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91' and sha(pins_raw)=='7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7','exact public key/release pins')
    keylines=base64.b64decode(public.strip(),validate=True).splitlines()
    req(len(keylines)==2 and keylines[0].startswith(b'untrusted comment: minisign public key'),'exact key envelope')
    key=base64.b64decode(keylines[1],validate=True)
    req(len(key)==42 and key[:2]==b'Ed' and sha(key)=='d243761b9259d575c5bfb13216f8692ed79430f7b954c02fb7cd53e0e07cf207' and key[2:10][::-1].hex()=='87998856a7efef64','exact fork signing key')
    pk=Ed25519PublicKey.from_public_bytes(key[10:])
    asset='GitDesktop-Flowforever-linux-x86_64.AppImage'
    meta={'download.json','source-identity.json','updater-signature-verification.json'}
    expected=meta|{f'{v}/{n}' for v in ('0.15.110','0.15.111') for n in ('BUILD.json','fork-stable.json',asset,asset+'.sig')}
    pins=parse(pins_raw)
    with h.open_zip(raw,P_SIZE,P_DIGEST,256*1024*1024) as z:
        req(set(z.namelist())==expected|{'transfer-manifest.json'} and len(z.namelist())==12,'exact producer archive roster')
        for n,other in (('transfer-manifest.json','transfer-manifest.json'),('source-identity.json','producer-source-identity.json'),('updater-signature-verification.json','producer-signature-verification.json'),('download.json','download.json')):
            req(z.read(n)==consumer.read(other),'producer and consumed metadata bytes differ')
        m=parse(z.read('transfer-manifest.json'))
        req(set(m)=={'schemaVersion','scope','platform','context','tree','producerJobId','files'} and m['schemaVersion']==1 and m['scope']=='exact published release payload transfer; non-admission' and m['platform']=='linux' and m['context']==context(s.RUN,s.HEAD,'test/e2e-signed-package-pilot') and m['tree']==s.TREE and m['producerJobId']==P_JOB and set(m['files'])==expected,'actual prior transfer manifest scope')
        seen=set()
        for release,past in zip((pins['previous'],pins['baseline']),prior['releases']):
            v=release['version'];req(v==past['version'],'prior release order')
            assets={a['name']:a for a in release['assets']}
            for n in ('BUILD.json','fork-stable.json',asset,asset+'.sig'):
                r=v+'/'+n;data=z.read(r);seen.add(r);a=assets[n]
                req(len(data)==a['bytes'] and 'sha256:'+sha(data)==a['digest'] and m['files'][r]=={'sha256':sha(data),'size':len(data)},'actual producer release payload/metadata mismatch')
                if n==asset:
                    prehash=hashlib.blake2b(data).digest()
            build=parse(z.read(v+'/BUILD.json'));manifest=parse(z.read(v+'/fork-stable.json'));sig=z.read(v+'/'+asset+'.sig')
            req(build['version']==manifest['version']==v and build['commit']==release['commit']==past['releaseCommit'] and build['files']=={n:a['digest'][7:] for n,a in assets.items() if n!='BUILD.json'},'exact published BUILD identity')
            slots=manifest['platforms'];req(set(slots)=={'linux-x86_64','linux-x86_64-appimage','windows-x86_64','windows-x86_64-nsis','darwin-aarch64','darwin-aarch64-app','darwin-x86_64','darwin-x86_64-app'} and all(slots[k]['url']==f'https://github.com/flowforever/GitDesktop/releases/download/fork-v{v}/{asset}' and slots[k]['signature']==sig.decode('ascii').strip() for k in ('linux-x86_64','linux-x86_64-appimage')),'exact published signature sidecar')
            lines=base64.b64decode(sig.strip(),validate=True).splitlines()
            req(len(lines)==4 and lines[0].startswith(b'untrusted comment: signature from ') and lines[2].startswith(b'trusted comment: '),'exact signature envelope')
            buf=base64.b64decode(lines[1],validate=True);global_sig=base64.b64decode(lines[3],validate=True);comment=lines[2][len(b'trusted comment: '):]
            req(len(buf)==74 and buf[:2]==b'ED' and buf[2:10]==key[2:10] and len(global_sig)==64 and [f for f in comment.decode('ascii').split('\t') if f.startswith('version:')]==['version:'+v],'actual signed version/key')
            pk.verify(buf[10:],prehash);pk.verify(global_sig,buf[10:]+comment)
            pa=[a for a in past['assets'] if a['platform']=='linux'];req(len(pa)==1 and pa[0]['sha256']==assets[asset]['digest'][7:] and pa[0]['signatureSha256']==sha(sig) and pa[0]['payloadSignatureVerified'] is pa[0]['trustedCommentSignatureVerified'] is True,'actual revalidated signatures differ from independent historical proof')
        for n in meta:
            data=z.read(n);seen.add(n);req(m['files'][n]=={'sha256':sha(data),'size':len(data)},'actual producer metadata digest')
        req(seen==expected,'incomplete prior producer bytes')
def verify_source(root):
    h.local_source(root,HEAD,TREE,allow_docs=True);h.local_source(root,s.HEAD,s.TREE,allow_docs=True)
    for path,blob in PINS.items():
        req(h.git(root,'rev-parse',HEAD+':'+path).decode().strip()==blob,'exact reviewed signed assertions source')
    return constants(h.git(root,'show',HEAD+':'+SOURCE).decode())
def identifier(prefix,value):return prefix+quote(value,safe="~!*'()")
def verify_semantics(z,k):
    read=lambda n:parse(z.read(n))
    pkg=read('core-agent-package.json')
    req(pkg=={'version':'0.15.111','sha256':PAYLOAD,'signatureVerified':True,'source':h.B,'tree':h.BT},'signed payload identity')
    w=read('actual-window-identity.json');a=read('agent-session-native.json');rows=read('agent-session-transcript.json');obs=read('agent-session-ax-observations.json')
    root=Path(w['exe']).parents[4];repo=root/'FixtureRepo';profile=root/'data/io.github.flowforever.gitdesktop'
    req(root.parent==Path('/tmp') and re.fullmatch(r'ge-packaged-ui\.[A-Za-z0-9]{6}',root.name) and w['profile']==str(profile) and w['exe']==str(root/'release/squashfs-root/usr/bin/gitdesktop-flowforever') and w['exeSha256']==EXE_SHA and w['scope']=='actual release AppRun window','signed app/profile ownership')
    app=a['appProcess'];req(app['pid']==app['pgid']==w['pid'] and app['exe']==w['exe'] and int(app['start'])>0 and app['ppid']>0,'signed app process ownership')
    req(a['noProvider'] is True and a['caseAdmitted'] is False,'raw pilot scope widened')
    sid=a['session'];thread=k['THREAD'];wt=Path(a['first']['cwd'])
    req(re.fullmatch('[a-f0-9]+',sid) and wt.name==sid and wt.parent.parent==profile/'worktrees' and re.fullmatch('[a-f0-9]{16}',wt.parent.name) and a['thread']==thread,'private exact session/linked scope')
    processes=a['actualProcesses'];req(len(processes)==2,'wrong child roster')
    prefix=['exec','-s','workspace-write','-c','sandbox_workspace_write.network_access=true']
    tail=['--skip-git-repo-check','--json','-c','model_reasoning_effort="low"','-m',k['MODEL'],'-']
    ids=[]
    for seq,(r,p) in enumerate(zip((a['first'],a['second']),processes)):
        expected=prefix+(['resume',thread] if seq else [])+tail
        req(r['seq']==seq and r['thread']==thread and r['cwd']==p['cwd']==str(wt) and r['argv']==expected,'exact resumed argv/context')
        req(p['cmdline']==['/usr/bin/python3','-I',str(root/'home/.local/bin/codex')]+expected and p['pid']==r['pid']==r['pgid'] and p['ppid']==r['ppid']==app['pid'] and p['procStart']==r['procStart'] and p['verifiedAppProc']==app,'actual proc and same native parent')
        req(p['independentProc']=={'pid':r['pid'],'ppid':app['pid'],'pgid':r['pid'],'start':r['procStart'],'exe':r['exe']} and re.fullmatch(r'/usr/bin/python3\.\d+',r['exe']),'independent proc identity')
        req(int(r['procStart'])>int(app['start']) and re.fullmatch('[a-f0-9]{64}',r['promptSha256']),'process timing/prompt proof')
        ids.append((r['pid'],int(r['procStart'])))
    req(ids[0][0]!=ids[1][0] and ids[0][1]<ids[1][1] and w['pid'] not in [x[0] for x in ids],'duplicate or stale child')
    req(a['second']['promptSha256']==sha(k['NEXT'].encode()),'exact resumed native prompt')
    b=a['seed']['git'];m=a['primary'];l=a['linked'];head=b['head'];branch='gd/session/'+sid
    req(re.fullmatch('[a-f0-9]{40}',head) and re.fullmatch('[a-f0-9]{40}',b['tree']) and b['branch']=='main' and b['status']==b['remote']=='' and b['refs']=='refs/heads/main '+head and b['common']==str(repo/'.git'),'initial exact Git snapshot')
    tracked=k['TRACKED'].encode();blob=hashlib.sha1(b'blob '+str(len(tracked)).encode()+b'\0'+tracked).hexdigest()
    req(a['seed']['fixtureSha256']==k['_sourceSha256'],'exact fixture executable source')
    req(b['index']=='100644 '+blob+' 0\tfixture.txt' and a['seed']['trackedSha256']==a['first']['trackedSha256']==a['second']['trackedSha256']==sha(tracked),'exact original tracked bytes/index')
    req(all(m[key]==b[key] for key in ('head','tree','branch','index','status','remote','common')) and all(l[key]==b[key] for key in ('head','tree','index','status','remote','common')) and l['branch']==branch,'primary/linked Git changed')
    basewt='worktree '+str(repo)+'\nHEAD '+head+'\nbranch refs/heads/main'
    req(b['worktrees']==basewt and m['worktrees']==l['worktrees'] and m['worktrees'].split('\n\n')==[basewt,'worktree '+str(wt)+'\nHEAD '+head+'\nbranch refs/heads/'+branch],'duplicate/foreign linked checkout')
    req(m['refs']==l['refs']=='refs/heads/'+branch+' '+head+'\nrefs/heads/main '+head,'foreign refs or unapproved write')
    req([r['t'] for r in rows]==['session','turn','meta','result','turn','result'],'extra/missing transcript turns')
    hdr,t0,meta,r0,t1,r1=rows
    req(all(hdr[key]==value for key,value in {'id':sid,'repoPath':str(repo),'worktreePath':str(wt),'branch':branch,'base':head,'agent':'codex','isolation':'worktree','model':k['MODEL'],'effort':'low','mcpServers':[]}.items()) and meta['nativeSessionId']==thread,'persisted original session identity')
    req(hdr['createdAt']<=t0['ts']<=meta['ts']<=r0['ts']<t1['ts']<=r1['ts'],'wrong transcript ordering')
    for i,(t,r,prompt,result) in enumerate(zip((t0,t1),(r0,r1),(k['FIRST'],k['NEXT']),k['RESULTS'])):
        req(t['seq']==r['seq']==i and t['prompt']==prompt and t['model']==k['MODEL'] and r['status']=='done' and r['narration']==result and r['segments']==[{'type':'text','text':result}] and r['commitHash'] is r['costUsd'] is r['error'] is None,'wrong resumed visible terminal data')
    tab=identifier('work-tab-',json.dumps(['repository',str(repo)],separators=(',',':')))
    option=identifier('repo-grid-',str(repo));first='Describe a task for the agent';reply='Reply to the agent'
    targets=['work-tab-repositories']*2+['Open repository','All worktrees','Local repositories']+['repo-list-listbox']*2+[option,tab,tab,'exact signed sync Repository tools','Agent',tab,'Delegate a task']+[first]*3+['Send','Stop',tab,k['RESULTS'][0],reply]+[reply]*3+['Send','Stop',tab,k['RESULTS'][1],reply]
    req([o['semanticTarget'] for o in obs]==targets and len(obs)==30,'exact ordered AX roster')
    req([i for i,o in enumerate(obs,1) if 'nativeClick' in o]==[2,8,11,12,15,18,23,26],'unexpected native input')
    web=int(z.read('web-process-ui.txt').decode().strip());webexe=str(root/'release/squashfs-root/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess')
    for i,o in enumerate(obs,1):
        n=o['node'];rect=n['rect'];name=f'{i:04d}-core-ax-observation.png';raw=z.read(name)
        req(o['screenshot']==name and o['screenshotSha256']==sha(raw) and raw[:8]==b'\x89PNG\r\n\x1a\n' and struct.unpack('>II',raw[16:24])==(1280,800),'native screenshot proof')
        req(o['ocrFallback'] is False and n['pid']==web and n['executable']==webexe and n['attrs']['toolkit']=='WebKitGTK' and n['states']['SHOWING'] is n['states']['VISIBLE'] is True and n['states']['DEFUNCT'] is False,'foreign native AX owner')
        if 'nativeClick' in o:
            x,y=o['nativeClick'];rx,ry,rw,rh=rect
            req(rw>0 and rh>0 and rx<=x<rx+rw and ry<=y<ry+rh and 0<=x<1280 and 0<=y<800 and n['states']['ENABLED'] is n['states']['SENSITIVE'] is True,'unowned native input')
    for i in (9,10,13,20,28):
        n=obs[i-1]['node'];req(n['role']=='page tab' and n['attrs']['id']==tab and n['states']['SELECTED'] is True,'exact active repo scope')
    for i,prompt in ((17,k['FIRST']),(25,k['NEXT'])):
        n=obs[i-1]['node'];req(n['role']=='entry' and n['states']['EDITABLE'] is n['states']['FOCUSED'] is True and n['text']==prompt,'native exact prompt input')
    for i,result in ((21,k['RESULTS'][0]),(29,k['RESULTS'][1])):
        n=obs[i-1]['node'];req(n['role']=='paragraph' and n['text']==result and n['states']['EDITABLE'] is False,'native exact terminal visible')
    r=read('external-ui-report.json');checks=r['checks']
    req({key:r[key] for key in ('schemaVersion','platform','version','caseLane','sourceSha','run','attempt','outcome','baselineAdmission')}=={'schemaVersion':1,'platform':'linux','version':'0.15.111','caseLane':CORE,'sourceSha':HEAD,'run':str(RUN),'attempt':'1','outcome':'subchecks-passed','baselineAdmission':False},'raw report source/scope')
    req(len(checks)==2 and [c['caseId'] for c in checks]==['GE-AG-001','GE-AI-006'],'raw report roster')
    for c,end in zip(checks,(22,30)):
        d=c['details'];req(c['pid']==w['pid'] and c['window']==w['window'] and c['binaryPath']==w['exe'] and c['result']=='observed-passed-subcheck' and d['partialCase'] is True and d['sessionId']==sid and d['thread']==thread and d['AXObservations']==obs[:end],'native receipt does not bind original AX evidence')
    req(checks[0]['details']['nativeProcess']==processes[0] and checks[1]['details']['nativeProcesses']==processes,'native report process receipts differ')
    req([parse(v) for v in z.read('external-checks.jsonl').splitlines()]==checks,'native report journal differs')
    return {'coreId':CORE,'platform':'linux','actualLocalSyntheticSession':True,'exactPriorContextResumed':True,'nativeProcessCount':2,'nativeInputCount':8,'nativeAXObservations':30,'sameOwnedAppAndCheckout':True,'noRealAccountProviderOrUnapprovedWrite':True,'functionalCasesAdmitted':False}
def reject_semantic_mutations(z,k):
    # Negative tests replay only in-memory mutated copies of the exact authenticated raw.
    # The archive is never edited, extracted, or published by this verifier.
    cases=(
      ('agent-session-native.json',lambda a:a['second']['argv'].remove('resume')),
      ('agent-session-native.json',lambda a:a['actualProcesses'][1]['independentProc'].update(ppid=999999)),
      ('agent-session-native.json',lambda a:a['actualProcesses'].append(a['actualProcesses'][0])),
      ('agent-session-native.json',lambda a:a['linked'].update(status=' M fixture.txt')),
      ('agent-session-native.json',lambda a:a.update(noProvider=False)),
      ('agent-session-transcript.json',lambda a:a.pop(2)),
      ('agent-session-ax-observations.json',lambda a:a[17].update(ocrFallback=True)),
      ('agent-session-ax-observations.json',lambda a:a.insert(0,a[1])),
      ('external-ui-report.json',lambda a:a.update(baselineAdmission=True)),
    )
    class Mutated:
        def __init__(self,name,transform):
            self.name=name
            value=parse(z.read(name));transform(value)
            self.raw=json.dumps(value).encode()
        def read(self,name):return self.raw if name==self.name else z.read(name)
    for name,change in cases:
        try:verify_semantics(Mutated(name,change),k)
        except (ValueError,AssertionError,KeyError,TypeError):continue
        raise ValueError('semantic verifier accepted tampered signed agent receipt')
    return len(cases)
def verify_raw(raw,prior,k):
    with h.open_zip(raw,SIZE,DIGEST) as z:
        req(set(z.namelist())==NAMES and len(NAMES)==52,'unexpected raw archive roster')
        req(parse(z.read('source-identity.json'))==h.ident(HEAD,TREE),'wrong reviewed product-equivalent source')
        verify_cryptography(z,prior);checks=verify_semantics(z,k)
        req(reject_semantic_mutations(z,k)==9,'raw semantic mutation coverage')
    return {'policy':POLICY,'source':HEAD,'tree':TREE,'run':RUN,'attempt':1,'caseAdmitted':False,'signedCoreDenominator':27,'functionalCoverageSeparate':True,'scope':'exact signed Linux core-agent-session candidate only','rawArtifact':{'id':ARTIFACT,'size':SIZE,'sha256':DIGEST},'eligible':[checks]}
def prepare(repo):
    url=h.git(repo,'remote','get-url','origin').decode().strip()
    req(url in ('https://github.com/flowforever/GitEverything','https://github.com/flowforever/GitEverything.git'),'unexpected historical source origin')
    for source,tree in ((h.B,h.BT),(s.HEAD,s.TREE),(HEAD,TREE)):
        probe=subprocess.run(['git','-C',str(repo),'rev-parse',source+'^{tree}'],capture_output=True,text=True)
        if probe.returncode:subprocess.run(['git','-C',str(repo),'fetch','--no-tags','--no-write-fetch-head','origin',source],check=True,timeout=120)
        req(h.git(repo,'rev-parse',source+'^{tree}').decode().strip()==tree,'wrong historical source tree')

def audit(repo,prior_dir,get=h.old.github_get):
    prepare(repo)
    run=h.exact_run(get,RUN,HEAD,TREE,BRANCH);req(run['status']=='completed' and run['conclusion']=='success','signed run not fully successful')
    k=verify_source(repo);jobs=h.jobs_of(get,RUN)
    h.exact_job(jobs,SCOPE_JOB,'NON-ADMISSION exact signed-package pilot scope',RUN,HEAD,('Refuse any wrong branch event or readiness profile','Exact reviewed Linux Agent Session scenario scope','Local signed Linux Agent Session guard (UT only)'))
    h.exact_job(jobs,JOB,'NON-ADMISSION released package (linux / core-agent-session)',RUN,HEAD,('Authenticate pinned prior producer raw ZIP and independently verify signed payloads again','Prepare only Linux runtime dependencies (not the application)','Actual released Linux GUI with owned external AT-SPI and real pointer','Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
    req(len(jobs)==4 and {j['id'] for j in jobs if j['conclusion']=='success'}=={SCOPE_JOB,JOB} and {j['id'] for j in jobs if j['conclusion']=='skipped'}==SKIPPED,'unreviewed run jobs')
    h.exact_artifact(get,h.arts_of(get,RUN),RUN,HEAD,ARTIFACT,NAME,SIZE,DIGEST);h.upload_log(get,JOB,NAME,DIGEST,ARTIFACT)
    h.exact_run(get,s.RUN,s.HEAD,s.TREE,'test/e2e-signed-package-pilot')
    h.exact_job(h.jobs_of(get,s.RUN),P_JOB,'NON-ADMISSION signed package producer (linux)',s.RUN,s.HEAD,('Download and independently verify exact immutable signed release pair (Unix)','Bind transfer manifest to actual current producer job'))
    h.exact_artifact(get,h.arts_of(get,s.RUN),s.RUN,s.HEAD,P_ART,PRODUCER_NAME,P_SIZE,P_DIGEST);h.upload_log(get,P_JOB,PRODUCER_NAME,P_DIGEST,P_ART)
    prior=s.prior_proof(prior_dir)
    public=h.git(repo,'show',s.HEAD+':test/e2e/packaged/fork-updater-public-key.b64')
    pins_raw=h.git(repo,'show',s.HEAD+':test/e2e/packaged/releases.json')
    raw=get(f'actions/artifacts/{ARTIFACT}/zip')
    with h.open_zip(raw,SIZE,DIGEST) as consumer:
        verify_producer_raw(get(f'actions/artifacts/{P_ART}/zip'),prior,public,pins_raw,consumer)
    return verify_raw(raw,prior,k)
SHA='f726f95c83be731ac379bc970815c5a8009b630fba4642bdeab1e088bd4a3a79'
def proof(root):
    b=(root/FILE).read_bytes();req(sha(b)==SHA,'fixed signed historical proof changed');return parse(b)
def expected(root,case,platform):
    req((case,platform)==(CORE,'linux'),'unreviewed signed cell')
    p=proof(root);req(p['policy']==POLICY and p['caseAdmitted'] is False and len(p['eligible'])==1 and p['eligible'][0]['coreId']==CORE and p['eligible'][0]['platform']=='linux','wrong fixed signed proof scope')
    return {'id':case,'platform':platform,'conclusion':'passed','scope':'signed-production-critical-delivery','baselineSha':h.B,'baselineTree':h.BT,'policy':POLICY,'runId':RUN,'runAttempt':1,'testedSourceSha':HEAD,'testedTree':TREE,'proofFile':FILE,'proofSha256':SHA}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--raw-zip',type=Path);p.add_argument('--verify-manifest',action='store_true');a=p.parse_args()
    if a.raw_zip:result=verify_raw(a.raw_zip.read_bytes(),s.prior_proof(PRIOR),verify_source(ROOT))
    else:result=audit(ROOT,PRIOR)
    if a.verify_manifest:req(result==proof(ROOT),'live/offline replay differs from fixed historical proof')
    print(json.dumps(result,sort_keys=True,indent=2))
