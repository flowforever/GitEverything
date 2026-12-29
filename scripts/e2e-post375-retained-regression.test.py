import importlib.util,pathlib,unittest,os,hashlib
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('retained',ROOT/'scripts/e2e-post375-retained-regression.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
    def test_exact_eleven_artifacts(self):
        self.assertEqual(set(m.ROWS),{'linux','macos','windows'});self.assertEqual(set(m.CR),{'contract','renderer'})
        self.assertEqual(len({pin[0] for x in m.ROWS.values() for pin in x[3:]}|{x[1][0] for x in m.CR.values()}|{x[1][0] for x in m.NATIVE.values()}),11)
        for pin in [x[1] for x in m.CR.values()]+[x[1] for x in m.NATIVE.values()]+[p for x in m.ROWS.values() for p in x[3:]]:
            with self.assertRaises(ValueError):m.archive(b'wrong',pin)
    def test_exact_route_no_build(self):
        w=(ROOT/'.github/workflows/e2e-regression.yml').read_text()
        literal=f"(github.event_name != 'pull_request' || github.head_ref != '{m.BRANCH}')"
        for job in ('contract','renderer','native-linux','native-windows','native-macos','packaged-linux','packaged-windows','packaged-macos'):
            segment=w.split('  '+job+':\n',1)[1].split('\n    runs-on:',1)[0]
            self.assertIn(literal,segment,job)
        self.assertIn('python3 -B scripts/e2e-post375-retained-regression.py\n',w)
        self.assertIn('GH_TOKEN: ${{ github.token }}',w)
    def test_exact_prior_source_local_if_available(self):
        from unittest.mock import patch
        try:m.git('rev-parse',m.P374['source']+'^{tree}')
        except Exception:self.skipTest('prior objects fetched by hosted retention gate')
        self.assertEqual(m.git('rev-parse',m.P374['source']+'^{tree}'),m.T374)
        self.assertEqual(m.scope.paths(ROOT,m.P374['source'],m.BASE),m.DOCS)
    def test_wrong_event_or_branch_denied(self):
        env={'GITHUB_EVENT_NAME':'pull_request','GITHUB_HEAD_REF':m.BRANCH,'GITHUB_REF':'refs/pull/376/merge'}
        self.assertTrue(m.exact_pr_route(env))
        for k,v in [('GITHUB_EVENT_NAME','workflow_dispatch'),('GITHUB_EVENT_NAME','push'),('GITHUB_HEAD_REF','other'),('GITHUB_REF','refs/pull/377/merge')]:
            self.assertFalse(m.exact_pr_route({**env,k:v}))
    def test_wrong_native_job_step_and_artifact(self):
        slot='linux';jid,pin,name,_=m.NATIVE[slot]
        j={'name':'native-linux','id':jid,'run_id':m.P374['run'],'run_attempt':1,'status':'completed','conclusion':'success','started_at':'2026-12-29T08:00:00Z','completed_at':'2026-12-29T08:01:00Z','head_sha':m.P374['head'],'steps':[{'name':name,'status':'completed','conclusion':'success'}]}
        self.assertEqual(m.exact_native_job(slot,[j]),j)
        for bad in ({**j,'id':jid+1},{**j,'head_sha':'a'*40},{**j,'steps':[{'name':name,'status':'completed','conclusion':'failure'}]}):
            with self.assertRaises(ValueError):m.exact_native_job(slot,[bad])
        with self.assertRaises(ValueError):m.native(slot,b'wrong raw')
    def test_native_artifact_wrong_metadata_denied_before_download(self):
        import json
        _,pin,_,_=m.NATIVE['linux'];aid,size,digest,_=pin
        name=f"e2e-native-linux-{m.P374['run']}-attempt-1"
        item={'id':aid,'name':name,'expired':False,'size_in_bytes':size,'digest':'sha256:'+digest,'workflow_run':{'id':m.P374['run'],'head_sha':m.P374['head'],'repository_id':m.api.REPO_ID,'head_repository_id':m.api.REPO_ID}}
        for bad in ({**item,'id':aid+1},{**item,'digest':'sha256:'+'0'*64},{**item,'expired':True},{**item,'workflow_run':{**item['workflow_run'],'head_sha':'0'*40}}):
            calls=[]
            def get(path):
                calls.append(path);return json.dumps(bad).encode()
            with self.assertRaises(ValueError):m.metadata(get,b'',m.P374,[item],{},pin,name)
            self.assertEqual(calls,[f'actions/artifacts/{aid}'])
    def test_actual_raw_if_materialized(self):
        d=os.getenv('GE_POST375_RETAINED_RAW')
        if not d:self.skipTest('raw archive local independent replay only')
        got=m.local(pathlib.Path(d));self.assertEqual(set(got),{'linux','windows','macos','renderer','contract','native-linux','native-windows','native-macos'});self.assertEqual(got['windows']['checks'],5)
if __name__=='__main__':unittest.main(verbosity=2)
