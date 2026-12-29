#!/usr/bin/env python3
import copy, io, json, os, pathlib, socket, tarfile, tempfile, threading, unittest
from unittest.mock import patch
import probe as m

class TestProbe(unittest.TestCase):
    def metadata(self):
        return ({'id':m.RELEASE_ID,'tag_name':'v'+m.VERSION,'immutable':True,'assets':[{'name':m.ASSET,'id':m.ASSET_ID,'digest':'sha256:'+m.ASSET_SHA,'size':m.ASSET_SIZE,'browser_download_url':'https://github.com/anomalyco/opencode/releases/download/v'+m.VERSION+'/'+m.ASSET}]},{'ref':'refs/tags/v'+m.VERSION,'object':{'type':'commit','sha':m.COMMIT}})
    def test_metadata_exact(self):
        release,tag=self.metadata();self.assertTrue(m.validate_metadata(release,tag).endswith(m.ASSET));
        for key,bad in [('immutable',False),('tag_name','v999'),('id',1)]:
            r,t=self.metadata();r[key]=bad
            with self.assertRaises(RuntimeError):m.validate_metadata(r,t)
        for key,bad in [('id',0),('size',12),('digest','sha256:bad'),('browser_download_url','https://example.invalid/other')]:
            r,t=self.metadata();r['assets'][0][key]=bad
            with self.assertRaises(RuntimeError):m.validate_metadata(r,t)
        r,t=self.metadata();t['object']['sha']='other'
        with self.assertRaises(RuntimeError):m.validate_metadata(r,t)
    def archive(self,base,entries):
        p=base/'artifact.tgz'
        with tarfile.open(p,'w:gz') as f:
            for name,payload,typ in entries:
                w=tarfile.TarInfo(name);w.type=typ;w.size=len(payload) if typ==tarfile.REGTYPE else 0;w.linkname='elsewhere' if typ==tarfile.SYMTYPE else '';f.addfile(w,io.BytesIO(payload) if typ==tarfile.REGTYPE else None)
        return p
    def test_extract_one_elf_and_bad_entries(self):
        elf=b'\x7fELF\x02\x01'+b'\x00'*12+b'\x3e\x00'+b'\x00'*50
        for entries,ok in [([('opencode',elf,tarfile.REGTYPE)],True),([('../opencode',elf,tarfile.REGTYPE)],False),([('opencode',b'',tarfile.SYMTYPE)],False),([('opencode',elf,tarfile.REGTYPE),('extra',elf,tarfile.REGTYPE)],False),([('opencode',b'not-elf',tarfile.REGTYPE)],False)]:
            with tempfile.TemporaryDirectory() as tmp:
                base=pathlib.Path(tmp);p=self.archive(base,entries);out=base/'out'
                with patch.object(m,'ASSET_SIZE',p.stat().st_size),patch.object(m,'ASSET_SHA',m.digest(p)):
                    if ok:self.assertEqual(m.extract_bin(p,out)['sha256'],m.digest(out))
                    else:
                        with self.assertRaises(RuntimeError):m.extract_bin(p,out)
    def test_asset_digest_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=pathlib.Path(tmp)/'bad';p.write_bytes(b'bad')
            with self.assertRaisesRegex(RuntimeError,'wrong exact archive'):m.extract_bin(p,p.with_name('out'))
    def test_duplicate_json(self):
        with self.assertRaisesRegex(RuntimeError,'duplicate JSON'):m.decode(b'{"id":1,"id":2}')
    def test_network_shared_refused(self):
        with self.assertRaisesRegex(RuntimeError,'shared network'):m.network_guard(os.readlink('/proc/self/ns/net'))
    def ev(self,k,seq=1,eid='evt_test',typ='session.execution.started'):
        return {'type':typ,'id':eid,'data':{'sessionID':m.SID[k]},'location':{'directory':m.local_path(k.upper())},'durable':{'aggregateID':m.SID[k],'seq':seq,'version':1}}
    def test_session_binding_foreign_and_duplicate(self):
        a,b=m.Binding('a'),m.Binding('b');x=self.ev('a');m.route(x,{'a':a,'b':b});self.assertTrue(a.has('session.execution.started'));self.assertFalse(b.frames)
        with self.assertRaisesRegex(RuntimeError,'foreign session/location'):b.accept(x)
        with self.assertRaisesRegex(RuntimeError,'stale'):a.accept(x)
        y=self.ev('a',0,'evt_new')
        with self.assertRaisesRegex(RuntimeError,'stale durable'):a.accept(y)
        y=self.ev('b',1,'evt_new');y['durable']['aggregateID']=m.SID['a']
        with self.assertRaisesRegex(RuntimeError,'foreign'):b.accept(y)
        y=self.ev('b',1,'evt_new');y['location']['directory']='/other'
        with self.assertRaisesRegex(RuntimeError,'foreign'):b.accept(y)
    def fake_mounts(self):
        rows={}
        for i,p in enumerate(sorted(m.MOUNT_REQUIRED),1):
            typ={'/':'tmpfs','/proc':'proc','/dev':'tmpfs','/dev/pts':'devpts','/tmp':'tmpfs'}.get(p,'ext4');ro=p in m.RO_MOUNTS
            rows[p]={'id':i,'parent':0,'dev':'0:'+str(i),'ro':ro,'options':['nosuid','nodev','noexec','ro' if ro else 'rw'],'type':typ}
        for p,r in rows.items():
            if p!='/':r['parent']=rows['/dev' if p.startswith('/dev/') else '/']['id']
        return rows
    def test_mount_exact_ro_and_type_negatives(self):
        good=self.fake_mounts();m.validate_mounts(good)
        for alter in (lambda r:r.update({'/home/host':r['/usr']}),lambda r:r.pop('/fixture-witness.json'),lambda r:r['/usr'].update(ro=False),lambda r:r['/'].update(type='ext4'),lambda r:r['/proc'].update(type='tmpfs'),lambda r:r['/tmp'].update(dev=r['/']['dev']),lambda r:r['/fixture'].update(parent=999),lambda r:r['/usr'].update(options=['ro','nosuid'])):
            r=copy.deepcopy(good);alter(r)
            with self.assertRaises(RuntimeError):m.validate_mounts(r)
    def test_mountinfo_duplicate_and_ambiguous_access(self):
        line='1 0 0:1 / / ro,nosuid,nodev - tmpfs tmpfs rw';self.assertTrue(m.parse_mountinfo(line)['/']['ro'])
        with self.assertRaises(RuntimeError):m.parse_mountinfo(line+'\n'+line)
        with self.assertRaises(RuntimeError):m.parse_mountinfo(line.replace('ro,nosuid','ro,rw,nosuid'))
    def test_handshake_first_exact_and_late_refused(self):
        h={'id':'evt_connected','created':100,'type':'server.connected','data':{}};m.handshake(h)
        for x in ({**h,'data':{'foreign':1}},{**h,'id':'bad'},{**h,'created':float('nan')},{**h,'extra':1}):
            with self.assertRaises(RuntimeError):m.handshake(x)
        with self.assertRaisesRegex(RuntimeError,'duplicate stream handshake'):m.route(h,{'a':m.Binding('a')})
    def test_exact_terminal_and_late_event_refusal(self):
        a,b=m.Binding('a'),m.Binding('b');a.accept(self.ev('a',1,'evt_a','session.execution.interrupted'));b.accept(self.ev('b',1,'evt_b','session.execution.succeeded'));m.exactly_one_terminal({'a':a,'b':b})
        with self.assertRaisesRegex(RuntimeError,'late event'):b.accept(self.ev('b',2,'evt_late','session.execution.started'))
        with self.assertRaisesRegex(RuntimeError,'wrong terminal'):m.exactly_one_terminal({'a':a,'b':m.Binding('b')})
        stream=type('SyntheticSSE',(),{'q':m.queue.Queue(),'error':None})();stream.q.put(self.ev('b',2,'evt_late','session.execution.succeeded'))
        with self.assertRaisesRegex(RuntimeError,'late event'):m.drain(stream,{'a':a,'b':b})
    def test_mock_barriers_and_real_sse(self):
        mock=m.Mock();t=threading.Thread(target=mock.serve_forever,daemon=True);t.start()
        try:
            clients=[]
            for k in m.SID:
                c=m.http.client.HTTPConnection('127.0.0.1',mock.server_port,timeout=3);clients.append(c)
                c.request('POST','/v1/chat/completions',json.dumps({'model':k,'stream':True,'messages':[{'role':'user','content':'synthetic'}]}),{'Content-Type':'application/json'});r=c.getresponse();self.assertEqual(r.status,200);self.assertIn(('GE-'+k+'-first').encode(),r.readline());r.readline();self.assertTrue(mock.entered[k].wait(1));
                if k=='b':bresponse=r
            clients[0].close();self.assertFalse(mock.release['b'].is_set());mock.release['a'].set();mock.release['b'].set();body=bresponse.read();self.assertIn(b'-last',body);self.assertIn(b'[DONE]',body);self.assertEqual(sorted(mock.requests),['a','b']);self.assertFalse(mock.errors)
            for c in clients:c.close()
        finally:
            for e in mock.release.values():e.set()
            mock.shutdown();mock.server_close();t.join(3)
    def test_mock_rejects_unknown_provider(self):
        mock=m.Mock();t=threading.Thread(target=mock.serve_forever,daemon=True);t.start()
        try:
            c=m.http.client.HTTPConnection('127.0.0.1',mock.server_port,timeout=3);c.request('POST','/v1/chat/completions',json.dumps({'model':'live','stream':True,'messages':[]}))
            with self.assertRaises(m.http.client.RemoteDisconnected):c.getresponse()
            self.assertTrue(mock.errors);self.assertEqual(mock.requests,[]);c.close()
        finally:mock.shutdown();mock.server_close();t.join(3)
    def test_config_only_mock_loopback(self):
        c=m.config(12345);self.assertEqual(c['providers']['ge-fixture']['settings']['baseURL'],'http://127.0.0.1:12345/v1');self.assertEqual(c['permissions'],[{'action':'*','resource':'*','effect':'deny'}]);self.assertEqual(c['update'],'disable');self.assertNotIn('plugins',c)

if __name__=='__main__':unittest.main(verbosity=2)
