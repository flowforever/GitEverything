"""Local read-only protocol and fixture tests; never launch Mac app or glab."""
import hashlib,importlib.util,os,pathlib,tempfile,unittest
HERE=pathlib.Path(__file__).resolve().parent
sp=importlib.util.spec_from_file_location("m",HERE/"e2e-packaged-macos-mr-fixture.py");m=importlib.util.module_from_spec(sp);sp.loader.exec_module(m)
class Tests(unittest.TestCase):
    def test_private_fixture_exact_head_and_remote(self):
        with tempfile.TemporaryDirectory(prefix="ge-signed-mac-delivery.") as tmp:
            root=pathlib.Path(tmp);repo=root/"FixtureRepo";repo.mkdir();(root/"home").mkdir();(root/"glab-config").mkdir();(root/"gitconfig").write_text("[user]\nname=Fixture\nemail=test@example.invalid\n[commit]\ngpgsign=false\n")
            m.git(repo,"init","-b","main",write=True);m.seed(root,repo,root/"profile");seed=m.read(root/"mr-seed.json")
            self.assertEqual(m.snapshot(repo),seed["git"])
            status,data=m.respond(seed,m.HOST,"GET","/api/v4/projects/team%2Fproject/merge_requests/4/changes",True)
            self.assertEqual(status,200);self.assertEqual(data["sha"],seed["head"]);self.assertEqual(data["changes"][0]["diff"],seed["hunk"])
            self.assertEqual(m.respond(seed,m.HOST,"GET","/api/v4/projects/team%2Fother/merge_requests/4/changes",True)[0],404)
            self.assertEqual(m.respond(seed,m.HOST,"PUT","/api/v4/projects/team%2Fproject/merge_requests/4",True)[0],405)
            self.assertEqual(m.respond(seed,"wrong","GET","/api/v4/user",True)[0],421)
            self.assertEqual(m.respond(seed,m.HOST,"GET","/api/v4/user",False)[0],401)
            self.assertIn("check_update: false\ntelemetry: false", (root/"glab-config/config.yml").read_text());self.assertIn("api_host: 127.0.0.1:18443",(root/"glab-config/config.yml").read_text())
            self.assertIn("ca_cert: "+str(root/"forge-tls/ca.pem"),(root/"glab-config/config.yml").read_text())
    def test_exact_socket_direction_owner(self):
        peer=("127.0.0.1",32323);server=("127.0.0.1",m.PORT);raw="p321\nf4\nn127.0.0.1:32323->127.0.0.1:18443\np500\nf5\nn127.0.0.1:18443->127.0.0.1:32323\n"
        self.assertEqual(m.parse_lsof(raw,peer,server),(321,4))
        for text in ("",raw.replace("32323->","31313->"),raw+raw,raw.replace("f4","fnotfd")):
            with self.assertRaises(ValueError):m.parse_lsof(text,peer,server)
    def test_archive_and_route_fail_closed(self):
        driver=(HERE/"e2e-packaged-macos-mr-core.py").read_text()
        self.assertIn("refs/heads/test/e2e-signed-macos-core-matrix",driver);self.assertIn('remote ip "localhost:18443"',driver);self.assertNotIn('remote ip "127.0.0.1:18443"',driver);self.assertIn("nonLoopbackDenied",driver);self.assertIn('("127.0.0.1",18444),(ipraw,18443)',driver);self.assertIn('GLAB_CHECK_UPDATE="false",GLAB_SEND_TELEMETRY="false"',driver);self.assertIn("decoyDenied",driver);self.assertIn("verify.verify_receipts(out)",driver)
        self.assertIn("e2e-packaged-macos-mr-core.py",(HERE.parent/".github/workflows/e2e-regression.yml").read_text())
        with tempfile.TemporaryDirectory() as x:
            bad=pathlib.Path(x)/"bad";bad.write_bytes(b"bad")
            with self.assertRaises(ValueError):m.extract_glab(bad,pathlib.Path(x)/"bin")
if __name__=="__main__":unittest.main()
