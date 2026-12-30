import importlib.util,json,struct, tempfile, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('reuse',Path(__file__).with_name('e2e-native-frozen-desktop.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Test(unittest.TestCase):
 def test_explicit_initial_and_historical_plan_refuses_unknown_or_unpinned_reuse(self):
  with tempfile.TemporaryDirectory() as t:
   p=Path(t)/'plan';good={'schemaVersion':1,'windows':{'mode':'produce-once'},'macos':{'mode':'produce-once'}}
   p.write_text(json.dumps(good));self.assertEqual(m.read_plan(p),good)
   pin={'mode':'reuse','run':5,'attempt':1,'source':'a'*40,'tree':'b'*40,'jobId':3,'artifactId':4,'sha256':'c'*64,'size':99,'manifestSha256':'d'*64,'binarySha256':'e'*64}
   good['windows']=pin;p.write_text(json.dumps(good));self.assertEqual(m.read_plan(p)['windows'],pin)
   for change in [{'mode':'reuse'},{**pin,'sha256':'bad'},{**pin,'size':0},{'mode':'produce-once','run':5}]:
    p.write_text(json.dumps({**good,'windows':change}));self.assertRaises(ValueError,m.read_plan,p)
 def test_native_binary_formats_and_exact_frontend_manifest(self):
  pe=bytearray(512);pe[:2]=b'MZ';struct.pack_into('<I',pe,60,128);pe[128:132]=b'PE\0\0';struct.pack_into('<H',pe,132,0x8664);struct.pack_into('<H',pe,152,0x20b);m.binary_format('windows',pe)
  ma=bytearray(32);ma[:4]=b'\xcf\xfa\xed\xfe';struct.pack_into('<I',ma,4,0x01000007);m.binary_format('macos',ma)
  for p,b in [('windows',ma),('macos',pe),('windows',b'MZ')]:self.assertRaises(ValueError,m.binary_format,p,b)
  x={'index.html':{'sha256':'a'*64,'size':10},'assets/main.js':{'sha256':'b'*64,'size':100}};m.validate_frontend(x)
  for y in [{**x,'../escape':x['index.html']},{'index.html':x['index.html']},{**x,'bad':{'sha256':'f','size':0}}]:self.assertRaises(ValueError,m.validate_frontend,y)
 def test_full_synthetic_manifest_rejects_wrong_historical_identity_locks_abi_and_binary(self):
  p='windows';ctx={'run':7,'attempt':1,'source':'a'*40,'tree':'b'*40};ident={'sourceSha':ctx['source'],'sourceTree':ctx['tree']};job={'jobId':8};locks={'Cargo.lock':'c'*64};expected={'overlay':'d'*64};runtime={'arch':'x64'}
  pe=bytearray(512);pe[:2]=b'MZ';struct.pack_into('<I',pe,60,128);pe[128:132]=b'PE\0\0';struct.pack_into('<H',pe,132,0x8664);struct.pack_into('<H',pe,152,0x20b)
  lock=Path('src-tauri/Cargo.lock').read_bytes()+b'\n[[package]]\nname = "tauri-plugin-wdio-webdriver"\nversion = "1.5.1"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\nchecksum = "' + b'a'*64 + b'"\n'
  import tomllib
  added=m.overlay.verify_lock(tomllib.loads(Path('src-tauri/Cargo.lock').read_text()),tomllib.loads(lock.decode()));patch=b'synthetic reviewed fixture patch';ins={'sourceSha':ctx['source'],'sourceTree':ctx['tree'],'driver':'tauri-plugin-wdio-webdriver','version':m.overlay.VERSION,'instrumented':True,'existingPackageIdentitiesUnchanged':True,'addedPackages':added,'changedPaths':sorted(m.overlay.PATHS),'patchSha256':m.digest(patch),'runtimeWindowsProfileIdentity':True,'runtimeMacDataStoreIdentity':False,'runtimeMacProfileIdentity':False,'scope':m.SCOPE}
  files={'gitdesktop.exe':bytes(pe),'test-config.json':m.config(p),'overlay-Cargo.lock':lock,'test-instrumentation.patch':patch,'test-instrumentation.json':m.canonical(ins),'frontend-dist.json':m.canonical({'index.html':{'sha256':'a'*64,'size':10},'app.js':{'sha256':'b'*64,'size':20}}),'build.log':b'build'}
  manifest={'schemaVersion':2,'scope':m.SCOPE,'platform':p,'producer':{**ctx,'sourceIdentity':ident},'builderJobId':8,'locks':locks,'overlay':expected,'runtime':runtime,'toolchain':{'rustc':'rustc 1.101.0\nhost: x86_64-pc-windows-msvc','cargo':'cargo 1.101.0','driver':m.overlay.VERSION,'forkStable':'1','analyticsDisabled':True},'binaryLibraries':[],'files':{n:{'sha256':m.digest(v),'size':len(v)} for n,v in files.items()}}
  files['manifest.json']=m.canonical(manifest);self.assertEqual(m.verify_members(p,files,ctx,job,ident,locks,expected,runtime),manifest)
  for change in [{'builderJobId':9},{'runtime':{'arch':'arm64'}},{'locks':{}},{'overlay':{}},{'producer':{**ctx,'sourceIdentity':{'wrong':True}}}]:
   self.assertRaises(ValueError,m.verify_members,p,{**files,'manifest.json':m.canonical({**manifest,**change})},ctx,job,ident,locks,expected,runtime)
  self.assertRaises(ValueError,m.verify_members,p,{**files,'gitdesktop.exe':bytes(pe)+b'x'},ctx,job,ident,locks,expected,runtime)
 def assert_exact_jxa_workflow(self,w):
  import re
  self.assertTrue(w.startswith('# Exact Mac frozen All Worktrees closed-select JXA qualification/continuation.\n'))
  jobs=w.split('jobs:\n',1)[1]
  self.assertEqual(re.findall(r'^  ([a-z][a-z0-9-]*):\s*$',jobs,re.M),['native-mac-global-worktrees-jxa'])
  for marker in ("github.event_name == 'workflow_dispatch'","github.ref == 'refs/heads/test/e2e-native-functional-frozen'","inputs.profile == 'daily'","github.run_attempt == 1","runs-on: macos-26-intel","GE_FROZEN_DESKTOP_SCENARIO: desktop-global-worktrees","GE_NATIVE_MAC_SORT_JXA: '1'","GE_NATIVE_MAC_SORT_KEYBOARD_ONLY: '1'"):
   self.assertEqual(w.count(marker),1,marker)
  for forbidden in ('first-build-guard','desktop-build-','produce-once','tauri build','pnpm build','cargo build','cargo install','e2e-native-macos-frozen-build.sh','e2e-native-windows-frozen.ps1'):
   self.assertNotIn(forbidden,w)
  phase=("node scripts/e2e-native-macos-jxa-sort.mjs","e2e-native-frozen-desktop.py fetch macos","bash scripts/e2e-native-macos-frozen.sh")
  for marker in phase:self.assertEqual(w.count(marker),1,marker)
  self.assertEqual([w.index(x) for x in phase],sorted(w.index(x) for x in phase))
  self.assertEqual(w.count('GH_TOKEN:'),1)
  self.assertIn("if: ${{ always() && steps.evidence.outputs.exists == 'true' }}",w)
  self.assertIn('test -f "$out/mac-jxa-host-preflight.json"',w)
 def test_actual_desktop_consumer_no_compile_and_all_cases_separate(self):
  w=Path('.github/workflows/e2e-regression.yml').read_text()
  if w.startswith('# Exact Mac frozen All Worktrees closed-select JXA qualification/continuation.\n'):
   self.assert_exact_jxa_workflow(w)
   # A dedicated no-build continuation must not reintroduce broad matrix jobs,
   # skip the read-only qualification, or unconditionally upload absent proof.
   for bad in (w+'\n  foreign-job:\n',w.replace('e2e-native-frozen-desktop.py fetch macos','cargo build'),w.replace('node scripts/e2e-native-macos-jxa-sort.mjs','other'),w.replace("github.run_attempt == 1","github.run_attempt == 2"),w.replace("steps.evidence.outputs.exists == 'true'","true")):
    self.assertRaises((AssertionError,IndexError),self.assert_exact_jxa_workflow,bad)
  else:
   self.assertIn('first-build-guard windows',w);self.assertIn('first-build-guard macos',w)
   for p,c in m.SCENARIOS.items():
    expected=(*c,'desktop-app-restart') if p=='macos' else c
    self.assertIn('scenario: ['+', '.join(expected)+']',w);self.assertIn('nonadmission-frozen-desktop-build-'+p,w);self.assertIn('desktop-build-'+p+".result == 'skipped'",w)
  for name in ('scripts/e2e-native-windows-frozen.ps1','scripts/e2e-native-macos-frozen.sh'):
   t=Path(name).read_text();self.assertNotIn('tauri build',t);self.assertNotIn('pnpm build',t);self.assertIn('e2e-native-frozen-desktop.py stage',t)
if __name__=='__main__':unittest.main()
