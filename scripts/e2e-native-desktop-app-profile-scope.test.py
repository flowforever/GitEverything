import runpy,unittest
from pathlib import Path
M=runpy.run_path(str(Path(__file__).with_name('e2e-native-desktop-app-profile-scope.py')))
class Guards(unittest.TestCase):
 def test_windows_fail_closed_each_native_command_before_next_and_cleanup_before_next_mode(self):
  w=Path('.github/workflows/e2e-regression.yml').read_text().split('  desktop-functional-windows:\n',1)[1].split('  desktop-build-macos:\n',1)[0]
  for command,check in [
   ('python scripts/e2e-native-frozen-desktop.test.py',"if ($LASTEXITCODE -ne 0) { throw 'Desktop artifact guard tests failed' }"),
   ('python scripts/e2e-native-desktop-app-profile-scope.test.py',"if ($LASTEXITCODE -ne 0) {throw 'Profile scope guards failed'}"),
   ('python scripts/e2e-native-desktop-app-profile-scope.py source',"if ($LASTEXITCODE -ne 0) {throw 'Profile scope refused'}"),
   ('node --test scripts/e2e-native-desktop-app-profile.test.mjs',"if ($LASTEXITCODE -ne 0) {throw 'Profile oracle UT failed'}"),
   ('& scripts/e2e-native-windows-frozen.ps1',"if (!$? -or $LASTEXITCODE -ne 0) {throw 'Native profile child failed'}"),
   ('python scripts/e2e-native-desktop-app-profile-scope.py raw windows $env:GE_E2E_OUTPUT_DIR',"if ($LASTEXITCODE -ne 0) {throw 'Profile raw proof rejected'}")]:
   lines=[x.strip() for x in w.splitlines()];self.assertEqual(lines[lines.index(command)+1],check)
  self.assertEqual(w.count('Desktop artifact guard tests failed'),1)
  self.assertIn("Missing actual private cleanup; stop batch",w);self.assertIn("Unproven private cleanup; stop batch",w);self.assertIn('!$c.tokenOwnerRestored',w)
  runner=Path('scripts/e2e-native-windows-frozen.ps1').read_text();self.assertLess(runner.rindex('Restore-HostedDiagnosticOwner $diagnosticToken'),runner.index("$profileCleanupProof['tokenOwnerRestored']=$true"));self.assertLess(runner.index("$profileCleanupProof['tokenOwnerRestored']=$true"),runner.index("'desktop-profile-cleanup.json'"))
  self.assertIn("$failed+=@($mode)",w);self.assertIn("if ($failed.Count -ne 0) {throw",w)
  self.assertLess(w.index('Unproven private cleanup; stop batch'),w.index('$env:GE_E2E_OUTPUT_DIR=$base'))
 def test_scope_exact_two_batch_no_prior_or_foreign_source(self):
  c={'source':'a'*40};entries={p:f'100644 blob {b}\t{p}' for p,b in M['SOURCE_BLOBS'].items()};entries.update({p:f'100644 blob {"b"*40}\t{p}' for p in M['CI']})
  a=[c,c['source'],M['PARENT'],M['TREE'],'',entries,M['SCENARIO']];M['scope'](*a)
  for i,v in [(1,'b'*40),(2,'b'*40),(3,'b'*40),(4,' M src/App.tsx'),(5,{**entries,'src/App.tsx':'unsafe'}),(6,'desktop-repo-file-manager')]:
   with self.assertRaises(ValueError):M['scope'](*(a[:i]+[v]+a[i+1:]))
 def test_windows_and_mac_exact_legacy_data_and_phase_negative(self):
  for platform,repo in [('windows','C:/Fixture/Repo'),('macos','/fixture/Repo')]:
   seed={'repo':repo,'identity':repo+'/.git','start':100,'sibling':None,'otherHashes':{'pr-review-drafts.json':'a'*64,'mr-chats.json':'b'*64}}
   row={'path':repo,'mainPath':repo,'at':102};data={seed['identity']:row};M['memory'](data,seed,103,False,platform)
   for bad in [{},{seed['identity']:{**row,'at':99}},{seed['identity']:{**row,'path':'/other'}},{**data,'unknown':{}}]:
    with self.assertRaises(ValueError):M['memory'](bad,seed,103,False,platform)
   state={'recent':[{'path':repo,'alias':'Legacy Fixture Alias','pinned':True}],'retained':{'sentinel':'retain-exact'},'theme':'dark','language':'en','analytics':False,'hideAi':False,'watch':['https://gitlab.e2e.test/team/project/-/merge_requests/4'],'hashes':seed['otherHashes']}
   M['verify_old'](state,seed,platform,False)
   for bad in [{**state,'watch':[]},{**state,'hashes':{}},{**state,'recent':[{**state['recent'][0],'pinned':False}]},{**state,'recent':state['recent']*2}]:
    with self.assertRaises(ValueError):M['verify_old'](bad,seed,platform,False)
 def test_raw_exact_platform_producer_mode_cleanup_refusal(self):
  for platform in ('windows','macos'):
   root='C:/runner/ge-native-e2e-'+'a'*32 if platform=='windows' else '/runner/ge-native-mac.aBc1'
   repo=root+'/home/FixtureCheckout';profile=root+'/profile';n=lambda v:M['norm'](v,platform)
   mode='missing';pin=M['desktop']['read_plan']()[platform];ctx={'source':'a'*40,'tree':'b'*40,'run':101,'attempt':1,'sourceIdentity':{'fixture':True}}
   prov={'scenario':M['SCENARIO'],'platform':platform,'currentTest':ctx,'scope':M['desktop']['SCOPE'],'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False,'historicalBuild':{'producer':{k:pin[k] for k in ('run','attempt','source','tree')},'job':{'jobId':pin['jobId']},'artifact':{'artifactId':pin['artifactId'],'metadataSize':pin['size'],'sha256':pin['sha256']},'manifestSha256':pin['manifestSha256'],'binarySha256':pin['binarySha256']}}
   rt={'pid':123,'sha256':pin['binarySha256'],'listener':'127.0.0.1:4444'}
   if platform=='windows':rt.update(path=root+'/gitdesktop.exe',profile=profile,webview2=root+'/webview2')
   report={'mode':mode,'scenario':M['SCENARIO'],'platform':platform,'layer':'native','sourceSha':ctx['source'],'sourceTree':ctx['tree'],'sourceIdentity':ctx['sourceIdentity'],'githubRunId':'101','attempt':'1','outcome':'subchecks-passed','completedAt':'2026-12-28T00:00:00Z','runtime':rt,'checks':[{'id':'GE-APP-002','name':'actual desktop retained legacy profile '+mode,'details':{'partial':True,'mode':mode,'actualNativeWebView':True,'notInstaller':True,'seededRegistrationOnly':True,'gitUnchanged':True},'result':'passed'}]}
   hashes={'pr-review-drafts.json':'a'*64,'mr-chats.json':'b'*64}
   seed={'mode':mode,'root':root,'repo':repo,'profile':profile,'identity':repo+'/.git','sibling':None,'start':100,'memoryHash':None,'primaryGit':{'fixture':True},'otherHashes':hashes}
   data={seed['identity']:{'path':repo,'mainPath':repo,'at':102}}
   old={'recent':[{'path':repo,'alias':'Legacy Fixture Alias','pinned':True}],'retained':{'sentinel':'retain-exact'},'theme':'dark','language':'en','analytics':False,'hideAi':False,'watch':['https://gitlab.e2e.test/team/project/-/merge_requests/4'],'hashes':hashes}
   result={'mode':mode,'loaded':data,'final':data,'damageReceipt':None,'initial':old,'old':old,'gitSnapshots':{'primary':seed['primaryGit']},'actualSeededRegistrationOpened':True,'actualRememberedSiblingOpened':False}
   cleanup={'mode':mode,'root':root,'removedExactFixture':True,'ownedAppExited':True}
   if platform=='windows':cleanup['tokenOwnerRestored']=True
   args=[ctx,platform,mode,report,prov,seed,result,cleanup,pin];self.assertEqual(M['validate'](*args),(n(root),123))
   for i,v in [(3,{**report,'outcome':'failed'}),(4,{**prov,'caseResultsReused':True}),(5,{**seed,'memoryHash':'wrong'}),(6,{**result,'actualSeededRegistrationOpened':False}),(7,{**cleanup,'ownedAppExited':False})]+([(7,{**cleanup,'tokenOwnerRestored':False})] if platform=='windows' else []):
    with self.assertRaises(ValueError):M['validate'](*(args[:i]+[v]+args[i+1:]))
if __name__=='__main__':unittest.main()
