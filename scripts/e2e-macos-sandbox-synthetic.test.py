import errno,importlib.util,pathlib,unittest
p=pathlib.Path(__file__).with_name('e2e-macos-sandbox-synthetic.py');s=importlib.util.spec_from_file_location('fixture',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Contract(unittest.TestCase):
 def test_exact_profiles_and_port(self):
  self.assertEqual(m.profile(m.POLICIES[0],18443),'(version 1)(allow default)(deny network*)(allow network-outbound (remote ip "localhost:18443"))')
  self.assertEqual(m.profile(m.POLICIES[1],18443),'(version 1)(allow default)(deny network*)(allow network-outbound (remote tcp "localhost:18443"))')
  for k,p in [('x',18443),(m.POLICIES[0],80),(m.POLICIES[0],True),(m.POLICIES[0],'18443')]:
   with self.assertRaises(ValueError):m.profile(k,p)
 def test_exact_socket_identity(self):
  peer=('127.0.0.1',49100);target=('127.0.0.1',18443);raw='p123\nn127.0.0.1:49100->127.0.0.1:18443\n'
  self.assertTrue(m.peer_owned(123,peer,target,raw))
  self.assertFalse(m.peer_owned(123,peer,target,raw.replace(':49100',':49101')))
  self.assertFalse(m.peer_owned(123,peer,target,raw+'n127.0.0.1:1->127.0.0.1:2\n'))
  with self.assertRaises(ValueError):m.peer_owned(123,peer,target,raw.replace('p123','p124'))
 def test_denial_requires_permission_and_no_accept(self):
  row=dict(expected=False,parentStage="complete",readyReceipt=True,childFailure=None,identityStage="complete",kernelImageExact=True,nativeParentExact=True,nativeStartPresent=True,identity=True,retired=True,exitCode=0,stderrEmpty=True,receiptValid=True,exception=None,forcedKill=False,connected=False,errno=errno.EPERM,accepted=0,peerOwned=False,challengeVerified=False)
  self.assertTrue(m.qualifies(row,False))
  for key,val in [('accepted',1),('errno',errno.ECONNREFUSED),('connected',True),('identity',False),('identityStage','kernel-image-match'),('kernelImageExact',False),('nativeStartPresent',False),('parentStage','ready'),('childFailure',{'category':'ready','errno':None}),('forcedKill',True),('receiptValid',False),('stderrEmpty',False),('retired',False),('exception','Timeout'),('exitCode',1)]:self.assertFalse(m.qualifies(dict(row,**{key:val}),False),(key,val))
 def test_positive_requires_exact_live_peer(self):
  row=dict(expected=True,parentStage="complete",readyReceipt=True,childFailure=None,identityStage="complete",kernelImageExact=True,nativeParentExact=True,nativeStartPresent=True,identity=True,retired=True,exitCode=0,stderrEmpty=True,receiptValid=True,exception=None,forcedKill=False,connected=True,errno=0,accepted=1,peerOwned=True,challengeVerified=True)
  self.assertTrue(m.qualifies(row,True))
  for key,val in [('peerOwned',False),('challengeVerified',False),('accepted',2),('errno',errno.EPERM)]:self.assertFalse(m.qualifies(dict(row,**{key:val}),True))
 def test_strict_receipt(self):
  self.assertEqual(m.strict_json(b'{"a":1}'),{'a':1})
  for raw in [b'{"a":1,"a":2}',b'x'*4097,b'']:
   with self.assertRaises(ValueError):m.strict_json(raw)
 def test_exact_dispatch_ref_representations(self):
  q=p.with_name('e2e-macos-sandbox-synthetic-scope.py');spec=importlib.util.spec_from_file_location('scope',q);scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
  e={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','GITHUB_REPOSITORY':scope.REPO,'GITHUB_REPOSITORY_ID':str(scope.REPO_ID),'GITHUB_REPOSITORY_OWNER_ID':str(scope.OWNER_ID),'GITHUB_REF':scope.REF,'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':scope.REPO+'/'+scope.WORKFLOW+'@'+scope.REF,'GITHUB_SHA':'a'*40,'GITHUB_WORKFLOW_SHA':'a'*40}
  event={'repository':{'id':scope.REPO_ID,'full_name':scope.REPO,'owner':{'id':scope.OWNER_ID,'login':'flowforever'}},'ref':scope.REF,'inputs':{'profile':'daily'}}
  for ref in (scope.REF,scope.REF.removeprefix('refs/heads/')):scope.event_scope(e,dict(event,ref=ref),'a'*40)
  for ref in ('refs/heads/master',scope.REF+'-other','refs/tags/'+scope.REF.removeprefix('refs/heads/'),'refs/heads/'+scope.REF):
   with self.assertRaises(ValueError):scope.event_scope(e,dict(event,ref=ref),'a'*40)
  for inputs in ({'profile':'weekly'},{'profile':True},{'profile':'daily','extra':'yes'},{}):
   with self.assertRaises(ValueError):scope.event_scope(e,dict(event,inputs=inputs),'a'*40)
 def test_closed_child_failure_categories(self):
  import contextlib,io,json,unittest.mock as mock
  for stage in m.CHILD_STAGES:
   self.assertEqual(m.child_failure({'stage':'failure','category':stage,'errno':None}),{'category':stage,'errno':None})
  for row in ({'stage':'failure','category':'raw private','errno':None},{'stage':'failure','category':[],'errno':None},{'stage':'failure','category':'root','errno':True},{'stage':'failure','category':'root','errno':None,'secret':'x'}):
   self.assertIsNone(m.child_failure(row))
  with mock.patch.object(m,'scope',side_effect=ValueError('private arbitrary detail')),contextlib.redirect_stdout(io.StringIO()) as out:
   self.assertEqual(m.child([]),1)
  self.assertEqual(json.loads(out.getvalue()),{'stage':'failure','category':'scope','errno':None})
  def bad_root(e,stage):stage('root');raise ValueError('private path')
  with mock.patch.object(m,'scope',side_effect=bad_root),contextlib.redirect_stdout(io.StringIO()) as out:
   self.assertEqual(m.child([]),1)
  self.assertEqual(json.loads(out.getvalue()),{'stage':'failure','category':'root','errno':None})
if __name__=='__main__':unittest.main()
