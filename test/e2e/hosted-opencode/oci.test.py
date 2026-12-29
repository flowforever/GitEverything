#!/usr/bin/python3
"""Local synthetic guard tests; no Docker, acquisition or executable launch."""
import copy,json,os,pathlib,subprocess,tempfile,unittest
from unittest.mock import patch
import oci as o
class Tests(unittest.TestCase):
    def image(self):
        return {'Os':'linux','Architecture':'amd64','Id':o.BASE_ID,'RepoDigests':['python@'+o.BASE_REF.split('@')[1]],'RootFS':{'Layers':list(o.BASE_LAYERS)},'Config':{'Env':list(o.BASE_ENV),'Volumes':None}}
    def inspect(self):
        h={'NetworkMode':'none','ReadonlyRootfs':True,'Privileged':False,'CapDrop':['ALL'],'SecurityOpt':['no-new-privileges'],'IpcMode':'none','PidMode':'','CgroupnsMode':'private','Tmpfs':dict(o.TMPFS),'Memory':2147483648,'MemorySwap':2147483648,'PidsLimit':256,'NanoCpus':2000000000}
        c={'User':'65532:65532','Entrypoint':['/usr/bin/env'],'OpenStdin':True,'StdinOnce':True,'Tty':False,'Env':list(o.BASE_ENV),'Hostname':'ge-opencode-fixture'}
        return {'Image':o.BASE_ID,'Config':c,'HostConfig':h,'Args':['-i','PATH=/usr/bin:/bin','LANG=C.UTF-8','PWD=/fixture','/usr/local/bin/python3','-I','-S','-B','/ge-probe/oci.py','--inside','a'*64],'Mounts':[]}
    def test_pinned_image_closure_and_env(self):
        v=self.image();o.verify_image(v,True)
        for k,value in [('Id','wrong'),('Architecture','arm64'),('RepoDigests',['wrong'])]:
            b=copy.deepcopy(v);b[k]=value
            with self.assertRaises(RuntimeError):o.verify_image(b,True)
        for k,val in [('Volumes',{'/host':{}}),('OnBuild',['RUN hostile']),('Env',['TOKEN=bad'])]:
            b=copy.deepcopy(v);b['Config'][k]=val
            with self.assertRaises(RuntimeError):o.verify_image(b,True)
        v['RootFS']['Layers']+=['sha256:'+'1'*64,'sha256:'+'2'*64];o.verify_image(v,False)
        v['RootFS']['Layers'].append('extra')
        with self.assertRaises(RuntimeError):o.verify_image(v,False)
    def test_exact_container_configuration_negatives(self):
        v=self.inspect();o.validate_inspect(v,o.BASE_ID,'a'*64)
        for k,val in [('Binds',['/home:/home:ro']),('NetworkMode','bridge'),('ReadonlyRootfs',False),('Privileged',True),('CapAdd',['SYS_ADMIN']),('SecurityOpt',['seccomp=unconfined']),('Devices',[{'PathOnHost':'/dev/kvm'}]),('PidMode','host'),('IpcMode','host'),('Tmpfs',{'/fixture':'rw'}),('Memory',1),('PortBindings',{'80':[]})]:
            b=copy.deepcopy(v);b['HostConfig'][k]=val
            with self.assertRaises(RuntimeError):o.validate_inspect(b,o.BASE_ID,'a'*64)
        for k,val in [('User','0:0'),('Env',['TOKEN=bad']),('Entrypoint',['/fixture-bin/opencode'])]:
            b=copy.deepcopy(v);b['Config'][k]=val
            with self.assertRaises(RuntimeError):o.validate_inspect(b,o.BASE_ID,'a'*64)
        b=copy.deepcopy(v);b['Mounts']=[{'Type':'bind','Destination':'/fixture','Source':'/home/runner','RW':False}]
        with self.assertRaises(RuntimeError):o.validate_inspect(b,o.BASE_ID,'a'*64)
        with self.assertRaises(RuntimeError):o.validate_inspect(v,o.BASE_ID,'b'*64)
    def mount_fixture(self):
        cid='a'*64
        rows={p:{'id':i+1,'parent':1,'device':str(i+1)+':0','root':'/','source':t,'type':t,'ro':p not in o.WRITABLE,'options':['nosuid','nodev','noexec']} for i,(p,t) in enumerate(o.MOUNTS.items())}
        for p in ('/etc/hostname','/etc/hosts','/etc/resolv.conf'):rows[p].update(root='/var/lib/docker/containers/'+cid+'/'+p.rsplit('/',1)[1],source='/dev/sda1',device='8:1')
        for p in ('/proc/bus','/proc/fs','/proc/irq','/proc/sys','/proc/sysrq-trigger'):rows[p].update(root=p.removeprefix('/proc'),device=rows['/proc']['device'])
        for p in ('/proc/interrupts','/proc/kcore','/proc/keys','/proc/latency_stats','/proc/timer_list'):rows[p].update(root='/null',device=rows['/dev']['device'])
        return rows,cid
    def test_exact_mount_roster_and_mode(self):
        rows,cid=self.mount_fixture();o.validate_mounts(rows,cid)
        for p,field,value in [('/','ro',False),('/proc/sys','ro',False),('/fixture','type','ext4'),('/tmp','options',['nosuid']),('/etc/hosts','root','/home/runner/hosts'),('/etc/hosts','device','9:9'),('/proc/sys','root','/'),('/proc/kcore','root','/host'),('/fixture','source','/dev/sda'),('/tmp','device',rows['/fixture']['device'])]:
            b=copy.deepcopy(rows);b[p][field]=value
            with self.assertRaises(RuntimeError):o.validate_mounts(b,cid)
        b=copy.deepcopy(rows);b['/host']={'type':'ext4','ro':True,'options':[]}
        with self.assertRaises(RuntimeError):o.validate_mounts(b,cid)
        with self.assertRaises(RuntimeError):o.validate_mounts(rows,'b'*64)
    def test_kernel_namespace_and_privilege_negatives(self):
        host={k:k+':[10]' for k in o.NS};actual={k:k+':[11]' for k in o.NS};o.validate_namespaces(actual,host)
        for k in o.NS:
            b=dict(actual);b[k]=host[k]
            with self.assertRaises(RuntimeError):o.validate_namespaces(b,host)
        s={'Uid':'65532 65532 65532 65532','Gid':'65532 65532 65532 65532','Groups':'','NoNewPrivs':'1','Seccomp':'2','NSpid':'123 1',**{k:'0' for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb')}};o.validate_status(s)
        for k,v in [('Uid','0 0 0 0'),('Groups','1000'),('CapBnd','1'),('Seccomp','0'),('NoNewPrivs','0'),('NSpid','123')]:
            with self.assertRaises(RuntimeError):o.validate_status({**s,k:v})
    def test_observed_redundant_primary_group_only_no_additional_membership(self):
        # Actual #282 bounded inner+outer diagnostic: exact 65532 in all
        # real/effective/saved/filesystem uid/gid slots and Groups [65532].
        # Moby 28.0.4 daemon/oci_linux.go adds primary GID itself.
        # Linux kernel in_group_p/in_egroup_p checks this GID already.
        base={'Uid':'65532 65532 65532 65532','Gid':'65532 65532 65532 65532','Groups':'65532','NoNewPrivs':'1','Seccomp':'2','NSpid':'1',**{k:'0' for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb')}}
        exact={'uidSlots':[65532]*4,'gidSlots':[65532]*4,'groups':[65532]}
        self.assertEqual(o.validate_status(base,True),exact)
        self.assertEqual(o.validate_status({**base,'NSpid':'2810 1'}),exact)
        for inner in (True,False):
            valid={**base,'NSpid':'1' if inner else '2810 1'}
            self.assertEqual(o.validate_status({**valid,'Groups':''},inner),{**exact,'groups':[]})
            for bad in ('0','1000','65533','65532 0','0 65532','65532 65532','65532 1000','65532 65533','065532','+65532'):
                with self.subTest(inner=inner,groups=bad),self.assertRaises(RuntimeError):o.validate_status({**valid,'Groups':bad},inner)
            for key in ('Uid','Gid'):
                for index in range(4):
                    slots=['65532']*4;slots[index]='0'
                    with self.assertRaises(RuntimeError):o.validate_status({**valid,key:' '.join(slots)},inner)
            for key,value in [('CapEff','1'),('CapBnd','1'),('NoNewPrivs','0'),('Seccomp','0')]:
                with self.assertRaises(RuntimeError):o.validate_status({**valid,key:value},inner)
        source=pathlib.Path(o.__file__).read_text()
        self.assertIn("ready['proof']['identityStatus']==observed['identityStatus']",source)
        self.assertIn("after==observed",source);self.assertIn("guard(inner_sha)==proof",source)
        self.assertIn("'identityStatus':identity_status",source)
        self.assertLess(source.index("ready['proof']['identityStatus']==observed['identityStatus']"),source.index("send(proc,'ACTIVATE"))
    def test_strict_host_scope_denies_before_any_acquisition(self):
        with tempfile.TemporaryDirectory() as name:
            root=pathlib.Path(name);env={'PATH':'/nonexistent','HOME':name,'RUNNER_TEMP':name}
            p=subprocess.run(['/usr/bin/python3','-I','-S','-B',str(pathlib.Path(o.__file__).resolve()),'--hosted'],env=env,capture_output=True,timeout=20)
            self.assertNotEqual(p.returncode,0);self.assertIn(b'wrong exact hosted OCI route',p.stderr);self.assertEqual(list(root.iterdir()),[])
    def test_synthetic_host_markers_cannot_authorize_noncanonical_checkout(self):
        with tempfile.TemporaryDirectory() as name:
            root=pathlib.Path(name);env={'PATH':'/nonexistent','HOME':name,'RUNNER_TEMP':name,'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':'refs/heads/test/plugin-opencode-real-probe','GITHUB_JOB':'plugin-opencode-real-probe','GE_OPENCODE_REAL_PROBE':'controlled-loopback-provider','ImageOS':'ubuntu24','ImageVersion':'20261129.29.1','RUNNER_NAME':'GitHub Actions 123','RUNNER_TOOL_CACHE':'/opt/hostedtoolcache'}
            p=subprocess.run(['/usr/bin/python3','-I','-S','-B',str(pathlib.Path(o.__file__).resolve()),'--hosted'],env=env,capture_output=True,timeout=20)
            self.assertNotEqual(p.returncode,0);self.assertIn(b'noncanonical hosted checkout/temp/event or Python startup',p.stderr);self.assertEqual(list(root.iterdir()),[])
    def test_absent_resource_requires_exact_error_and_responsive_daemon(self):
        good=subprocess.CompletedProcess([],1,b'[]',b'Error response from daemon: No such container: abc')
        with patch.object(o,'daemon_version',return_value='28.0.4'),patch.object(o.subprocess,'run',return_value=good):
            self.assertTrue(o.absent_resource(pathlib.Path('/tmp'),'container','abc')['absent'])
        for bad in (subprocess.CompletedProcess([],1,b'[]',b'cannot connect to daemon'),subprocess.CompletedProcess([],0,b'[]',b''),subprocess.CompletedProcess([],1,b'[]',b'Error response from daemon: No such container: foreign')):
            with patch.object(o,'daemon_version',return_value='28.0.4'),patch.object(o.subprocess,'run',return_value=bad):
                with self.assertRaises(RuntimeError):o.absent_resource(pathlib.Path('/tmp'),'container','abc')
    def test_live_run_and_exact_runner_job_identity(self):
        r={'runId':'123','attempt':'2','source':'a'*40,'host':{'runnerName':'GitHub Actions 123'}}
        run={'id':123,'run_attempt':2,'head_sha':'a'*40,'head_branch':'test/plugin-opencode-real-probe','event':'workflow_dispatch','status':'in_progress','repository':{'id':1460836179,'full_name':'flowforever/GitEverything'},'head_repository':{'id':1460836179,'full_name':'flowforever/GitEverything'},'path':'.github/workflows/e2e-regression.yml'}
        job={'id':456,'name':'plugin-opencode-real-probe','run_id':123,'head_sha':'a'*40,'status':'in_progress','runner_name':'GitHub Actions 123','run_attempt':2,'runner_group_id':0,'runner_group_name':'GitHub Actions','labels':['ubuntu-24.04'],'conclusion':None}
        jobs={'total_count':62,'jobs':[job]+[{'name':str(i),'status':'completed','conclusion':'skipped'} for i in range(61)]}
        self.assertEqual(o.live_identity(r,run,jobs)['jobId'],456)
        for k,val in [('id',999),('run_attempt',1),('head_sha','b'*40),('status','completed'),('head_branch','master'),('path','other.yml'),('head_repository',{'id':3,'full_name':'wrong'})]:
            with self.assertRaises(RuntimeError):o.live_identity(r,{**run,k:val},jobs)
        for k,val in [('runner_name','self-hosted'),('run_id',0),('head_sha','b'*40),('status','completed'),('run_attempt',1),('runner_group_id',2),('runner_group_name','other'),('labels',['self-hosted']),('conclusion','success')]:
            b=copy.deepcopy(jobs);b['jobs'][0][k]=val
            with self.assertRaises(RuntimeError):o.live_identity(r,run,b)
        b=copy.deepcopy(jobs);b['jobs'][1]['status']='in_progress'
        with self.assertRaises(RuntimeError):o.live_identity(r,run,b)
    def test_http_diagnostic_captures_only_numeric_headers_and_safe_backoff(self):
        def metadata(code,lines=b''):
            return o.live_http_headers(b'HTTP/2 '+str(code).encode()+b'\r\n'+lines+b'\r\n',code)
        valid=metadata(429,b'Retry-After: 5\r\nX-RateLimit-Remaining: 3\r\nX-RateLimit-Reset: 1800000000\r\nSet-Cookie: secret\r\n')
        self.assertEqual(valid,{'headersValid':True,'retryAfterPresent':True,'retryAfterSeconds':5,'rateLimitRemaining':3,'rateLimitResetEpoch':1800000000})
        self.assertEqual(o.live_retry_delay(429,22,valid,1),5);self.assertEqual(o.live_retry_delay(429,22,valid,2),5);self.assertIsNone(o.live_retry_delay(429,22,valid,3))
        self.assertIsNone(o.live_retry_delay(429,22,metadata(429),1))
        for code in (403,404,301,401,400,418):
            self.assertIsNone(o.live_retry_delay(code,22,metadata(code,b'Retry-After: 2\r\n'),1))
        for code in (500,502,503,504):
            self.assertEqual(o.live_retry_delay(code,22,metadata(code),1),2);self.assertEqual(o.live_retry_delay(code,22,metadata(code),2),4)
        for header in (b'X-RateLimit-Remaining: 0\r\nRetry-After: 1\r\n',b'Retry-After: 99\r\n',b'Retry-After: Fri, 01 Jan 2027 00:00:00 GMT\r\n',b'Retry-After: 1\r\nRetry-After: 2\r\n',b'X-RateLimit-Remaining: secret\r\nRetry-After: 1\r\n'):
            for code in (429,503):
                result=metadata(code,header);self.assertNotIn('secret',json.dumps(result));self.assertIsNone(o.live_retry_delay(code,22,result,1))
        self.assertFalse(o.live_http_headers(b'HTTP/2 403\r\n\r\n',429)['headersValid'])
        self.assertFalse(o.live_http_headers(b'x'*65537,429)['headersValid'])
    def test_fixed_public_http_actual_attempt_record_and_failure_no_raw(self):
        receipt={'runId':'123','attempt':'1','source':'a'*40}
        def response(code,header=b'',body=b'{"ok":true}',exit_code=None):
            return (code,header,body,exit_code if exit_code is not None else (0 if code==200 else 22))
        def run_case(responses,expected_attempts,expect_success):
            with tempfile.TemporaryDirectory() as t:
                root=pathlib.Path(t);work=root/'work';work.mkdir();evidence=root/'evidence';evidence.mkdir()
                seen=[];rows=[]
                def fake(cmd,**kwargs):
                    seen.append(cmd)
                    self.assertIn('https://api.github.com/repos/flowforever/GitEverything/actions/runs/123/attempts/1',cmd)
                    self.assertEqual(cmd[:3],['/usr/bin/curl','-q','--fail'])
                    self.assertNotIn('--location',cmd);self.assertNotIn('--user',cmd);self.assertNotIn('--header',cmd)
                    self.assertEqual(kwargs['env'],o.host_env(work))
                    code,header,body,exit_code=responses[len(seen)-1]
                    pathlib.Path(cmd[cmd.index('--dump-header')+1]).write_bytes(b'HTTP/2 '+str(code).encode()+b'\r\n'+header+b'\r\n')
                    pathlib.Path(cmd[cmd.index('-o')+1]).write_bytes(body)
                    return subprocess.CompletedProcess(cmd,exit_code,str(code).encode(),b'secret curl error')
                with patch.object(o.subprocess,'run',side_effect=fake),patch.object(o.time,'sleep') as sleep:
                    if expect_success:self.assertEqual(o.live_api_request(work,receipt,evidence,rows,'run'),{'ok':True})
                    else:
                        with self.assertRaises(RuntimeError):o.live_api_request(work,receipt,evidence,rows,'run')
                    self.assertEqual(len(seen),expected_attempts)
                    self.assertEqual(sleep.call_count,expected_attempts-1)
                proof=json.loads((evidence/'live-api-attempts.json').read_text());self.assertEqual(proof['attempts'],rows);self.assertFalse(proof['productionAuthority'])
                self.assertNotIn('secret',json.dumps(proof))
                self.assertEqual(list(work.iterdir()),[work/'live-run.json'] if expect_success else [])
                self.assertEqual(rows[-1]['bodyVerified'],expect_success)
        run_case([response(503,body=b'secret error'),response(200)],2,True)
        run_case([response(429,b'Retry-After: 1\r\nX-RateLimit-Remaining: 1\r\n',b'secret error'),response(200)],2,True)
        for code in (403,404,429):run_case([response(code,body=b'secret error')],1,False)
        run_case([response(429,b'Retry-After: 99\r\n',b'secret error')],1,False)
        run_case([response(429,b'Retry-After: 1\r\nX-RateLimit-Remaining: 0\r\n',b'secret error')],1,False)
        run_case([response(503,body=b'secret error')]*3,3,False)
    def test_successful_run_response_rate_limit_zero_never_queries_jobs(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);receipt={'runId':'123','attempt':'1','source':'a'*40}
            def fake(work,r,evidence,rows,kind):
                rows.append({'rateLimitRemaining':0});return {}
            with patch.object(o,'live_api_request',side_effect=fake) as req:
                with self.assertRaisesRegex(RuntimeError,'exhausted before jobs'):o.authenticate_live(root,receipt,root)
                self.assertEqual(req.call_count,1);self.assertEqual(req.call_args.args[-1],'run')
    def test_cleanup_recovers_created_name_even_without_valid_returned_id(self):
        name='ge-opencode-'+'a'*32;cid='b'*64;labels={'nonce':'a'};image=o.BASE_ID
        obj={'Id':cid,'Name':'/'+name,'Config':{'Labels':labels},'Image':image,'State':{'Running':False}}
        absence={'absent':True}
        with patch.object(o,'query_resource',return_value=(obj,None)),patch.object(o,'dock') as rm,patch.object(o,'absent_resource',return_value=absence),patch.object(o,'observed_cid_absent',return_value={'cgroupDescendantCount':0}):
            for missing in (None,'malformed'):
                proof=o.cleanup_created_name(pathlib.Path('/tmp'),name,missing,image,labels,None);self.assertEqual(proof[-1]['cgroupDescendantCount'],0)
            self.assertEqual(rm.call_count,2);self.assertEqual(rm.call_args.args[1:],('rm','-f',cid))
        for bad in ({**obj,'Image':'sha256:'+'c'*64},{**obj,'Config':{'Labels':{'other':'foreign'}}},{**obj,'Name':'/foreign'}):
            with patch.object(o,'query_resource',return_value=(bad,None)),patch.object(o,'dock') as rm:
                with self.assertRaises(RuntimeError):o.cleanup_created_name(pathlib.Path('/tmp'),name,None,image,labels,None)
                rm.assert_not_called()
        with patch.object(o,'query_resource',return_value=(obj,None)),patch.object(o,'dock') as rm:
            with self.assertRaises(RuntimeError):o.cleanup_created_name(pathlib.Path('/tmp'),name,'d'*64,image,labels,None)
            rm.assert_not_called()
    def test_cleanup_recovers_image_tag_after_timeout_without_image_id(self):
        tag='ge-opencode-fixture:'+'a'*32;labels={'nonce':'a'};obj=self.image();obj['RootFS']['Layers']+=['sha256:'+'1'*64,'sha256:'+'2'*64];obj['Config']['Labels']=labels
        with patch.object(o,'query_resource',return_value=(obj,None)),patch.object(o,'dock') as rm,patch.object(o,'absent_resource',return_value={'absent':True}):
            self.assertEqual(len(o.cleanup_image(pathlib.Path('/tmp'),tag,None,labels)),2);rm.assert_called_once_with(pathlib.Path('/tmp'),'image','rm',tag,timeout=30)
        obj['Config']['Labels']={'foreign':'label'}
        with patch.object(o,'query_resource',return_value=(obj,None)),patch.object(o,'dock') as rm:
            with self.assertRaises(RuntimeError):o.cleanup_image(pathlib.Path('/tmp'),tag,None,labels)
            rm.assert_not_called()
    def test_cleanup_attempts_controller_and_image_even_if_container_cleanup_fails(self):
        from unittest.mock import Mock
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);name='ge-opencode-'+'a'*32;proc=Mock();proc.poll.return_value=None
            with patch.object(o,'cleanup_created_name',side_effect=RuntimeError('failed container proof')),patch.object(o,'cleanup_image',return_value=[{'absent':True}]) as image:
                with self.assertRaisesRegex(RuntimeError,'container'):o.cleanup_all(root,name,None,None,{},None,proc,root)
                proc.kill.assert_called_once();proc.wait.assert_called_once_with(10);image.assert_called_once_with(root,'ge-opencode-fixture:'+'a'*32,None,{})
            proof=json.loads((root/'cleanup.json').read_text());self.assertEqual(proof['errors'][0]['stage'],'container');self.assertIn({'controllerCliReaped':True},proof['proof'])
    def test_static_activation_precedes_version_and_no_host_mount(self):
        s=pathlib.Path(o.__file__).read_text()
        self.assertLess(s.index('live=authenticate_live'),s.index("docker_socket=P("));self.assertLess(s.index('observed=observed_kernel'),s.index("send(proc,'ACTIVATE"))
        self.assertLess(s.index("need(sys.stdin.readline(256).strip()=='ACTIVATE"),s.index('probe.run(inner_sha)'))
        self.assertIn('after=observed_kernel',s);self.assertIn("'--network','none','--read-only','--cap-drop','ALL'",s);self.assertNotIn("'--privileged'",s);self.assertNotIn("'--volume'",s)
        self.assertIn("dock(work,'rm','-f',cid",s)
if __name__=='__main__':unittest.main(verbosity=2)
