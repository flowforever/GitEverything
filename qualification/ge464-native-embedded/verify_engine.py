"""Check exact upstream engine baseline in generated standalone lock."""
import pathlib,re
s=pathlib.Path("Cargo.lock").read_text()
expected={"tauri":"2.12.2","tauri-build":"2.7.2","tauri-runtime-wry":"2.12.1","wry":"0.57.0"}
for name,version in expected.items():
    found=re.findall(r'^name = "'+re.escape(name)+r'"\nversion = "([^"]+)"$',s,re.M)
    assert found==[version],(name,version,found)
print("Exact engine versions:",expected)
