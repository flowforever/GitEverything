import base64,importlib.util,json,pathlib,subprocess,unittest
p=pathlib.Path(__file__).with_name("pr382-windows-2022-agent-progress-relay-qualifier.py")
spec=importlib.util.spec_from_file_location("qualifier",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root=pathlib.Path(__file__).resolve().parent.parent
        cls.product=subprocess.check_output(["git","-C",str(root),"show","HEAD:src-tauri/src/agent_progress.rs"]).decode("utf-8")
        cls.actual=m.product_extraction(cls.product)
    def test_exact_product_encoded_template(self):
        path=r"C:\Program Files\Judd's & Tools\GitEverything.exe"
        encoded=m.encoded_command(self.actual,path)
        script=base64.b64decode(encoded,validate=True).decode("utf-16-le")
        expected="$ErrorActionPreference='Stop';try{$info=New-Object System.Diagnostics.ProcessStartInfo;$info.FileName='C:\\Program Files\\Judd''s & Tools\\GitEverything.exe';$info.Arguments='agent-progress codex giteverything-agent-progress-v1';$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.RedirectStandardInput=$true;$child=[System.Diagnostics.Process]::Start($info);try{[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream)}finally{$child.StandardInput.Close()};$child.WaitForExit()}catch{}"
        self.assertEqual(script,expected)
        self.assertEqual(self.actual["event"],'{"tool_name":"apply_patch","path":"测试.rs"}\r\n'.encode())
        self.assertEqual(self.actual["args"],b"agent-progress\ncodex\ngiteverything-agent-progress-v1")
        self.assertTrue(self.actual["fixture"].startswith(b"\nuse std::io::Read;\n"))
    def test_exact_native_receiver_bytes_and_one_bom(self):
        ext=self.actual
        for wire in (ext["event"],b"\xef\xbb\xbf"+ext["event"]):
            self.assertIs(m.exact_received(ext,wire,ext["args"])["binaryInputExact"],True)
        for bad in (b"\xef\xbb\xbf"*2+ext["event"],ext["event"].replace(b"\r\n",b"\n"),b"{}"):
            with self.assertRaises(ValueError):m.exact_received(ext,bad,ext["args"])
        with self.assertRaises(ValueError):m.exact_received(ext,ext["event"],b"wrong")
    def test_exact_extraction_rejects_changed_anchors(self):
        for before,after in (("const HOOK_ARG:","const OTHER_HOOK_ARG:"),("script.encode_utf16().flat_map(u16::to_le_bytes)","script.bytes()"),("Duration::from_secs(30)","Duration::from_secs(29)")):
            with self.subTest(before=before):
                with self.assertRaises(ValueError):m.product_extraction(self.product.replace(before,after))
if __name__=="__main__":unittest.main()
