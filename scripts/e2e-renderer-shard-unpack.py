"""Strict extraction of a renderer shard raw artifact ZIP.

Call only on bytes downloaded by the trusted CI workflow for exact run/attempt,
expected artifact ID/name and digest, never an artifact selected by a contributor.
This helper has no network access; the caller verifies GitHub metadata.
"""
import argparse
import hashlib
import io
import pathlib
import re
import shutil
import stat
import zipfile

MAX_BYTES = 1024 * 1024 * 1024
MAX_ENTRIES = 20000


def unpack(data: bytes, expected_sha256: str, output: pathlib.Path):
    if not re.fullmatch(r"[a-f0-9]{64}", expected_sha256):
        raise ValueError("invalid expected archive SHA256")
    if hashlib.sha256(data).hexdigest() != expected_sha256:
        raise ValueError("downloaded artifact hash mismatch")
    if output.exists() or output.is_symlink():
        raise ValueError("extraction output must be fresh")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if not 0 < len(entries) <= MAX_ENTRIES or sum(x.file_size for x in entries) > MAX_BYTES:
            raise ValueError("archive size/entry limit")
        seen = set()
        normalized = []
        for info in entries:
            name = info.filename
            relative = name.rstrip("/")
            parts = relative.split("/")
            if not relative or name.startswith("/") or "\\" in name or ":" in name or any(p in ("", ".", "..") for p in parts):
                raise ValueError("unsafe artifact path")
            if relative in seen:
                raise ValueError("duplicate artifact member")
            seen.add(relative)
            mode = info.external_attr >> 16
            kind = stat.S_IFMT(mode)
            if kind not in (0, stat.S_IFREG, stat.S_IFDIR) or (info.is_dir() and kind == stat.S_IFREG) or (not info.is_dir() and kind == stat.S_IFDIR):
                raise ValueError("artifact member is not regular file/directory")
            normalized.append((relative, info))
        files = {name for name, info in normalized if not info.is_dir()}
        if "shard-result.json" not in files:
            raise ValueError("missing root shard-result.json")
        for name, _ in normalized:
            p = pathlib.PurePosixPath(name)
            if any(str(parent) in files for parent in p.parents):
                raise ValueError("artifact file shadows directory")
        output.mkdir(parents=True)
        try:
            for name, info in normalized:
                target = output.joinpath(*name.split("/"))
                if info.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(info) as source, target.open("xb") as sink:
                    shutil.copyfileobj(source, sink)
                if target.stat().st_size != info.file_size:
                    raise ValueError("artifact member size changed")
        except Exception:
            shutil.rmtree(output)
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=pathlib.Path)
    parser.add_argument("expected_sha256")
    parser.add_argument("output", type=pathlib.Path)
    args = parser.parse_args()
    if args.archive.stat().st_size > MAX_BYTES:
        raise ValueError("raw artifact size limit")
    unpack(args.archive.read_bytes(), args.expected_sha256, args.output)
