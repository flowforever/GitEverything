#!/usr/bin/env python3
"""One exact seven-cell historical Contract/Renderer raw replay, no generic promotion."""
import hashlib,importlib.util,json,pathlib
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
MANIFEST=ROOT/'test/e2e/catalog/historical-functional-closure-candidates.json'
SHA='3caa1f2970930fcf8d5e4bd3e30945d0678ba300123399aaa64fda1dcdb45543'
LEDGER=MANIFEST.with_name('historical-functional-ledger.json')
LEDGER_SHA='4ce0f423ffb97d012e1883d61ca0044520987010d788828f65eff02786efa0c0'
def mod(name,path):
 spec=importlib.util.spec_from_file_location(name,HERE/path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
c=mod('contract_closure','e2e-historical-contract-closure-audit.py');ag=mod('ag002','e2e-historical-ag002-renderer-audit.py')
def fixed():
 raw=MANIFEST.read_bytes();c.req(hashlib.sha256(raw).hexdigest()==SHA,'changed exact combined evidence manifest');p=c.j(raw)
 c.req(p['policy']=='historical-functional-closure-seven-v1' and p['candidateOnly'] is True and all(p[k] is False for k in ('caseAdmitted','canonicalAdmissionChanged','nativeCredit','signedCredit','physicalCredit','performanceCredit')) and p['candidateKeys']==sorted(c.KEYS+[ag.KEY]) and len(p['candidateKeys'])==7 and p['priorHistoricalCells']==173 and p['prospectiveHistoricalCells']==180 and p['requiredCells']==288 and p['canonicalCells']==15 and p['signedCoreCells']==19 and p['historicalNativeCells']==31 and p['contractCandidateCount']==6 and p['rendererCandidateCount']==1,'wrong exact combined coverage')
 c.req(p['proofFiles']=={str(c.PROOF.relative_to(ROOT)):c.PS,str(ag.PROOF.relative_to(ROOT)):ag.PROOF_SHA},'wrong exact independent proof pins')
 return p
def join(contract,renderer):
 p=fixed();c.req(contract==c.result(c.fixed()),'wrong actual Contract proof result')
 c.req(renderer['candidateKeys']==[ag.KEY] and renderer['candidateOnly'] is True and renderer['candidateCount']==1 and renderer['proofSha256']==ag.PROOF_SHA and renderer['historicalRendererCompleteSuite'] is True and renderer['contractCredit'] is False and all(renderer[k] is False for k in ('caseAdmitted','canonicalAdmissionChanged','nativeCredit','signedCredit','physicalCredit')),'wrong exact AG002 Renderer result')
 return {**p,'historicalContractReceipt':contract,'historicalAG002RendererReceipt':renderer}
def ledger(repo,joined):
 raw=LEDGER.read_bytes();c.req(hashlib.sha256(raw).hexdigest()==LEDGER_SHA,'changed exact historical functional ledger');p=c.j(raw)
 base=c.fixed()['sourceParent'];c.req(p['base']==base and p['baseTree']==c.fixed()['sourceParentTree'],'wrong exact ledger base')
 def data(name):return c.j(c.raw(repo,base,'test/e2e/catalog/'+name+'.json'))
 cases=data('cases')['cases']
 required={f"{x['id']}/{r['level']}/{r['platform']}" for x in cases if x['scope']=='existing-product' for r in x['required_matrix']}
 canonical={f"{x['id']}/{r['level']}/{r['platform']}" for x in cases for r in x['verified_results'] if r.get('conclusion')=='passed' or r.get('status')=='passed'}
 native={f"{x['id']}/native/{x['platform']}" for x in data('historical-native')['verifiedResults']}
 old=canonical|native|{f"{x['caseId']}/{x['layer']}/{x['platform']}" for x in data('historical-business-it-153-candidates')['records']}|{f"{x['case']}/{x['level']}/{x['platform']}" for x in data('historical-diff-layers-candidates')['eligibleLayers']}|set(data('historical-frozen-layers-candidates')['candidateKeys'])|set(data('historical-359-additional-layers-candidates')['candidateKeys'])|set(data('historical-agent-progress-contract-candidates')['candidateKeys'])
 keys=joined['candidateKeys'];new=set(keys)
 c.req(len(required)==288 and len(canonical)==15 and len(native)==31 and len(native|{x for x in canonical if '/native/' in x})==34 and len(old)==173 and len(keys)==len(new)==7 and new<=required-old,'actual prior ledger count / row overlap differs')
 rows=[{'key':k,'level':k.split('/')[1],'platform':'linux','policy':ag.proof()['policy'] if k==ag.KEY else c.fixed()['policy'],'proofSha256':ag.PROOF_SHA if k==ag.KEY else c.PS} for k in sorted(new)]
 c.req(p['newRows']==rows and p['historicalFunctionalKeys']==sorted(old|new) and len(old|new)==180 and p['verifiedHistoricalFunctionalCount']==180 and p['requiredCount']==288 and p['priorCount']==173 and p['canonicalCount']==15 and p['historicalNativeCount']==31 and p['combinedNativeCount']==34 and p['signedCoreCount']==19,'wrong exact historical functional ledger roster/count')
 c.req(all(p[k] is False for k in ('caseAdmitted','canonicalAdmissionChanged','nativeCredit','signedCredit','physicalCredit','freshPerformanceCredit')) and p['gatesRequired']==['exact-pr-source-scope','independent-live-contract-raw-replay','independent-live-ag002-renderer-raw-replay','reviewed-merge'],'wrong historical ledger gates')
 return {'historicalFunctionalKeys':p['historicalFunctionalKeys'],'verifiedHistoricalFunctionalCount':180,'ledgerSha256':LEDGER_SHA,'historicalOnly':True,'mergeRequired':True}
def audit(repo=ROOT):
 c.ag.snapshot_check(repo)
 joined=join(c.audit(repo),ag.live(repo))
 return {**joined,**ledger(repo,joined),'independentLiveReplay':True}
if __name__=='__main__':print(json.dumps(audit(),indent=2))
