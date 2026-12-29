#!/usr/bin/env python3
"""Offline scope and topology negatives; never launch or acquire provider."""
import copy,json,os,pathlib,re,shlex,subprocess,tempfile,unittest
from unittest.mock import patch
import scope as s

HEAD='1234567890abcdef1234567890abcdef12345678'

def hosted():
    env={'GITHUB_ACTIONS':'true','GITHUB_REPOSITORY':s.REPOSITORY,'GITHUB_REPOSITORY_ID':s.REPO_ID,'GITHUB_REPOSITORY_OWNER':s.OWNER,'GITHUB_REPOSITORY_OWNER_ID':s.OWNER_ID,'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':s.REF,'GITHUB_REF_NAME':s.BRANCH,'GITHUB_REF_TYPE':'branch','GITHUB_WORKFLOW_REF':s.REPOSITORY+'/'+s.WORKFLOW+'@'+s.REF,'GITHUB_WORKFLOW_SHA':HEAD,'GITHUB_SHA':HEAD,'GITHUB_JOB':s.JOB,'RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','GE_OPENCODE_REAL_PROBE':'controlled-loopback-provider','GITHUB_RUN_ID':'1234','GITHUB_RUN_ATTEMPT':'1'}
    event={'repository':{'id':int(s.REPO_ID),'full_name':s.REPOSITORY,'owner':{'id':int(s.OWNER_ID),'login':s.OWNER}},'ref':s.BRANCH,'inputs':{'profile':s.PROFILE}}
    return env,event

def job_parts(raw):
    txt=raw.decode();top,sep,rest=txt.partition('\njobs:\n');assert sep
    marks=list(re.finditer(r'^  ([A-Za-z0-9_-]+):\n',rest,re.M));assert marks
    return top,{m.group(1):rest[m.start():marks[i+1].start() if i+1<len(marks) else len(rest)].rstrip() for i,m in enumerate(marks)}

class ScopeTests(unittest.TestCase):
    def test_exact_hosted_identity_and_manual_profile(self):
        e,d=hosted();self.assertEqual(s.validate_hosted(e,d,HEAD)['profile'],s.PROFILE)
        d['ref']=s.REF;self.assertEqual(s.validate_hosted(e,d,HEAD)['runId'],'1234')
    def test_each_hosted_environment_pin(self):
        e,d=hosted()
        for k in e:
            with self.subTest(k=k):
                b=dict(e);b[k]='bad'
                with self.assertRaises(RuntimeError):s.validate_hosted(b,d,HEAD)
                b.pop(k)
                with self.assertRaises(RuntimeError):s.validate_hosted(b,d,HEAD)
    def test_wrong_event_repo_owner_ref_profile(self):
        e,d=hosted()
        for mutate in (lambda v:v['repository'].update(id=1),lambda v:v['repository'].update(full_name='another/repo'),lambda v:v['repository']['owner'].update(login='wrong'),lambda v:v['repository']['owner'].update(id=1),lambda v:v.update(ref='master'),lambda v:v['inputs'].update(profile='daily'),lambda v:v['inputs'].update(other='unexpected')):
            b=copy.deepcopy(d);mutate(b)
            with self.assertRaises(RuntimeError):s.validate_hosted(e,b,HEAD)
    def test_exact_actual_source_and_reviewed_file_roster(self):
        r=s.verify_source();self.assertEqual(r['base'],s.BASE);self.assertEqual(r['inertTree'],s.INERT_TREE);self.assertFalse(r['productionAuthority']);self.assertTrue(r['activation']);self.assertFalse(r['diagnosticOnly']);self.assertEqual(r['priorDiagnostic'],s.REVIEWED_DIAGNOSTIC);self.assertEqual(r['priorGroup'],s.REVIEWED_GROUP)
    def test_source_guard_rejects_extra_parent_and_changes(self):
        actual=s.parents
        with patch.object(s,'parents',side_effect=lambda rev:[s.BASE,s.BASE] if rev=='x' else ([s.BASE,s.BASE] if rev==s.git('rev-parse','HEAD') else actual(rev))):
            with self.assertRaisesRegex(RuntimeError,'sole exact reviewed activation parent'):s.verify_source()
        actual_changes=s.changes
        with patch.object(s,'changes',side_effect=lambda a,b:actual_changes(a,b)|{'M\tpackage.json'}):
            with self.assertRaisesRegex(RuntimeError,'source cohort'):s.verify_source()
    def test_exact_original_job_topology_no_other_jobs_or_builds(self):
        old=s.git_raw('show',s.BASE+':'+s.WORKFLOW);new=s.git_raw('show','HEAD:'+s.WORKFLOW)
        self.assertEqual(s.h(old),s.BASE_WORKFLOW_SHA);self.assertEqual(s.h(new),s.ACTIVATED_WORKFLOW_SHA)
        old_top,old_jobs=job_parts(old);new_top,new_jobs=job_parts(new);self.assertEqual(old_top,new_top)
        self.assertEqual(len(old_jobs),61);self.assertEqual(set(new_jobs),set(old_jobs)|{s.JOB})
        regular={'contract','renderer','native-linux','native-windows','native-macos','packaged-linux','packaged-windows','packaged-macos','baseline-readiness'}
        for k,v in old_jobs.items():
            if k in regular:
                line=[x for x in v.splitlines() if x.startswith('    if: ')][0];self.assertIn(s.BASE_CONDITION,line);self.assertEqual(new_jobs[k],v.replace(line,line+s.EXCLUSION,1))
            else:self.assertEqual(new_jobs[k],v)
        prior_live=s.git_raw('show',s.REVIEWED_OCI+':'+s.WORKFLOW)
        self.assertEqual(prior_live.count(b'fetch-depth: 7'),1)
        self.assertEqual(new,prior_live.replace(b'fetch-depth: 7',b'fetch-depth: 10'))
        job=new_jobs[s.JOB];self.assertIn("github.event_name == 'workflow_dispatch'",job);self.assertIn("github.ref == '"+s.REF+"'",job);self.assertIn("inputs.profile == 'refactor-baseline'",job)
        self.assertIn('runs-on: ubuntu-24.04',job);self.assertIn('Actual immutable official OpenCode in isolated OCI with private loopback mock',job);self.assertIn('fetch-depth: 10',job);self.assertIn('persist-credentials: false',job);self.assertIn('/usr/bin/python3 -I -S -B test/e2e/hosted-opencode/scope.py',job);self.assertIn('/usr/bin/python3 -I -S -B test/e2e/hosted-opencode/oci.py --hosted',job)
        self.assertEqual(job.count('uses:'),2);self.assertNotIn('secrets.',job);self.assertNotIn('cargo ',job);self.assertNotIn('pnpm ',job);self.assertNotIn('apt-get',job);self.assertNotIn('tauri',job);self.assertNotIn('needs:',job);self.assertEqual(job.count('if: always()'),1);self.assertIn("steps.opencode_oci.outcome == 'success'",job);self.assertLess(job.index('scope.py --oci-preflight'),job.index('oci.py --hosted'));self.assertNotIn('bubblewrap.py --install',job);self.assertNotIn('run-hosted.sh',job)
    def test_exact_outer_bash_startup_environment_and_actual_bash_env_negative(self):
        job=job_parts(s.git_raw('show','HEAD:'+s.WORKFLOW))[1][s.JOB]
        blocks=re.split(r'^      - ',job,flags=re.M)[1:]
        shells=[block for block in blocks if '        shell: ' in block]
        self.assertEqual(len(shells),3)
        required={'BASH_ENV':'/dev/null','ENV':'/dev/null','LD_PRELOAD':'','LD_LIBRARY_PATH':'','LD_AUDIT':''}
        expected_template='/usr/bin/bash --noprofile --norc -p -e -o pipefail {0}'
        with tempfile.TemporaryDirectory(prefix='ge-opencode-startup-') as temp:
            root=pathlib.Path(temp);marker=root/'ambient-hook-executed';hook=root/'bash-env'
            hook.write_text('printf hit >> '+shlex.quote(str(marker))+'\n')
            script=root/'step.sh';script.write_text('test "$BASH_ENV" = /dev/null\ntest "$ENV" = /dev/null\ntest "$LD_PRELOAD" = ""\ntest "$LD_LIBRARY_PATH" = ""\ntest "$LD_AUDIT" = ""\n[[ "$-" == *p* ]]\nprintf safe\n')
            poison={'PATH':'/usr/bin:/bin','HOME':temp,'BASH_ENV':str(hook),'ENV':str(hook),'LD_PRELOAD':str(root/'nonexistent.so'),'LD_LIBRARY_PATH':temp,'LD_AUDIT':str(root/'nonexistent-audit.so')}
            # Positive demonstration of the old startup flaw, before any
            # script-body unset runs. No provider or external access.
            baseline=subprocess.run(['/usr/bin/bash','--noprofile','--norc','-e','-o','pipefail','-c','printf old'],env={'PATH':'/usr/bin:/bin','HOME':temp,'BASH_ENV':str(hook)},capture_output=True,text=True,timeout=10)
            self.assertEqual(baseline.stdout,'old');self.assertEqual(marker.read_text(),'hit');marker.unlink()
            for block in shells:
                template=re.search(r'^        shell: (.+)$',block,re.M).group(1)
                self.assertEqual(template,expected_template)
                before_body=block.split('        run: |',1)[0]
                self.assertIn('        env:\n',before_body)
                declared=dict(re.findall(r'^          ([A-Z_]+): (.*)$',before_body,re.M))
                actual={key:('' if declared.get(key)=="''" else declared.get(key)) for key in required}
                self.assertEqual(actual,required)
                # Use the executable and switches parsed from the real
                # outer template, and merge the actual declared step env
                # before Python starts the process (same launch boundary).
                argv=[str(script) if x=='{0}' else x for x in shlex.split(template)]
                run=subprocess.run(argv,env={**poison,**actual},capture_output=True,text=True,timeout=10)
                self.assertEqual((run.returncode,run.stdout,run.stderr),(0,'safe',''));self.assertFalse(marker.exists())
                # -p still blocks BASH_ENV even if a caller controlled it;
                # separate defense from step env's dynamic-loader scrub.
                script.write_text('[[ "$-" == *p* ]]\nprintf safe\n')
                fallback=subprocess.run(argv,env={**poison,**actual,'BASH_ENV':str(hook)},capture_output=True,text=True,timeout=10)
                self.assertEqual((fallback.returncode,fallback.stdout,fallback.stderr),(0,'safe',''));self.assertFalse(marker.exists())
                script.write_text('test "$BASH_ENV" = /dev/null\ntest "$ENV" = /dev/null\ntest "$LD_PRELOAD" = ""\ntest "$LD_LIBRARY_PATH" = ""\ntest "$LD_AUDIT" = ""\n[[ "$-" == *p* ]]\nprintf safe\n')
        nested=job.split('/usr/bin/env -i PATH=/usr/bin:/bin',1)[1].split('/usr/bin/python3 -I -S -B test/e2e/hosted-opencode/oci.py --hosted',1)[0]
        keys=re.findall(r'([A-Za-z_]+)="\$([A-Za-z_]+)"',nested)
        expected=set(hosted()[0])|{'GITHUB_EVENT_PATH','GITHUB_WORKSPACE','RUNNER_TEMP','HOME','ImageOS','ImageVersion','RUNNER_NAME','RUNNER_TOOL_CACHE'}
        self.assertEqual(len(keys),27);self.assertEqual(set(a for a,b in keys),expected);self.assertTrue(all(a==b for a,b in keys))
    def test_inert_script_sandbox_boundary_unchanged(self):
        code=s.git_raw('show','HEAD:'+s.REL+'run-hosted.sh').decode()
        self.assertLess(code.index('export PATH=/usr/bin:/bin'),code.index('/usr/bin/dirname'));self.assertLess(code.index('/usr/bin/python3 -I -B "$here/scope.py"'),code.index('get \'https://api.github.com'))
        for flag in ('--net','--unshare-pid','--unshare-ipc','--disable-userns','--assert-userns-disabled','--cap-drop ALL','--no-new-privs','--remount-ro /proc','--remount-ro /','--clearenv'):
            self.assertIn(flag,code)
        self.assertEqual(s.h(code.encode()),s.ACTIVATED_BOOTSTRAP_SHA)
        self.assertEqual(s.h(s.git_raw('show',s.ACTUAL_INERT+':'+s.REL+'run-hosted.sh')),s.PINS['run-hosted.sh'])
        self.assertIn('/usr/bin/env -i PATH=/usr/bin:/bin',job_parts(s.git_raw('show','HEAD:'+s.WORKFLOW))[1][s.JOB])

    def test_actual_malicious_caller_path_cannot_skip_gate(self):
        # No hosted event: correct absolute interpreter must reject before
        # any scratch creation, mock or download. Every malicious shim would
        # leave a marker even if the real script subsequently failed.
        with tempfile.TemporaryDirectory(prefix='ge-opencode-fake-path-') as t:
            root=pathlib.Path(t);fake=root/'fake';fake.mkdir();runner=root/'runner';runner.mkdir();marker=root/'shim-called'
            for name in ('python3','python','dirname','curl','mktemp','bash','env'):
                q=fake/name;q.write_text('#!/usr/bin/bash\nprintf hit >> '+str(marker)+'\nexit 0\n');q.chmod(0o700)
            (fake/'sitecustomize.py').write_text('open('+repr(str(marker))+',"a").write("python hook")\n')
            hook=root/'bash-env';hook.write_text('printf hit >> '+str(marker)+'\n')
            script=str(s.ROOT/s.REL/'run-hosted.sh');env={'PATH':str(fake),'HOME':t,'PYTHONPATH':str(fake),'PYTHONHOME':str(fake),'PYTHONUSERBASE':str(fake),'RUNNER_TEMP':str(runner)}
            r=subprocess.run(['/usr/bin/bash','--noprofile','--norc',script],env=env,capture_output=True,text=True,timeout=25)
            self.assertNotEqual(r.returncode,0);self.assertIn('historical bwrap route disabled',r.stderr);self.assertFalse(marker.exists());self.assertEqual(list(runner.iterdir()),[])
            # Model the exact workflow's env -i child boundary: a malicious
            # caller BASH_ENV is absent before the new Bash interpreter starts.
            r=subprocess.run(['/usr/bin/env','-i','PATH=/usr/bin:/bin','RUNNER_TEMP='+str(runner),'/usr/bin/bash','--noprofile','--norc',script],env={**env,'BASH_ENV':str(hook)},capture_output=True,text=True,timeout=25)
            self.assertNotEqual(r.returncode,0);self.assertIn('historical bwrap route disabled',r.stderr);self.assertFalse(marker.exists());self.assertEqual(list(runner.iterdir()),[])

if __name__=='__main__':unittest.main(verbosity=2)
