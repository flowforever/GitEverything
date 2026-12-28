"""Pure local guards only; actual Mac launch/AX remains a hosted requirement."""
import importlib.util
import io
import json
import os
from unittest.mock import patch
from pathlib import Path
import subprocess
import tempfile
import unittest
import zipfile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+".py"));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
I=load("refactor-preview-v4-arm-inputs")
F=load("refactor-preview-v4-arm-consumer")
def fixture(entries):
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w") as z:
        for name,data in entries:z.writestr(name,data)
    return out.getvalue()
class Guard(unittest.TestCase):
    def test_distinct_package_identity_and_unchanged_pins(self):
        self.assertEqual(len({v[1] for v in I.IDS.values()}),3)
        self.assertEqual(I.V4["zip"][0],18054604407)
        self.assertEqual(I.V3["zip"][0],18028591846)
        self.assertEqual(I.STABLE["GitDesktop-Flowforever-macos-universal.dmg"][0],946541969)
        self.assertEqual(I.SAMPLES[0],18053994897)
        self.assertEqual(I.V4_SOURCE,"945adf7ab98f0b07e299e3edfe681365901200b6")
    def test_archive_strict_count_paths_and_digest(self):
        data=fixture([("one/payload",b"sealed"),("two/receipt",b"proof")])
        self.assertEqual(I.member(data,"payload",2),b"sealed")
        I.pinned(data,len(data),I.sha(data))
        for mutation in [fixture([("../payload",b"x"),("receipt",b"y")]),fixture([("a/payload",b"x"),("b/payload",b"y")]),fixture([("payload",b"x")]),fixture([("/payload",b"x"),("receipt",b"y")])]:
            with self.assertRaises(ValueError): I.member(mutation,"payload",2)
        with self.assertRaises(ValueError):I.pinned(data,len(data),"0"*64)
    def test_actual_sample_exact_registry_bytes_and_lease(self):
        sample=ROOT/"examples/plugins/structured-dashboard"
        with tempfile.TemporaryDirectory() as td:
            profile=Path(td).resolve();path=profile/"extensions-v1";path.mkdir()
            obj={"schemaVersion":1,"developerMode":True,"packages":[{"snapshot":{"manifestJson":(sample/"manifest.json").read_text(),"docs":{"README.md":(sample/"README.md").read_text()},"digest":"c7d3ebc72419159b4666d77a5a96b3df8ea23be93ef5447cbac01ae33c44ffc7"},"enabledForAppVersion":None}]}
            record=path/"registry.json";record.write_text(json.dumps(obj))
            self.assertEqual(F.exact_sample_digest(sample),"c7d3ebc72419159b4666d77a5a96b3df8ea23be93ef5447cbac01ae33c44ffc7")
            self.assertIsNone(F.registry_snapshot(profile,sample)["enabledForAppVersion"])
            obj["packages"][0]["snapshot"]["digest"]="b"*64;record.write_text(json.dumps(obj))
            with self.assertRaises(ValueError):F.registry_snapshot(profile,sample)
            obj["packages"][0]["snapshot"]["digest"]=F.exact_sample_digest(sample)
            obj["packages"][0]["enabledForAppVersion"]="4.0.1";record.write_text(json.dumps(obj))
            self.assertEqual(F.registry_snapshot(profile,sample)["enabledForAppVersion"],"4.0.1")
            obj["packages"][0]["snapshot"]["manifestJson"]="{}";record.write_text(json.dumps(obj))
            with self.assertRaises((ValueError,KeyError)):F.registry_snapshot(profile,sample)
    def test_token_redirect_and_public_transport_fail_closed(self):
        self.assertIn(b"Authorization: Bearer example.token",I.bearer("example.token"))
        for token in ["","bad\r\nHeader: value","space token"]:
            with self.assertRaises(ValueError):I.bearer(token)
        good=b"HTTP/2 302 Found\r\nLocation: https://example.blob.core.windows.net/x?signature=fixture\r\n\r\n"
        self.assertEqual(I.redirect_location(good,"artifact"),"https://example.blob.core.windows.net/x?signature=fixture")
        for bad in [b"HTTP/2 302\r\nLocation: https://evil.invalid/x\r\n\r\n",b"HTTP/2 302\r\nLocation: https://example.blob.core.windows.net.evil.invalid/x\r\n\r\n",b"HTTP/2 302\r\nLocation: http://example.blob.core.windows.net/x\r\n\r\n",b"HTTP/2 302\r\nLocation: https://user@example.blob.core.windows.net/x\r\n\r\n",good.replace(b"302",b"301")]:
            with self.assertRaises(ValueError):I.redirect_location(bad,"artifact")
        with self.assertRaises(ValueError):I.approved_url("https://api.github.com/repos/other/repo","api")
        with self.assertRaises(ValueError):I.approved_url("https://example.blob.core.windows.net/x","release")
        code=(HERE/"refactor-preview-v4-arm-inputs.py").read_text()
        self.assertNotIn('"--location"',code);self.assertNotIn('"gh","api"',code)
        self.assertIn('"curl","--disable"',code);self.assertIn('"--header","@-"',code)
    def test_fixed_curl_sends_token_only_as_exact_rest_header(self):
        calls=[]
        def fake(argv,**kw):
            calls.append((argv,kw))
            Path(argv[-1]).write_bytes(b"ok")
            return subprocess.CompletedProcess(argv,0,stdout=b"200")
        with tempfile.TemporaryDirectory() as td, patch.dict(os.environ,{"GH_TOKEN":"secret.fixture","HTTPS_PROXY":"http://example.invalid"}), patch.object(I.subprocess,"run",fake):
            dest=Path(td)/"asset";token=I.bearer("secret.fixture")
            self.assertEqual(I.fixed_curl("https://api.github.com/repos/"+I.REPO+"/actions/artifacts/1/zip","api",dest,5,token),200)
            self.assertEqual(I.fixed_curl("https://fixture.blob.core.windows.net/signed","artifact",dest,5),200)
            with self.assertRaises(ValueError):I.fixed_curl("https://fixture.blob.core.windows.net/signed","artifact",dest,5,token)
            self.assertEqual(len(calls),2)
            first,second=calls
            self.assertEqual(first[0][:2],["curl","--disable"])
            self.assertIn("--header",first[0]);self.assertEqual(first[1]["input"],token)
            self.assertNotIn("--header",second[0]);self.assertIsNone(second[1]["input"])
            for argv,kw in calls:
                self.assertNotIn("secret.fixture"," ".join(argv))
                self.assertNotIn("GH_TOKEN",kw["env"]);self.assertNotIn("HTTPS_PROXY",kw["env"])
                self.assertNotIn("--location",argv)
    def test_owned_profile_ancestor_refuses_links_and_out_of_home(self):
        with tempfile.TemporaryDirectory() as td:
            home=Path(td).resolve();(home/"Library").mkdir();(home/"Library/Application Support").mkdir()
            self.assertTrue(F.owned_parent(home/"Library/Application Support",home))
            outside=home/"foreign";outside.mkdir();(home/"Library/Caches").symlink_to(outside,target_is_directory=True)
            with self.assertRaises(ValueError):F.owned_parent(home/"Library/Caches",home,required=False)
            self.assertFalse(F.owned_parent(home/"Library/Logs",home,required=False))
            with self.assertRaises(ValueError):F.owned_parent(home.parent,home)
    def test_no_build_and_previous_producer_workflow_untouched(self):
        base=subprocess.check_output(["git","show",I.V4_SOURCE+":.github/workflows/push-preview.yml"],cwd=ROOT,text=True)
        text=(ROOT/".github/workflows/push-preview.yml").read_text()
        old,new=text.split("\n  v4-arm-coexistence:",1)
        old=old.replace('''      coexist_expected_source:
        description: "Exact reviewed sealed ARM consumer commit"
        type: string
        default: ""
      coexist_expected_tree:
        description: "Exact reviewed sealed ARM consumer tree"
        type: string
        default: ""
''',"").replace(" github.ref != 'refs/heads/test/refactor-preview-v4-arm-coexistence' && github.head_ref != 'test/refactor-preview-v4-arm-coexistence' &&","")
        self.assertEqual(old.rstrip(),base.rstrip())
        self.assertIn("runs-on: macos-26\n",new)
        self.assertIn("github.ref == 'refs/heads/test/refactor-preview-v4-arm-coexistence'",new)
        for term in ["tauri build","cargo build","pnpm install","rustup","gh release","contents: write"]:
            self.assertNotIn(term,new)
    def test_exact_authoritative_selection_fails_closed(self):
        swift=(HERE/"refactor-preview-v4-arm-ui.swift").read_text()
        collection=swift.split("func selectionMatches(",1)[1].split("func selected(",1)[0]
        self.assertNotIn("compactMap",collection)
        self.assertIn("[kAXSelectedRowsAttribute,kAXSelectedChildrenAttribute]",collection)
        self.assertIn("if status == .attributeUnsupported{continue}",collection)
        self.assertIn("guard status == .success,let rows=raw as? [AXUIElement] else{return false}",collection)
        self.assertIn("rows.count==1,same(rows[0],row),owned(rows[0]),visible(rows[0],table,f)",collection)
        self.assertIn("same(parent,table) else{return false}",collection)
        self.assertIn("else if !rows.isEmpty{return false}",collection)
        self.assertIn("return present>0",collection)
        selected=swift.split("func selected(",1)[1].split("switch action",1)[0]
        for clause in ["same(s,expectedSheet)","same(freshSheet,s)","fileURL(expectedRow)==path",
                       "value(expectedRow,kAXSelectedAttribute) as? Bool==true",
                       "same(directParent,expectedTable)","visible(directParent,s,f)",
                       "tables.allSatisfy({visible($0,s,f)})","tables.filter({same($0,directParent)}).count==1",
                       "tables.allSatisfy{table in selectionMatches(table,same(table,directParent) ? expectedRow : nil,s,f)}"]:
            self.assertIn(clause,selected)
        self.assertNotIn("compactMap",selected)
        dispatch=swift.split("func press(",1)[1].split("func fileURL(",1)[0]
        self.assertIn("same(currentScope,s)",dispatch)
        self.assertIn("extra?(currentScope,last) ?? true",dispatch)
        self.assertLess(dispatch.index("extra?(currentScope,last) ?? true"),dispatch.index("AXUIElementPerformAction(target"))
    def test_no_policy_bypass(self):
        app=(HERE/"refactor-preview-v4-arm-consumer.py").read_text();swift=(HERE/"refactor-preview-v4-arm-ui.swift").read_text()
        self.assertIn('run("open","-n","-a",str(apps[k]))',app)
        self.assertIn("AXIsProcessTrusted()",swift)
        self.assertNotIn("AXIsProcessTrustedWithOptions",swift)
        self.assertNotIn("cghidEventTap",swift);self.assertNotIn("as!",swift)
        self.assertIn("CGPreflightPostEventAccess()",swift)
        self.assertEqual(swift.count(".postToPid(pid)"),2)
        self.assertIn("kAXSelectedRowsAttribute",swift)
        self.assertIn("fileURL(expectedRow)==path",swift)
        self.assertIn('press("Open",[kAXButtonRole],chooser,{s,f in selected(s,f,path,originalSheet,pair.0,pair.1)})',swift)
        self.assertIn("require(not launched",app)
        self.assertLess(app.rfind('stop(k);invariant(k)'),app.index('"native-coexistence.json"'))
        for bad in ["tccutil","spctl --master-disable","xattr -d","sudo ","codesign -s","--disable-gatekeeper"]:
            self.assertNotIn(bad,app+swift)
if __name__=="__main__":unittest.main()
