"""Check actual artifact bytes and screenshot roster, not just status records."""
import io
import json
import sys
from pathlib import Path
from zipfile import ZipFile
from PIL import Image

root = Path(sys.argv[1])
errors = []
total = 0
for mode in ("light", "dark"):
    folder = root / mode
    try:
        records = json.loads((folder / "results.json").read_text())
        by_theme = {}
        for record in records:
            by_theme.setdefault(record["palette"], []).append(record)
        for theme, entries in by_theme.items():
            expected = {
                f'{r["layout"]}/{r["name"]}.png'
                for r in entries if r["screenshot"]
            }
            with ZipFile(folder / f"{theme}-originals.zip") as archive:
                actual = [n for n in archive.namelist() if n.endswith(".png")]
                assert len(actual) == len(set(actual)), f"duplicate {theme} screenshots"
                assert set(actual) == expected, f"archive/receipt mismatch {mode}/{theme}"
                for name in actual:
                    with Image.open(io.BytesIO(archive.read(name))) as picture:
                        assert picture.size == (1440, 900) and picture.format == "PNG", name
                        picture.verify()
                    total += 1
            for layout in ("horizontal", "vertical", "compact"):
                suffixes = ("", "-extra") if theme == f"apple-neutral-{mode}" else ("",)
                for suffix in suffixes:
                    with Image.open(folder / f"{theme}-{layout}{suffix}.jpg") as sheet:
                        assert sheet.size == (2952, 3350) and sheet.format == "JPEG"
                        sheet.verify()
    except Exception as error:
        errors.append({"mode": mode, "error": str(error)})
(root / "artifact-verification.json").write_text(json.dumps({
    "expected": 1062,
    "verifiedImageFiles": total,
    "errors": errors,
    "complete": total == 1062 and not errors,
}, indent=2))
assert total == 1062 and not errors, f"Artifact verification failed: {total}/1062 {errors}"
