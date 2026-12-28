"""Synthetic replay mutation tests, no actual native/OCI evidence."""
import copy,importlib.util,json,tempfile,unittest
from pathlib import Path
def load(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
s=load('confined_scope');t=load('confined_worker.test');w=s.w
def put(root,name,value):
    (root/name).write_bytes(value if isinstance(value,bytes) else json.dumps(value).encode())
def fixture(root):
    scope={'sourceSha':'a'*40,'sourceTree':'b'*40}
    component=b'\0asm\x0d\0\x01\0';core=b'\0asm\x01\0\0\0'
    for n,v in [('rust-guest-core-a.wasm',core),('rust-guest-core-b.wasm',core),('rust-guest-component.wasm',component)]:put(root,n,v)
    image='sha256:'+'c'*64;p={'schemaVersion':1,'source':scope['sourceSha'],'tree':scope['sourceTree'],'imageId':image,'rootfsSha256':'d'*64,'lockSha256':w.sha((s.ROOT/'plugin-host/Cargo.lock').read_bytes()),'files':{'worker':'e'*64},'dockerSecurityOptions':['name=seccomp,profile=builtin'],'productionAuthority':False,'installedSandboxVerified':False,'thirdPartyExecuted':False,'syntheticOnly':True,'rustGuest':{'target':'wasm32-unknown-unknown','compiler':'rustc 1.98.0 synthetic','linkArgs':['--export-memory','--max-memory=16777216'],'targetLibrarySha256':{'libcore-synthetic.rlib':'f'*64},'guestLockSha256':w.sha((s.ROOT/'plugin-host/examples/rust-transform-guest/Cargo.lock').read_bytes()),'WitSha256':w.sha((s.ROOT/'plugin-host/wit/isolated-transform.wit').read_bytes()),'reproducibleIndependentBuilds':2,'coreSha256':w.sha(core),'coreBytes':len(core),'componentSha256':w.sha(component),'noWasi':True},'cases':[]}
    tag='ge-confined-worker-fixture:'+'a'*32;p['imageTag']=tag
    put(root,'image-before.json',[{'Id':image,'RepoTags':[tag],'Config':{'Labels':{'ge.synthetic-image':'a'*32}}}])
    put(root,'image-cleanup.json',{'imageTag':tag,'absent':True,'inspectExit':1,'inspectStderr':'Error: No such image: '+tag,'daemonVersion':'synthetic'})
    for i,n in enumerate([*w.CASES,'cancel']):
        x=t.container();cid=str(i+1)*64;name='ge-worker-fixture-'+str(i+1)*32;x.update(Id=cid,Image=image,Name='/'+name);x['Config']['Labels']={'ge.synthetic-fixture':'true'};iso=w.verify_container(x,image,cid)
        put(root,n+'-container-before.json',x)
        c={'case':n,'containerId':cid,'containerName':name,'isolation':iso,'exitCode':0}
        if n=='cancel':
            c.update(startedPid=123,exitCode=137,noResultAccepted=True);out=b'';put(root,n+'-container-running.json',{'Running':True,'Pid':123})
        else:
            f=t.frame(i+1,n);put(root,n+'-request.bin',f);status=next(iter(w.CASES[n][1]));data=w.CASES[n][0] if status==0 else b''
            if n=='rust-transform':data=bytes(v^0xa5 for v in data)
            out=t.wire(n,f,status,data);c['response']=w.response(n,f,out)
        put(root,n+'-response.bin',out);put(root,n+'-container-terminal.json',{'Status':'exited','ExitCode':c['exitCode'],'OOMKilled':False})
        put(root,n+'-cleanup.json',{'containerId':cid,'absent':True,'inspectExit':1,'inspectStderr':'Error: No such container: '+cid,'daemonVersion':'synthetic'})
        p['cases'].append(c)
    put(root,'runtime-result.json',p);return scope,p
class Replay(unittest.TestCase):
    def test_exact_synthetic_replay_and_false_flags(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);scope,p=fixture(root);r=s.verify_result(root,scope)
            self.assertEqual(r['cases'],['echo','forbidden','loop','rust-transform','cancel'])
            self.assertFalse(r['productionAuthority']);self.assertFalse(r['installedSandboxVerified'])
            for k in ('productionAuthority','installedSandboxVerified','thirdPartyExecuted'):
                bad=copy.deepcopy(p);bad[k]=True;put(root,'runtime-result.json',bad)
                with self.assertRaises(ValueError):s.verify_result(root,scope)
    def test_wrong_compiled_bytes_result_cleanup_identity_and_missing_case_denied(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);scope,p=fixture(root)
            for name,bad in [('rust-guest-core-b.wasm',b'foreign'),('rust-transform-response.bin',b'wrong'),('cancel-container-running.json',b'{"Running":false,"Pid":123}'),('cancel-cleanup.json',b'{"containerId":"foreign","absent":true}')]:
                old=(root/name).read_bytes();put(root,name,bad)
                with self.assertRaises((ValueError,KeyError)):s.verify_result(root,scope)
                put(root,name,old)
            bad=copy.deepcopy(p);bad['cases'].pop();put(root,'runtime-result.json',bad)
            with self.assertRaises(ValueError):s.verify_result(root,scope)
    def test_scope_requires_owner_manual_branch_and_profile(self):
        with self.assertRaises(ValueError):s.exact_source({})
        with self.assertRaises(ValueError):s.unique_json(b'{"source":"a","source":"b"}')
if __name__=='__main__':unittest.main()
