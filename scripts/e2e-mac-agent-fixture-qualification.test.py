import importlib.util,pathlib,unittest,tempfile
P=pathlib.Path
def load(name):
 p=P(__file__).with_name(name+".py");s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
q=load("e2e-mac-agent-fixture-qualification")
class Tests(unittest.TestCase):
 def test_exact_documented_paths_and_foreign_negatives(self):
  for root,kind in q.ALIASES.items():
   candidate=root/q.SUFFIX
   self.assertEqual(q.selection((str(candidate)+"\n").encode()),(candidate,root,kind))
  for bad in (b"/tmp/swiftc\n",b"/Applications/Xcode_26.5.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc\n",str(q.SELECTED).encode(),(str(q.SELECTED)+"\nx").encode()):
   with self.assertRaises(ValueError):q.selection(bad)
  for name in q.COMPILER_NAMES:self.assertTrue(q.canonical_shape(q.SELECTED,q.SELECTED.with_name(name)))
  for bad in (q.SELECTED.parent/"swift",q.SELECTED.parent/"swiftc-other",P("/tmp/swift-driver")):self.assertFalse(q.canonical_shape(q.SELECTED,bad))
  self.assertFalse(q.canonical_shape(P("/Applications/Xcode.app")/q.SUFFIX,q.SELECTED))
 def test_exact_apple_intel_version_and_negatives(self):
  v=b"Apple Swift version 6.2.1 (swiftlang-6.2.1 clang-1700.6.3)\nTarget: x86_64-apple-macosx26.0\n"
  self.assertIn("Apple Swift version",q.version(v))
  for bad in (v.replace(b"Apple Swift",b"Swift"),v.replace(b"x86_64",b"arm64"),v+b"extra"):
   with self.assertRaises(ValueError):q.version(bad)
 def test_held_sources_and_digests(self):
  self.assertEqual(q.held(q.ROOT/q.SOURCE,1024*1024)[0],q.SOURCE_SHA);self.assertEqual(q.held(q.ROOT/q.HEADER,1024*1024)[0],q.HEADER_SHA)
  with tempfile.TemporaryDirectory() as temp:
   p=P(temp)/"x";p.write_text("synthetic");alias=P(temp)/"alias";alias.symlink_to(p)
   with self.assertRaises(ValueError):q.held(alias,1024)
   with self.assertRaises(ValueError):q.held(p,1)
   p.chmod(0o666)
   with self.assertRaises(ValueError):q.held(p,1024,True)
 def test_preflight_exact_and_negatives(self):
  d="a"*64;row={"pid":42,"ppid":7,"pgid":42,"startSeconds":"1234","startMicroseconds":"3","executableExact":True,"fixtureSha256":d,"preflightOnly":True}
  q.check_preflight(row,42,7,d)
  for bad in ({**row,"pid":43},{**row,"ppid":8},{**row,"pgid":7},{**row,"startSeconds":"0"},{**row,"startMicroseconds":"1000000"},{**row,"executableExact":False},{**row,"fixtureSha256":"b"*64},{**row,"preflightOnly":False},{**row,"path":"private"}):
   with self.assertRaises(ValueError):q.check_preflight(bad,42,7,d)
 def test_scope_and_workflow_no_app_route(self):
  s=load("e2e-mac-agent-fixture-qualification-scope")
  env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":s.REF,"GITHUB_REF_NAME":s.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":s.REPO+"/"+s.WORKFLOW+"@"+s.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"42","GITHUB_RUN_ATTEMPT":"1","RUNNER_OS":"macOS","RUNNER_ARCH":"X64"}
  event={"ref":s.BRANCH,"repository":{"id":1460836179,"full_name":s.REPO,"owner":{"id":1191872}},"inputs":{"profile":"daily"}}
  s.verify_env(env,event)
  s.verify_env(env,{**event,"ref":s.REF})
  for bad in ({**event,"ref":"master"},{**event,"inputs":{"profile":"weekly"}},{**event,"repository":{**event["repository"],"owner":{"id":1}}}):
   with self.assertRaises(ValueError):s.verify_env(env,bad)
  for bad in ({**env,"GITHUB_RUN_ATTEMPT":"2"},{**env,"RUNNER_ARCH":"ARM64"},{**env,"GITHUB_REF":"refs/heads/master"}):
   with self.assertRaises(ValueError):s.verify_env(bad,event)
  workflow=(q.ROOT/s.WORKFLOW).read_text()
  for forbidden in ("download-prior","GE_PACKAGED_DIR","agent-session.py","actions: write","npm","cargo","tauri","hdiutil"):
   self.assertNotIn(forbidden,workflow)
  self.assertEqual(workflow.count("runs-on: macos-26-intel"),1)
if __name__=="__main__":unittest.main()
