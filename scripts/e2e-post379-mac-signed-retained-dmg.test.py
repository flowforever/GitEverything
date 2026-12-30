import copy,importlib.util,json,pathlib,types,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("dmg",ROOT/"scripts/e2e-post379-mac-signed-retained-dmg.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
 def workflows(self):
  marker=b"  signed-macos-dmg-fixture:\n"
  prefix=b"jobs:\n"+marker+b"    needs: dmg_scope\n"
  guard=b"    if: "+bytes([36])+b"{{ always() && !cancelled() && (needs.dmg_scope.result != 'success' || needs.dmg_scope.outputs.run_dmg != 'false') }}\n"
  suffix=b"    runs-on: macos-26-intel\n    steps:\n      - run: cargo test --locked\n      - run: bash .github/scripts/check-preview-macos-dmg.sh\n"
  old=prefix+guard+suffix
  first=b"(github.event_name != 'pull_request' || github.head_ref != 'test/e2e-historical-signed-macos-index') && "
  second=b"(github.event_name != 'pull_request' || github.head_ref != 'test/e2e-historical-signed-macos-beta-cancel') && "
  base=old.replace(b"(needs.dmg_scope.result",first+b"(needs.dmg_scope.result",1)
  new=base.replace(b"(needs.dmg_scope.result",second+b"(needs.dmg_scope.result",1)
  return old,base,new
 def test_exact_fixture_body_only_two_fail_closed_exclusions(self):
  old,base,new=self.workflows()
  m.fixture_job_equivalent(old,base,new)
  for args in ((old,base,base),(old,old,new),(old,base,new.replace(b"macos-26-intel",b"macos-26")),(old,base,new.replace(b"cargo test --locked",b"cargo test")),(old,base,new+b"      - run: pnpm build\n"),(old,base,new.replace(b"macos-beta-cancel",b"foreign"))):
   with self.assertRaises(ValueError):m.fixture_job_equivalent(*args)
 def test_exact_product_input_boundary(self):
  old,base,new=self.workflows()
  def fake(*args):
   if args[0]=="rev-parse":
    return (m.PREVIOUS_TREE if args[1]==m.PREVIOUS_MERGED+"^{tree}" else m.TREE).encode()
   if args[0]=="show":
    return {m.PREVIOUS_MERGED+":"+m.WF:old,m.BASE+":"+m.WF:base,"HEAD:"+m.WF:new}[args[1]]
   if args[0]=="diff":
    return ("\0".join(sorted(m.TS_BLOBS))+"\0").encode() if args[4:6]==(m.PREVIOUS_MERGED,m.BASE) and args[-1]=="src" else b""
   if args[0]=="ls-tree":
    name=args[-1];return ("100644 blob "+(m.INPUT_BLOBS.get(name) or m.TS_BLOBS[name])+"\t"+name).encode()
   raise AssertionError(args)
  with patch.object(m,"git",side_effect=fake):m.equivalent()
  for bad in ("rust","fixture","ts","blob","tree"):
   def changed(*args):
    if bad=="rust" and args[0]=="diff" and args[-1]==m.PROTECTED[-1] and args[4]==m.PREVIOUS_MERGED:return b"src-tauri/Cargo.lock\0"
    if bad=="fixture" and args[0]=="diff" and args[-1]==m.PROTECTED[-1] and args[4]==m.BASE:return b".github/scripts/check-preview-macos-dmg.sh\0"
    if bad=="ts" and args[0]=="diff" and args[-1]=="src" and args[4]==m.PREVIOUS_MERGED:return fake(*args)+b"src/features/updater.ts\0"
    if bad=="blob" and args[0]=="ls-tree" and args[-1]=="src-tauri/src/preview_update.rs":return b"100644 blob wrong\tsrc-tauri/src/preview_update.rs"
    if bad=="tree" and args[0]=="rev-parse":return b"wrong"
    return fake(*args)
   with patch.object(m,"git",side_effect=changed),self.assertRaises(ValueError):m.equivalent()
 def test_previous_actual_receipt_not_native_or_release_credit(self):
  p={"source":m.PREVIOUS_SOURCE,"tree":m.PREVIOUS_TREE,"run":52533592765,"job":162533170881,"attempt":1,"artifactUploaded":False,"priorHost":"macos-26-intel","normalizedLogSha256":"a"*64,"normalizedLogBytes":115820}
  r={"authenticatedActualPreviousFixture":p,"caseAdmitted":False,"nativeCredit":False,"actualPreviousFixtureRun":True,"actualReadOnlyMountAndDetach":True,"freshDmgFixtureRun":False,"releaseVerified":False}
  old=types.SimpleNamespace(reg=types.SimpleNamespace(BASE=m.PREVIOUS_MERGED,PREVIOUS_SOURCE=m.PREVIOUS_SOURCE,TREE=m.PREVIOUS_TREE),LOG_SHA="a"*64,LOG_BYTES=115820,verify_previous=lambda:r)
  self.assertEqual(m.authenticate_previous(old),r)
  for k,v in (("releaseVerified",True),("nativeCredit",True),("caseAdmitted",True),("freshDmgFixtureRun",True),("actualReadOnlyMountAndDetach",False)):
   bad={**r,k:v};old.verify_previous=lambda:bad
   with self.assertRaises(ValueError):m.authenticate_previous(old)
  for k,v in (("source","x"),("tree","x"),("artifactUploaded",True),("normalizedLogSha256","x"),("job",1)):
   bad={**r,"authenticatedActualPreviousFixture":{**p,k:v}};old.verify_previous=lambda:bad
   with self.assertRaises(ValueError):m.authenticate_previous(old)
 def test_exact_current_scope_and_workflow_route(self):
  n=381;ref=f"refs/pull/{n}/merge";e={"GITHUB_EVENT_NAME":"pull_request","GITHUB_JOB":"dmg_scope","RUNNER_OS":"Linux","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_HEAD_REF":m.BRANCH,"GITHUB_EVENT_PATH":"event.json","GITHUB_REF":ref,"GITHUB_WORKFLOW_REF":m.REPO+"/"+m.WF+"@"+ref,"GITHUB_WORKFLOW_SHA":"b"*40,"GITHUB_SHA":"b"*40}
  scope=types.SimpleNamespace(BASE=m.BASE,TREE=m.TREE,BRANCH=m.BRANCH,classify=lambda root,env:True)
  with patch.object(pathlib.Path,"read_text",return_value=json.dumps({"number":n})):
   self.assertEqual(m.current_route(e,scope),n)
   for k,v in (("GITHUB_JOB","signed-macos-dmg-fixture"),("RUNNER_OS","macOS"),("GITHUB_EVENT_NAME","push"),("GITHUB_WORKFLOW_REF","foreign"),("GITHUB_WORKFLOW_SHA","c"*40),("GITHUB_HEAD_REF","foreign")):
    with self.assertRaises(ValueError):m.current_route({**e,k:v},scope)
   with self.assertRaises(ValueError):m.current_route(e,types.SimpleNamespace(**{**scope.__dict__,"classify":lambda root,env:False}))
if __name__=="__main__":unittest.main()
