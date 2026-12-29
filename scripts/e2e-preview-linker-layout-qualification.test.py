import importlib.util,pathlib,unittest,subprocess,tempfile
p=pathlib.Path(__file__).with_name('e2e-preview-linker-layout-qualification.py');spec=importlib.util.spec_from_file_location('qualification',p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Checks(unittest.TestCase):
 def test_unique_minimal_script_and_no_security_weakening(self):
  old='SECTIONS\n'+m.SENTINEL+'\nDATA_SEGMENT_RELRO_END\n';new=m.pad_script(old)
  self.assertEqual(new,old.replace(m.SENTINEL,m.SENTINEL+'\n'+m.PAD))
  for bad in ('missing',old+old,new):
   with self.assertRaises(ValueError):m.pad_script(bad)
  self.assertIn('-Wl,-z,relro',m.LINK_FLAGS);self.assertIn('-Wl,-z,noexecstack',m.LINK_FLAGS);self.assertNotIn('-Wl,-z,norelro',m.LINK_FLAGS)
 def test_file_page_alias_model_and_fixed(self):
  r={'segments':[{'kind':1,'fileOffset':0x8c0000,'vaddr':0xcc0000,'fileBytes':0x28221c,'memBytes':0x28221c,'alignment':0x10000},{'kind':1,'fileOffset':0xb4cb30,'vaddr':0xf5cb30,'fileBytes':0x4098,'memBytes':0x5c50,'alignment':0x10000}]}
  self.assertEqual(m.overlap(r,4096),[]);self.assertEqual(m.overlap(r,16384),[]);self.assertEqual(m.overlap(r,65536),[['file-page-alias',0,1]])
  r['segments'][1].update(fileOffset=0xb50000,vaddr=0xf50000);self.assertEqual(m.overlap(r,65536),[])
 def test_source_no_worker_app_package_or_target_execution(self):
  s=p.read_text();w=(m.ROOT/m.WORKFLOW).read_text();self.assertNotIn('cargo build',s);self.assertNotIn('tauri build',w);self.assertNotIn('pnpm',w);self.assertNotIn('contents: write',w);self.assertIn('parser.held(path,shim,arch,page,ROOT,e)',s)
if __name__=='__main__':unittest.main()
