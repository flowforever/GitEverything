"""Fixed historical raw evidence validator; never auto-admits pilot outcomes.
Caller must independently authenticate API jobs, artifacts, logs and reviewed source.
"""
import hashlib,io,json,math,re,zipfile,stat,importlib.util,sys
from pathlib import Path,PurePosixPath
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('q',Path(__file__).with_name('e2e-historical-proof-primitives.py'))
q=importlib.util.module_from_spec(spec);spec.loader.exec_module(q)
HEAD='65e824068998a0c4ade0506ddbd786241e090520'
TREE='26b35425cf22c51585f0449e1569716400f05898'
RUN=52100149088
B='12e765ef63790bd41900bcd0164e088ae2a8b520'
BT='bdaa0a50a89c8b4f76e02c0655bef056438c1043'
P={
'linux':(161099105427,17972805481,212510138,'5f4ba909246a5016228f1709475a6ae87268d5e2069914f487e914eef467471f',161099372743,17972223068,954049,'aa2487c7ee1452f9c4df8ac650554bdccfa40328f7a49e7680023b2dd5d96bb1'),
'windows':(161099105479,17971993640,41310084,'b8f6f39979b09aacf7b6712339407bc8b27752ab1bdc99f6c82e50e8f80f8af1',161099474001,17971669985,136610,'d0842fc947d3472b4b823acf9b359ce62f8a6deb1ebbee076b99eaa937511d49'),
'macos':(161099105469,17972436745,109381455,'336daf16c14e0f3cec5f277c7e7d7baa29e8d472e6bc1b420918e542ded2ac97',161099528779,17972806326,314699,'1d559eb5a9209ef9286de295ea3cae8851c0f6452a9feeffcafdc754f0ec2418')}
PHASES=[('old','0.15.110','0.15.110'),('upgrade','0.15.111','0.15.111'),('rollback','0.15.110','rollback-0.15.110')]
CHECKS={
'linux':{('GE-NAT-004','0.15.110 and 0.15.111 portable package launch with visible native window/WebKit'),('GE-NAT-006','synthetic old profile remains visible in both actual packages'),('GE-NAT-006','actual old AppImage runs after upgrade, repo visible and synthetic Watch Review Session preferences retained on disk')},
'macos':{('GE-NAT-004','real published DMG versions copied/replaced, visible window and removal'),('GE-NAT-006','seeded synthetic profile retained across copied bundle replacement'),('GE-NAT-006','actual old bundle launches after upgrade with exact synthetic Watch, Review, Session and preference data preserved on disk')},
'windows':q.CHECKS}
def require(v,m):
    if not v:raise ValueError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def prior_proof(root):
    raw=(root/'full-result.json').read_bytes();pr=(root/'provenance.json').read_bytes()
    require(sha(raw)=='0026e76e47191ba8557e6b7df3d4747fc6c5ca6b0dae208cbcfc77661babd0c2' and sha(pr)=='0662a283984224cd66d2a015e62f5f6af35c240e1e88a5161afa47c0e1b899b1','prior proof replaced')
    prov=json.loads(pr);p=json.loads(raw)
    require(prov['fullResultSha256']==sha(raw) and prov['releasePinsSha256']=='7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7','prior proof pin')
    require(len(prov['rawFiles'])==12 and p['platformsVerified']==['linux','windows','macos'] and p['caseAdmitted'] is False and p['updaterInstallVerified'] is False and p['osCodeSigningVerified'] is False and p['physicalVerified'] is False,'prior proof scope')
    for n,d in prov['rawFiles'].items():
        qpath=PurePosixPath(n);require(not qpath.is_absolute() and '..' not in qpath.parts and '\\' not in n,'unsafe prior raw path')
        f=root/n;require(f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(root.resolve()) and sha(f.read_bytes())==d,'prior raw missing/changed')
    return p
def verify_runtime(z,platform,label,ph,ver):
    p=q.read_json(z,'package-performance-'+label+'.json');w=q.read_json(z,'window-identity-'+label+'.json')
    require(p['phase']==ph and p['version']==ver and p['sourceSha']==HEAD and p['githubRunId']==str(RUN) and p['platform']=={'linux':'Linux','macos':'Darwin','windows':'Windows'}[platform] and p['architecture'].lower() in ('amd64','x86_64'),'runtime identity')
    require(p['atVisible']==w['initial'] and p['visibleMonotonicNs']==w['visibleMonotonicNs'],'window identity')
    obs=[p[x] for x in ('atVisible','before','after')];ids={(o['pid'],o['identity']) for o in obs}
    require(len(ids)==1 and all(type(o['pid']) is int and o['pid']>1 and o['identity'] and o['rssBytes']>0 and math.isfinite(o['cpuSeconds']) for o in obs),'process identity')
    require(p['startMonotonicNs']<=p['visibleMonotonicNs']<=obs[0]['observedMonotonicNs']<=obs[1]['observedMonotonicNs']<obs[2]['observedMonotonicNs'] and obs[0]['cpuSeconds']<=obs[1]['cpuSeconds']<=obs[2]['cpuSeconds'],'runtime timing')
    calc={'launchToVisibleMs':(p['visibleMonotonicNs']-p['startMonotonicNs'])/1e6,'idleObservationMs':(obs[2]['observedMonotonicNs']-obs[1]['observedMonotonicNs'])/1e6,'idleMainProcessCpuSeconds':obs[2]['cpuSeconds']-obs[1]['cpuSeconds'],'idleMainProcessRssBytes':max(obs[1]['rssBytes'],obs[2]['rssBytes'])}
    require(calc['idleObservationMs']>=5000 and all(math.isclose(p[k],v,rel_tol=1e-10,abs_tol=1e-6) for k,v in calc.items()),'sample mismatch')
    q.png(z,{'linux':'window-','macos':'copied-app-','windows':'installed-'}[platform]+label+'.png')
    return next(iter(ids))
def verify_raw(platform,raw,prior,pins):
    x=P[platform];require(len(raw)==x[6] and sha(raw)==x[7],'runtime archive digest')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist();require(len(names)==len(set(names)) and len(names)<100 and z.testzip() is None,'archive duplicate/CRC')
        require(sum(i.file_size for i in z.infolist())<20*1024*1024,'oversized archive')
        for i in z.infolist():
            p=PurePosixPath(i.filename);require(not p.is_absolute() and '..' not in p.parts and '\\' not in i.filename and not stat.S_ISLNK(i.external_attr>>16),'unsafe ZIP member')
        r=lambda n:q.read_json(z,n)
        s=r('source-identity.json')
        require(s=={'sourceSha':HEAD,'sourceTree':TREE,'baselineSha':B,'baselineTree':BT,'checkedBase':B,'sourceRelation':'exact-product-test-only-delta','productEquivalent':True,'nonTestChanges':[],'releaseVerified':False},'source identity')
        a=r('producer-signature-verification.json');b=r('updater-signature-verification.json')
        require(a==b and a['sourceIdentity']==s and a['githubRunId']==str(RUN) and a['githubRunAttempt']==1 and a['platform']==platform and a['outcome']=='subchecks-passed' and a['caseAdmitted'] is False,'hosted signature scope')
        require(len(a['releases'])==len(prior['releases'])==2,'signature release count')
        for p,g in zip(prior['releases'],a['releases']):require(g=={**p,'assets':[f for f in p['assets'] if f['platform']==platform]},'prior independent cryptographic result differs')
        t=r('transfer-manifest.json');pr=r('producer-artifact-provenance.json')
        require(sha(z.read('transfer-manifest.json'))==pr['manifestSha256'] and t['context']==pr['context'] and t['platform']==pr['platform']==platform and t['tree']==pr['tree']==TREE,'producer transfer proof')
        require(pr['context']=={'attempt':1,'dispatchScope':'dedicated-signed-package-nonadmission','head':HEAD,'profile':'daily','ref':'refs/heads/test/e2e-signed-package-pilot','run':RUN,'source':HEAD},'dispatch identity')
        pp=pr['producer'];require((pp['jobId'],pp['artifactId'],pp['metadataSize'],pp['sha256'],pp['conclusion'])==(*x[:4],'success') and t['producerJobId']==x[0],'producer ID/digest')
        asset={'linux':'GitDesktop-Flowforever-linux-x86_64.AppImage','windows':'GitDesktop-Flowforever-windows-x86_64.exe','macos':'GitDesktop-Flowforever-macos-universal.dmg'}[platform]
        wanted={}
        for rel in (pins['previous'],pins['baseline']):
            for p in rel['assets']:
                if p['name'] in ('BUILD.json','fork-stable.json',asset,asset+'.sig'):wanted[rel['version']+'/'+p['name']]={'sha256':p['digest'][7:],'size':p['bytes']}
        for n in ('download.json','source-identity.json','producer-signature-verification.json'):
            target=n.replace('producer-signature-verification','updater-signature-verification');v=z.read(n);wanted[target]={'sha256':sha(v),'size':len(v)}
        require(t['files']==wanted,'wrong exact transfer pins');d=r('download.json');require(d['platform']==platform and len(d['releases'])==2,'download scope')
        for rel,got in zip((pins['previous'],pins['baseline']),d['releases']):
            require(all(got[k]==rel[k] for k in ('version','tag','commit')) and got['buildIdentityVerified'] is True and got['assets']==[p for p in rel['assets'] if p['name'] in ('BUILD.json','fork-stable.json',asset,asset+'.sig')],'download pin')
        rep=r('packaged-'+platform+'-evidence.json');rows=rep['checks']
        require(rep['sourceSha']==HEAD and rep['githubRunId']==str(RUN) and rep['platform']==platform and rep['layer']=='packaged' and len(rows)==len(CHECKS[platform]) and {(x['id'],x['name']) for x in rows}==CHECKS[platform] and all(x['result']=='passed' for x in rows),'exact runtime checks')
        sessions=set();births=set()
        for ph,ver,label in PHASES:
            f=r('profile-preservation-'+ph+'.json');require(f['phase']==ph and f['scope']=='synthetic storage preservation, not UI rendering or automatic updater' and all(f[k] is True for k in q.PROFILES) and re.fullmatch('[0-9a-f]{64}',f['sessionSha256']),'profile preservation')
            sessions.add(f['sessionSha256']);births.add(verify_runtime(z,platform,label,ph,ver))
            if platform!='windows':
                f=r('profile-'+label+'.json');require(f['oldProfileRetained'] is True and f['analyticsOptOutRetained'] is True,'profile privacy')
            if platform=='linux':
                require('fixturerepo' in z.read('repositories-'+label+'.txt').decode().lower() and int(z.read('web-process-'+label+'.txt').decode().strip())>1,'actual repo/WebKit observation');q.png(z,'repositories-'+label+'.png')
            if platform=='macos':require(not z.read('codesign-'+label+'.log').strip(),'codesign validation')
        require(len(sessions)==1 and len(births)==3,'phase identity mismatch')
        eligible=['delivery-authenticity','delivery-upgrade-old-profile-rollback']
        if platform=='windows':
            u=r('uninstall-state.json');require(rep['outcome']=='subchecks-passed' and u['binaryRemains'] is False and u['remainingVerbs']==[],'own install/verb removal')
            for ver in ('0.15.110','0.15.111'):
                m=next(v for v in rows if v['name']=='actual NSIS installed '+ver+' and visible WebView2 startup/exit')
                require(m['details']=={'profileRetained':True,'version':ver,'binaryVersion':ver},'installed binary version')
            eligible.append('delivery-install-launch-remove')
        return {'platform':platform,'eligibleCoreIds':eligible,'rawVerified':True,'caseAdmitted':False,'scope':'delivery-only historical candidate; prior proof reused; no fresh Linux/mac installer-byte rerun'}
if __name__=='__main__':
    require(len(sys.argv)==3,'usage: historical.py RAW_DIRECTORY PRIOR_PROOF_DIRECTORY')
    raw_dir,prior_dir=map(Path,sys.argv[1:]);pins_bytes=(ROOT/'test/e2e/packaged/releases.json').read_bytes();require(sha(pins_bytes)=='7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7','release pin changed')
    prior=prior_proof(prior_dir);pins=json.loads(pins_bytes)
    checked=[verify_raw(platform,(raw_dir/(platform+'-upgrade-raw.zip')).read_bytes(),prior,pins) for platform in P]
    print(json.dumps({'policy':'signed-prior-delivery-v1','source':HEAD,'tree':TREE,'run':RUN,'authenticatedApiRequired':True,'caseAdmitted':False,'eligible':checked},indent=2))
