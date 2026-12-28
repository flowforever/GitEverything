import unittest,runpy
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name("e2e-native-macos-app-restart-raw.py")));validate=m["validate"]
class Guards(unittest.TestCase):
 def fixture(self):
  root="/runner/ge-native-mac.abcdef";profile=root+"/profile";repo=root+"/home/FreshLifecycleRepo";source={"sourceSha":"a"*40}
  git={"head":"b"*40,"tree":"c"*40,"branch":"main","status":"","readme":"# FreshLifecycleRepo\n"}
  f={"phase":"first","source":source,"root":root,"profile":profile,"repo":repo,"git":git,"registration":True,"closeToTray":False,"pid":20,"handle":"main1","webview":"a"*32}
  r={**f,"phase":"restored","pid":22,"handle":"main2","webview":"b"*32};dup={"primary":20,"child":21,"exit":0,"onlyPrimary":True,"listener":"127.0.0.1:4444"}
  geometry={"label":"main","scale":1,"innerX":320,"innerY":71,"innerWidth":1280,"innerHeight":800,"outerX":320,"outerY":71,"outerWidth":1280,"outerHeight":800}
  closes=[{"phase":"close-"+a["phase"],"pid":a["pid"],"handle":a["handle"],"nativePreQuitReady":True,"ready":{"layout":"horizontal","active":["repositories"],"rows":[repo],"repoTabs":1,"documentFocused":True},"viewport":{"pid":a["pid"],"geometryRelation":"whole-native-window-capture-css-size-contained-no-pointer-origin","cssWidth":1280,"cssHeight":768,"devicePixelRatio":1,"nativeWindow":geometry},"screenshot":{"width":1280,"height":800}} for a in (f,r)]
  exits=[{"pid":a["pid"],"exit":0,"noListener":True,"forced":False} for a in (f,r)]
  p={"artifactId":17978399962,"run":1,"attempt":1,"source":"d"*40,"tree":"e"*40,"binarySha256":"f"*64,"manifestSha256":"a"*64}
  rt=[{"pid":a["pid"],"sha256":p["binarySha256"],"webview":a["webview"]} for a in (f,r)]
  prov={"currentTest":{"source":source["sourceSha"],"sourceIdentity":source},"caseResultsReused":False,"signedReleaseClaim":False,"platform":"macos","scenario":"desktop-app-restart","historicalBuild":{"artifact":{"artifactId":p["artifactId"]},"producer":{k:p[k] for k in ("run","attempt","source","tree")},"binarySha256":p["binarySha256"],"manifestSha256":p["manifestSha256"]}}
  natives=[]
  for a in (f,r):
   b={"pid":a["pid"],"window":a["pid"]+100,"binary":root+"/gitdesktop"}
   bounds=[320,71,1280,800]
   proof={"role":"AXWindow","pid":a["pid"],"axBounds":bounds,"quartzBounds":bounds,"nativeOuterBounds":bounds,"cssWidth":1280,"cssHeight":768,"nativeLabel":"main","geometryRelation":"whole-native-window-capture-css-size-contained-no-pointer-origin","existingGrant":True,"focusedAttributeObserved":True}
   natives.append([{**b,"observedBundleId":"","bounds":bounds},{**b,"observedBundleId":"","foregroundVerified":True,"ready":proof},{**b,"operation":"targeted native Cmd+Q","foregroundVerified":True,"accessibilityExistingGrant":True,"eventExistingGrant":True,"permissionsChanged":False,"globalInputPosted":False,"signalSent":False,"nativeWindowProof":proof},{**b,"pidAbsent":True,"runningApplicationAbsent":True,"exactExecutableNotRunning":True,"windowAbsent":True,"windowServerAvailable":True}])
  return [f,r,dup,*closes,*exits,{"root":root,"removed":True,"cleanExits":2,"scenarioStatus":0},*rt,prov],p,natives
 def test_exact(self):validate(*self.fixture())
 def test_wrong_identity_forced_exit_or_duplicate_rejected(self):
  for i,bad in [(1,{"pid":20}),(1,{"repo":"/foreign"}),(2,{"onlyPrimary":False}),(3,{"nativePreQuitReady":False}),(3,{"ready":{"layout":"vertical"}}),(5,{"forced":True}),(7,{"cleanExits":1}),(8,{"sha256":"0"*64}),(10,{"caseResultsReused":True})]:
   rows,p,n=self.fixture();rows[i]={**rows[i],**bad}
   with self.assertRaises(ValueError):validate(rows,p,n)
 def test_wrong_native_target_or_signal_rejected(self):
  for i,bad in [(0,{"window":1}),(1,{"foregroundVerified":False}),(2,{"signalSent":True}),(3,{"windowAbsent":False})]:
   rows,p,n=self.fixture();n[0][i]={**n[0][i],**bad}
   with self.assertRaises(ValueError):validate(rows,p,n)
 def test_cross_layer_mismatch_or_changed_window_rejected(self):
  for key,bad in [("axBounds",[0,0,1280,800]),("quartzBounds",[320,100,1280,768]),("nativeOuterBounds",[320,68,1280,799]),("pid",999),("role","AXRadioButton"),("existingGrant",False)]:
   rows,p,n=self.fixture();n[0][1]["ready"]={**n[0][1]["ready"],key:bad}
   with self.assertRaises(ValueError):validate(rows,p,n)
  rows,p,n=self.fixture();n[0][2]["nativeWindowProof"]={**n[0][2]["nativeWindowProof"],"focusedAttributeObserved":False}
  with self.assertRaises(ValueError):validate(rows,p,n)
 def test_reject_css_screenshot_substitution_or_uncontained_viewport(self):
  rows,p,n=self.fixture();rows[3]["screenshot"]={"width":1280,"height":768}
  with self.assertRaises(ValueError):validate(rows,p,n)
  rows,p,n=self.fixture();rows[3]["viewport"]={**rows[3]["viewport"],"cssHeight":801}
  with self.assertRaises(ValueError):validate(rows,p,n)
if __name__=="__main__":unittest.main()
