import importlib.util,pathlib,unittest,copy,tempfile,zipfile
spec=importlib.util.spec_from_file_location("consumer",pathlib.Path(__file__).with_name("plugin-worktree-reference-consumer.py"))
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)

def metadata(pin):
    a={"id":pin["artifactId"],"name":pin["artifactName"],"size_in_bytes":pin["archiveBytes"],"digest":"sha256:"+pin["archiveSha256"],"expired":False,
       "workflow_run":{"id":pin["runId"],"head_sha":pin["sourceSha"],"head_branch":c.BRANCH,"repository_id":c.REPO_ID,"head_repository_id":c.REPO_ID}}
    r={"id":pin["runId"],"run_attempt":1,"head_sha":pin["sourceSha"],"head_branch":c.BRANCH,"event":"workflow_dispatch","path":c.WORKFLOW,"status":"completed","conclusion":pin["runConclusion"],"repository":{"id":c.REPO_ID},"head_repository":{"id":c.REPO_ID}}
    j={"jobs":[{"id":pin["jobId"],"name":pin["jobName"],"run_id":pin["runId"],"run_attempt":1,"head_sha":pin["sourceSha"],"status":"completed","conclusion":"success","steps":[{"name":name,"status":"completed","conclusion":"success"} for name in [pin["requiredStep"],c.UPLOAD]]}]}
    return a,r,j

class Guard(unittest.TestCase):
    def test_exact_split_producer_pins_and_locked_checkout_equivalence(self):
        p=c.load_pins()["producers"]
        self.assertEqual([p[k]["artifactId"] for k in ("linux","macos-intel","windows")],[18042610012,18041593687,18041354488])
        self.assertEqual(p["linux"]["receipt"]["sharedGuest"]["component"]["sha256"],"b70b8364f8dc902291a168dc2658a84a0c5ba7ea5d28bd04525afdef886eb705")
        self.assertIsNone(p["windows"]["receipt"]["sharedGuest"]);self.assertIsNone(p["macos-intel"]["receipt"]["sharedGuest"])
        for pin in p.values():
            c.verify_locked_source(pin)
            self.assertEqual(pin["receipt"]["standaloneRustTests"]["passed"],8)
            self.assertFalse(pin["receipt"]["actualCrossPlatformComponentSidecarParity"])
    def test_exact_artifact_run_job_source_and_success_steps(self):
        # Synthetic placeholders only: validate standard bearer syntax without
        # ever reading, printing or persisting the real hosted token.
        for text in ("fixture_123","fixture.JWT-part_2.signature","a~b+c/d==","x"*4096):
            self.assertEqual(c.bearer_headers(text),("Authorization: Bearer "+text+"\nAccept: application/vnd.github+json\n").encode("ascii"))
        for text in ("","x"*4097," x","x ","x y","x\ty","x\ry","x\ny","x\r\nInjected: value","x:y","x@host","x=y","=","日本","x\0y"):
            with self.assertRaises(ValueError):c.bearer_headers(text)
        for pin in c.load_pins()["producers"].values():
            a,r,j=metadata(pin);self.assertEqual(c.verify_metadata(pin,a,r,j)["jobConclusion"],"success")
            for idx,key,value in [(0,"expired",True),(0,"digest","sha256:"+"0"*64),(1,"head_sha","0"*40),(1,"run_attempt",2),(1,"conclusion","cancelled")]:
                m=copy.deepcopy([a,r,j]);m[idx][key]=value
                with self.assertRaises(ValueError):c.verify_metadata(pin,*m)
            bad=copy.deepcopy(j);bad["jobs"][0]["conclusion"]="failure"
            with self.assertRaises(ValueError):c.verify_metadata(pin,a,r,bad)
            bad=copy.deepcopy(j);bad["jobs"][0]["steps"][0]["conclusion"]="skipped"
            with self.assertRaises(ValueError):c.verify_metadata(pin,a,r,bad)
            bad=copy.deepcopy(j);bad["jobs"]*=2
            with self.assertRaises(ValueError):c.verify_metadata(pin,a,r,bad)
    def test_forbidden_archive_paths_duplicate_and_foreign_bytes_rejected(self):
        good=b"HTTP/2 302\r\nlocation: https://fixture.blob.core.windows.net/zip?sig=fixed\r\n\r\n"
        self.assertEqual(c.redirect_location(good),"https://fixture.blob.core.windows.net/zip?sig=fixed")
        for bad in (good.replace(b"https://",b"http://"),good.replace(b"fixture.blob.core.windows.net",b"evil.example"),
                    good.replace(b"fixture.blob.core.windows.net",b"user@fixture.blob.core.windows.net"),
                    good.replace(b"fixture.blob.core.windows.net",b"fixture.blob.core.windows.net:80"),
                    good.replace(b"HTTP/2 302",b"HTTP/2 200"),good.replace(b"\r\n\r\n",b"\r\nlocation: https://evil.example\r\n\r\n")):
            with self.assertRaises(ValueError):c.redirect_location(bad)
        pin=c.load_pins()["producers"]["linux"]
        with tempfile.TemporaryDirectory() as tmp:
            p=pathlib.Path(tmp)/"bad.zip"
            with zipfile.ZipFile(p,"w") as z:z.writestr("../foreign","bad")
            with self.assertRaises(ValueError):c.validate_archive(pin,p)
            # Even a synthetically repinned whole archive may never bypass the exact member set.
            broken=copy.deepcopy(pin);broken["archiveSha256"]=c.sha(p.read_bytes());broken["archiveBytes"]=p.stat().st_size
            with self.assertRaises(ValueError):c.validate_archive(broken,p)
            with self.assertRaises(ValueError):c.strict(b'{"key":1,"key":1}')
if __name__=="__main__":unittest.main()
