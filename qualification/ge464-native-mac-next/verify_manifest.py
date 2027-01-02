import hashlib,pathlib
root=pathlib.Path(__file__).resolve().parent
for line in (root/"manifest.sha256").read_text().splitlines():
    digest,name=line.split("  ",1)
    assert len(digest)==64 and not name.startswith("/") and ".." not in pathlib.PurePosixPath(name).parts
    assert hashlib.sha256((root/name).read_bytes()).hexdigest()==digest,name
print("Held source manifest verified")
