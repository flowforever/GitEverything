"""Authenticate exact #378 new actual disposable DMG job log; no artifact exists."""
import hashlib,importlib.util,json,os,pathlib,re,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name,path):
 s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
reg=load('reg',ROOT/'scripts/e2e-post378-signed-retained-regression.py')
h=reg.h;api=reg.api;req=reg.req
WF='.github/workflows/preview-updater-check.yml';RUN=52533592765;JOB=162533170881
LOG_SHA='b837297ec672f2a19fc4969ebfc3d3965dcb9b280f913b5e3c91d9dcb8de8dc0';LOG_BYTES=115820
PINS={'dmg.py':'ef78b1d4dd63ede8774f22f98e91bc54edde697652f88d01e3eb03f2752174fc','prior.py':'7d0aed20ce70c777a0578be6b97020ecbf1213f1e65e73046d2768c0daf7ffc7'}
def parser():
 directory=ROOT/'scripts/post367-retain'
 for name,digest in PINS.items():
  p=directory/name;req(p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest()==digest,'exact historical DMG parser bytes changed')
 sys.path.insert(0,str(directory))
 try:m=load('post378_signed_existing_dmg_parser',directory/'dmg.py')
 finally:sys.path.pop(0)
 req(pathlib.Path(m.p.__file__).resolve()==(directory/'prior.py').resolve(),'wrong exact parser source')
 return m
def verify_log(raw):
 m=parser();req(m.canonical_sha(raw)==LOG_SHA and len(m.normalized(raw).encode())==LOG_BYTES,'actual #378 DMG log SHA/bytes differ')
 rows=m.actual_lines(raw);one=lambda p,label:m.one(rows,p,label)
 f=one(lambda x:x.startswith('[command]') and x.endswith('+'+reg.PREVIOUS_SOURCE+':refs/remotes/pull/378/merge'),'actual #378 checkout fetch')
 g=one(lambda x:x.startswith('[command]') and x.endswith('git log -1 --format=%H'),'actual #378 checkout SHA command')
 h=one(lambda x:x==reg.PREVIOUS_SOURCE,'actual #378 checkout SHA')
 strip=lambda x:re.sub(r'\x1b\[[0-9;]*m','',x)
 a=one(lambda x:strip(x)=='cargo test --locked --manifest-path src-tauri/Cargo.toml preview_update::macos::tests','actual allowlist command')
 b=one(lambda x:strip(x)=='bash .github/scripts/check-preview-macos-dmg.sh','actual fixture command')
 req(f<g<h<a<b,'wrong previous source/fixture command ordering')
 return {**m.verify_log(raw),'authenticatedActualPreviousFixture':{'run':RUN,'job':JOB,'attempt':1,'source':reg.PREVIOUS_SOURCE,'tree':reg.TREE,'priorHost':'macos-26-intel','normalizedLogSha256':LOG_SHA,'normalizedLogBytes':LOG_BYTES,'artifactUploaded':False},'actualPreviousFixtureRun':True}
def verify_previous(get=api.metadata_get,logs=api.read_upload_job_log):
 jobs=reg.previous(get,WF,RUN)
 want={'windows-fork-release-policy':162533045555,'offline-preview-updater':162533044941,'dmg_scope':162533045517,'signed-macos-dmg-fixture':JOB}
 req(len(jobs)==len(want) and set(x['name'] for x in jobs)==set(want),'wrong exact #378 fixture job roster')
 for name,jid in want.items():
  steps=('Compile and test the native DMG URL allowlist','Download, verify, quarantine and mount a real DMG without Apple credentials') if jid==JOB else ()
  j=h.exact_job(jobs,jid,name,RUN,reg.PREVIOUS_HEAD,steps)
  if jid==JOB:req(j['labels']==['macos-26-intel'] and j['runner_group_name']=='GitHub Actions' and j['runner_name'].startswith('GitHub Actions '),'wrong hosted fixture runner')
 req(not h.arts_of(get,RUN),'unexpected previous DMG artifact; no artifact is claimed')
 return verify_log(logs(f'actions/jobs/{JOB}/logs'))
def fixture_job_equivalent(old,new):
 # The only new job-level difference is the exact Mac index evidence PR
 # exclusion. It prevents fallback on a failed proof gate and never alters
 # the native fixture command, runner, toolchain, input or other routes.
 marker=b'  signed-macos-dmg-fixture:\n'
 old_guard=b"    if: " + bytes([36]) + b"{{ always() && !cancelled() && (needs.dmg_scope.result != 'success' || needs.dmg_scope.outputs.run_dmg != 'false') }}\n"
 new_guard=b"    if: " + bytes([36]) + b"{{ always() && !cancelled() && (github.event_name != 'pull_request' || github.head_ref != 'test/e2e-historical-signed-macos-index') && (needs.dmg_scope.result != 'success' || needs.dmg_scope.outputs.run_dmg != 'false') }}\n"
 req(old.count(marker)==new.count(marker)==1,'actual DMG fixture job roster changed')
 before=old.split(marker)[1];after=new.split(marker)[1]
 req(before.count(old_guard)==1 and after.count(new_guard)==1 and before.replace(old_guard,new_guard,1)==after,'actual DMG fixture job changed outside exact fail-closed PR exclusion')
def equivalent():
 old=reg.scope.git(ROOT,'show',reg.BASE+':'+WF);new=reg.scope.git(ROOT,'show','HEAD:'+WF)
 fixture_job_equivalent(old,new)
 req(reg.scope.git(ROOT,'diff','--name-only','--no-renames',reg.BASE,'HEAD','--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json','.github/scripts','.github/actions','.github/test-fixtures')==b'','actual DMG fixture inputs changed')
def main():
 e=os.environ;number=reg.current_route(e,'dmg_scope',WF);equivalent();result=verify_previous()
 receipt={**result,'currentPr':number,'currentSource':e['GITHUB_SHA'],'currentTree':reg.git('rev-parse','HEAD^{tree}'),'currentBase':reg.BASE,'caseAdmitted':False,'freshDmgFixtureRun':False,'releaseVerified':False,'nativeCredit':False}
 with (pathlib.Path(e['RUNNER_TEMP'])/'ge-post378-signed-dmg-retained.json').open('x') as out:json.dump(receipt,out,sort_keys=True,indent=2)
 with pathlib.Path(e['GITHUB_OUTPUT']).open('a') as out:out.write('exact_retained=true\n')
if __name__=='__main__':main()
