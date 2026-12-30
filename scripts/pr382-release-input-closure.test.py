import copy, importlib.util, json, pathlib, unittest

p=pathlib.Path(__file__).with_name("pr382-release-input-closure.py")
spec=importlib.util.spec_from_file_location("closure",p)
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)

def fixture(root,dev=False):
    a="path+"+root.as_uri()+"/src-tauri#gitdesktop@1.0.0"
    b="registry+https://github.com/rust-lang/crates.io-index#tauri@2.0.0"
    d="registry+https://github.com/rust-lang/crates.io-index#windows@0.62.2"
    dep={"name":"tauri","kind":None,"features":[]}
    pkg=[{"id":a,"name":"gitdesktop","version":"1.0.0","source":None,"manifest_path":str(root/"src-tauri/Cargo.toml"),"dependencies":[dep],"targets":[]},
         {"id":b,"name":"tauri","version":"2.0.0","source":"registry+https://github.com/rust-lang/crates.io-index","manifest_path":"/registry/tauri/Cargo.toml","dependencies":[],"targets":[]},
         {"id":d,"name":"windows","version":"0.62.2","source":"registry+https://github.com/rust-lang/crates.io-index","manifest_path":"/registry/windows/Cargo.toml","dependencies":[],"targets":[]}]
    nodes=[{"id":a,"features":[],"deps":[{"name":"tauri","pkg":b,"dep_kinds":[{"kind":None,"target":None}]}]},
           {"id":b,"features":["custom-protocol"],"deps":[]},{"id":d,"features":[],"deps":[]}]
    if dev:
        pkg[0]["dependencies"].append({"name":"windows","kind":"dev","features":["Win32_UI_Shell"]})
        nodes[0]["deps"].append({"name":"windows","pkg":d,"dep_kinds":[{"kind":"dev","target":"cfg(windows)"}]})
    lock={"package":[{"name":"gitdesktop","version":"1.0.0"},{"name":"tauri","version":"2.0.0","source":pkg[1]["source"],"checksum":"a"*64},{"name":"windows","version":"0.62.2","source":pkg[2]["source"],"checksum":"b"*64}]}
    return {"version":1,"packages":pkg,"resolve":{"root":a,"nodes":nodes}},lock

class Tests(unittest.TestCase):
    def test_only_dev_path_normalization(self):
        a,b=pathlib.Path("/old"),pathlib.Path("/new")
        x,l=fixture(a);y,m=fixture(b,True)
        c.compare_graph(c.graph(x,l,a),c.graph(y,m,b))
        self.assertEqual(c.normalize_string("/old-other/path",a),"/old-other/path")
    def test_feature_edge_checksum_change_fails(self):
        root=pathlib.Path("/old")
        x,l=fixture(root);expected=c.graph(x,l,root)
        for change in ("features","edge","checksum","manifest"):
            y,m=copy.deepcopy((x,l))
            if change=="features":y["resolve"]["nodes"][1]["features"].append("unexpected")
            elif change=="edge":y["resolve"]["nodes"][0]["deps"][0]["dep_kinds"][0]["kind"]="build"
            elif change=="checksum":m["package"][1]["checksum"]="c"*64
            else:y["packages"][1]["manifest_path"]="/foreign/tauri/Cargo.toml"
            with self.assertRaises(ValueError):c.compare_graph(expected,c.graph(y,m,root))
    def test_missing_or_unpinned_graph_rejected(self):
        root=pathlib.Path("/old");x,l=fixture(root)
        l["package"][1].pop("checksum")
        with self.assertRaises(ValueError):c.graph(x,l,root)
    def test_exact_ordinary_dev_manifest_and_lock(self):
        old=b"[target.'cfg(windows)'.dependencies]\nfoo='1'\n"
        new=old+b"[target.'cfg(windows)'.dev-dependencies]\nwindows={version='=0.62.2',features=['Win32_System_Com','Win32_UI_Shell','Win32_Storage_FileSystem']}\n"
        lock=b'[[package]]\nname="gitdesktop"\nversion="1.0.0"\ndependencies=["foo"]\n'
        changed=lock.replace(b'["foo"]',b'["foo","windows"]')
        c.require_dev_only(old,new,lock,changed)
        with self.assertRaises(ValueError):c.require_dev_only(old,new.replace(b"foo='1'",b"foo='2'"),lock,changed)
        with self.assertRaises(ValueError):c.require_dev_only(old,new,lock,changed.replace(b'"foo"',b'"foreign"'))
    def test_own_exact_row_ancestry_only(self):
        self.assertEqual(len(c.ROWS),11);self.assertEqual(len(c.CONTROLS),5);self.assertEqual(len(c.OVERLAY),4)
        self.assertEqual(c.TARGETS["macOS"][1],["x86_64-apple-darwin","aarch64-apple-darwin"])

if __name__=="__main__":unittest.main()
