"""Exact single producer + four independent consumers; no ordinary or production work."""
import hashlib,os,re,subprocess
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
HERE=Path(__file__).resolve().parent
spec=spec_from_file_location("seed",HERE/"e2e-native-windows-seeded-build.py");seed=module_from_spec(spec);spec.loader.exec_module(seed)
PARENT="d4fe60ad0b2419b03c12e2ec51d169e9c879326d"
TREE="d86781411b4a5e9736c96a2f51f45ba3f7cf1860"
PATHS={
".github/workflows/e2e-regression.yml",
"scripts/e2e-native-windows-seeded-build.py",
"scripts/e2e-native-windows-seeded-build.ps1",
"scripts/e2e-native-windows-seeded-build.test.py",
"scripts/e2e-native-windows-seeded-consumer.ps1",
"scripts/e2e-native-windows-seeded-raw.py",
"scripts/e2e-native-windows-seeded-raw.test.py",
"scripts/e2e-native-windows-seeded-manifest.mjs",
"scripts/e2e-native-windows-seeded-manifest.test.mjs",
"scripts/e2e-native-windows-seeded-scope.py",
"test/e2e/native/windows-seeded-profile-guard.rs",
"test/e2e/native/frozen-windows-seeded-build-pin.json",
}
REVIEWED={'.github/workflows/e2e-regression.yml': '46795de28ec43a13fa570795e803d02c2f413634', 'scripts/e2e-native-windows-seeded-build.ps1': '0ff1b573cb17dae3e63703c342580c6f3f5641d6', 'scripts/e2e-native-windows-seeded-build.py': '2536410d23afed766f931d4a4fa30928312b9cc9', 'scripts/e2e-native-windows-seeded-build.test.py': '2eacd910a37cdbf5f2ab191f352bb9639e9eca11', 'scripts/e2e-native-windows-seeded-consumer.ps1': '2af6359a2ad906a73f690c75d8b1b35ad6e960c5', 'scripts/e2e-native-windows-seeded-manifest.mjs': 'f82c2baf67c9c7d2f925209130b95fb6e46b8589', 'scripts/e2e-native-windows-seeded-manifest.test.mjs': 'e7c936e0207d95bfc6fa03c11045aca5d1f0bf90', 'scripts/e2e-native-windows-seeded-raw.py': 'f0e7e6b0a68bc0ff79c977c61ba0d54bdae53d38', 'scripts/e2e-native-windows-seeded-raw.test.py': '0000699b9ef62cb0881630e87af26f76a263d147', 'test/e2e/native/frozen-windows-seeded-build-pin.json': 'b6879342ce69b4768ad6f8ac2e6bb267401304f4', 'test/e2e/native/windows-seeded-profile-guard.rs': '73a8a449493df6e40fe0c228ea771bfc74a1f3dd'}
def git(*a):return subprocess.check_output(["git",*a],text=True,cwd=HERE.parent).strip()
def verify():
    ctx=seed.desktop.current()
    assert git("show","-s","--format=%P","HEAD")==PARENT and git("rev-parse",PARENT+"^{tree}")==TREE
    assert git("rev-parse","HEAD")==ctx["source"] and not git("status","--porcelain","--untracked-files=no")
    assert set(git("diff","--name-only","--no-renames",PARENT,"HEAD").splitlines())==PATHS
    for p in PATHS:
        assert re.fullmatch(r"100644 blob [a-f0-9]{40}\t"+re.escape(p),git("ls-tree","HEAD","--",p))
    for p,b in REVIEWED.items():assert git("ls-tree","HEAD","--",p)==f"100644 blob {b}\t{p}"
    assert seed.plan()["windows"]=={"mode":"produce-once"}
    # Keep exact old producers and their immutable pins untouched.
    assert all(v["mode"]=="reuse" for k,v in seed.desktop.read_plan().items() if k!="schemaVersion")
    print("seeded Windows producer and four consumers, exact reviewed test-only paths:",ctx["source"],ctx["tree"])
    return ctx
if __name__=="__main__":verify()
