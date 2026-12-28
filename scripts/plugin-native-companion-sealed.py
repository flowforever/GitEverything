"""Seal and consume only two exact private synthetic fixture executables."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import zipfile

HOST = "ge-native-companion-fixture"
PEER = HOST + "-peer"
MANIFEST = "fixture-build.json"
MEMBERS = {HOST, PEER, MANIFEST}
LIMIT = 256 * 1024 * 1024
NATIVE_TREE = "68a81be99aa5024d55f9fee63f56d4e9d6b05800"
UI_TREE = "61aed0f0e35f859548de19d2d5925d19a828024c"


def need(ok, message):
    if not ok:
        raise ValueError(message)


def hexhash(value, length=64):
    return isinstance(value, str) and re.fullmatch(f"[a-f0-9]{{{length}}}", value) is not None


def positive(value):
    return type(value) is int and value > 0


def unique_json(raw):
    def pairs(items):
        result = {}
        for k, v in items:
            need(k not in result, "duplicate JSON key")
            result[k] = v
        return result
    need(len(raw) <= 65536, "JSON bound")
    return json.loads(raw, object_pairs_hook=pairs)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def private_dir(path):
    st = path.lstat()
    need(path.resolve() == path and stat.S_ISDIR(st.st_mode) and st.st_uid == os.getuid() and stat.S_IMODE(st.st_mode) == 0o700, "private owned directory")


def private_file(path):
    st = path.lstat()
    need(stat.S_ISREG(st.st_mode) and st.st_uid == os.getuid() and st.st_nlink == 1 and stat.S_IMODE(st.st_mode) == 0o700 and 0 < st.st_size <= LIMIT, "private single-link binary")
    data = path.read_bytes()
    need(len(data) == st.st_size and data[:4] == b"\x7fELF", "fixed ELF bytes")
    return data


def stamp(source, tree, run, attempt):
    need(hexhash(source, 40) and hexhash(tree, 40) and positive(run) and positive(attempt), "producer identity")
    return {"schema":1,"scope":"synthetic-fixture-only","repositoryId":1460836179,"sourceSha":source,"sourceTree":tree,"nativeSourceTree":NATIVE_TREE,"uiTree":UI_TREE,"runId":run,"runAttempt":attempt,"rustToolchain":"1.98.0","productionAuthority":False}


def build_manifest(root, identity, pinned_peer):
    private_dir(root)
    need(set(x.name for x in root.iterdir()) == {HOST, PEER}, "exact build member roster")
    host, peer = (private_file(root / name) for name in (HOST, PEER))
    need(sha(peer) == pinned_peer and sha(host) != pinned_peer, "compile-time peer pin")
    return {**identity,"peerSha256":sha(peer),"hostSha256":sha(host),"peerBytes":len(peer),"hostBytes":len(host),"pinnedPeerSha256":pinned_peer,"privateCopies":True}


def read_archive(archive, digest, manifest_digest, identity, metadata, artifact_id):
    need(hexhash(digest) and hexhash(manifest_digest) and positive(artifact_id), "sealed identity")
    st = archive.lstat()
    need(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and 0 < st.st_size <= 2 * LIMIT + 65536, "archive bound")
    need(sha(archive.read_bytes()) == digest, "archive SHA")
    w = metadata.get("workflow_run", {})
    need(metadata.get("id")==artifact_id and metadata.get("expired") is False and metadata.get("digest")=="sha256:"+digest and metadata.get("size_in_bytes")==st.st_size and metadata.get("name")==f"plugin-native-companion-sealed-{identity['runId']}-attempt-{identity['runAttempt']}" and w.get("id")==identity["runId"] and w.get("repository_id")==1460836179 and w.get("head_repository_id")==1460836179 and w.get("head_sha")==identity["sourceSha"] and w.get("head_branch")=="test/plugin-platform-v1.1-compile", "exact artifact producer")
    with zipfile.ZipFile(archive) as z:
        infos = z.infolist()
        need(len(infos)==3 and {i.filename for i in infos}==MEMBERS and all(not i.is_dir() and (i.external_attr >> 16 & 0o170000) in (0,stat.S_IFREG) and 0<i.file_size<=(65536 if i.filename==MANIFEST else LIMIT) for i in infos), "exact bounded archive members")
        raw = z.read(MANIFEST)
        need(sha(raw)==manifest_digest,"manifest SHA")
        m = unique_json(raw)
        extras={"peerSha256","hostSha256","peerBytes","hostBytes","pinnedPeerSha256","privateCopies"}
        need(set(m)==set(identity)|extras and all(m[k]==v for k,v in identity.items()) and m["privateCopies"] is True and m["productionAuthority"] is False, "exact reviewed manifest")
        host,peer=z.read(HOST),z.read(PEER)
        need(host[:4]==peer[:4]==b"\x7fELF" and len(host)==m["hostBytes"] and len(peer)==m["peerBytes"] and sha(host)==m["hostSha256"] and sha(peer)==m["peerSha256"]==m["pinnedPeerSha256"] and sha(host)!=sha(peer), "exact selected ELF/pin bytes")
        return m,host,peer


def install(root, host, peer):
    private_dir(root)
    need(not list(root.iterdir()), "fresh consumer directory")
    for name,data in ((HOST,host),(PEER,peer)):
        fd=os.open(root/name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o700)
        with os.fdopen(fd,"wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        need(private_file(root/name)==data,"exact restored binary")


def main():
    p=argparse.ArgumentParser()
    p.add_argument("mode",choices=["seal","consume"])
    p.add_argument("--root",type=Path,required=True)
    p.add_argument("--source",required=True);p.add_argument("--tree",required=True)
    p.add_argument("--run",type=int,required=True);p.add_argument("--attempt",type=int,required=True)
    p.add_argument("--peer-sha");p.add_argument("--archive",type=Path);p.add_argument("--digest")
    p.add_argument("--manifest-digest");p.add_argument("--metadata",type=Path);p.add_argument("--artifact-id",type=int)
    a=p.parse_args();identity=stamp(a.source,a.tree,a.run,a.attempt)
    if a.mode=="seal":
        m=build_manifest(a.root,identity,a.peer_sha)
        with (a.root/MANIFEST).open("x",encoding="utf8") as f:
            json.dump(m,f,sort_keys=True,separators=(",",":"));f.write("\n")
    else:
        m,host,peer=read_archive(a.archive,a.digest,a.manifest_digest,identity,unique_json(a.metadata.read_bytes()),a.artifact_id)
        install(a.root,host,peer)
        print(json.dumps({k:m[k] for k in ("peerSha256","hostSha256","peerBytes","hostBytes","privateCopies","pinnedPeerSha256")},separators=(",",":")))


if __name__=="__main__":
    main()
