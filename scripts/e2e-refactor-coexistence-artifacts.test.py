"""Strict consumer archive and metadata negative tests; no network or installation."""
import copy,importlib.util,json,subprocess,tempfile,unittest
from unittest.mock import patch
from pathlib import Path
spec=importlib.util.spec_from_file_location('coexist',Path(__file__).with_name('e2e-refactor-coexistence-artifacts.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

# Synthetic input exclusively for local unit tests, never written to committed
# producer expectation/pins or consumed by workflow.
REVIEWED={'schemaVersion':1,'status':'reviewed-exact-v2-source','source':'a'*40,'tree':'b'*40,'parentSource':'c'*40,'parentTree':'d'*40,'baseSource':'1'*40,'baseTree':'2'*40,'changedPaths':['src/features/extensions/api.ts'],'cumulativeChangedPaths':sorted(['src/features/extensions/api.ts',*[f'.github/fixture-{n}' for n in range(6)]]),'nativeTestRoster':{'Linux':[f'extensions::fixture_{i}' for i in range(36)],'Windows':[f'extensions::fixture_{i}' for i in range(33)]},'productScope':{'kind':'declarative-source-review-v2','reviewedUpstream':'e'*40,'reviewedUpstreamTree':'f'*40,'sourceSelectionSha256':'9'*64,'reviewedPathCount':1,'reviewedOriginalBase':'1'*40,'reviewedCorrectionParent':'c'*40,'restoredFrom':'3'*40,'restoredFromTree':'4'*40,'omittedDormantModuleCount':4,'remoteDeclarativeAcquisition':True,'existingProviderTransportUnchanged':True,'passiveSessionIncluded':False,'passiveRegistryStampIncluded':False,'workerProvenanceIncluded':False,'executablePluginActivation':False,'workerIncluded':False,'packageCoexistenceVerified':False,'remainingNativeTestsRequired':True}}
GUARDS={'frontendJobId':700,'native':{p:{'jobId':710+i,'artifactId':720+i,'archiveBytes':100,'archiveSha256':'7'*64,'logBytes':90,'logSha256':'8'*64} for i,p in enumerate(('linux','windows'))}}

def fixture(platform='linux'):
    preview={k:REVIEWED[k] for k in ('source','tree')};preview.update(run=12345,attempt=1,runNumber=234,version=m.version_for(234,1))
    payload=b'fixture package bytes';name='GitEverything_Refactor_Preview_'+preview['version']+m.EXT[platform]
    evidence={'binary':m.BIN+('.exe' if platform=='windows' else ''),'stableExecutableAbsent':True,'workerExecutableAbsent':True}
    if platform=='windows':evidence.update(installMode='currentUser',actualInstallNotTested=True)
    manifest={'channel':'refactor-preview','commit':preview['source'],'runNumber':preview['runNumber'],'runAttempt':preview['attempt'],'version':preview['version'],'platform':m.stable.PLATFORMS[platform],'identifier':m.ID,'productName':m.NAME,'binary':m.BIN,'stableRelease':False,'updaterEnabled':False,'externalRegistrationsEnabled':False,'signing':'unsigned','installer':{'filename':name,'bytes':len(payload),'sha256':m.shared.digest(payload)},'packageEvidence':evidence,'productScope':REVIEWED['productScope']}
    raw=json.dumps(manifest).encode();row={'jobId':11,'artifactId':21,'archiveSha256':'c'*64,'archiveBytes':100,'installerName':name,'installerSha256':m.shared.digest(payload),'installerBytes':len(payload),'manifestSha256':m.shared.digest(raw)}
    return preview,row,{'nested/'+name:payload,'outside/gitdesktop-preview-build.json':raw}
def pin(p,rows,probe=False):
    return {'schemaVersion':2,'status':'pinned-exact-v2-platforms','preview':p,'platforms':rows,'extensionProbe':probe,'guardReceipts':copy.deepcopy(GUARDS)}
class Guards(unittest.TestCase):
    def test_template_is_fail_closed_and_no_old_receipts(self):
        with self.assertRaises(ValueError):m.expectation(dict(REVIEWED,status='awaiting-final-corrected-v2-source'))
        p,r,_=fixture()
        with self.assertRaises(ValueError):m.pins(pin(p,{'linux':r}))
        for bad in ['9897fa824f0afb02d04f68c771cbe2fdaab40495','fe76c77c634074bcdf8a02f9f5696dbfff7122a3','bf1ed480fc45f322272dd7bf631928a5aab9a90e']:
            with self.assertRaises(ValueError):m.expectation(dict(REVIEWED,source=bad))
        for key,values in [('artifactId',[17981322172,17980639143,17986235240]),('jobId',[161166266451,161166266249,161200451796])]:
            for bad in values:
                with self.assertRaises(ValueError):m.pins(pin(p,{'linux':dict(r,**{key:bad})}),REVIEWED)
    def test_exact_independent_variants_and_version(self):
        p,r,_=fixture();_,w,_=fixture('windows')
        with self.assertRaises(ValueError):m.pins(pin(p,{'linux':r,'windows':w}),REVIEWED)
        w.update(jobId=12,artifactId=22)
        for rows in [{'linux':r},{'windows':w},{'linux':r,'windows':w}]:
            self.assertEqual(m.pins(pin(p,rows),REVIEWED)['platforms'],rows)
        self.assertTrue(m.pins(pin(p,{'linux':r},True),REVIEWED)['extensionProbe'])
        for invalid in [pin(p,{}),pin(p,{'macos':r}),pin(p,{'windows':w},True),pin(dict(p,version='3.28.1'),{'linux':r}),pin(dict(p,run=52121200063),{'linux':r})]:
            with self.assertRaises(ValueError):m.pins(invalid,REVIEWED)
    def test_exact_manifest_inventory_and_new_scope(self):
        for platform in ('linux','windows'):
            p,row,files=fixture(platform)
            self.assertEqual(m.preview_members(files,platform,p,row,REVIEWED)[1],b'fixture package bytes')
            key='outside/gitdesktop-preview-build.json'
            for patch in [{'workerExecutableAbsent':False},{'stableExecutableAbsent':False}]:
                changed=dict(files);v=json.loads(files[key]);v['packageEvidence'].update(patch);changed[key]=json.dumps(v).encode()
                with self.assertRaises(ValueError):m.preview_members(changed,platform,p,dict(row,manifestSha256=m.shared.digest(changed[key])),REVIEWED)
            for k,bad in [('workerIncluded',True),('executablePluginActivation',True),('packageCoexistenceVerified',True),('sourceSelectionSha256','8'*64),('existingProviderTransportUnchanged',1)]:
                changed=dict(files);v=json.loads(files[key]);v['productScope'][k]=bad;changed[key]=json.dumps(v).encode()
                with self.assertRaises(ValueError):m.preview_members(changed,platform,p,dict(row,manifestSha256=m.shared.digest(changed[key])),REVIEWED)
            with self.assertRaises(ValueError):m.preview_members(dict(files,extra=b'x'),platform,p,row,REVIEWED)
    def test_actual_read_only_api_adapter_accepts_only_exact_sha_compare(self):
        # Call the same real adapter chain as the hosted consumer. Mock only
        # the subprocess boundary; no API call/network/test token involved.
        x=m.expectation()
        endpoints=[f"compare/{x['parentSource']}...{x['source']}",f"compare/{x['baseSource']}...{x['source']}"]
        with patch.object(m.api.subprocess,'run',return_value=subprocess.CompletedProcess([],0,b'{}',b'')) as runner:
            for endpoint in endpoints:
                self.assertEqual(m.shared.github_get(endpoint),b'{}')
                args,kwargs=runner.call_args
                self.assertEqual(args[0],['gh','api','--method','GET',f'repos/{m.api.REPO}/{endpoint}'])
                self.assertEqual(kwargs['env']['GH_HOST'],'github.com')
                self.assertEqual(kwargs['env']['GH_PROMPT_DISABLED'],'1')
            before=runner.call_count
            for endpoint in [endpoints[0]+'?per_page=100&page=1',endpoints[0]+'?x=y',endpoints[0]+'/extra',f"compare/master...{x['source']}",f"compare/{x['source']}..{x['parentSource']}",f"compare/{x['source'].upper()}...{x['parentSource']}",f"compare/{x['source']}%2e%2e%2e{x['parentSource']}",f"compare/../{x['source']}",'https://api.github.com/repos/other/repo/'+endpoints[0]]:
                with self.assertRaises(ValueError):m.shared.github_get(endpoint)
            self.assertEqual(runner.call_count,before)
            self.assertEqual(m.shared.github_get(f"actions/runs/52153314176/attempts/1/jobs?per_page=100&page=1"),b'{}')
            self.assertEqual(m.shared.github_get(f"git/commits/{x['source']}"),b'{}')
    def test_exact_parent_comparison_no_older_guard(self):
        x=REVIEWED
        original={'sha':x['baseSource'],'tree':{'sha':x['baseTree']}}
        base={'sha':x['parentSource'],'tree':{'sha':x['parentTree']},'parents':[{'sha':x['baseSource']}]}
        c={'sha':x['source'],'tree':{'sha':x['tree']},'parents':[{'sha':x['parentSource']}]}
        comp={'status':'ahead','ahead_by':1,'behind_by':0,'commits':[c],'base_commit':base,'merge_base_commit':base,'files':[{'filename':v} for v in x['changedPaths']]}
        cumulative={'status':'ahead','ahead_by':2,'behind_by':0,'commits':[base,c],'base_commit':original,'merge_base_commit':original,'files':[{'filename':v} for v in x['cumulativeChangedPaths']]}
        data={f"git/commits/{x['parentSource']}":base,f"git/commits/{x['baseSource']}":original,f"compare/{x['parentSource']}...{x['source']}":comp,f"compare/{x['baseSource']}...{x['source']}":cumulative}
        m.verify_v2_source(c,lambda k:json.dumps(data[k]),x)
        for extra in [[],[{'filename':'src/lib/ai/agent.ts'}]]:
            data[f"compare/{x['parentSource']}...{x['source']}"]=dict(comp,files=extra)
            with self.assertRaises(ValueError):m.verify_v2_source(c,lambda k:json.dumps(data[k]),x)
    def test_both_actual_native_logs_fail_closed_with_wrong_roster_status(self):
        for platform,label in [('linux','Linux'),('windows','Windows')]:
            roster=REVIEWED['nativeTestRoster'][label];n=len(roster)
            rows=[f'test {name} ... ok' for name in roster]
            summary=f'test result: ok. {n} passed; 0 failed; 0 ignored; 0 measured; 10 filtered out; finished in 0.1s'
            raw='\n'.join([f'running {n} tests',*rows,summary]).encode()
            self.assertEqual(m.verify_native_log(raw,platform,REVIEWED)['passed'],n)
            for bad in [raw.replace(rows[0].encode(),rows[1].encode()),raw.replace(b'... ok',b'... FAILED',1),raw.replace(b'0 ignored',b'1 ignored'),raw.replace(f'running {n}'.encode(),b'running 1')]:
                with self.assertRaises(ValueError):m.verify_native_log(bad,platform,REVIEWED)
        p,r,_=fixture();v=pin(p,{'linux':r})
        v['guardReceipts']['native'].pop('windows')
        with self.assertRaises(ValueError):m.pins(v,REVIEWED)
        v=pin(p,{'linux':r});v['guardReceipts']['native']['windows']['artifactId']=r['artifactId']
        with self.assertRaises(ValueError):m.pins(v,REVIEWED)
    def test_local_extension_registry_exact_content_and_enable_state(self):
        spec=importlib.util.spec_from_file_location('ext',Path(__file__).with_name('e2e-refactor-coexistence-extension.py'));ext=importlib.util.module_from_spec(spec);spec.loader.exec_module(ext)
        # Git for Windows may check text out as CRLF. The exact committed
        # fixture bytes remain LF: verify those in a private temporary file;
        # never normalize bytes or relax the actual runtime fixture's hash.
        root=Path(__file__).resolve().parents[1]
        committed=subprocess.check_output(['git','show','HEAD:test/e2e/packaged/refactor-preview-v2-local-manifest.json'],cwd=root)
        with tempfile.TemporaryDirectory() as tmp:
            fixture_path=Path(tmp)/'manifest.json';fixture_path.write_bytes(committed)
            raw=ext.fixture_bytes(fixture_path)
            fixture_path.write_bytes(committed.replace(b'\n',b'\r\n'))
            with self.assertRaises(ValueError):ext.fixture_bytes(fixture_path)
            fixture_path.write_bytes(committed+b' ')
            with self.assertRaises(ValueError):ext.fixture_bytes(fixture_path)
        s={'manifestJson':raw.decode(),'docs':{},'digest':ext.content_digest(raw)}
        d={'schemaVersion':1,'developerMode':True,'packages':[]}
        ext.check_registry(d,raw,'developer','3.33.1')
        for phase,version in [('disabled',None),('enabled','3.33.1')]:
            row={'snapshot':s,'enabledForAppVersion':version}
            ext.check_registry(dict(d,packages=[row]),raw,phase,'3.33.1')
            for bad in [dict(row,remoteOrigin={}),dict(row,enabledForAppVersion='3.28.1'),dict(row,snapshot=dict(s,digest='x'*64))]:
                with self.assertRaises(ValueError):ext.check_registry(dict(d,packages=[bad]),raw,phase,'3.33.1')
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
