"""Pure local negative guard tests; not OCI or native proof."""
import copy,hashlib,importlib.util,unittest
from types import SimpleNamespace
from pathlib import Path
spec=importlib.util.spec_from_file_location('fixture',Path(__file__).with_name('confined_worker.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def frame(i,name):
    component=b'\0asm\x0d\0\x01\0';data=m.CASES[name][0]
    return b'GEWASM1Q'+bytes([i])*16+bytes([9])*16+hashlib.sha256(component).digest()+hashlib.sha256(data).digest()+len(component).to_bytes(4,'big')+len(data).to_bytes(4,'big')+component+data
def wire(name,f,status,data):
    return b'GEWASM1R'+f[8:104]+bytes([status])+len(data).to_bytes(4,'big')+data
def container():
    return {'Id':'a'*64,'Image':'sha256:'+'b'*64,'Path':'/worker','Args':['--worker-v1'],'Mounts':[],
      'Config':{'User':'65532:65532','Env':['PATH=','HOME=/nonexistent'],'Hostname':'ge-synthetic-worker','OpenStdin':True,'Tty':False},
      'HostConfig':{'Privileged':False,'ReadonlyRootfs':True,'NetworkMode':'none','IpcMode':'none','PidMode':'','UTSMode':'','CgroupnsMode':'private','CapDrop':['ALL'],'CapAdd':[],'SecurityOpt':['no-new-privileges'],'Memory':m.MEM,'MemorySwap':m.MEM,'NanoCpus':1_000_000_000,'PidsLimit':64,'Ulimits':[{'Name':'nofile','Soft':64,'Hard':64},{'Name':'core','Soft':0,'Hard':0}]}}
class Guard(unittest.TestCase):
    def test_exact_fixed_fixture_frame_digests_and_mutations(self):
        rows={k:frame(i+1,k) for i,k in enumerate(m.CASES)}
        raw=''.join(f'{n} {f.hex()}\n' for n,f in rows.items()).encode();self.assertEqual(m.fixture_frames(raw),rows)
        for bad in [raw+b'foreign 00\n',raw+raw,raw[:-3],raw.replace(b'foo',b'bar')+b'echo 00\n']:
            with self.assertRaises(ValueError):m.fixture_frames(bad)
        original=rows['echo'];tamper=bytearray(original);tamper[-1]^=1
        with self.assertRaises(ValueError):m.fixture_frames(raw.replace(original.hex().encode(),tamper.hex().encode()))
    def test_response_exact_identity_status_output_and_length(self):
        f=frame(1,'echo');good=wire('echo',f,0,m.CASES['echo'][0]);self.assertEqual(m.response('echo',f,good)['status'],0)
        for bad in [good+b'\0',good[:-1],wire('echo',frame(2,'echo'),0,m.CASES['echo'][0]),wire('echo',f,3,b''),wire('echo',f,0,b'foreign')]:
            with self.assertRaises(ValueError):m.response('echo',f,bad)
        f=frame(4,'rust-transform');raw=m.CASES['rust-transform'][0];expected=bytes(x^0xa5 for x in raw)
        self.assertEqual(m.response('rust-transform',f,wire('rust-transform',f,0,expected))['status'],0)
        with self.assertRaises(ValueError):m.response('rust-transform',f,wire('rust-transform',f,0,raw))
        f=frame(2,'forbidden');self.assertEqual(m.response('forbidden',f,wire('forbidden',f,3,b''))['status'],3)
        with self.assertRaises(ValueError):m.response('forbidden',f,wire('forbidden',f,3,b'leak'))
    def test_container_guard_does_not_accept_weaker_policy(self):
        x=container();self.assertEqual(m.verify_container(x,x['Image'],x['Id'])['hostMountCount'],0)
        for group,k,v in [('HostConfig','Privileged',True),('HostConfig','ReadonlyRootfs',False),('HostConfig','NetworkMode','bridge'),('HostConfig','IpcMode','host'),('HostConfig','PidMode','host'),('HostConfig','CgroupnsMode','host'),('HostConfig','CapDrop',[]),('HostConfig','SecurityOpt',['seccomp=unconfined']),('HostConfig','Memory',0),('HostConfig','MemorySwap',-1),('HostConfig','NanoCpus',0),('HostConfig','PidsLimit',0),('HostConfig','Devices',[{'PathOnHost':'/dev/sda'}]),('Config','User','0:0'),('Config','Env',['GH_TOKEN=synthetic'])]:
            bad=copy.deepcopy(x);bad[group][k]=v
            with self.assertRaises(ValueError):m.verify_container(bad,x['Image'],x['Id'])
        bad=copy.deepcopy(x);bad['Mounts']=[{'Source':'/'}]
        with self.assertRaises(ValueError):m.verify_container(bad,x['Image'],x['Id'])
    def test_cleanup_requires_exact_owned_name_image_id_and_absence(self):
        x=container();name='ge-worker-fixture-synthetic';x['Name']='/'+name;x['Config']['Labels']={'ge.synthetic-fixture':'true'}
        self.assertEqual(m.owned_container(x,name,x['Image'],x['Id']),x['Id'])
        for other in [dict(x,Name='/foreign'),dict(x,Image='foreign'),dict(x,Id='b'*64)]:
            with self.assertRaises(ValueError):m.owned_container(other,name,x['Image'],x['Id'])
        self.assertTrue(m.missing_exact('container',x['Id'],SimpleNamespace(returncode=1,stderr=('Error: No such object: '+x['Id']).encode())))
        for msg in ['Cannot connect to Docker daemon','Error: No such object: foreign','Error: No such image: '+x['Id']]:
            self.assertFalse(m.missing_exact('container',x['Id'],SimpleNamespace(returncode=1,stderr=msg.encode())))
    def test_loader_paths_never_accept_unresolved_external_or_traversal(self):
        good='linux-vdso.so.1 (0x34)\nlibc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0x56)\n/lib64/ld-linux-x86-64.so.2 (0x78)\n'
        self.assertEqual(m.safe_library_paths(good),['/lib/x86_64-linux-gnu/libc.so.6','/lib64/ld-linux-x86-64.so.2'])
        for bad in [good+'foo => not found\n',good+'foo => /tmp/synthetic.so (0x12)\n',good+'foo => /lib/../tmp/a.so (0x12)\n',good.replace('/lib64/ld-linux-x86-64.so.2','/lib/not-loader')]:
            with self.assertRaises(ValueError):m.safe_library_paths(bad)
if __name__=='__main__':unittest.main()
