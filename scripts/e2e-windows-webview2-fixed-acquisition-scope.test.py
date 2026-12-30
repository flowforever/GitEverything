import contextlib,importlib.util,pathlib,types,unittest
from unittest.mock import patch
P=pathlib.Path(__file__).with_name("e2e-windows-webview2-fixed-acquisition-scope.py")
s=importlib.util.spec_from_file_location("scope",P);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_acquisition_scope(self):
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":m.REF,"GITHUB_REF_NAME":m.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":m.REPO+"/"+m.WORKFLOW+"@"+m.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"42","GITHUB_RUN_ATTEMPT":"1","RUNNER_ARCH":"X64","RUNNER_OS":"Linux","GITHUB_JOB":"scope"}
  event={"ref":m.BRANCH,"repository":{"id":1460836179,"full_name":m.REPO,"owner":{"id":1191872}},"inputs":{"profile":"daily"}}
  m.verify_env(e,event);m.verify_env({**e,"GITHUB_JOB":"acquire","RUNNER_OS":"Windows"},event)
  for bad in ({**e,"GITHUB_JOB":"acquire"},{**e,"RUNNER_OS":"Windows"},{**e,"GITHUB_RUN_ATTEMPT":"2"},{**e,"GITHUB_JOB":"aggregate"},{**e,"GITHUB_REF":"refs/heads/master"},{**e,"GITHUB_REPOSITORY_OWNER_ID":"1"}):
   with self.assertRaises(ValueError):m.verify_env(bad,event)
  for bad in ({**event,"ref":"master"},{**event,"inputs":{"profile":"refactor-baseline"}},{**event,"repository":{**event["repository"],"owner":{"id":1}}}):
   with self.assertRaises(ValueError):m.verify_env(e,bad)
 def test_no_product_paths(self):
  self.assertTrue(all(p.startswith("scripts/e2e-windows-webview2-fixed-acquisition") or p==m.WORKFLOW for p in m.PINS))
  self.assertEqual(m.RETAINED,{"scripts/e2e-windows-webview2-fixed-acquisition.py":"6efe49f303188993f662096953d380f054989c76","scripts/e2e-windows-webview2-fixed-acquisition.test.py":"ab7c3e62b1ff675d3d4ff2ece54628d9b575d836"})
  self.assertEqual((m.BASE,m.TREE),("a5ce2f2cea15c5a226a521af4bb84ba394fd126f","8a6d8c79b9299a291bc0fa2c036e505be4dd0aea"))
  delta=sorted(set(m.PINS)-set(m.RETAINED)|{m.SELF});m.verify_delta(delta)
  for bad in (delta[:-1],delta+[next(iter(m.RETAINED))],delta+[delta[0]],delta+["src/Product.tsx"]):
   with self.assertRaises(ValueError):m.verify_delta(bad)
 def test_windows_scope_native_reader_no_python_fd_path_comparator(self):
  p=pathlib.PureWindowsPath(r"D:\checked\source.py");data=b"exact source bytes"
  for chunks,size,ok in (([data,b""],len(data),True),([data,b""],len(data)+1,False),([data,b""],len(data)-1,False),([b""],0,False)):
   checked=[]
   @contextlib.contextmanager
   def hold(path):
    self.assertEqual(path,p);it=iter(chunks)
    yield types.SimpleNamespace(chunk=lambda h,n:next(it)),7,{"size":size},lambda:checked.append(True)
   with self.subTest(size=size),patch.object(m,"native_hold",hold),patch.object(m.os,"open",side_effect=AssertionError("Python path/fd comparator must not be used")),patch.object(m.os,"fstat",side_effect=AssertionError("Python fstat must not be used")):
    if ok:self.assertEqual(m.read_scope_file(p,True),data);self.assertEqual(checked,[True])
    else:
     with self.assertRaises(ValueError):m.read_scope_file(p,True)
     self.assertEqual(checked,[])
if __name__=="__main__":unittest.main()
