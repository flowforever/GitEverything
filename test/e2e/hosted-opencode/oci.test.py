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
    def test_categorical_identity_fields_only_and_strict_policy_unchanged(self):
        same={'Uid':'65532 65532 65532 65532','Gid':'65532 65532 65532 65532','Groups':'','NoNewPrivs':'1','Seccomp':'2','NSpid':'1',**{k:'0' for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb')}}
        good=o.identity_diagnostic(same);self.assertEqual(good,{'uidSlots':[65532]*4,'gidSlots':[65532]*4,'groups':[],'uidAllExpected':True,'gidAllExpected':True,'groupsEmpty':True})
        self.assertEqual(o.validate_identity_diagnostic(good),good);o.validate_status(same,True)
        for k,v,field,out in [('Uid','65532 0 65532 65532','uidSlots',[65532,0,65532,65532]),('Gid','65532 65532 0 65532','gidSlots',[65532,65532,0,65532]),('Groups','65532','groups',[65532]),('Groups','65532 1000','groups',[65532,1000]),('Groups','bad-SECRET/PATH','groups',None),('Groups','2 '*65,'groups',None),('Uid','0 0 0','uidSlots',None),('Gid','4294967296 0 0 0','gidSlots',None)]:
            raw={**same,k:v,'Name':'do-not-emit','Token':'SECRET','ResourcePath':'/private'}
            row=o.validate_identity_diagnostic(o.identity_diagnostic(raw));self.assertEqual(row[field],out)
            self.assertNotIn('SECRET',json.dumps(row));self.assertNotIn('ResourcePath',json.dumps(row))
            with self.assertRaises(RuntimeError):o.validate_status(raw,True)
        for bad in ({**good,'extra':'secret'},{**good,'groups':['65532']},{**good,'groups':[65532]},{**good,'uidSlots':[True]*4},{**good,'gidAllExpected':False}):
            with self.assertRaises(RuntimeError):o.validate_identity_diagnostic(bad)
    def test_host_diagnostic_reads_owned_kernel_identity_only(self):
        host={k:k+':[10]' for k in o.NS};actual={k:k+':[11]' for k in o.NS}
        raw={'pid':222,'startTicks':'123','namespaces':actual,'hostNamespaces':host,'fields':{'Uid':'65532 65532 65532 65532','Gid':'65532 65532 65532 65532','Groups':'65532'}}
        with patch.object(o,'command',return_value=json.dumps(raw).encode()) as cmd:
            result,snapshot=o.observed_identity_diagnostic(pathlib.Path('/tmp'),222,host,'a'*64)
            self.assertEqual(result['groups'],[65532]);self.assertEqual(snapshot,{'pid':222,'startTicks':'123','namespaces':actual})
            self.assertEqual(cmd.call_args.args[0][-3:],['identity-diagnostic','222','a'*64])
        for bad in ({**raw,'pid':223},{**raw,'hostNamespaces':actual},{**raw,'namespaces':host},{**raw,'fields':{**raw['fields'],'environ':'secret'}},{**raw,'startTicks':'bad'}):
            with patch.object(o,'command',return_value=json.dumps(bad).encode()):
                with self.assertRaises(RuntimeError):o.observed_identity_diagnostic(pathlib.Path('/tmp'),222,host,'a'*64)
    def test_diagnostic_only_never_activates_external_binary_and_keeps_strict_guard(self):
        s=pathlib.Path(o.__file__).read_text()
        self.assertLess(s.index('live=authenticate_live'),s.index("docker_socket=P("))
        self.assertLess(s.index('outer,observed=observed_identity_diagnostic'),s.index("send(proc,'DIAGNOSTIC-STOP"))
        self.assertLess(s.index("uid-gid-diagnostic.json"),s.index("send(proc,'DIAGNOSTIC-STOP"))
        self.assertNotIn("send(proc,'ACTIVATE",s);self.assertNotIn("probe.run(inner_sha)",s);self.assertNotIn("phase':'isolated-ready'",s)
        self.assertIn("validate_status(raw,True)",s);self.assertIn("validate_status(status(P('/proc/self/status').read_text()),True)",s)
        self.assertIn("'--network','none','--read-only','--cap-drop','ALL'",s);self.assertNotIn("'--privileged'",s);self.assertNotIn("'--volume'",s)
        self.assertIn("cleanup_all(work,container_name,cid,image,labels,observed,proc,evidence)",s)

if __name__=='__main__':unittest.main(verbosity=2)
