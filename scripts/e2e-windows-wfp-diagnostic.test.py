import importlib.util,pathlib,unittest,subprocess
p=pathlib.Path(__file__).with_name('e2e-windows-wfp-diagnostic.py')
s=importlib.util.spec_from_file_location('wfp',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Test(unittest.TestCase):
 def test_exact_dispatch_event_canonical_ref(self):
  path=p.with_name("e2e-windows-wfp-diagnostic-scope.py")
  spec=importlib.util.spec_from_file_location("scope",path);scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
  branch=scope.REF.removeprefix("refs/heads/")
  env={"GITHUB_REF":scope.REF,"GITHUB_REF_NAME":branch,"GITHUB_REF_TYPE":"branch"}
  ev={"repository":{"id":1460836179,"full_name":"flowforever/GitEverything"},"inputs":{"profile":"daily"}}
  for ref in (scope.REF,branch):scope.exact_event(dict(ev,ref=ref),env)
  for ref in ("master","refs/tags/"+branch,scope.REF+"/extra"):
   with self.assertRaises(ValueError):scope.exact_event(dict(ev,ref=ref),env)
  for change in ({"GITHUB_REF_TYPE":"tag"},{"GITHUB_REF_NAME":"master"},{"GITHUB_REF":"refs/heads/master"}):
   with self.assertRaises(ValueError):scope.exact_event(dict(ev,ref=branch),dict(env,**change))
  with self.assertRaises(ValueError):scope.exact_event(dict(ev,ref=branch,inputs={"profile":"weekly"}),env)
  with self.assertRaises(ValueError):scope.exact_event(dict(ev,ref=branch,repository={"id":1460836179,"full_name":"wrong/repo"}),env)

 def test_gate_failure_fixed_categorical_only(self):
  for stage,code,authority in (("filter-add",0x8032000D,"direct-native-api-status"),("held-image-open",5,"assertion-GetLastError-may-be-stale")):
   observed=[]
   with self.assertRaises(ValueError):m.gate_row({"errorStage":stage,"code":code},"active",observed)
   self.assertEqual(observed,[{"expectedPhase":"active","category":"native-fixed-failure","nativeStage":stage,"nativeCodeUint32":code,"nativeCodeHex":f"0x{code:08x}","codeAuthority":authority}])
  for row in ({"errorStage":"arbitrary private path","code":5},{"errorStage":"filter-add","code":True},{"errorStage":"filter-add","code":-1},{"errorStage":"filter-add","code":2**32},{"errorStage":"filter-add","code":5,"private":"data"}):
   observed=[]
   try:m.gate_row(row,"active",observed)
   except ValueError:pass
   self.assertEqual(observed,[{"expectedPhase":"active","category":"receipt-schema-unrecognized"}])
  observed=[];m.gate_row({"stage":"active"},"active",observed)
  self.assertEqual(observed,[{"expectedPhase":"active","category":"expected-stage-received"}])
 def test_exact_local_controls(self):
  self.assertTrue(m.client_result(0,{'connected':True,'wsaError':0},1,True)['connected'])
  self.assertFalse(m.client_result(13,{'connected':False,'wsaError':10013},0,False)['connected'])
  for x in ((14,{'connected':False,'wsaError':10060},0,False),(13,{'connected':False,'wsaError':10013},1,False),(13,{'connected':0,'wsaError':10013},0,False)):
   with self.assertRaises(ValueError):m.client_result(*x)
 def test_exact_dynamic_filter_ids(self):
  one={'fixtureSha256':'b'*64,'appIdSha256':'a'*64,'stage':'active','ipv4FilterId':1,'ipv6FilterId':2,'dynamic':True,'exactAppId':True,'blockOnly':True,'loopbackException':True}
  m.active(one,'b'*64);m.verified({'stage':'verified','ipv4FilterId':1,'ipv6FilterId':2},one)
  for bad in ({'fixtureSha256':'c'*64},{'ipv6FilterId':1},{'ipv4FilterId':True},{'dynamic':False},{'blockOnly':False}):
   with self.assertRaises(ValueError):m.active(dict(one,**bad),'b'*64)
  with self.assertRaises(ValueError):m.verified({'stage':'verified','ipv4FilterId':True,'ipv6FilterId':2},one)
  m.closed({'stage':'closed','exactFiltersAbsent':True,'exactSublayerAbsent':True,'globalPolicyChanged':False})
  with self.assertRaises(ValueError):m.closed({'stage':'closed','exactFiltersAbsent':False,'exactSublayerAbsent':True,'globalPolicyChanged':False})
 def test_source_scope_no_general_network_or_persistent_rule(self):
  cpp=pathlib.Path(__file__).resolve().parents[1]/'test/e2e/native/fixtures/signed-windows-wfp-diagnostic.cpp'
  if not cpp.exists():cpp=p.with_name('signed-windows-wfp-diagnostic.cpp')
  text=cpp.read_text();py=p.read_text()
  for required in ('FWPM_SESSION_FLAG_DYNAMIC','FwpmGetAppIdFromFileName0','FWPM_CONDITION_ALE_APP_ID','FWP_MATCH_NOT_EQUAL','0x7f000001u','FWPM_LAYER_ALE_AUTH_CONNECT_V4','FWPM_LAYER_ALE_AUTH_CONNECT_V6','FWP_ACTION_BLOCK','FwpmFilterGetById0','e.close();Engine observe','requireAbsent(observe.h','local(sa.sin_addr)','exact-loopback-v6','FILE_FLAG_OPEN_REPARSE_POINT'):
   self.assertIn(required,text)
  self.assertNotIn('FWP_ACTION_PERMIT',text);self.assertNotIn('getaddrinfo',text);self.assertNotIn('New-NetFirewallRule',py);self.assertNotIn('glab.exe',py)
  self.assertIn('actualEffectiveIsolationProved',py);self.assertIn('WSAEACCES',text)
  self.assertLess(text.index('heldDigest(gateImage)==expected&&heldDigest(held)==expected'),text.index('Engine e;e.open(true)'))
  self.assertLess(py.index('report["sourceScope"]=source_scope()'),py.index('process=subprocess.Popen'))
  main=py.split("def main():",1)[1]
  self.assertNotIn("probe(",main);self.assertIn('"networkProbes":0',main)
  self.assertNotIn("return client(r,argv",text)
  self.assertIn("p->flags==0",text)
  self.assertIn("geJsonBool(",text)
  self.assertNotIn("static const char* boolean(",text)
  self.assertIn('report["gateOutcome"]["exactCleanupObserved"]=True',py)
  self.assertLess(py.index('stop.set();t.join(timeout=3)'),py.index('return client_result(observed['))
 def test_exact_readback_fields_do_not_admit_mismatch(self):
  row={"stage":"filter-readback-diagnostic","family":4,"present":True,"idExact":True,"keyExact":True,"sublayerExact":True,"layerExact":True,"blockActionExact":True,"actionType":4097,"flagsExact":False,"flags":64,"conditionCountExact":True,"conditionCount":2,"conditionPointerPresent":True,"conditions":[{"field":"app","matchType":0,"valueType":12,"appExact":True,"addressExact":False},{"field":"address","matchType":10,"valueType":3,"appExact":False,"addressExact":True}],"allConditionsExact":True,"originalPredicateExact":False}
  self.assertFalse(m.filter_observation(row,4)["originalPredicateExact"])
  for bad in ({"originalPredicateExact":True},{"flagsExact":True},{"flags":True},{"conditionCount":1},{"conditions":[{"field":"arbitrary private","matchType":0,"valueType":0,"appExact":True,"addressExact":False}]}):
   with self.assertRaises(ValueError):m.filter_observation(dict(row,**bad),4)
  cleanup={"stage":"diagnostic-closed","dynamicSessionClosed":True,"exactFiltersAbsent":True,"exactSublayerAbsent":True,"globalPolicyChanged":False}
  m.diagnostic_closed(cleanup)
  with self.assertRaises(ValueError):m.diagnostic_closed(dict(cleanup,exactFiltersAbsent=False))
 def test_failed_sample_keeps_actual_categories(self):
  from unittest.mock import patch
  result=subprocess.CompletedProcess([],14,b'{"connected":false,"wsaError":10060}',b'not retained')
  class FakeSocket:
   def __enter__(self):return self
   def __exit__(self,*a):pass
   def bind(self,a):pass
   def getsockname(self):return ('127.0.0.1',49153)
   def listen(self,n):pass
   def settimeout(self,n):pass
   def accept(self):raise OSError()
  observed={}
  with patch.object(m.socket,'socket',return_value=FakeSocket()),patch.object(m.subprocess,'run',return_value=result),patch.object(m.time,'sleep'):
   with self.assertRaises(ValueError):m.probe(pathlib.Path('client.exe'),'127.0.0.1',False,{'GE_WFP_LOCAL_IPV4':'192.168.0.2'},observed)
  self.assertEqual(observed,{'expected':False,'code':14,'connected':False,'wsaError':10060,'accepted':0,'stderrEmpty':False,'peerError':False,'timeout':False,'receiptParse':True,'listenerRetired':True})

if __name__=='__main__':unittest.main()
