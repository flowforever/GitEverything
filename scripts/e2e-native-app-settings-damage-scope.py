"""Independent exact one-scenario guard, never formal native admission."""
import hashlib
import json
import os
import re
import runpy
import subprocess
import sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
frozen=runpy.run_path(str(HERE/'e2e-native-frozen-reuse.py'))
PARENT='eea02be593dfbb14f4756c2b5835ea100ae51f29'
TREE='a09033a5e5979bcb763000cd1725585c9ccb246e'
SCENARIO='app-settings-damage'
SOURCE_BLOBS={
    "scripts/e2e-native-app-global.mjs":"16e950c35f6a450ad0ef7d4c8235f4795f0cb180",
    "scripts/e2e-native-app-global.test.mjs":"10c024b79053a35d896816224bea3549e97833b9",
    "scripts/e2e-native-frozen-reuse.py":"fc2bc95a16e6898000464aad360d836f06d80a8d",
    "scripts/e2e-native-linux-frozen.sh":"ec4c66acd0418171d30213d3694ec9de59b0f596",
    "scripts/e2e-native-supplemental.mjs":"2b3f33239d764fe7587c9347606ab9c02921d1e9",
    "scripts/e2e-native-supplemental.test.mjs":"243e80a8a0c80c6cd0e4ac1bc73bf8a2b41e717d",
}
CI_PATHS={'.github/workflows/e2e-regression.yml','scripts/e2e-native-frozen-reuse.test.py','scripts/e2e-native-app-settings-damage-scope.py','scripts/e2e-native-app-settings-damage-scope.test.py'}
MARKER='actual legacy profile remains intact; nonempty truncated whole settings refusal preserves bytes and unsaved draft, explicit restoration and Retry saves exact change'
DETAILS={'partial':True,'actualSettingsSaveError':True,'bytePreservation':True,'explicitFixtureRestore':True,'explicitRetry':True,'independentDraftChatWatchPreserved':True,'notUpgradeInstaller':True}
HEX=re.compile('[0-9a-f]{64}')
def require(v,msg):
    if not v: raise ValueError(msg)
def git(*a):
    return subprocess.check_output(['git',*a],text=True,cwd=HERE.parent).strip()
def validate_scope(sha,ctx,parents,parent_tree,dirty,entries):
    require(sha==ctx['source'] and parents==PARENT and parent_tree==TREE and not dirty,'wrong exact clean direct parent/checkout')
    require(ctx['scenario'] in (None,SCENARIO),'wrong exact scenario')
    require(set(entries)==set(SOURCE_BLOBS)|CI_PATHS,'wrong exact changed path roster')
    for p,blob in SOURCE_BLOBS.items():
        require(entries[p]==f'100644 blob {blob}\t{p}','wrong reviewed source blob or mode: '+p)
    for p in CI_PATHS:
        require(re.fullmatch(r'100644 blob [a-f0-9]{40}\t'+re.escape(p),entries[p]) is not None,'wrong ordinary CI file: '+p)
def verify_source():
    ctx=frozen['current_context']()
    paths=git('diff','--name-only','--no-renames',PARENT,'HEAD').splitlines()
    require(len(paths)==len(set(paths)),'duplicate paths')
    git('diff','--check',PARENT,'HEAD')
    validate_scope(git('rev-parse','HEAD'),ctx,git('show','-s','--format=%P','HEAD'),git('rev-parse',PARENT+'^{tree}'),git('status','--porcelain','--untracked-files=no'),{p:git('ls-tree','HEAD','--',p) for p in paths})
    return ctx
def validate_raw(ctx,report,provenance,receipt,process,driver,cleanup):
    require(ctx['scenario']==SCENARIO,'wrong active scenario')
    require(report['scenario']==SCENARIO and report['platform']=='linux' and report['layer']=='native' and report['outcome']=='subchecks-passed' and str(report['githubRunId'])==str(ctx['run']) and report['sourceSha']==ctx['source'] and report['sourceTree']==ctx['tree'],'foreign or failed report')
    require(report['sourceIdentity']==ctx['sourceIdentity'],'report source identity not exact')
    require(provenance['currentTest']==ctx and provenance['scope']==frozen['SCOPE'] and provenance['caseResultsReused'] is False and provenance['signedReleaseClaim'] is False and provenance['currentBuildByteEquivalenceClaim'] is False,'wrong immutable reuse receipt')
    h=provenance['historicalBuild']
    require(h['context']==frozen['PRIOR'] and h['tree']==frozen['TREE'] and h['job']['jobId']==frozen['JOB'] and h['artifact']['artifactId']==frozen['ARTIFACT'] and h['artifact']['sha256']==frozen['ARCHIVE'] and h['manifestSha256']==frozen['MANIFEST'] and h['binarySha256']==frozen['BINARY'] and h['driverSha256']==frozen['DRIVER'],'wrong original immutable producer')
    final=[c for c in report['checks'] if c['id']=='GE-APP-002' and c['name']==MARKER]
    require(final==[{'id':'GE-APP-002','name':MARKER,'result':'passed','details':DETAILS}],'missing or invalid actual exact marker')
    require(all(HEX.fullmatch(receipt[k]) for k in ('before','deliberateDamage','failed','after')),'invalid byte digest')
    want=hashlib.sha256(b'{"settings":{"fixture-deliberately-truncated":').hexdigest()
    require(receipt['deliberateDamage']==want==receipt['failed'] and receipt['before']!=want and receipt['after'] not in (want,receipt['before']),'failed save did not preserve exact damage or no actual retry')
    require(receipt['error'].startswith("Couldn't save settings:") and 'Your changes are still here. Save again to retry.' in receipt['error'] and all(receipt[k] is True for k in ('otherDurableBytesUnchanged','explicitFixtureRestore','explicitRetry')),'wrong visible error/retry receipt')
    require(process['sha256']==frozen['BINARY'] and process['allExited'] is True and process['binaryUnchanged'] is True and len(process['launches'])==1 and driver=={'driverSha256':frozen['DRIVER']} and cleanup=={'removedExactFixture':True,'childExitCode':0},'wrong actual process or cleanup proof')
def raw(out):
    ctx=verify_source()
    require(out==Path(os.environ['RUNNER_TEMP']).resolve()/('ge-native-frozen-'+SCENARIO+'-evidence') and out.resolve()==out and not out.is_symlink(),'wrong exact evidence destination')
    def read(name):
        p=out/name
        require(p.is_file() and not p.is_symlink() and p.resolve()==p and p.stat().st_size<2_000_000,'unsafe evidence member '+name)
        return p.read_bytes()
    names=['native-case-evidence.json','frozen-build-frozen-provenance.json','native-settings-damage-receipt.json','shadow-process-summary.json','shadow-driver-summary.json','shadow-cleanup.json']
    validate_raw(ctx,*(json.loads(read(name)) for name in names))
    require(hashlib.sha256(read('frozen-build-manifest.json')).hexdigest()==frozen['MANIFEST'],'historical manifest digest differs')
    for name in ('native-legacy-repository-preserved.png','native-settings-damage-refused.png','native-settings-damage-retry.png'):
        require(read(name).startswith(b'\x89PNG\r\n\x1a\n'),'actual screenshot missing: '+name)
    print('Exact native app-settings-damage marker/producer/bytes/cleanup verified; NON-ADMISSION')
if __name__=='__main__':
    if sys.argv[1:]==['source']:print(json.dumps(verify_source(),sort_keys=True))
    elif len(sys.argv)==3 and sys.argv[1]=='raw':raw(Path(sys.argv[2]))
    else:raise ValueError('unknown scope operation')
