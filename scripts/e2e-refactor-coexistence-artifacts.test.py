"""Strict consumer archive and metadata negative tests; no network or installation."""
import copy,importlib.util,json,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('coexist',Path(__file__).with_name('e2e-refactor-coexistence-artifacts.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def fixture():
    preview={**m.EXPECTED_PREVIEW,'runNumber':3,'version':'1.2.3'}
    payload=b'fixture package bytes';name='GitEverything_Refactor_Preview_1.2.3.AppImage'
    manifest={'channel':'refactor-preview','commit':preview['source'],'runNumber':3,'runAttempt':1,'version':'1.2.3','platform':'Linux','identifier':m.ID,'productName':m.NAME,'binary':m.BIN,'stableRelease':False,'updaterEnabled':False,'externalRegistrationsEnabled':False,'signing':'unsigned','installer':{'filename':name,'bytes':len(payload),'sha256':m.shared.digest(payload)},'packageEvidence':{'binary':m.BIN,'stableExecutableAbsent':True}}
    raw=json.dumps(manifest).encode();row={'jobId':11,'artifactId':21,'archiveSha256':'c'*64,'archiveBytes':100,'installerName':name,'installerSha256':m.shared.digest(payload),'installerBytes':len(payload),'manifestSha256':m.shared.digest(raw)}
    return preview,row,{'nested/'+name:payload,'outside/gitdesktop-preview-build.json':raw}
class Guards(unittest.TestCase):
    def test_unpopulated_and_duplicates_fail(self):
        with self.assertRaises(ValueError):m.pins({'schemaVersion':1,'status':'awaiting-exact-produced-artifacts','preview':None,'platforms':{}})
        p,r,_=fixture();rows={x:dict(r,installerName='GitEverything_Refactor_Preview'+m.EXT[x]) for x in ('linux','windows')};v={'schemaVersion':1,'status':'pinned-exact-ready-platforms','preview':p,'platforms':rows}
        with self.assertRaises(ValueError):m.pins(v)
        for i,row in enumerate(rows.values()):row['artifactId']+=i;row['jobId']+=i
        self.assertIs(m.pins(v),v)
        v['platforms']={'linux':rows['linux']};self.assertIs(m.pins(v),v)
        v['platforms']={};
        with self.assertRaises(ValueError):m.pins(v)
    def test_mac_retry_separate_exact_source_and_one_file_parent(self):
        p,r,_=fixture(); mac=dict(m.EXPECTED_MAC_RETRY,version='3.28.2');row=dict(r,installerName='GitEverything_Refactor_Preview.dmg')
        v={'schemaVersion':1,'status':'pinned-exact-ready-platforms','preview':mac,'platforms':{'macos':row}}
        self.assertIs(m.pins(v),v)
        for other in [dict(v,preview=p),dict(v,platforms={'linux':r}),dict(v,preview=dict(mac,run=1))]:
            with self.assertRaises(ValueError):m.pins(other)
        old=m.EXPECTED_PREVIEW;new=m.EXPECTED_MAC_RETRY
        base={'sha':old['source'],'tree':{'sha':old['tree']}}
        c={'sha':new['source'],'tree':{'sha':new['tree']},'parents':[{'sha':old['source']}]}
        compare={'status':'ahead','ahead_by':1,'behind_by':0,'commits':[{'sha':new['source']}],'base_commit':base,'merge_base_commit':base,'files':[{'filename':m.PREVIEW_WORKFLOW,'status':'modified'}]}
        run={'id':old['run'],'run_attempt':old['attempt'],'repository':{'id':m.api.REPO_ID},'head_sha':old['source'],'event':'workflow_dispatch','head_branch':m.PREVIEW_REF.removeprefix('refs/heads/'),'path':m.PREVIEW_WORKFLOW}
        data={f"git/commits/{old['source']}":base,f"compare/{old['source']}...{new['source']}":compare,f"actions/runs/{old['run']}":run}
        get=lambda route:json.dumps(data[route])
        self.assertEqual(m.verify_mac_retry_source(c,get)['run'],old['run'])
        for files in [[],[{'filename':'src/App.tsx','status':'modified'}],compare['files']+[{'filename':'pnpm-lock.yaml','status':'modified'}]]:
            changed=dict(compare,files=files);data[f"compare/{old['source']}...{new['source']}"]=changed
            with self.assertRaises(ValueError):m.verify_mac_retry_source(c,get)
    def test_native_mac_variants_exact_single_architecture_and_no_mixed_producer(self):
        p,r,_=fixture();new=m.EXPECTED_MAC_NATIVE;native=dict(new,version='3.28.2')
        rows={k:dict(r,jobId=r['jobId']+i,artifactId=r['artifactId']+i,installerName=f'GitEverything_Refactor_Preview_{arch}.dmg') for i,(k,arch) in enumerate(m.MAC_NATIVE.items())}
        v={'schemaVersion':1,'status':'pinned-exact-ready-platforms','preview':native,'platforms':rows}
        self.assertIs(m.pins(v),v)
        for k in rows:self.assertIs(m.pins(dict(v,platforms={k:rows[k]}))['platforms'][k],rows[k])
        for invalid in [dict(v,preview=p),dict(v,platforms={**rows,'windows':r}),dict(v,preview=dict(native,run=1)),dict(v,platforms={'macos':r})]:
            with self.assertRaises(ValueError):m.pins(invalid)
        for k,arch in m.MAC_NATIVE.items():
            row=rows[k];payload=b'unique native fixture';row=dict(row,installerBytes=len(payload),installerSha256=m.shared.digest(payload))
            manifest={'channel':'refactor-preview','commit':native['source'],'runNumber':native['runNumber'],'runAttempt':native['attempt'],'version':native['version'],'platform':'macOS','identifier':m.ID,'productName':m.NAME,'binary':m.BIN,'stableRelease':False,'updaterEnabled':False,'externalRegistrationsEnabled':False,'signing':'ad-hoc-not-notarized','installer':{'filename':row['installerName'],'bytes':len(payload),'sha256':row['installerSha256']},'packageEvidence':{'binary':m.BIN,'identifier':m.ID,'architectures':[arch],'finderService':False,'architectureScope':'single-native','nativeRunnerArchitecture':arch,'adHocSignatureIntegrityVerified':True}}
            def rehash(proof):
                raw=json.dumps(dict(manifest,packageEvidence=proof)).encode()
                return dict(row,manifestSha256=m.shared.digest(raw)),{row['installerName']:payload,'gitdesktop-preview-build.json':raw}
            good,files=rehash(manifest['packageEvidence']);self.assertEqual(m.preview_members(files,k,native,good)[1],payload)
            for bad in [{'architectures':['arm64','x86_64']},{'architectures':['wrong']},{'nativeRunnerArchitecture':'wrong'},{'architectureScope':'universal'},{'finderService':True},{'adHocSignatureIntegrityVerified':False}]:
                rr,ff=rehash(dict(manifest['packageEvidence'],**bad))
                with self.assertRaises(ValueError):m.preview_members(ff,k,native,rr)
    def test_native_mac_exact_two_build_files_and_old_success_guard(self):
        old=m.EXPECTED_PREVIEW;prior=m.EXPECTED_MAC_RETRY;new=m.EXPECTED_MAC_NATIVE
        base={'sha':old['source'],'tree':{'sha':old['tree']}}
        prev={'sha':prior['source'],'tree':{'sha':prior['tree']},'parents':[{'sha':old['source']}]}
        current={'sha':new['source'],'tree':{'sha':new['tree']},'parents':[{'sha':prior['source']}]}
        files=[{'filename':m.PREVIEW_WORKFLOW,'status':'modified'},{'filename':'.github/scripts/refactor-preview-artifact.mjs','status':'modified'}]
        comp={'status':'ahead','ahead_by':2,'behind_by':0,'commits':[prev,current],'base_commit':base,'merge_base_commit':base,'files':files}
        run={'id':old['run'],'run_attempt':old['attempt'],'repository':{'id':m.api.REPO_ID},'head_sha':old['source'],'event':'workflow_dispatch','head_branch':m.PREVIEW_REF.removeprefix('refs/heads/'),'path':m.PREVIEW_WORKFLOW}
        route=f"compare/{old['source']}...{new['source']}"
        data={f"git/commits/{old['source']}":base,f"git/commits/{prior['source']}":prev,route:comp,f"actions/runs/{old['run']}":run}
        get=lambda key:json.dumps(data[key])
        self.assertEqual(m.verify_mac_native_source(current,get)['run'],old['run'])
        for bad in [dict(comp,files=files+[{'filename':'src/App.tsx','status':'modified'}]),dict(comp,files=files[:1]),dict(comp,ahead_by=1),dict(comp,commits=[current,prev])]:
            data[route]=bad
            with self.assertRaises(ValueError):m.verify_mac_native_source(current,get)
    def test_exact_file_inventory_and_pins(self):
        p,r,files=fixture();self.assertEqual(m.preview_members(files,'linux',p,r)[1],b'fixture package bytes')
        for changed in [dict(files,extra=b'x'),{k:(v+b'x' if k.endswith('.AppImage') else v) for k,v in files.items()}]:
            with self.assertRaises(ValueError):m.preview_members(changed,'linux',p,r)
    def test_foreign_manifest_scope_even_if_hash_recomputed(self):
        for key,bad in [('stableRelease',True),('signing','production'),('updaterEnabled',True),('externalRegistrationsEnabled',True),('commit','f'*40),('platform','Windows'),('identifier','io.github.flowforever.gitdesktop')]:
            p,r,files=fixture();k='outside/gitdesktop-preview-build.json';value=json.loads(files[k]);value[key]=bad;files[k]=json.dumps(value).encode();r['manifestSha256']=m.shared.digest(files[k]);
            with self.assertRaises(ValueError):m.preview_members(files,'linux',p,r)
    def test_windows_startup_trace_is_failure_preserving_and_exact_scope(self):
        script=Path(__file__).with_name("e2e-refactor-coexistence-windows.ps1").read_text()
        guard=script.split("function Actual-Window(",1)[1].split("function Activate(",1)[0]
        self.assertIn("if($p.HasExited -or $p.Path -ine $exe){throw 'Exact app process lost'}",guard)
        self.assertIn("if($decision -cne 'verified')",guard)
        self.assertIn("throw 'Exact visible owned application window unavailable'",guard)
        self.assertIn("$sample.owner -eq $p.Id -and $sample.visible -and $sample.titleMatches",guard)
        diagnostic=script.split("function Write-PreviewStartupTrace(",1)[1].split("function Owners(",1)[0]
        for exact in ("$p.ExitCode","$data.AppPath -ine $trace.expectedPath -or $eventPid -ne $p.Id","-MaxEvents 16","$queries -ge 8","$seen.Count -ge 33","ParentProcessId = "):
            self.assertIn(exact,diagnostic)
        for forbidden in ("Start-Process","Stop-Process","SetForegroundWindow","SendKeys","CommandLine","event.Message","$env:"):
            self.assertNotIn(forbidden,diagnostic)
        self.assertEqual(script.count("catch{Write-PreviewStartupTrace $startup $pp $sp 'failed';throw}"),2)
        self.assertEqual(script.count("Start-Process -FilePath $pbin -PassThru"),2)
        self.assertIn("New-PreviewStartupTrace 'first'",script)
        self.assertIn("New-PreviewStartupTrace 'restart'",script)
    def test_startup_path_grace_only_before_identity_and_without_ui_or_new_launch(self):
        script=Path(__file__).with_name("e2e-refactor-coexistence-windows.ps1").read_text()
        decide=script.split("function Get-StartupPathDecision(",1)[1].split("function Assert-StartupPathTransitions",1)[0]
        # Ordering matters: exit and wrong paths are never treated as wait;
        # late exact path cannot pass the elapsed bound, nor rediscover lost
        # identity later in a previously verified process.
        positions=[decide.index(x) for x in ("if($exited)","-and $actual -ine $expected","$missingReads -gt 0 -and $elapsedMs -ge 2000","if($actual -ieq $expected)","if($verified)","$missingReads -ge 7","return 'wait'")]
        self.assertEqual(positions,sorted(positions))
        self.assertIn("Assert-StartupPathTransitions\nfunction Actual-Window",script)
        for outcome in ("wait","verified","expired","wrong-path","exit","lost-path"):
            self.assertIn("want='"+outcome+"'",script)
        guard=script.split("function Actual-Window(",1)[1].split("function Activate(",1)[0]
        wait=guard.split("if($decision -ceq 'wait'){",1)[1].split("if($decision -cne 'verified')",1)[0]
        self.assertIn("$missingReads++;Add-StartupSample",wait)
        self.assertIn("[Math]::Min(250,$remaining)",wait)
        self.assertIn("continue",wait)
        for forbidden in ("MainWindowHandle","SetForegroundWindow","Start-Process","SendKeys","Activate","Owners"):
            self.assertNotIn(forbidden,wait)
        self.assertIn("$p.Id -ne $retainedPid",guard)
        self.assertIn("$pathVerified=($trace.pathVerified -eq $true)",guard)
        self.assertLess(guard.index("$decision=Get-StartupPathDecision"),guard.index("$h=$p.MainWindowHandle;$sample.hwnd"))
        self.assertEqual(script.count("Start-Process -FilePath $pbin -PassThru"),2)
if __name__=='__main__':unittest.main()
