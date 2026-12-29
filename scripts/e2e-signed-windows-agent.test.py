"""Offline negative receipts; no Windows or app execution."""
import copy,importlib.util,unittest
from pathlib import Path
S=importlib.util.spec_from_file_location("agent",Path(__file__).with_name("e2e-signed-windows-agent.py"));a=importlib.util.module_from_spec(S);S.loader.exec_module(a)
class Tests(unittest.TestCase):
 def test_categorical_startup_exit_no_fallback(self):
  p=Path(__file__).with_name("e2e-signed-windows-agent.ps1").read_text();q=Path(__file__).with_name("e2e-packaged-windows-ui.ps1").read_text()
  self.assertIn("'agent-startup-before.json'",p);self.assertIn("'agent-startup-failure.json'",p)
  self.assertIn("exitCode=$code;processExited=$exited",p);self.assertIn("Agent-StartupExit $app 'exited-before-window'",q)
  self.assertIn("Agent-StartupExit $app 'window-timeout'",q);self.assertIn("agentStartupHandle=$app.SafeHandle",q);self.assertIn("ReferenceEquals($process.SafeHandle,$script:agentStartupHandle)",p);self.assertIn("noBusinessAction=$true;baselineAdmission=$false",p)
 def test_exact_actual_process_resume(self):
    launch={"pid":123,"start":"start"};seed={"fixtureExeSha256":"a"*64,"snapshot":{"trackedSha256":a.digest(a.TRACKED)}}
    j={"seq":1,"thread":a.THREAD,"argv":a.PREFIX+["resume",a.THREAD]+a.TAIL,"exe":"C:/fixture/codex.exe","pid":456,"procStart":"2026-12-29T06:18:00.1234567Z","promptSha256":a.digest(a.NEXT.encode()),"trackedSha256":a.digest(a.TRACKED)}
    p={"argv":[j["exe"]]+j["argv"],"exe":j["exe"],"pid":456,"ppid":123,"appPid":123,"appStart":"start","creation":"2026-12-29T06:18:00.1234567Z","cimCreation":"2026-12-29T06:18:00.1234560Z","creationProof":{"journalTypeString":True,"utcRoundtrip":True,"selfExact":True,"cimWithinOriginalBound":True},"stableReread":True,"exactSingleProcess":True,"heldProcessHandle":True,"cwdAuthority":"closed-fixture-self-read-plus-independent-git-not-kernel-cwd","exeSha256":"a"*64}
    a.process(j,p,launch,seed,1)
    for k,v in (("ppid",999),("creation","old"),("exactSingleProcess",False),("stableReread",False),("heldProcessHandle",False),("exeSha256","c"*64),("argv",[j["exe"]]+a.PREFIX+["resume","--last"]+a.TAIL)):
        bad={**p,k:v}
        with self.assertRaises(ValueError):a.process(j,bad,launch,seed,1)
    with self.assertRaises(ValueError):a.process({**j,"argv":a.PREFIX+a.TAIL},p,launch,seed,1)
    for bad in ({**p,"cimCreation":"2026-12-29T06:18:00.1334568Z"},{**p,"creationProof":{**p["creationProof"],"journalTypeString":False}},{**p,"creation":"2026-12-29T06:18:00.1234568Z"},{**p,"creation":"2026-12-29T06:18:00.1234567+00:00"}):
     with self.assertRaises(ValueError):a.process(j,bad,launch,seed,1)
    with self.assertRaises(ValueError):a.process({**j,"procStart":True},p,launch,seed,1)
    body=Path(__file__).with_name("e2e-signed-windows-agent.ps1").read_text()
    self.assertIn("ConvertFrom-Json -AsHashtable -DateKind String",body)
    self.assertIn("TryParseExact($row.procStart,'o'",body)
    self.assertIn("TotalSeconds) -le 0.01",body)
    self.assertIn("creation-diagnostic.json",body)
 def test_actual_prior_thread_and_no_tools(self):
    repo="/private/FixtureRepo";wt="/private/profile/worktrees/1234567890abcdef/abcdef";head="a"*40
    header={"t":"session","id":"abcdef","repoPath":repo,"worktreePath":wt,"base":head,"agent":"codex","isolation":"worktree","model":a.MODEL,"effort":"low","branch":"gd/session/abcdef"}
    rows=[header,{"t":"meta","nativeSessionId":a.THREAD}]
    for i,prompt in enumerate((a.FIRST,a.NEXT)):
     rows.extend([{"t":"turn","seq":i,"prompt":prompt,"model":a.MODEL},{"t":"result","seq":i,"status":"done","narration":a.RESULTS[i],"commitHash":None,"costUsd":None,"error":None}])
    self.assertEqual(a.transcript(rows,repo,wt,2,head)["turnCount"],2)
    for idx,key,val in ((1,"nativeSessionId","foreign"),(0,"worktreePath","foreign"),(4,"prompt","foreign"),(5,"commitHash","bad"),(5,"status","error")):
     bad=copy.deepcopy(rows);bad[idx][key]=val
     with self.assertRaises(ValueError):a.transcript(bad,repo,wt,2,head)
    with self.assertRaises(ValueError):a.transcript(rows+[{"t":"meta","nativeSessionId":"duplicate"}],repo,wt,2,head)
 def test_owned_native_action_requires_same_runtime(self):
    l={"pid":12,"window":99,"start":"exact-start","webviewDescendantIds":[12,13]}
    b={"name":"Agent","role":"ControlType.MenuItem","pid":12,"window":99,"uiaPid":13,"enabled":True,"visible":True,"runtimeId":[1,2],"ownedPids":[12,13],"bounds":[10,10,20,20],"windowBounds":[0,0,100,100],"automationId":"tab"}
    r={"before":b,"after":copy.deepcopy(b),"operation":"InvokePattern","beforeState":None,"afterState":None,"once":True,"noFallback":True,"repositoryToolsMenu":True,"menuAncestor":{**b,"name":"Repository tools","role":"ControlType.Menu"},"repoScope":{"selected":True,"control":{**b,"role":"ControlType.TabItem"}}}
    a.action(r,"Agent",l,"ControlType.MenuItem","tab",True)
    for k,v in (("once",False),("repositoryToolsMenu",False),("operation","coordinates"),("repoScope",{**r["repoScope"],"selected":False}),("menuAncestor",{**r["menuAncestor"],"uiaPid":55})):
     with self.assertRaises(ValueError):a.action({**r,k:v},"Agent",l,"ControlType.MenuItem","tab",True)
    for k,v in (("uiaPid",200),("runtimeId",[3]),("role","ControlType.Button"),("bounds",[0,0,200,200]),("visible",False)):
     bad=copy.deepcopy(r);bad["before"][k]=bad["after"][k]=v
     if k=="runtimeId":bad["after"][k]=[4]
     with self.assertRaises(ValueError):a.action(bad,"Agent",l,"ControlType.MenuItem","tab",True)
    button={**b,"name":"Repository tools","role":"ControlType.Button"};expand={**r,"operation":"ExpandCollapsePattern","beforeState":"Collapsed","afterState":"Expanded","menuAncestor":None,"repositoryToolsMenu":False,"before":button,"after":button}
    held={"pid":12,"window":99,"start":"exact-start","heldOriginal":True}
    ident={"sameNativeControl":True,"sameRuntime":True,"sameRoute":True,"sameOwner":True,"sameBounds":True,"currentGeometry":True,"identityExact":True}
    expand["identityProof"]={"runBefore":held,"runAfter":copy.deepcopy(held),"sameRun":True,"tools":copy.deepcopy(ident),"repo":copy.deepcopy(ident)}
    expand["repoAfter"]=copy.deepcopy(expand["repoScope"])
    # A new unrelated descendant roster entry is not the native control identity.
    expand["after"]=copy.deepcopy(expand["before"]);expand["after"]["ownedPids"].append(99)
    expand["repoAfter"]["control"]["ownedPids"].append(99)
    a.action(expand,"Repository tools",l,"ControlType.Button","tab")
    for change in (lambda x:x["after"].update(runtimeId=[999]),lambda x:x["repoAfter"]["control"].update(automationId="other"),lambda x:x["repoAfter"].update(selected=False),lambda x:x["after"].update(uiaPid=99),lambda x:x["identityProof"]["tools"].update(sameNativeControl=False),lambda x:x["identityProof"]["runAfter"].update(start="foreign"),lambda x:x["after"].update(bounds=[10,10,22,20]),lambda x:x["repoAfter"]["control"].update(ownedPids=[12,99])):
     bad=copy.deepcopy(expand);change(bad)
     with self.assertRaises(ValueError):a.action(bad,"Repository tools",l,"ControlType.Button","tab")
    with self.assertRaises(ValueError):a.action({**expand,"operation":"InvokePattern"},"Repository tools",l,"ControlType.Button","tab")
 def test_raw_worktree_roster(self):
    repo="C:/r";wt="C:/profile/worktrees/1234567890abcdef/abc";h="a"*40;b="gd/session/abc"
    row={"worktrees":f"worktree {repo}\nHEAD {h}\nbranch refs/heads/main\n\nworktree {wt}\nHEAD {h}\nbranch refs/heads/{b}"}
    a.verify_worktree_rows(row,row,repo,wt,b,h)
    for altered in (row["worktrees"].replace(wt,"C:/foreign"),row["worktrees"]+"\n\n"+row["worktrees"],row["worktrees"].replace(h,"b"*40)):
     with self.assertRaises(ValueError):a.verify_worktree_rows({"worktrees":altered},{"worktrees":altered},repo,wt,b,h)
 def test_closed_fixture_and_hosted_route_static(self):
    p=Path(__file__).resolve().parent;cs=(p.parent/"test/e2e/native/fixtures/signed-windows-agent-fixture.cs").read_text();ps=(p/"e2e-signed-windows-agent.ps1").read_text()
    slash=chr(92);self.assertIn("TrimEnd('"+slash*2+"')",cs);self.assertIn("FIXTURE_PRIVATE_TRACKED_BYTES"+slash+"n",cs);self.assertIn("windows.sandbox="+slash+'"unelevated'+slash+'"',cs);self.assertNotIn("System.Net",cs);self.assertNotIn("Process.Start",cs);self.assertNotIn("HttpClient",cs);self.assertIn("FileMode.CreateNew",cs)
    for marker in ("Get-CimInstance Win32_Process","ParentProcessId","CommandLineToArgvW","Restart-NormalClose","GE_AGENT_SYNTHETIC_ONLY","Get-AuthenticodeSignature","--fixture-self-test","ExpandCollapsePattern","$p.SafeHandle","$p.Kill()"):
     self.assertIn(marker,ps)
    self.assertIn("GE_AGENT_FIXTURE_PROFILE_ROOT",ps);self.assertIn("GE_AGENT_FIXTURE_PROFILE_ROOT",cs)
    self.assertLess(ps.index("$originalProfileRoot=[Environment]::GetFolderPath('ApplicationData')"),ps.index("$homeProof=Agent-AssertHostedHome"))
    self.assertNotIn("$env:USERPROFILE=$agentHome",ps)
    self.assertNotIn("$env:HOME=$agentHome",ps)
    self.assertIn("Native roaming profile split persists",ps)
    self.assertLess(ps.index("$entry=Get-Item -LiteralPath $parent"),ps.index("$candidate=Join-Path $parent $parts[-1]"))
    self.assertIn("$env:GH_CONFIG_DIR -cne (Join-Path $root 'gh-config')",ps)
    self.assertIn("[IO.Path]::GetFullPath($env:APPDATA) -ine $originalProfileRoot",ps);self.assertIn("Same(appdata,original)",cs)
    self.assertIn("Same(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),original)",cs)
    self.assertIn("closed private CODEX_HOME missing",cs)
    for category in ("foreign fixture temp/root canonical identity","foreign fixture root parent","foreign fixture root name","original roaming profile root unavailable","original roaming profile root disagrees with APPDATA","foreign fixture profile name or parent"):self.assertIn(category,cs)
    main=(p/"e2e-packaged-windows-ui.ps1").read_text();self.assertIn("Exact process absence not established",main);self.assertIn("Post-uninstall absence not established",main);self.assertIn("unsafe destructive cleanup withheld",main);self.assertIn("elseif($agentMode){$stages+=@('agent-tools','agent-agent-menu','agent-first-send','agent-resume-send','agent-child-0','agent-child-1')",main)
 def test_composer_requires_actual_focus_writable_empty_owner_and_repo(self):
    l={"pid":12,"window":99,"start":"exact-start","webviewDescendantIds":[12,13]}
    b={"name":"Describe a task for the agent","role":"ControlType.Edit","pid":12,"window":99,"uiaPid":13,"enabled":True,"visible":True,"runtimeId":[1,2],"ownedPids":[12,13],"bounds":[10,10,20,20],"windowBounds":[0,0,100,100],"automationId":"composer"}
    r={"control":{**b,"name":"FixtureRepo","role":"ControlType.TabItem","automationId":"exact-repo","runtimeId":[3,4]},"selected":True}
    ident={"sameNativeControl":True,"sameRuntime":True,"sameRoute":True,"sameOwner":True,"sameBounds":True,"currentGeometry":True,"identityExact":True}
    run={"pid":12,"window":99,"start":"exact-start","heldOriginal":True}
    p={"runBefore":run,"runAfter":copy.deepcopy(run),"sameRun":True,"composer":ident,"repo":copy.deepcopy(ident),"originalOwner":True,"repoOriginalOwner":True,"nativeFocusCompare":True,"keyboardFocus":True,"writable":True,"empty":True}
    inp={"before":b,"focusWitness":copy.deepcopy(b),"finalBeforeInput":copy.deepcopy(b),"after":copy.deepcopy(b),"focusProof":p,"repoScope":r,"repoAfterFocus":copy.deepcopy(r),"finalRepoBeforeInput":copy.deepcopy(r),"postRepo":copy.deepcopy(r),"finalControlProof":copy.deepcopy(ident),"finalRepoProof":copy.deepcopy(ident),"postIdentity":copy.deepcopy(ident),"postRepoIdentity":copy.deepcopy(ident),"finalFocus":True,"postFocus":True,"runFinal":copy.deepcopy(run),"focused":True,"once":True,"noFallback":True,"value":a.FIRST,"inputMethod":"focus-targeted-native-keyboard-readback"}
    inp["focusWitness"]["ownedPids"].append(99)
    a.composer_input(inp,l,"exact-repo",b["name"],a.FIRST)
    for mutate in (lambda x:x["focusProof"].update(nativeFocusCompare=False),lambda x:x["focusProof"].update(keyboardFocus=False),lambda x:x["focusProof"].update(writable=False),lambda x:x["focusProof"].update(empty=False),lambda x:x["focusWitness"].update(runtimeId=[999]),lambda x:x["repoAfterFocus"].update(selected=False),lambda x:x["finalBeforeInput"].update(uiaPid=99),lambda x:x.update(finalFocus=False),lambda x:x.update(postFocus=False),lambda x:x["runFinal"].update(start="foreign"),lambda x:x["postRepo"]["control"].update(automationId="foreign"),lambda x:x["postIdentity"].update(sameNativeControl=False)):
     bad=copy.deepcopy(inp);mutate(bad)
     with self.assertRaises(ValueError):a.composer_input(bad,l,"exact-repo",b["name"],a.FIRST)
    body=Path(__file__).with_name("e2e-signed-windows-agent.ps1").read_text().split("function Agent-Input",1)[1].split("function Agent-Wait",1)[0]
    self.assertEqual(body.count("SendWait($value)"),1)
    self.assertLess(body.index("Exact immediate composer focus/value not proven"),body.index("SendWait($value)"))
    self.assertIn("HasKeyboardFocus",body)
    self.assertIn("Current.IsReadOnly",body)
    self.assertIn("composer-focus-diagnostic.json",body)
 def test_semantic_tools_comparator_only_agent_lane(self):
    p=Path(__file__).resolve().parent
    body=(p/"e2e-signed-windows-agent.ps1").read_text()
    action=body.split("function Agent-Action",1)[1].split("function Agent-Input",1)[0]
    self.assertEqual(action.count(".Expand()"),1)
    self.assertIn("Agent-RunIdentity",action)
    self.assertIn("Agent-CompareIdentity",action)
    self.assertIn("Agent-RepoObservation",action)
    self.assertIn("agent-tools-expansion-diagnostic.json",action)
    self.assertIn("$toolCompare.identityExact",action)
    self.assertIn("$repoCompare.identityExact",action)
    main=(p/"e2e-packaged-windows-ui.ps1").read_text()
    self.assertIn("$env:GE_SIGNED_NATIVE_UI -cne 'core-agent-session'",main)
    self.assertIn("signed-agent-session-proof.json",main)
    self.assertIn("Observe-DiagnosticUninstall",main)
    self.assertIn("$script:agentForcedCleanup",main)
if __name__=="__main__":unittest.main()
