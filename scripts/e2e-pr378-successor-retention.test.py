import copy,hashlib,importlib.util,io,pathlib,unittest,zipfile
p=pathlib.Path(__file__).with_name("e2e-pr378-successor-retention.py")
spec=importlib.util.spec_from_file_location("scope",p);s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
class Tests(unittest.TestCase):
    def setUp(self):
        r={"id":s.REPO_ID,"owner":{"id":s.OWNER_ID}}
        self.new="a"*40
        self.tree="b"*40
        self.merge="c"*40
        self.env={"GITHUB_EVENT_NAME":"pull_request","GITHUB_REPOSITORY":s.REPO,
                  "GITHUB_REPOSITORY_ID":str(s.REPO_ID),"GITHUB_HEAD_REF":s.BRANCH,
                  "GITHUB_BASE_REF":"master","GITHUB_REF":"refs/pull/378/merge",
                  "GITHUB_RUN_ATTEMPT":"1","GITHUB_ACTIONS":"true",
                  "RUNNER_ENVIRONMENT":"github-hosted","GITHUB_SHA":self.merge}
        self.event={"number":s.PR,"repository":r,"pull_request":{"number":s.PR,
          "head":{"repo":r,"ref":s.BRANCH,"sha":self.new},
          "base":{"repo":r,"ref":"master","sha":s.BASE}}}
        self.old_source={"sha":s.OLD_SOURCE,"tree":s.OLD_TREE,"parents":[s.BASE,s.OLD_HEAD]}
        self.old_head={"sha":s.OLD_HEAD,"tree":s.OLD_TREE,"parents":[s.OLD_PARENT]}
        self.current={"sha":self.merge,"tree":self.tree,"parents":[s.BASE,self.new]}
        self.current_head={"sha":self.new,"tree":self.tree,"parents":[s.FAILED_SUCCESSOR]}
    def verify(self):
        s.exact_checkout(self.event,self.env,self.old_source,self.old_head,self.current,self.current_head)
    def test_exact(self):
        self.verify()
    def test_ordinary_routes_and_identity_denied(self):
        for k,v in (("GITHUB_EVENT_NAME","push"),("GITHUB_EVENT_NAME","workflow_dispatch"),
                    ("GITHUB_REPOSITORY_ID","1"),("GITHUB_HEAD_REF","other"),
                    ("GITHUB_REF","refs/pull/377/merge"),("GITHUB_RUN_ATTEMPT","2"),
                    ("RUNNER_ENVIRONMENT","self-hosted")):
            original=self.env[k];self.env[k]=v
            with self.subTest(k=k,v=v),self.assertRaises(ValueError):self.verify()
            self.env[k]=original
    def test_ancestry_and_event_denied(self):
        items=[(self.current_head,"parents",[s.BASE]),(self.current,"parents",[s.BASE]),
               (self.current,"tree","d"*40),(self.old_source,"tree","e"*40),
               (self.event["pull_request"]["base"],"sha","f"*40)]
        for obj,k,val in items:
            old=obj[k];obj[k]=val
            with self.subTest(k=k,val=val),self.assertRaises(ValueError):self.verify()
            obj[k]=old
    def test_exact_both_deltas(self):
        a=("100644","a"*40);b=("100644","b"*40)
        old={"src/App.tsx":a,"src/test/registered.test.tsx":a};new={**old,"src/test/registered.test.tsx":b}
        pins={"src/test/registered.test.tsx":(a,b)}
        s.exact_both_deltas(old,new,old,new,pins)
        for bad in ({**new,"src/App.tsx":b},{**new,"pnpm-lock.yaml":b},
                    {**new,"src/test/registered.test.tsx":("100755","b"*40)}):
            with self.assertRaises(ValueError):s.exact_both_deltas(old,bad,old,bad,pins)
        with self.assertRaises(ValueError):s.exact_both_deltas(old,new,old,old,pins)
        with self.assertRaises(ValueError):s.exact_both_deltas(old,new,old,new,{})
    def test_missing_old_synthetic_exact_fetch_and_mismatch(self):
        import subprocess
        from unittest.mock import patch
        calls=[]
        def fake_git(*args):
            calls.append(args)
            if args[:2]==("cat-file","-e"):raise subprocess.CalledProcessError(128,args)
            return b""
        exact={"sha":s.OLD_SOURCE,"tree":s.OLD_TREE,"parents":[s.BASE,s.OLD_HEAD]}
        with patch.object(s,"git",side_effect=fake_git),patch.object(s,"commit",return_value=exact):
            s.ensure_old_synthetic()
        self.assertEqual(calls,[("cat-file","-e",s.OLD_SOURCE+"^{commit}"),
            ("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+s.REPO+".git",s.OLD_SOURCE)])
        with patch.object(s,"git",side_effect=fake_git),patch.object(s,"commit",return_value={**exact,"tree":"a"*40}):
            with self.assertRaises(ValueError):s.ensure_old_synthetic()
        with patch.object(s,"git",side_effect=subprocess.CalledProcessError(128,("git",))):
            with self.assertRaises(subprocess.CalledProcessError):s.ensure_old_synthetic()
    def test_exact_workflow_no_redundant_fallback(self):
        root=p.parent.parent
        reg=(root/s.WORKFLOW).read_text();preview=(root/s.PREVIEW_WORKFLOW).read_text()
        for kind in ("packaged","native"):
            for slot in ("linux","windows","macos"):
                token=f"needs.successor_retention.outputs.{kind}_{slot} != 'true'"
                exact=f"(needs.successor_retention.result == 'skipped' || (needs.successor_retention.result == 'success' && {token}))"
                self.assertEqual(reg.count(exact),1)
        self.assertIn("Require all six authenticated old slot outputs",reg)
        self.assertIn('test "$NATIVE_MACOS" = true',reg)
        self.assertIn("github.event.pull_request.number == 378",preview)
        self.assertIn("needs.proof_scope.result == 'success' && needs.proof_scope.outputs.exact_preview_mac_only == 'true'",preview)
        block=preview.split("      - name: Authenticate exact #378 prior unsigned Linux and Windows previews",1)[1].split("  bundle:",1)[0]
        self.assertNotIn("continue-on-error: true",block)
    def test_exact_checkout_log_command_and_result(self):
        head=s.OLD_SOURCE;stamp="2026-12-29T11:02:22.1234567Z "
        for command in ('/usr/bin/git','/usr/local/bin/git','"C:\\Program Files\\Git\\bin\\git.exe"'):
            row=(stamp+"[command]"+command+" rev-parse some/ref\n"+stamp+head+"\n"+
                 stamp+"[command]"+command+" log -1 --format=%H\n"+stamp+head+"\n").encode()
            s.checkout_log(row,head)
            with self.assertRaises(ValueError):s.checkout_log(row,"a"*40)
            with self.assertRaises(ValueError):s.checkout_log(row+row,head)
            with self.assertRaises(ValueError):s.checkout_log(row.replace(b"log -1 --format=%H",b"unrelated"),head)
    def test_upload_and_exact_archive_negatives(self):
        name="old-exact";aid=123;digest="a"*64;size=100
        raw=(f"Uploading artifact: {name}.zip\nSHA256 digest of uploaded artifact is {digest}\n"
             f"Artifact {name} successfully finalized. Artifact ID {aid}\nFinal size is {size} bytes. Artifact ID is {aid}\n").encode()
        s.upload(raw,name,aid,size,digest)
        for bad in (raw.replace(digest.encode(),b"b"*64),raw.replace(b"ID 123",b"ID 124"),raw+raw,raw.replace(b"100 bytes",b"101 bytes")):
            with self.assertRaises(ValueError):s.upload(bad,name,aid,size,digest)
        out=io.BytesIO()
        with zipfile.ZipFile(out,"w") as z:z.writestr("safe.json",b"{}")
        data=out.getvalue();pin=(aid,len(data),s.sha(data),1)
        with s.archive(data,pin) as z:self.assertEqual(z.namelist(),["safe.json"])
        with self.assertRaises(ValueError):s.archive(data+b"x",pin)
        out=io.BytesIO()
        with zipfile.ZipFile(out,"w") as z:z.writestr("../escape",b"{}")
        bad=out.getvalue()
        with self.assertRaises(ValueError):s.archive(bad,(aid,len(bad),s.sha(bad),1))
if __name__=="__main__":unittest.main()
