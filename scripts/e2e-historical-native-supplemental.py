"""Exact five supplemental historical Native cells, not canonical or signed admission.
The existing original policies and ledger are unchanged. CI integration must
explicitly dispatch only these fixed cells to this versioned proof policy.
"""
import hashlib,importlib.util,json,pathlib
HERE=pathlib.Path(__file__).resolve().parent
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
a=module('e2e-next-native-git-repo-audit');l=module('e2e-next-native-linux-rep-audit');w=module('e2e-next-native-win-rep-audit')
h=a.h;d=a.d;req=h.req
POLICY='native-frozen-supplemental-v2'
FILE='test/e2e/catalog/historical-native-supplemental-v2-proof.json'
SCOPE='historical-native-instrumented-functional'
CELLS={
 ('GE-GIT-002','windows'):('windows/core','windows/desktop-sync-failure'),
 ('GE-GIT-002','macos'):('macos/core','macos/desktop-sync-failure'),
 ('GE-REP-002','windows'):('windows/desktop-repo-ingress',),
 ('GE-REP-006','linux'):('linux/core','linux/repo-library','linux/repo-identity','linux/repo-external-actions'),
 ('GE-REP-006','windows'):('windows/core','windows/desktop-repo-menu','windows/desktop-repo-external','windows/desktop-repo-file-manager'),
}
def descriptor(run,job,artifact,size,sha,source,tree):
    return dict(runId=run,runAttempt=1,jobId=job,artifactId=artifact,size=size,sha256=sha,sourceSha=source,sourceTree=tree)
def desktop_pin(v):
    return descriptor(v['run'],v['job'],v['artifact'],v['size'],v['sha256'],v['source'],v['tree'])
def pins(root):
    p={k:desktop_pin(v) for k,v in a.PINS.items()};p.update({'windows/'+k:desktop_pin(v) for k,v in w.PINS.items()})
    old=d.proof(root)
    for platform in ('windows','macos'):
        k=platform+'/core';v=old['rawScenarios'][k];p[k]=descriptor(d.RUN,v['job'],v['artifact'],v['size'],v['sha256'],d.HEAD,d.TREE)
    job,aid,size,sha,_=h.PIN['core'];p['linux/core']=descriptor(h.RUN,job,aid,size,sha,h.HEAD,h.TREE)
    for k,v in l.PINS.items():
        run,_,job,aid,size,sha,source,tree,_=v;p['linux/'+k]=descriptor(run,job,aid,size,sha,source,tree)
    req(set(p)=={v for ss in CELLS.values() for v in ss},'unexpected/missing exact scenario')
    producers={}
    for platform,v in old['rawProducers'].items():
        c=v['producer'];artifact=v['artifact']
        producers[platform]={**descriptor(c['run'],v['job']['jobId'],artifact['artifactId'],artifact['metadataSize'],artifact['sha256'],c['source'],c['tree']),
          'manifestSha256':v['manifestSha256'],'binarySha256':v['binarySha256']}
    f=h.frozen
    producers['linux']={**descriptor(f.PRIOR['run'],f.JOB,f.ARTIFACT,f.SIZE,f.ARCHIVE,f.PRIOR['source'],f.TREE),'manifestSha256':f.MANIFEST,'binarySha256':f.BINARY,'driverSha256':f.DRIVER}
    return p,producers
def scope():
    return [{'caseId':c,'layer':'native','platform':p,'scenarios':list(ss)} for (c,p),ss in CELLS.items()]
def combine(root,audits):
    req(isinstance(audits,list) and len(audits)==3,'three independent replay policies required')
    p,prod=pins(root)
    policies=('next-native-git-repo-historical-v1','next-native-linux-rep-historical-v1','next-native-win-rep-historical-v1')
    expected=(list(CELLS.items())[:3],list(CELLS.items())[3:4],list(CELLS.items())[4:])
    for i,(r,policy,rows) in enumerate(zip(audits,policies,expected)):
        req(r['policy']==policy and r['caseAdmitted'] is False and r['canonicalNativeDenominator']==96,'wrong independent replay scope')
        eligible=[{'caseId':c,'platform':plat,'layer':'native','scenarios':[x.split('/',1)[1] if i else x for x in ss]} for (c,plat),ss in rows]
        req(r['eligible']==eligible,'wrong exact whole Case result')
        names={x for q in eligible for x in q['scenarios']};req(set(r['proofs'])==names,'wrong exact proof set')
        for name,v in r['proofs'].items():
            key=name if i==0 else ('linux/' if i==1 else 'windows/')+name
            req(v['rawVerified'] is True and v['archiveSha256']==p[key]['sha256'] and v.get('artifactId',p[key]['artifactId'])==p[key]['artifactId'],'wrong raw report provenance')
    return {'schemaVersion':2,'repository':h.REPO,'repositoryId':h.REPO_ID,'baseline':{'sha':h.B,'tree':h.BT},'policy':POLICY,'canonicalNativeDenominator':96,'canonicalAdmissionChanged':False,'caseAdmitted':False,'eligible':scope(),'rawProducers':prod,'rawScenarios':p,'independentAudits':audits}
def live(root,get=h.old.github_get):
    return combine(root,[a.audit(root,root,get),l.audit(root,get),w.audit(root,root,get)])
def proof(root):
    data=(root/FILE).read_bytes();req(hashlib.sha256(data).hexdigest()==SHA,'supplemental proof manifest bytes changed')
    p=h.parse(data);req(p==combine(root,p['independentAudits']),'supplemental proof fixed scope/producer/result differs')
    return p
def expected(root,case,platform):
    req((case,platform) in CELLS,'unreviewed supplemental cell');m=proof(root)
    sources=[m['rawScenarios'][s] for s in CELLS[(case,platform)]];anchor=max(sources,key=lambda x:x['runId'])
    return {'id':case,'platform':platform,'conclusion':'passed','scope':SCOPE,'baselineSha':h.B,'baselineTree':h.BT,
      'policy':POLICY,'runId':anchor['runId'],'runAttempt':1,'testedSourceSha':anchor['sourceSha'],'testedTree':anchor['sourceTree'],'proofFile':FILE,'proofSha256':SHA,'sourceRuns':sources}
# Exact digest from authenticated raw replay.
SHA='1d75423ca631d69a96d7106846cd5c16182d7dd6205a8614f314d6afa10c5ca3'
