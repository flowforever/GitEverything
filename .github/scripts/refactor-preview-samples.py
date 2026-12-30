"""Archive only the two known declarative examples; never include scripts or arbitrary paths."""
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import zipfile

EXAMPLES = {"review-skill-pack": "example.review-skill-pack", "repo-dashboard": "example.repo-dashboard"}
REF = "refs/heads/experiment/plugin-refactor-preview"
if not __debug__:
    raise RuntimeError("Sample archive guards require Python assertions enabled")


def pack(source, output):
    manifests = {}
    for folder, identity in EXAMPLES.items():
        path = source / folder / "manifest.json"
        assert path.resolve() == path and stat.S_ISREG(path.lstat().st_mode) and path.stat().st_size < 64 * 1024
        assert sorted(p.name for p in path.parent.iterdir()) == ["manifest.json"], "Example must be data-only"
        data = path.read_bytes()
        manifest = json.loads(data)
        assert set(manifest) == {"schemaVersion", "id", "displayName", "publisher", "version", "engines", "runtime", "activationEvents", "permissions", "contributes"}
        assert manifest["schemaVersion"] == 1 and manifest["id"] == identity
        assert manifest["runtime"] == {"kind":"declarative"} and manifest["activationEvents"] == [] and manifest["permissions"] == []
        assert set(manifest["contributes"]) == {"views", "reviewProfiles"}
        manifests[f"{folder}/manifest.json"] = data
    readme = source / "README.md"
    assert readme.resolve() == readme and stat.S_ISREG(readme.lstat().st_mode) and readme.stat().st_size < 64 * 1024
    intro = b"# GitEverything Refactor Preview: example plugins\n\nExtract this zip. In Refactor Preview Settings -> Plugins, enable developer mode and choose Load Local Folder. Select the extracted review-skill-pack or repo-dashboard directory (not the outer ZIP). These are declarative examples only. Do not load into stable GitEverything.\n\n"
    with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("README.md", intro + readme.read_bytes())
        for name, data in manifests.items():
            archive.writestr(name, data)
    return {"files": list(manifests), "ids": list(EXAMPLES.values()), "sha256": hashlib.sha256(output.read_bytes()).hexdigest(), "size": output.stat().st_size}


if __name__ == "__main__":
    assert os.environ["GITHUB_REPOSITORY"] == "flowforever/GitEverything"
    assert os.environ["GITHUB_REPOSITORY_ID"] == "1460836179"
    assert os.environ["GITHUB_ACTIONS"] == "true" and os.environ["RUNNER_ENVIRONMENT"] == "github-hosted"
    assert os.environ["GITHUB_REF"] == REF and os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch"
    assert os.environ["GITHUB_SHA"] == os.environ["GITHUB_WORKFLOW_SHA"] == subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    assert subprocess.check_output(["git","diff","--name-only","HEAD"],text=True).strip() == ""
    root = Path(sys.argv[1]).resolve()
    assert root == Path(os.environ["RUNNER_TEMP"]).resolve()
    zip_path = root / "giteverything-refactor-example-plugins.zip"
    meta = pack(Path("examples/plugins").resolve(), zip_path)
    (root / "giteverything-refactor-example-plugins.json").write_text(json.dumps({**meta,"commit":os.environ["GITHUB_SHA"],"declarativeOnly":True},indent=2)+"\n")
