"""Offline guards only; no Docker, hosted credentials, app or Worker execution."""
import copy,hashlib,io,json,os,pathlib,sys,tempfile,unittest,zipfile
from unittest import mock
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
import static_runtime as m,static_runtime_scope as s,static_runtime_observer as o
def source():
    e={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','GITHUB_REPOSITORY':'flowforever/GitEverything','GITHUB_REPOSITORY_ID':'1460836179','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':s.BRANCH,'GITHUB_WORKFLOW_REF':'flowforever/GitEverything/'+s.WORKFLOW+'@'+s.BRANCH,'PROFILE':s.PROFILE,'GITHUB_JOB':'linux-static-worker-runtime','GITHUB_RUN_ID':'999','GITHUB_RUN_ATTEMPT':'1','GITHUB_SHA':'1'*40,'GITHUB_WORKFLOW_SHA':'1'*40}
    event={'repository':{'id':1460836179,'full_name':'flowforever/GitEverything'},'ref':s.BRANCH,'inputs':{'profile':s.PROFILE}}
    x={'head':'1'*40,'tree':'2'*40,'parent':s.BASE,'parentTree':s.TREE,'dirty':'','paths':set(s.PINS)|{s.GUARD},'entries':dict(s.PINS),'guard':'100644 blob '+'3'*40,'controller':'100644 blob 4bc22690fc380586cf51651e39909c8ab8f53778','historical':'100644 blob deb7f15f4707bc1d06a70e88071f2d1314092a80','workerTree':'a','baseWorkerTree':'a','witTree':'b','baseWitTree':'b'}
    return x,e,event
def prior_meta(pin):
    aid,rid,jid,head,tree,size,digest,name,branch=pin
    meta={'id':aid,'name':name,'size_in_bytes':size,'digest':'sha256:'+digest,'expired':False,'workflow_run':{'id':rid,'head_sha':head,'head_branch':branch,'repository_id':1460836179,'head_repository_id':1460836179}}
    run={'id':rid,'run_attempt':1,'head_sha':head,'head_branch':branch,'event':'workflow_dispatch','path':s.WORKFLOW,'repository':{'id':1460836179},'head_repository':{'id':1460836179},'status':'completed','conclusion':'success'}
    names=['setup','checkout','guard','tools','Reproduce strict static worker twice without launching' if pin==m.STATIC else 'Actual isolated Rust Component and fixed worker synthetic runtime only','Run actions/upload-artifact@exact','cleanup','complete']
    job={'id':jid,'run_id':rid,'run_attempt':1,'head_sha':head,'name':'linux-static-worker' if pin==m.STATIC else 'plugin-platform-forward-rust-confined-worker','status':'completed','conclusion':'success','steps':[{'name':n,'status':'completed','conclusion':'success'} for n in names]}
    return meta,run,job
def fixtures():
    frames={}
    for i,n in enumerate(m.w.CASES):
        c=b'\0asm\x0d\0\x01\0'+(b'abi-version' if n=='echo' else b'wasi:filesystem/types@0.2.0' if n=='forbidden' else b'fixed')
        d=m.w.CASES[n][0]
        frames[n]=b'GEWASM1Q'+bytes([i+1])*16+b'\x09'*16+hashlib.sha256(c).digest()+hashlib.sha256(d).digest()+len(c).to_bytes(4,'big')+len(d).to_bytes(4,'big')+c+d
    return frames
class Guard(unittest.TestCase):
    def test_exact_hosted_route_scope_and_no_publication(self):
        x,e,event=source();r=s.validate(x,e,event);self.assertFalse(r['productionAuthority']);self.assertFalse(r['workerRebuilt'])
        for key,v in [('parent','0'*40),('parentTree','0'*40),('dirty',' M source'),('paths',set()),('entries',{}),('controller','wrong'),('historical','wrong'),('workerTree','foreign'),('witTree','foreign')]:
            with self.subTest(key=key),self.assertRaises(ValueError):s.validate({**x,key:v},e,event)
        for k in e:
            with self.subTest(env=k),self.assertRaises(ValueError):s.validate(x,{**e,k:'foreign'},event)
        with self.assertRaises(ValueError):s.validate(x,e,{**event,'inputs':{'profile':'refactor-baseline'}})
    def test_wrong_route_never_touches_tools_or_rootfs(self):
        with mock.patch.dict(os.environ,{},clear=True),mock.patch.object(s,'git',side_effect=AssertionError('entered git')),mock.patch.object(m.w,'docker',side_effect=AssertionError('entered OCI')),mock.patch.object(m,'rootfs',side_effect=AssertionError('entered rootfs')):
            with self.assertRaises(ValueError):m.main()
    def test_exact_artifact_live_metadata_negative(self):
        for pin in (m.STATIC,m.FIXTURE):
            meta,run,job=prior_meta(pin);m.verify_metadata(meta,run,job,pin)
            for index,k,v in [(0,'digest','sha256:'+'0'*64),(0,'expired',True),(0,'workflow_run',{**meta['workflow_run'],'head_sha':'0'*40}),(1,'run_attempt',2),(1,'event','push'),(2,'head_sha','0'*40),(2,'conclusion','failure'),(2,'steps',job['steps'][:-1])]:
                rows=copy.deepcopy([meta,run,job]);rows[index][k]=v
                with self.subTest(pin=pin[0],key=k),self.assertRaises(ValueError):m.verify_metadata(*rows,pin)
    def test_current_live_hosted_job_bound_to_identity(self):
        identity={'run':'42','attempt':'1','sourceSha':'1'*40,'host':{'runnerName':'GitHub Actions 9'}}
        run={'id':42,'run_attempt':1,'head_sha':'1'*40,'head_branch':s.BRANCH.removeprefix('refs/heads/'),'event':'workflow_dispatch','path':s.WORKFLOW,'repository':{'id':1460836179},'head_repository':{'id':1460836179},'status':'in_progress','conclusion':None}
        j={'id':123,'name':'linux-static-worker-runtime','run_id':42,'run_attempt':1,'head_sha':'1'*40,'status':'in_progress','conclusion':None,'runner_name':'GitHub Actions 9','runner_group_name':'GitHub Actions','labels':['ubuntu-24.04']}
        self.assertTrue(m.verify_current_run(run,{'jobs':[j]},identity)['currentRunAuthenticated'])
        for k,v in [('runner_group_name','self-hosted'),('runner_name','foreign'),('head_sha','0'*40),('run_attempt',2),('status','completed'),('labels',['self-hosted'])]:
            with self.assertRaises(ValueError):m.verify_current_run(run,{'jobs':[{**j,k:v}]},identity)
        with self.assertRaises(ValueError):m.verify_current_run({**run,'event':'push'},{'jobs':[j]},identity)
    def test_matching_synthetic_env_still_refuses_non_hosted_paths_before_git(self):
        _,e,_=source()
        with mock.patch.object(s,'git',side_effect=AssertionError('entered source or daemon')),self.assertRaisesRegex(ValueError,'noncanonical hosted'):
            s.exact_hosted(e)
    def test_zip_exact_roster_crc_mode_and_digest(self):
        def archive(name='good',mode=0o100644):
            f=io.BytesIO()
            with zipfile.ZipFile(f,'w') as z:
                i=zipfile.ZipInfo(name);i.create_system=3;i.external_attr=mode<<16;z.writestr(i,b'fixed')
            b=f.getvalue();return b,(*m.STATIC[:5],len(b),m.sha(b),*m.STATIC[7:])
        b,pin=archive();self.assertEqual(m.archive_members(b,pin,{'good'},100),{'good':b'fixed'})
        with self.assertRaises(ValueError):m.archive_members(b,pin,{'good'},1)
        for name,mode in [('bad',0o100644),('good',0o120777),('../good',0o100644)]:
            b,pin=archive(name,mode)
            with self.assertRaises(ValueError):m.archive_members(b,pin,{'good'},100)
    def test_fixed_prior_frames_and_current_distinct_identity(self):
        prior=fixtures();frames=m.fixed_frames(prior,'42','1')
        self.assertEqual(set(frames),set(m.CASES));self.assertTrue(all(frames[n][8:24]!=prior[n][8:24] for n in m.w.CASES))
        self.assertNotEqual(frames['echo'][8:24],frames['fresh-echo'][8:24]);self.assertNotEqual(frames['echo'][24:40],m.fixed_frames(prior,'42','2')['echo'][24:40])
        self.assertIn(b'ge:broker/credentials@0.2.0',frames['broker']);self.assertIn(b'abi-versiox',frames['wrong-abi']);self.assertEqual(frames['cancel'],b'')
        bad=dict(prior);bad['echo']=bad['echo'].replace(b'abi-version',b'abi-versioX')
        with self.assertRaises(ValueError):m.fixed_frames(bad,'42','1')
        with self.assertRaises(ValueError):m.fixed_frames(prior,'not a run','1')
    def test_current_response_identity_and_wrong_abi_denial(self):
        f=m.fixed_frames(fixtures(),'42','1')
        echo=f['echo'];data=m.w.CASES['echo'][0];response=b'GEWASM1R'+echo[8:104]+b'\0'+len(data).to_bytes(4,'big')+data
        self.assertTrue(m.response_for('echo',echo,response)['foreignExpectedIdentityRejected'])
        with self.assertRaises(ValueError):m.response_for('fresh-echo',f['fresh-echo'],response)
        abi=f['wrong-abi'];raw=b'GEWASM1R'+abi[8:104]+b'\x02\0\0\0\0';self.assertEqual(m.response_for('wrong-abi',abi,raw)['status'],2)
        with self.assertRaises(ValueError):m.response_for('wrong-abi',abi,raw+b'X')
    def test_ephemeral_signature_current_binding_and_no_key_retention(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp).resolve();e=root/'proof';e.mkdir(mode=0o700);frames=m.fixed_frames(fixtures(),'42','1');receipt,verify=m.fixture_receipt(root,e,{'run':'42','syntheticOnly':True},frames,'a'*64);verify()
            self.assertFalse(receipt['productionAuthority']);self.assertFalse((root/'ephemeral-fixture.key').exists())
            p=e/'fixture-receipt.json';p.write_bytes(p.read_bytes()+b' ')
            with self.assertRaises(ValueError):verify()
    def test_static_foreign_image_refused_before_tar_write(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/'rootfs.tar'
            with self.assertRaises(ValueError):m.rootfs(b'fake',p)
            self.assertFalse(p.exists())
    def test_actual_status_mount_network_parsers_fail_closed(self):
        good='Uid: 65532 65532 65532 65532\nGid: 65532 65532 65532 65532\n'+''.join(k+': 0000000000000000\n' for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb'))+'NoNewPrivs: 1\nSeccomp: 2\nNSpid: 99 1\n'
        self.assertTrue(o.parse_status(good)['capabilitiesZero'])
        for bad in [good.replace('65532','0',1),good.replace('CapEff: 0','CapEff: 1'),good.replace('Seccomp: 2','Seccomp: 0'),good.replace('NoNewPrivs: 1','NoNewPrivs: 0')]:
            with self.assertRaises(ValueError):o.parse_status(bad)
        cid='a'*64;mount='\n'.join(f'{i} 1 0:1 / {point} {mode} - {typ} {typ} {mode}' for i,(point,typ,mode) in enumerate([('/', 'overlay','ro'),('/proc','proc','rw'),('/dev','tmpfs','rw'),('/dev/pts','devpts','rw'),('/sys','sysfs','ro'),('/sys/fs/cgroup','cgroup2','ro')],1))
        mount+='\n'+'\n'.join(f'{i} 1 0:1 /var/lib/docker/containers/{cid}/{name} /etc/{name} rw - ext4 /dev/root rw' for i,name in enumerate(('hostname','hosts','resolv.conf'),10))
        self.assertTrue(o.parse_mounts(mount,cid)['readOnlyRoot'])
        for bad in (mount.replace('/ ro','/ rw',1),mount.replace('/proc rw','/host rw'),mount.replace('/proc rw','/proc/foreign rw'),mount.replace('/var/lib/docker/containers/'+cid,'/foreign'),mount.replace('cgroup2','ext4')):
            with self.assertRaises(ValueError):o.parse_mounts(bad,cid)
        dev='header\nheader\n  lo: 0';route='Iface\tDestination';v6='0000 lo'
        self.assertFalse(o.parse_network(dev,route,v6)['nonLoopbackRoutes'])
        for args in [(dev+'\neth0: 0',route,v6),(dev,route+'\neth0 123',v6),(dev,route,'0000 eth0')]:
            with self.assertRaises(ValueError):o.parse_network(*args)
if __name__=='__main__':unittest.main(verbosity=2)
