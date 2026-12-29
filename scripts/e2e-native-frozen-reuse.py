"""Controlled cross-run functional test reuse of one immutable instrumented
Linux build. Never signed release proof, current-build-byte equivalence, or
reuse of previous case results. Actual tests execute in fresh profiles.
"""
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('native_prior',HERE/'e2e-native-build-shadow-artifacts.py')
old=importlib.util.module_from_spec(spec);spec.loader.exec_module(old)
api=old.api;require=old.require
HISTORICAL_BRANCH='test/e2e-native-functional-frozen'
BRANCH='test/e2e-native-functional-frozen-macos-diagnostics-retry'
REF='refs/heads/'+BRANCH
BASELINE='12e765ef63790bd41900bcd0164e088ae2a8b520'
BASE_TREE='bdaa0a50a89c8b4f76e02c0655bef056438c1043'
PRIOR={'run':52089505285,'attempt':1,'head':'b2a6be1cf1b495a7c156af8b8f8893f53fba989b','source':'d0ae9725ba0f52e87448aaf6f60fdad9a0ff572a'}
TREE='090214a979472d9041f135bff4e88ebe3e944c11'
JOB=161064704460
ARTIFACT=17968088513
ARCHIVE='c40f2b440d369fcffeba85e34cc214976c5f8345c9eaff2916678048671d74b9'
SIZE=31388175
MANIFEST='060de4ed80b72c3a0c4474f5f3d48e0087d02aa04975cb8bffb522aae4a45131'
BINARY='70541d7ff8c40bed9642b51774f4081c245ade5788bb10bb95daddcec2853779'
DRIVER='1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5'
SCOPE='immutable-frozen-instrumented-functional-test-only'
SCENARIOS=(*old.SCENARIOS,'core','branch-gap','stash-pop-gap','picker-refusal','agent-hook-candidate','forge-gui','forge-gui-watch','app-window-handoff','app-lifecycle','app-legacy-profile','app-keyboard-focus','app-settings-damage','app-optional-missing','app-optional-empty','app-optional-mixed','repo-auto-scan','repo-library','history-metadata','repo-identity','repo-layout-restart','security-preview','worktree-follow','repo-external-actions','forge-gui-mr','forge-gui-clipboard','forge-gui-security-clipboard','diagnostics-export','forge-gui-edge','forge-gui-mr-chat','forge-gui-mr-detach','forge-gui-queues','forge-gui-issues','forge-gui-mr-local','forge-gui-mr-local-missing','forge-gui-mr-local-ambiguous','forge-gui-mr-ai-review','forge-gui-review-default-account','tools-task','repo-edge-native')

def current_context(env=os.environ):
    require(env.get('GITHUB_ACTIONS')=='true' and env.get('RUNNER_ENVIRONMENT')=='github-hosted' and env.get('RUNNER_OS')=='Linux','not disposable hosted Linux')
    require(env.get('GITHUB_REPOSITORY')==api.REPO and env.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and env.get('GITHUB_REF')==REF and env.get('GITHUB_WORKFLOW_REF')==api.REPO+'/'+api.WORKFLOW+'@'+REF,'wrong controlled dispatch scope')
    event=json.loads(Path(env['GITHUB_EVENT_PATH']).read_text())
    require(event.get('ref') in (BRANCH,REF) and event.get('repository',{}).get('id')==api.REPO_ID and event.get('repository',{}).get('full_name')==api.REPO and event.get('inputs')=={'profile':'daily'},'wrong hosted event/profile')
    sha=env['GITHUB_SHA'];require(old.HEX40.fullmatch(sha) and sha==env['GITHUB_WORKFLOW_SHA']==old.command('git','rev-parse','HEAD'),'wrong current checked out source')
    require(old.command('git','diff','--name-only','HEAD')=='','current tracked source changed')
    run=env['GITHUB_RUN_ID']; attempt=env['GITHUB_RUN_ATTEMPT'];require(re.fullmatch('[1-9][0-9]*',run) and re.fullmatch('[1-9][0-9]*',attempt) and int(run)!=PRIOR['run'],'invalid current new run/attempt')
    tree=old.command('git','rev-parse','HEAD^{tree}')
    ident=old.local_identity();validate_current_identity(ident,sha,tree)
    require(old.command('git','rev-parse',PRIOR['head']+'^{tree}')==TREE,'pinned prior PR head tree unavailable')
    return {'run':int(run),'attempt':int(attempt),'source':sha,'tree':tree,'sourceIdentity':ident,'scenario':env.get('GE_NATIVE_SCENARIO')}

def validate_current_identity(ident,sha,tree):
    require(ident['sourceSha']==sha and ident['sourceTree']==tree and ident['baselineSha']==BASELINE and ident['baselineTree']==BASE_TREE and ident['checkedBase']==BASELINE and ident['sourceRelation']=='exact-product-test-only-delta' and ident['productEquivalent'] is True and ident['nonTestChanges']==[] and ident['releaseVerified'] is False,'current product not frozen exact baseline/test-only source')

def prior_ident():
    return {'sourceSha':PRIOR['source'],'sourceTree':TREE,'baselineSha':BASELINE,'baselineTree':BASE_TREE,'checkedBase':BASELINE,'sourceRelation':'exact-product-test-only-delta','productEquivalent':True,'nonTestChanges':[],'releaseVerified':False}

def validate_prior_blob(raw,job,abi,locks):
    require(len(raw)==SIZE,'prior raw artifact byte size differs')
    files=old.strict_zip(raw,ARCHIVE,old.MAX_BUILD,old.BUILD_FILES)
    require(old.digest(files['manifest.json'])==MANIFEST,'prior manifest byte digest changed')
    m=old.verify_build(files,PRIOR,TREE,job,prior_ident(),locks,abi)
    require(m['files']['gitdesktop']['sha256']==BINARY and m['files']['tauri-driver']['sha256']==DRIVER,'prior binary or driver pin differs')
    return files,m

def fetch(root,get=old.github_get):
    ctx=current_context();require(ctx['scenario'] in SCENARIOS,'unknown current functional scenario')
    newrun=json.loads(get(f"actions/runs/{ctx['run']}"));newcommit=json.loads(get(f"git/commits/{ctx['source']}"))
    require(newrun['id']==ctx['run'] and newrun['run_attempt']==ctx['attempt'] and newrun['repository']['id']==api.REPO_ID and newrun['event']=='workflow_dispatch' and newrun['head_branch']==BRANCH and newrun['head_sha']==ctx['source'] and newrun['path'].split('@')[0]==api.WORKFLOW and newcommit['sha']==ctx['source'] and newcommit['tree']['sha']==ctx['tree'],'current actual run/checkout not bound')
    api.validate_run(json.loads(get(f"actions/runs/{PRIOR['run']}")),json.loads(get(f"git/commits/{PRIOR['source']}")),PRIOR,TREE)
    job=api.validate_job(api.exact_one(old.job_list(PRIOR,get),old.BUILD_JOB,'pinned builder'),old.BUILD_JOB,PRIOR)
    require(job['jobId']==JOB,'wrong exact earlier successful builder job')
    name=old.artifact_name(old.BUILD_PREFIX,PRIOR)
    prior_artifacts=api.listed(get,f"actions/runs/{PRIOR['run']}/artifacts","artifacts")
    info=api.validate_artifact(api.exact_one(prior_artifacts,name,'pinned artifact'),name,PRIOR)
    require(info==api.validate_artifact(json.loads(get(f'actions/artifacts/{ARTIFACT}')),name,PRIOR) and info['artifactId']==ARTIFACT and info['sha256']==ARCHIVE and info['metadataSize']==SIZE,'prior API metadata/pins differ')
    old.verify_upload_job(get(f'actions/jobs/{JOB}/logs'),name,info)
    abi=old.runtime_abi();files,m=validate_prior_blob(get(f'actions/artifacts/{ARTIFACT}/zip'),job,abi,old.lock_hashes())
    require(root==Path(os.environ['RUNNER_TEMP']).resolve()/'ge-native-shadow-build-input' and not root.exists() and not root.is_symlink(),'wrong or preexisting input dir')
    root.mkdir(mode=0o700)
    for name,data in files.items():
        p=root/name;p.write_bytes(data);p.chmod(0o500 if name in ('gitdesktop','tauri-driver') else 0o400)
    old.jsonwrite(root/'frozen-provenance.json',{'schemaVersion':1,'scope':SCOPE,'currentTest':ctx,'historicalBuild':{'context':PRIOR,'tree':TREE,'job':job,'artifact':info,'manifestSha256':MANIFEST,'binarySha256':BINARY,'driverSha256':DRIVER},'consumerAbi':abi,'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False})

def stage(input_dir,root,out):
    ctx=current_context();env=os.environ;temp=Path(env['RUNNER_TEMP']).resolve()
    require(input_dir==temp/'ge-native-shadow-build-input' and input_dir.resolve()==input_dir and not input_dir.is_symlink() and root.resolve()==root and root.parent==temp and re.fullmatch(r'ge-native-e2e\.[a-zA-Z0-9]+',root.name),'wrong private fixture/input')
    require(out.resolve()==out and out.parent==temp and out!=input_dir and out!=root,'wrong evidence root')
    p=json.loads((input_dir/'frozen-provenance.json').read_text());m=json.loads((input_dir/'manifest.json').read_text())
    h=p['historicalBuild'];require(p['scope']==SCOPE and p['currentTest']==ctx and p['caseResultsReused'] is False and p['signedReleaseClaim'] is False and p['currentBuildByteEquivalenceClaim'] is False and h['context']==PRIOR and h['tree']==TREE and h['job']['jobId']==JOB and h['artifact']['artifactId']==ARTIFACT and h['artifact']['sha256']==ARCHIVE and h['manifestSha256']==MANIFEST and h['binarySha256']==BINARY and h['driverSha256']==DRIVER,'wrong staged dual identity')
    require(m['context']==PRIOR and m['tree']==TREE and m['builderJobId']==JOB and p['consumerAbi']==m['abi'],'wrong staged historical build manifest')
    for name,want in [('gitdesktop',BINARY),('tauri-driver',DRIVER),('test-config.json',old.digest(old.CONFIG)),('manifest.json',MANIFEST)]:
        q=input_dir/name;require(q.resolve()==q and q.is_file() and old.filehash(q)==want,'staged prior member changed: '+name)
    target=root/'gitdesktop';require(not target.exists() and not target.is_symlink(),'preexisting fixture binary')
    shutil.copyfile(input_dir/'gitdesktop',target);target.chmod(0o500);require(old.filehash(target)==BINARY,'fixture binary digest changed')
    (root/'shadow-binary.sha256').write_text(BINARY+'\n')
    driver=Path.home()/'.cargo/bin/tauri-driver';driver.parent.mkdir(parents=True,exist_ok=True)
    require(driver.parent.resolve()==driver.parent and not driver.exists() and not driver.is_symlink(),'preexisting driver refused')
    shutil.copyfile(input_dir/'tauri-driver',driver);driver.chmod(0o500)
    require(old.filehash(driver)==DRIVER and shutil.which('tauri-driver')==str(driver),'wrong actual driver')
    for n in ('frozen-provenance.json','manifest.json','test-config.json'):
        shutil.copyfile(input_dir/n,out/('frozen-build-'+n))

if __name__=='__main__':
    if sys.argv[1]=='fetch':fetch(Path(sys.argv[2]))
    elif sys.argv[1]=='stage':stage(*(Path(x) for x in sys.argv[2:]))
    else:raise ValueError('unknown operation')
