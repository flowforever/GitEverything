import importlib.util,pathlib,unittest,os
P=pathlib.Path;root=P(__file__).resolve().parent.parent
def load(n):
 s=importlib.util.spec_from_file_location(n,root/"scripts"/(n+".py"));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
q=load("e2e-signed-macos-locator-qualification-scope");d=load("e2e-packaged-pilot-dispatch")
class Test(unittest.TestCase):
 def test_scope(self):
  env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":d.REPO,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":d.REF,"GITHUB_REF_NAME":d.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":d.REPO+"/"+d.WORKFLOW+"@"+d.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"1","GITHUB_RUN_ATTEMPT":"1","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","RUNNER_OS":"Linux"}
  e={"ref":d.REF,"repository":{"id":d.REPO_ID,"full_name":d.REPO},"inputs":{"profile":"daily"}}
  q.verify_env(env,d,e)
  for lane in ("core-git-local-sync","core-worktree-repo"):
   m={**env,"RUNNER_OS":"macOS","GE_MAC_MATRIX_SCENARIO":lane};q.verify_env(m,d,e)
   for k,v in (("GE_MAC_MATRIX_SCENARIO","core-git-index-commit"),("RUNNER_OS","Windows"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REPOSITORY_OWNER_ID","1"),("GE_MAC_LOCATOR_CONTINUATION","1"),("GE_MAC_INDEX_ONLY","1")):
    with self.assertRaises(ValueError):q.verify_env({**m,k:v},d,e)
 def test_exact_missing_target_roster(self):
  s=(root/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
  a=s[s.index("let matrixOperations:"):s.index("need(matrixCommon.contains")]
  self.assertIn('"core-git-local-sync":["restart-grid","restart-selected","sync-pull","qual-sync-dialog","sync-offer","sync-cancel"]',a)
  self.assertIn('"core-worktree-repo":["wt-manage","qual-worktree-list","wt-all","wt-open-alpha","wt-open-beta","wt-selected-alpha","wt-selected-beta"]',a)
  for forbidden in ('"sync-fetch"','"sync-push"','"sync-tools"','"index-stage"','"agent-send"','"mr-open-row"'):
   self.assertNotIn(forbidden,a)
  b=s[s.index('if operation=="qual-sync-tools"'):s.index("// Dedicated signed Git index/commit fixture only.")]
  for f in ("AXUIElementPerformAction","postToPid","CGEvent","AXUIElementSetAttributeValue"):self.assertNotIn(f,b)
  self.assertIn('"noAction":true',b)
  self.assertIn('"caseAdmitted":false',b)
 def test_census_negative_identity_scope_and_data(self):
  import copy
  frame=[0,0,100,100];identity={"pid":"7"};window={"pid":7,"window":3,"ready":{"axTraversal":{"windowRect":frame}}}
  node={"slot":1,"pid":7,"role":"AXGroup","subrole":"AXTabPanel","labels":{"AXTitle":"fixture-alpha","AXDescription":"empty","AXHelp":"absent-or-nonstring","AXValue":"other"},"bounds":frame,"contained":True,"ownerContained":True,"enabled":"unsupported","expanded":"unsupported","pressAvailable":False,"showMenuAvailable":False,"actionStatus":0}
  leaf={**node,"slot":2,"role":"AXButton","subrole":"","labels":{**node["labels"],"AXTitle":"repository-tools"}}
  row={"schema":"macos-locator-qualification-v1","operation":"qual-sync-tools","kernelIdentity":identity,"pid":7,"window":3,"windowBounds":frame,"tab":{"id":"exact-tab","role":"AXRadioButton","selected":True,"bounds":[0,0,20,20]},"owner":node,"ownedDescendants":1,"roleCounts":{"AXButton":1},"candidates":[{"path":[node,leaf]}],"foreignContentTraversed":False,"locatorOnly":True,"noAction":True,"baselineAdmission":False,"caseAdmitted":False}
  q.verify_census(row,"qual-sync-tools",identity,window,"exact-tab")
  # Two distinct candidates reuse the same exact owned ancestor slots.
  shared={**leaf,"slot":3,"role":"AXGroup"};third={**leaf,"slot":4}
  paired=copy.deepcopy(row);paired["candidates"]=[{"path":[node,shared,leaf]},{"path":[node,shared,third]}];paired["ownedDescendants"]=3;paired["roleCounts"]={"AXButton":2,"AXGroup":1}
  q.verify_census(paired,"qual-sync-tools",identity,window,"exact-tab")
  for mutate in (lambda x:x["candidates"][1]["path"].__setitem__(1,{**shared,"enabled":"yes"}),lambda x:x["candidates"][1]["path"].__setitem__(1,{**shared,"bounds":[0,0,10,10]})):
   bad=copy.deepcopy(paired);mutate(bad)
   with self.assertRaises(ValueError):q.verify_census(bad,"qual-sync-tools",identity,window,"exact-tab")
  for mutate in (lambda x:x.update(pid=8),lambda x:x.update(noAction=False),lambda x:x.update(caseAdmitted=True),lambda x:x["tab"].update(id="foreign"),lambda x:x["candidates"][0]["path"][1].update(pid=8),lambda x:x["candidates"][0]["path"][1]["labels"].update(AXTitle="raw secret"),lambda x:x["candidates"][0].update(path=[leaf,leaf]),lambda x:x.update(ownedDescendants=2),lambda x:x["tab"].update(bounds=[0,0,200,200]),lambda x:x["owner"].update(ownerContained=False),lambda x:x["owner"].update(bounds=[0,0,200,200]),lambda x:x["candidates"][0]["path"][1].update(ownerContained=False),lambda x:x.update(roleCounts={"AXPrivateInjected":1}),lambda x:x["candidates"][0]["path"][1].update(role="AXPrivateInjected"),lambda x:x["candidates"][0]["path"][1].update(pressAvailable=True,actionStatus=-25200),lambda x:x["candidates"][0]["path"][1].update(showMenuAvailable=True,actionStatus=-25200),lambda x:x.update(roleCounts={"AXStaticText":1})):
   bad=copy.deepcopy(row);mutate(bad)
   with self.assertRaises(ValueError):q.verify_census(bad,"qual-sync-tools",identity,window,"exact-tab")
  partial=copy.deepcopy(row)
  partial["owner"]["bounds"]=[10,10,90,90]
  partial["candidates"][0]["path"][1]["ownerContained"]=False
  partial["candidates"][0]["path"][1]["actionStatus"]=-25200
  q.verify_census(partial,"qual-sync-tools",identity,window,"exact-tab")
  partial["candidates"][0]["path"][1]["ownerContained"]=True
  with self.assertRaises(ValueError):q.verify_census(partial,"qual-sync-tools",identity,window,"exact-tab")
 def test_qualified_actual_projection(self):
  swift=(root/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
  self.assertIn('"sync-tools":("Repository tools","AXPopUpButton","FixtureRepo")',swift)
  self.assertIn('kAXDescriptionAttribute as String) as? String=="Repository tools"',swift)
  self.assertIn('button.ancestors.count==si+3',swift)
  self.assertIn('distinctRows.contains(where:{CFEqual($0,row)})',swift)
  self.assertIn('expected.allSatisfy{v in vals.filter{$0==v}.count==1}',swift)
  self.assertIn('need(operation != "sync-offer"',swift)
 def test_live_census_action_binding(self):
  import copy
  mk=lambda slot,role,bounds,**kw:{"slot":slot,"role":role,"bounds":bounds,**kw}
  owner=mk(1,"AXGroup",[0,0,100,100]);banner=mk(2,"AXGroup",[0,0,100,20],subrole="AXLandmarkBanner");group=mk(3,"AXGroup",[50,0,100,20]);tools=mk(4,"AXPopUpButton",[70,0,100,20],labels={"AXTitle":"repository-tools","AXDescription":"repository-tools"},enabled="yes",expanded="no",pressAvailable=True,actionStatus=0,contained=True,ownerContained=True)
  c={"owner":owner,"candidates":[{"path":[owner,banner,group,tools]}]}
  act={"qualifiedProjection":{"bannerBounds":banner["bounds"],"groupBounds":group["bounds"]},"bounds":tools["bounds"],"role":"AXPopUpButton","ancestorBounds":owner["bounds"]}
  q.match_census_action(c,act,"sync-tools","fixture")
  for mutate in (lambda x:x["candidates"].append(x["candidates"][0]),lambda x:x["candidates"][0]["path"][-1].update(role="AXButton"),lambda x:x["candidates"][0]["path"][-1].update(bounds=[0,0,1,1]),lambda x:x["candidates"][0]["path"][-1].update(expanded="yes"),lambda x:x["candidates"][0]["path"][-1].update(actionStatus=-1)):
   bad=copy.deepcopy(c);mutate(bad)
   with self.assertRaises(ValueError):q.match_census_action(bad,act,"sync-tools","fixture")
 def test_popup_binding(self):
  import copy
  frame=[0,0,100,100];identity={"pid":"1"}
  def node(slot,role,label,bounds):return {"slot":slot,"pid":1,"role":role,"subrole":"","labels":[label],"bounds":bounds,"contained":True,"enabled":True,"pressAvailable":True,"actionStatus":0}
  owner=node(1,"AXMenu","Repository tools",frame);group=node(2,"AXGroup","Sync",[0,0,50,50]);button=node(3,"AXMenuItem","Push",[0,0,25,25])
  c={"operation":"qual-sync-menu","kernelIdentity":identity,"pid":1,"window":2,"windowBounds":frame,"noAction":True,"locatorOnly":True,"foreignContentTraversed":False,"baselineAdmission":False,"candidates":[{"path":[owner,group,button]}]}
  a={"operation":"sync-push","pid":1,"window":2,"windowBounds":frame,"role":"AXMenuItem","label":"Push","bounds":button["bounds"],"ancestorRole":"AXMenu","ancestorLabel":"Repository tools","ancestorBounds":frame}
  q.match_popup(c,a,"qual-sync-menu",identity)
  for mutate in (lambda x:x.update(noAction=False),lambda x:x.update(kernelIdentity={"pid":"2"}),lambda x:x["candidates"][0]["path"][1].update(labels=["Cancel"]),lambda x:x["candidates"][0]["path"][-1].update(actionStatus=-1),lambda x:x["candidates"].append(x["candidates"][0]),lambda x:x["candidates"][0]["path"][-1].update(pid=2)):
   bad=copy.deepcopy(c);mutate(bad)
   with self.assertRaises(ValueError):q.match_popup(bad,a,"qual-sync-menu",identity)
 def test_worktree_disabled_nontarget(self):
  import copy
  def node(slot,role,bounds,labels=None,enabled="yes",press=False,subrole=""):
   return {"slot":slot,"role":role,"subrole":subrole,"bounds":bounds,"labels":labels or {"AXTitle":"empty","AXValue":"empty","AXHelp":"empty"},"enabled":enabled,"pressAvailable":press,"actionStatus":0,"contained":True,"ownerContained":True}
  owner=node(1,"AXGroup",[0,0,100,100]);container=node(2,"AXGroup",[0,0,100,100])
  paths=[];rows=[]
  for idx,(name,linked,cat,tail) in enumerate((("FixtureRepo","FixtureLinkedAlpha","fixture-alpha","linked-alpha-tail"),("FixtureBeta","FixtureLinkedBeta","fixture-beta","linked-beta-tail"))):
   y=idx*50;slot=10+idx*20;row=node(slot,"AXGroup",[0,y,100,y+50]);disabled=idx==0
   b=node(slot+1,"AXButton",[70,y+5,80,y+15],{"AXTitle":"open-worktree","AXValue":"empty","AXHelp":"empty"},"no" if disabled else "yes",not disabled)
   remove=node(slot+2,"AXButton",[81,y+5,90,y+15],{"AXTitle":"remove-forbidden","AXValue":"empty","AXHelp":"empty"},"no" if disabled else "yes",not disabled)
   group=node(slot+3,"AXGroup",[0,y,10,y+10],{"AXTitle":"empty","AXValue":"empty","AXHelp":cat})
   paths.extend([{"path":[owner,container,row,x]} for x in (b,remove,group)])
   leaves=[]
   for j,(label,c) in enumerate(((name,cat),("FixtureWorktree","fixture-branch"),("Linked","linked"),("root","fixture-root"),("/"+linked,tail))):
    leaf=node(slot+4+j,"AXStaticText",[j*10,y+1,j*10+9,y+9],{"AXTitle":"empty","AXValue":c,"AXHelp":"empty"})
    paths.append({"path":[owner,container,row,leaf]});leaves.append({"label":label,"bounds":leaf["bounds"]})
   receipt={"owner":name,"linked":linked,"kind":"Linked","controlBounds":b["bounds"],"rowBounds":row["bounds"],"containerBounds":container["bounds"],"sectionBounds":owner["bounds"],"enabled":not disabled,"pressAvailable":not disabled,"actionStatus":0,"nonTargetDisabledAfterAlpha":disabled,"currentPrefixWitness":[],"ownerGroupBounds":group["bounds"],"leaves":leaves}
   if disabled:receipt.update(alphaTab={"selected":False,"role":"AXRadioButton"},removeDisabled=True,removePressAvailable=False,removeActionStatus=0)
   rows.append(receipt)
  c={"owner":owner,"candidates":paths};a={"operation":"wt-open-beta","target":"FixtureLinkedBeta","projection":"qualified-direct-groups-v1","rows":rows}
  q.match_census_action(c,a,"wt-open-beta","root")
  for mutate in (lambda x:x["rows"][0].update(enabled=True),lambda x:x["rows"][0].update(pressAvailable=True),lambda x:x["rows"][1].update(nonTargetDisabledAfterAlpha=True),lambda x:x["rows"][0].update(kind="Current · Linked"),lambda x:x["rows"][0].update(currentPrefixWitness=[{"category":"current-prefix-exact","bounds":[1,2,3,4],"role":"AXStaticText"}]),lambda x:x.update(target="FixtureLinkedAlpha"),lambda x:x["rows"][0].update(removeDisabled=False),lambda x:x["rows"][0].update(removeActionStatus=-1),lambda x:x["rows"][0].update(actionStatus=-1),lambda x:x["rows"][0].update(removePressAvailable=True),lambda x:x["rows"][0].update(alphaTab={"selected":True,"role":"AXRadioButton"})):
   bad=copy.deepcopy(a);mutate(bad)
   with self.assertRaises(ValueError):q.match_census_action(c,bad,"wt-open-beta","root")
 def test_dialog_transition(self):
  import copy
  frame=[0,0,100,100];identity={"pid":"7"};window={"pid":7,"window":3,"ready":{"axTraversal":{"windowRect":frame}}}
  label="Stash your changes and pull?"
  def node(slot,role,title,bounds,press=False):return {"slot":slot,"pid":7,"role":role,"subrole":"other" if role=="AXGroup" else "","labels":[title],"bounds":bounds,"contained":True,"enabled":True,"pressAvailable":press,"actionStatus":0}
  owner=node(1,"AXGroup",label,[10,10,90,90]);heading=node(2,"AXHeading",label,[20,20,80,30]);cancel=node(3,"AXButton","Cancel",[50,50,60,60],True);forbidden=node(4,"AXButton","Stash and reapply",[65,50,85,60],True)
  c={"operation":"qual-sync-dialog","kernelIdentity":identity,"pid":7,"window":3,"windowBounds":frame,"noAction":True,"locatorOnly":True,"foreignContentTraversed":False,"baselineAdmission":False,"candidates":[{"path":[owner]},{"path":[owner,heading]},{"path":[owner,cancel]},{"path":[owner,forbidden]}]}
  self.assertFalse(q.protected_dialog_ready({**c,"candidates":[]},identity,window))
  self.assertFalse(q.protected_dialog_ready({**c,"candidates":c["candidates"][:2]},identity,window))
  self.assertTrue(q.protected_dialog_ready(c,identity,window))
  self.assertTrue(q.protected_dialog_absent({**c,"candidates":[]},identity,window))
  self.assertFalse(q.protected_dialog_absent(c,identity,window))
  a={"operation":"sync-cancel","pid":7,"window":3,"windowBounds":frame,"role":"AXButton","label":"Cancel","bounds":cancel["bounds"],"ancestorRole":"AXGroup","ancestorLabel":label,"ancestorBounds":owner["bounds"],"protectedDialog":{"headingRole":"AXHeading","headingLabel":label,"headingBounds":heading["bounds"],"cancelRole":"AXButton","cancelLabel":"Cancel","cancelBounds":cancel["bounds"],"cancelEnabled":True,"cancelPressAvailable":True,"forbiddenRole":"AXButton","forbiddenLabel":"Stash and reapply","forbiddenBounds":forbidden["bounds"]}}
  q.match_popup(c,a,"qual-sync-dialog",identity)
  for mutate in (lambda x:x["candidates"][2]["path"][-1].update(pressAvailable=False),lambda x:x["candidates"].append({"path":[owner,node(5,"AXButton","Cancel",[30,50,40,60],True)]}),lambda x:x["candidates"][3]["path"][-1].update(labels=["Push"]),lambda x:x.update(pid=8),lambda x:x["candidates"][1]["path"][-1].update(bounds=[0,0,20,20])):
   bad=copy.deepcopy(c);mutate(bad)
   with self.assertRaises(ValueError):q.match_popup(bad,a,"qual-sync-dialog",identity)
 def test_wrappers(self):
  for filename,op in (("worktree","qual-worktree-list"),):
   s=(root/("scripts/e2e-packaged-macos-"+filename+".py")).read_text()
   self.assertEqual(s.count('observe("'+op+'",diagnostic)'),2 if filename=="local-sync" else 4)
   self.assertIn("first==second",s)
   self.assertIn("native locator not twice stable",s)
   self.assertIn('verify.verify_receipts(out)',s)
   self.assertNotIn('user("sync-fetch"',s)
   self.assertNotIn('action("sync-offer"',s)
  sync=(root/"scripts/e2e-packaged-macos-local-sync.py").read_text()
  self.assertNotIn('user("sync-push"',sync);self.assertNotIn('user("sync-fetch"',sync)
  self.assertIn('current==protected_state',sync);self.assertIn('if previous==row:',sync);self.assertIn('attempts<24',sync)


import io,urllib.error
from unittest.mock import patch
pkg=load("e2e-packaged-pilot-artifacts")
class Guard(unittest.TestCase):
    def env(self):
        return {"GITHUB_REF":pkg.dispatch.REF,"GE_MAC_MATRIX_SCENARIO":"core-git-local-sync","RUNNER_OS":"macOS","GITHUB_RUN_ID":"123","GITHUB_SHA":"1"*40,"GH_TOKEN":"fixture-token"}
    def test_narrow_metadata_retry_and_auth_denied(self):
        class Fake:
            def __init__(self,codes):self.codes=list(codes);self.requests=[]
            def open(self,r,timeout):
                self.requests.append(r);code=self.codes.pop(0)
                if code!=200:raise urllib.error.HTTPError(r.full_url,code,"omitted",{},io.BytesIO())
                result=io.BytesIO(b"{}");result.code=200;return result
        env=self.env();f=Fake([404,429,503,200]);s=[]
        self.assertEqual(pkg.recovery_get("actions/runs/123",f,s.append,env),b"{}");self.assertEqual(s,[1,2,4]);self.assertEqual(len(f.requests),4)
        for code in (401,403,400):
            f=Fake([code]);s=[]
            with self.assertRaises(ValueError):pkg.recovery_get("actions/runs/123",f,s.append,env)
            self.assertEqual(len(f.requests),1);self.assertFalse(s)
        for endpoint in ("actions/artifacts/1/zip","actions/runs/124","git/commits/"+"2"*40,"actions/jobs/1/logs"):
            f=Fake([])
            with self.assertRaises(ValueError):pkg.recovery_get(endpoint,f,lambda _:None,env)
            self.assertFalse(f.requests)
    def test_wrong_lane_refuses_before_get(self):
        for k,v in (("RUNNER_OS","Linux"),("GITHUB_REF","refs/heads/master"),("GE_MAC_MATRIX_SCENARIO","core-agent-session")):
            env=self.env();env[k]=v
            with self.assertRaises(ValueError):pkg.recovery_get("actions/runs/123",env=env)
    def test_signed_redirect_no_token_and_exact_bytes(self):
        payload=b"synthetic-archive-bytes"
        class Fake:
            def __init__(self,body,location="https://producer-storage.example.invalid/signed"):self.body=body;self.location=location;self.requests=[]
            def open(self,r,timeout):
                self.requests.append(r)
                if len(self.requests)==1:raise urllib.error.HTTPError(r.full_url,302,"redirect",{"Location":self.location},io.BytesIO())
                result=io.BytesIO(self.body);result.code=200;return result
        pin={**pkg.PRIOR_PINS["macos"],"metadataSize":len(payload),"sha256":pkg.shared.digest(payload)}
        with patch.dict(pkg.PRIOR_PINS,{"macos":pin}):
            f=Fake(payload)
            self.assertEqual(pkg.recovery_get("actions/artifacts/17972436745/zip",f,lambda _:None,self.env()),payload)
            self.assertIsNotNone(f.requests[0].get_header("Authorization"));self.assertIsNone(f.requests[1].get_header("Authorization"))
            for bad in (Fake(payload+b"x"),Fake(payload,"http://producer-storage.example.invalid/signed"),Fake(payload,"https://user:password@example.invalid/signed")):
                with self.assertRaises(ValueError):pkg.recovery_get("actions/artifacts/17972436745/zip",bad,lambda _:None,self.env())

if __name__=="__main__":unittest.main()
