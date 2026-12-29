"""Exact historical roster + future static maintenance and fail-closed negatives."""
import importlib.util, json, os, pathlib, tempfile, unittest

p=pathlib.Path(__file__).with_name("preview-static-docs-scope.py")
spec=importlib.util.spec_from_file_location("static_scope",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
# Actual #375 squash merge b3eb50b17c378b52a8b91d6db27099b4c30776d2.
# Trees identify exact public source snapshots even in an isolated local replay.
BEFORE="74b7ce730bd0cf1f8a82be52a754d3505843b613"
AFTER="e3d728aa93669a54b650834ac68864eea24f4298"
PORTAL_ROSTER={".github/workflows/deploy-user-manual.yml","README.md","docs/extension-development.md","user-manual/build.mjs","user-manual/developers/build.mjs","user-manual/developers/build.test.mjs","user-manual/developers/developer.css","user-manual/developers/developer.js"}
PORTAL_CONTENT=("docs/extension-development.md","user-manual/developers/developer.css")


def write(root,path,data):
    target=root/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)


class ScopeTests(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.parent=pathlib.Path(t.name).resolve();self.root=self.parent/"repo";self.root.mkdir();self.event_file=self.parent/"event.json"
        self.git("init","--initial-branch=master");self.git("config","user.name","Fixture");self.git("config","user.email","fixture@example.invalid")
        for path in PORTAL_CONTENT:
            # Actual retained #375 static file bytes, not fabricated contents.
            write(self.root,path,m.git(m.ROOT,"show",AFTER+":"+path))
        for path in m.PRODUCT:
            write(self.root,path+"/fixture" if path in ("src","src-tauri") else path,b"product fixture\n")
        write(self.root,"user-manual/en/index.md",m.git(m.ROOT,"show",AFTER+":user-manual/en/index.md"))
        write(self.root,"user-manual/developers/developer.js",b"site runtime\n")
        write(self.root,"user-manual/build.mjs",b"site builder\n")
        write(self.root,m.WORKFLOW,b"workflow fixture\n")
        self.base=self.commit("base")

    def git(self,*args):return m.git(self.root,*args)
    def commit(self,name):
        self.git("add","-A");self.git("commit","-m",name);return self.git("rev-parse","HEAD").decode().strip()
    def edit(self,path):
        q=self.root/path;q.write_bytes(q.read_bytes()+b"\nstatic fixture revision\n")
    def context(self,head,base=None):
        env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":str(m.REPO_ID),"GITHUB_EVENT_NAME":"push","GITHUB_REF":m.REF,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":f"{m.REPO}/{m.WORKFLOW}@{m.REF}","GITHUB_SHA":head,"GITHUB_WORKFLOW_SHA":head,"GITHUB_EVENT_PATH":str(self.event_file)}
        event={"repository":{"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}},"ref":m.REF,"after":head,"before":base or self.base,"created":False,"deleted":False,"forced":False}
        self.event_file.write_text(json.dumps(event));return env,event
    def check(self,head,expected):self.assertIs(m.classify(self.root,self.context(head)[0]),expected)

    def test_exact_actual_375_roster_normal_build(self):
        # Full actual #375 changed a workflow and builder, so it MUST build.
        raw=m.git(m.ROOT,"diff","--raw","--no-abbrev","--no-renames","-z",BEFORE,AFTER,"--")
        fields=raw[:-1].split(b"\0");self.assertEqual({x.decode() for x in fields[1::2]},PORTAL_ROSTER);self.assertFalse(m.exact_content_delta(raw))
        for i in range(0,len(fields),2):
            if fields[i+1].decode() in PORTAL_CONTENT:
                # The original additions are also not grandfathered as changes
                # to existing files. Only subsequent content edits qualify.
                self.assertTrue(fields[i].endswith(b" A"));self.assertFalse(m.exact_content_delta(fields[i]+b"\0"+fields[i+1]+b"\0"))
    def test_positive_existing_portal_and_manual_content(self):
        for path in PORTAL_CONTENT+("user-manual/en/index.md",):self.edit(path)
        self.check(self.commit("ordinary pages-only maintenance"),True)
    def test_mixed_product_and_control_changes_still_build(self):
        for path in ("src/fixture","src-tauri/fixture","package.json","pnpm-lock.yaml","user-manual/developers/developer.js","user-manual/build.mjs",m.WORKFLOW):
            with self.subTest(path=path):
                self.git("reset","--hard",self.base);self.edit(PORTAL_CONTENT[0]); self.edit(path); self.check(self.commit("mixed"),False)
    def test_new_deleted_mode_rename_symlink_and_large_delta(self):
        for operation in ("new","delete","mode","rename","symlink","large"):
            with self.subTest(operation=operation):
                self.git("reset","--hard",self.base);self.git("clean","-fd");self.edit(PORTAL_CONTENT[1]);known=self.root/PORTAL_CONTENT[0]
                if operation=="new":write(self.root,"user-manual/en/new.md",b"new unknown page")
                elif operation=="delete":known.unlink()
                elif operation=="mode":known.chmod(0o755)
                elif operation=="rename":known.rename(known.with_name("other.md"))
                elif operation=="symlink":known.unlink();known.symlink_to(self.root/PORTAL_CONTENT[1])
                else:
                    for i in range(301):write(self.root,f"aaa/{i:04d}.md",b"unreviewed")
                    self.edit("src/fixture") # beyond a 300-file GitHub path-filter limit
                self.check(self.commit(operation),False)
    def test_actual_canonical_push_only_and_malformed_fails_closed(self):
        self.edit(PORTAL_CONTENT[0]);head=self.commit("test docs");env,event=self.context(head);self.assertTrue(m.classify(self.root,env))
        for k,v in (("GITHUB_EVENT_NAME","workflow_dispatch"),("GITHUB_EVENT_NAME","pull_request"),("GITHUB_REF","refs/heads/other"),("GITHUB_REPOSITORY_ID","1"),("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_WORKFLOW_SHA","f"*40),("GITHUB_SHA","f"*40)):
            self.assertFalse(m.classify(self.root,{**env,k:v}),k)
        for k,v in (("forced",True),("deleted",True),("created",True),("before","0"*40),("before","f"*40),("after","f"*40),("ref","refs/heads/other"),("repository",{"id":1}),("before",None)):
            self.event_file.write_text(json.dumps({**event,k:v}));self.assertFalse(m.classify(self.root,env),k)
        self.event_file.write_text(json.dumps(event)[:-1]+',"forced":true}');self.assertFalse(m.classify(self.root,env))
        self.event_file.write_text("not json");self.assertFalse(m.classify(self.root,env));self.event_file.unlink();self.assertFalse(m.classify(self.root,env))
        env,_=self.context(head);write(self.root,"dirty",b"dirty");self.assertFalse(m.classify(self.root,env))
    def test_multi_commit_and_empty_tree_change_do_not_skip(self):
        self.edit(PORTAL_CONTENT[0]);one=self.commit("one");self.edit(PORTAL_CONTENT[1]);head=self.commit("two");self.assertFalse(m.classify(self.root,self.context(head,self.base)[0]));self.assertTrue(m.classify(self.root,self.context(head,one)[0]));self.git("commit","--allow-empty","-m","empty");empty=self.git("rev-parse","HEAD").decode().strip();self.assertFalse(m.classify(self.root,self.context(empty,head)[0]))
    def test_raw_negative_cases_fail_closed(self):
        good=b":100644 100644 "+b"1"*40+b" "+b"2"*40+b" M\0"+PORTAL_CONTENT[0].encode()+b"\0"
        self.assertTrue(m.exact_content_delta(good))
        for raw in (b"",good[:-1],good+good,good.replace(b" M\0",b" A\0"),good.replace(b"100644 100644",b"100644 100755"),good.replace(b"2"*40,b"1"*40),good.replace(b"2"*40,b"0"*40),good.replace(PORTAL_CONTENT[0].encode(),b"\xff"),good.replace(PORTAL_CONTENT[0].encode(),b"README.md"),good.replace(PORTAL_CONTENT[0].encode(),b"user-manual/assets/new.png"),good.replace(PORTAL_CONTENT[0].encode(),b".github/workflows/push-preview.yml"),good.replace(PORTAL_CONTENT[0].encode(),b"user-manual/developers/build.mjs")):
            self.assertFalse(m.exact_content_delta(raw))
    def test_fixed_scope_and_workflow_integration(self):
        self.assertEqual(len(m.KNOWN),43)
        self.assertFalse(any("*" in p or "?" in p or p.endswith((".mjs",".js",".yml")) for p in m.KNOWN))
        workflow=(m.ROOT/m.WORKFLOW).read_text();self.assertEqual(workflow.count("steps.static_docs.outputs.exact_static_docs == 'true'"),1);self.assertIn("if: github.event_name == 'push' && github.ref == 'refs/heads/master'",workflow);self.assertIn("run: python3 -B scripts/preview-static-docs-scope.py",workflow);self.assertIn("needs.proof_scope.result != 'success'",workflow)
        self.assertIn("workflow_dispatch:",workflow)

if __name__=="__main__":unittest.main()
