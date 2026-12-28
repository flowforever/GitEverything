"""Exact reviewed declarative examples only; no app/worker packaging."""
import hashlib
import json
from pathlib import Path
import stat
import subprocess
import zipfile

SOURCE = Path(__file__).resolve().parents[2]
FILES = {
    "README.md": "2ab3b38555cce7b263fa834614403da0f958892a752483547cf82bb43980fbcc",
    "review-skill-pack/manifest.json": "6f564558fcf069bc3c5e01c79b1cbb9a6f3a8f538626e729d32c267cec4fa1e1",
    "repo-dashboard/manifest.json": "c00c823b73ae88ec577a95e54a2cf352861444b631f85000fca1fec87c3e0fd2",
    "mywork-dashboard/manifest.json": "8fa7f1529da02095a0e97653822ab148df6772804c2f738ecf29f5e50fae10bf",
    "mywork-dashboard/README.md": "bded0cccbc7b33917bbd311aa4fc21d569491431c37ed3c72e4d48c58c74ae36",
    "structured-dashboard/manifest.json": "d20b1d24601d2e583ac3447f3946c9f707aff942027893e8e7cb84916862fbb0",
    "structured-dashboard/README.md": "1383cb87c58b3b07fe5d0caf36c80c5ba6de4e985cf4d84b19d7c8943b6ef724",
}
FOLDERS = ("review-skill-pack", "repo-dashboard", "mywork-dashboard", "structured-dashboard")
INTRO = b"# GitEverything Refactor Preview V4: declarative samples\n\nUse the isolated V4 app only. Settings -> Extensions -> Developer mode -> Install from folder. Choose a sample subfolder, Install disabled, then Enable. Open a disposable Repo and Extensions dashboard; search/sort the structured table and test the explicit History button. No live Worktree data, model, provider or worker runs. Never copy these plugins into the stable or V3 profile.\n\n"
if not __debug__:
    raise RuntimeError("Assertions are required")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_samples(root):
    assert root.resolve() == root
    entries = {}
    for folder in FOLDERS:
        path = root / folder
        assert path.resolve() == path and path.is_dir() and not path.is_symlink()
        assert sorted(p.name for p in path.iterdir()) == sorted(name.split("/")[1] for name in FILES if name.startswith(folder + "/"))
    for name, expected in FILES.items():
        path = root / name
        info = path.lstat()
        assert path.resolve() == path and stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and not info.st_mode & 0o111 and info.st_size <= 64 * 1024
        data = path.read_bytes()
        assert sha(data) == expected
        if name.endswith("/manifest.json"):
            m = json.loads(data)
            assert m["id"] == "example." + name.split("/")[0]
            assert m["schemaVersion"] == 1 and m["runtime"] == {"kind": "declarative"}
            assert m["activationEvents"] == [] and m["permissions"] == []
        entries[name] = data
    for folder in FOLDERS:
        result = json.loads(subprocess.check_output(["node", str(SOURCE / "packages/plugin-cli/cli.mjs"), "validate", str(root / folder), "--app-version", "0.14.0"], cwd=SOURCE))
        assert result["ok"] and result["enableEligible"] and result["id"] == "example." + folder
    return entries


def pack_samples(root, output):
    entries = read_samples(root)
    entries["README.md"] = INTRO + entries["README.md"]
    with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data)
    with zipfile.ZipFile(output) as archive:
        assert archive.namelist() == sorted(entries)
        for name, data in entries.items():
            assert archive.read(name) == data
    raw = output.read_bytes()
    return {"files": [{"name": name, "sha256": sha(data), "bytes": len(data)} for name, data in sorted(entries.items())],
            "sha256": sha(raw), "size": len(raw), "declarativeOnly": True, "actualProvider": False, "worker": False}
