#!/usr/bin/env python3
"""Owner-only same-attempt raw Mac Worker transport for stable signing.

No cross-release cache, no App build, no signing key, no imported executable
is run. The consumer authenticates GitHub artifact ID + archive digest from
the exact producer job outputs and rebuilds its own runner-local metadata.
"""
import argparse
import datetime as dt
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import urllib.error
import urllib.parse
import urllib.request
import zipfile

import stable_user_worker_package as stable

stage=stable.stage
custody=stable.custody
require=stable.require
ARCHES=("x86_64","aarch64")
JOBS={"x86_64":"mac-worker-x64","aarch64":"mac-worker-arm64"}
ENV_PREFIX={"x86_64":"GE_MAC_X64","aarch64":"GE_MAC_ARM64"}
REPO="flowforever/GitEverything"
REPO_ID=1460836179
OWNER_ID=1191872
API="https://api.github.com/repos/"+REPO
SCHEMA="fork-stable-mac-raw-worker-v1"
AUTH_SCHEMA="fork-stable-mac-worker-transport-v1"
GRAPH_MAX=2*1024*1024
JSON_MAX=custody.METADATA_MAX
ZIP_MAX=stage.MAX+GRAPH_MAX+2*JSON_MAX+2*1024*1024
ROSTER={"worker.bin":stage.MAX,"normal-runtime-tree.txt":GRAPH_MAX,
        "stage-proof.json":JSON_MAX,"producer.json":JSON_MAX}

def sha(raw):return hashlib.sha256(raw).hexdigest()
def exact_keys(obj,keys):
    require(isinstance(obj,dict) and set(obj)==set(keys),"wrong exact receipt fields")
def integer(value):
    require(isinstance(value,int) and not isinstance(value,bool) and value>0,"invalid numeric identity")
    return value
def env_int(e,key):
    s=e.get(key,"");require(re.fullmatch(r"[1-9][0-9]{0,18}",s) is not None,"invalid numeric environment identity")
    return int(s)
def digest(value):
    require(isinstance(value,str),"missing archive digest")
    value=value.removeprefix("sha256:")
    require(stable.sha64(value),"wrong archive SHA256")
    return value
def binding(e):
    require(stable.sha40(e.get("GITHUB_SHA")) and e.get("GITHUB_WORKFLOW_SHA")==e.get("GITHUB_SHA"),"wrong direct dispatch/workflow SHA")
    return {"repository":REPO,"repositoryId":REPO_ID,"ownerId":OWNER_ID,"actorId":OWNER_ID,
        "event":"workflow_dispatch","ref":"refs/heads/master","workflowRef":e["GITHUB_WORKFLOW_REF"],
        "dispatchSha":e["GITHUB_SHA"],"workflowSha":e["GITHUB_WORKFLOW_SHA"],
        "sourceSha":e["FORK_STABLE_SOURCE_SHA"],"sourceTree":e["FORK_STABLE_SOURCE_TREE"],
        "workflowBlob":e["FORK_STABLE_WORKFLOW_BLOB"],"version":e["FORK_STABLE_VERSION"],
        "runId":env_int(e,"GITHUB_RUN_ID"),"runNumber":env_int(e,"GITHUB_RUN_NUMBER"),
        "attempt":env_int(e,"GITHUB_RUN_ATTEMPT")}
def host_scope(mode,arch=None):
    # GH_TOKEN has already been popped by fetch, never enters any subprocess.
    source,tree,temp=stable.scope("macos",mode)
    e=os.environ
    if arch:
        require(e.get("GITHUB_JOB")==JOBS[arch] and e.get("GE_MAC_WORKER_ARCH")==arch,"wrong exact producer job/architecture")
    else:
        allowed={"bundle-macos":"import","mac-worker-qualification":"qualification"}
        require(e.get("GITHUB_JOB") in allowed and e.get("GE_MAC_WORKER_ROUTE")==allowed[e["GITHUB_JOB"]],
            "wrong exact authenticated consumer/qualification job")
    return source,tree,temp
def artifact_name(arch,b):
    require(arch in ARCHES,"foreign raw Worker architecture")
    return f"fork-stable-mac-worker-{b['attempt']}-{arch}"
def graph_digest(raw,root=None):
    require(0<len(raw)<=GRAPH_MAX and raw.endswith(b"\n"),"invalid Worker graph bytes")
    text=raw.decode("utf-8","strict");first,sep,rest=text.partition("\n")
    require(sep=="\n" and re.fullmatch(r"ge-plugin-host v0\.1\.0 \(/[^\r\n()]+/plugin-host\)",first) is not None,
        "unexpected exact Cargo graph root")
    if root is not None:require(first==f"ge-plugin-host v0.1.0 ({root/'plugin-host'})","foreign local Cargo graph root")
    require("wasmtime v52.0.1" in rest and "wasmtime-wasi" not in rest,"wrong locked runtime graph")
    return sha(("ge-plugin-host v0.1.0 (<planned-worker-root>)\n"+rest).encode())
def rust_ok(rust):
    return isinstance(rust,str) and "release: 1.98.0" in rust.splitlines() and "commit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea" in rust.splitlines() and "host: x86_64-apple-darwin" in rust.splitlines()
def local_toolchain(arch):
    target=stage.TARGETS[("macos",arch)]
    rust=stage.run("rustc","+1.98.0","-Vv")
    require(rust_ok(rust),"wrong exact consumer Worker compiler")
    require(target in stage.run("rustup","target","list","--toolchain","1.98.0","--installed").splitlines(),"consumer target std missing")
    graph=(stage.run("cargo","+1.98.0","tree","--locked","--manifest-path","plugin-host/Cargo.toml",
        "--target",target,"--edges","normal")+"\n").encode()
    return rust,graph_digest(graph,stable.ROOT)
def strict_json(raw):
    def pairs(items):
        result={}
        for k,v in items:
            require(k not in result,"duplicate receipt JSON key");result[k]=v
        return result
    def bad(_):raise ValueError("nonfinite receipt JSON")
    return json.loads(raw,object_pairs_hook=pairs,parse_constant=bad)
def canonical_json(raw):
    obj=strict_json(raw)
    require(isinstance(obj,dict) and stage.canonical(obj)==raw,"noncanonical receipt JSON")
    return obj
def producer_record(arch,binary,graph,proof_raw,proof,b):
    require(arch in ARCHES and rust_ok(proof.get("rustc")) and stable.sha64(binary["sha256"]) and
        0<binary["bytes"]<=stage.MAX and stage.header_ok("macos",arch,binary["header"]),"wrong raw Worker architecture/compiler")
    return {**b,"schema":SCHEMA,"architecture":arch,"platform":"macos","target":stage.TARGETS[("macos",arch)],
        "job":JOBS[arch],"artifact":artifact_name(arch,b),"workerLockSha256":stage.LOCK,
        "workerManifestSha256":stage.LOCK_PROOF["manifestSha256"],"rustc":proof["rustc"],
        "graphSha256":sha(graph),"normalizedGraphSha256":graph_digest(graph),
        "binarySha256":binary["sha256"],"binaryBytes":binary["bytes"],"stageProofSha256":sha(proof_raw),
        "packageInclusionVerified":False,"executionAuthorized":False,"protectedTrust":False}
def verify_payload(files,arch,b):
    require(set(files)==set(ROSTER),"wrong raw Worker roster")
    binary_raw=files["worker.bin"];graph=files["normal-runtime-tree.txt"];proof_raw=files["stage-proof.json"]
    proof=canonical_json(proof_raw);record=canonical_json(files["producer.json"])
    binary={"bytes":len(binary_raw),"sha256":sha(binary_raw),"header":binary_raw[:4096],"mode":0}
    require(record==producer_record(arch,binary,graph,proof_raw,proof,b),"producer receipt/binary/graph identity mismatch")
    exact_keys(proof,("schemaVersion","scope","runId","runAttempt","sourceSha","sourceTree","nativeTarget","rustc",
        "graphSha256","manifestSha256","identitySha256","binarySha256","binaryBytes","workerLockSha256","linuxStatic",
        "packageInclusionVerified","executionAuthorized","protectedTrust"))
    require(proof["schemaVersion"]==1 and proof["scope"]=="stable-user-worker-stage-only" and
        proof["runId"]==b["runId"] and proof["runAttempt"]==b["attempt"] and proof["sourceSha"]==b["sourceSha"] and
        proof["sourceTree"]==b["sourceTree"] and proof["nativeTarget"]==record["target"] and
        proof["rustc"]==record["rustc"] and proof["graphSha256"]==record["graphSha256"] and
        proof["binarySha256"]==record["binarySha256"] and proof["binaryBytes"]==record["binaryBytes"] and
        proof["workerLockSha256"]==stage.LOCK and stable.sha64(proof["manifestSha256"]) and stable.sha64(proof["identitySha256"]) and
        proof["linuxStatic"] is None and all(proof[k] is False for k in ("packageInclusionVerified","executionAuthorized","protectedTrust")),
        "wrong exact producer stage proof")
    return record
def produce(arch):
    require(arch in ARCHES,"unknown producer target")
    source,tree,temp=host_scope("stage",arch);b=binding(os.environ)
    require(not stable.git("status","--porcelain","--untracked-files=all"),"dirty raw Worker producer source")
    config=stable.base_config(temp,"macos");stage.write_new(temp/stable.CONFIG,stage.canonical(config))
    common=stable.metadata(temp,"macos",source,tree,config)
    stable.stage_one(temp,common,"macos",arch)
    row,payload=stable.verify_stage(temp,common,"macos",arch)
    out=stable.output(temp,"macos",arch)
    raw=custody.held(payload/stable.paths("macos",arch)[2],stage.MAX,contents=True)
    graph=custody.held(out/"normal-runtime-tree.txt",GRAPH_MAX,contents=True)["raw"]
    proof,proof_held=custody.raw_json(out/"stage.json")
    require(graph_digest(graph,stable.ROOT) and row["binarySha256"]==raw["sha256"],"producer staged binary drift")
    rec=producer_record(arch,raw,graph,proof_held["raw"],proof,b)
    files={"worker.bin":raw["raw"],"normal-runtime-tree.txt":graph,"stage-proof.json":proof_held["raw"],"producer.json":stage.canonical(rec)}
    verify_payload(files,arch,b)
    require(host_scope("stage",arch)[:2]==(source,tree) and not stable.git("status","--porcelain","--untracked-files=all"),"producer source changed")
    dest=temp/f"fork-stable-mac-worker-{arch}";dest.mkdir(mode=0o700)
    for name,content in files.items():stage.write_new(dest/name,content)
    print(f"Prepared raw {arch} Worker {raw['bytes']} bytes {raw['sha256']} without signing authority")
def expected_output(e,arch):
    p=ENV_PREFIX[arch]
    return env_int(e,p+"_ARTIFACT_ID"),digest(e.get(p+"_ARTIFACT_DIGEST"))
def repo_ok(value):
    return isinstance(value,dict) and value.get("id")==REPO_ID and value.get("full_name")==REPO and value.get("owner",{}).get("id")==OWNER_ID
def verify_run(run,b):
    require(run.get("id")==b["runId"] and run.get("run_number")==b["runNumber"] and run.get("run_attempt")==b["attempt"] and
        run.get("head_branch")=="master" and run.get("head_sha")==b["dispatchSha"] and run.get("event")=="workflow_dispatch" and
        run.get("path") in (stable.WORKFLOW,stable.WORKFLOW+"@master",stable.WORKFLOW+"@refs/heads/master") and
        repo_ok(run.get("repository")) and repo_ok(run.get("head_repository")) and
        run.get("actor",{}).get("id")==OWNER_ID and run.get("triggering_actor",{}).get("id")==OWNER_ID and
        run.get("status")=="in_progress","wrong authenticated workflow run/attempt/owner")
def timestamp(value):
    require(isinstance(value,str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z",value) is not None,"invalid GitHub timestamp")
    return dt.datetime.fromisoformat(value)
def verify_job(jobs,arch,b):
    rows=jobs.get("jobs");require(isinstance(rows,list) and jobs.get("total_count")==len(rows) and 0<len(rows)<=100,"incomplete attempt job roster")
    matches=[j for j in rows if j.get("name")==JOBS[arch]]
    require(len(matches)==1,"missing or ambiguous exact producer job")
    j=matches[0]
    require(j.get("run_id")==b["runId"] and j.get("head_sha")==b["dispatchSha"] and
        ("run_attempt" not in j or j["run_attempt"]==b["attempt"]) and j.get("status")=="completed" and j.get("conclusion")=="success" and
        "macos-26-intel" in j.get("labels",[]) and len([s for s in j.get("steps",[]) if s.get("name")=="Upload exact raw Mac Worker"])==1 and
        all(s.get("conclusion")=="success" for s in j.get("steps",[]) if s.get("name")=="Upload exact raw Mac Worker"),
        "unverified exact producer conclusion/attempt/runner")
    require(timestamp(j.get("started_at"))<=timestamp(j.get("completed_at")),"invalid producer time interval")
    return {"id":integer(j.get("id")),"name":JOBS[arch],"startedAt":j["started_at"],"completedAt":j["completed_at"]}
def verify_artifact(value,arch,b,job,expected):
    aid,sha256=expected;run=value.get("workflow_run",{})
    require(value.get("id")==aid and value.get("name")==artifact_name(arch,b) and value.get("digest")=="sha256:"+sha256 and
        value.get("expired") is False and run=={
            "id":b["runId"],"repository_id":REPO_ID,"head_repository_id":REPO_ID,
            "head_branch":"master","head_sha":b["dispatchSha"]},
        "wrong immutable authenticated artifact identity/digest/run")
    size=integer(value.get("size_in_bytes"));require(size<=ZIP_MAX,"oversized archive metadata")
    created=timestamp(value.get("created_at"))
    require(timestamp(job["startedAt"])<=created<=timestamp(job["completedAt"]),"artifact outside exact producer job interval")
    return {"id":aid,"name":value["name"],"sha256":sha256,"bytes":size,"createdAt":value["created_at"],"job":job}
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
def request(url,token=None):
    req=urllib.request.Request(url,headers={"User-Agent":"GitEverything-stable-mac-worker-custody",
        **({"Accept":"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28"} if token else {})})
    return urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect()).open(req,timeout=60)
def api_json(path,token):
    require(path.startswith("/actions/") and "\n" not in path,"foreign API path")
    try:
        with request(API+path,token) as r:
            require(r.status==200,"GitHub API metadata unavailable")
            raw=r.read(8*1024*1024+1);require(len(raw)<=8*1024*1024,"oversize GitHub API response")
            obj=strict_json(raw);require(isinstance(obj,dict),"wrong GitHub API metadata type");return obj
    except (urllib.error.URLError,TimeoutError) as exc:
        raise ValueError("authenticated GitHub metadata unavailable") from None
def allowed_redirect(url):
    u=urllib.parse.urlsplit(url)
    return (u.scheme=="https" and u.hostname is not None and
        (u.hostname.endswith(".blob.core.windows.net") or u.hostname.endswith(".actions.githubusercontent.com")) and
        not u.username and not u.password and u.port in (None,443) and not u.fragment)
def download_zip(meta,dest,token):
    url=API+f"/actions/artifacts/{meta['id']}/zip"
    try:
        # No redirect ever carries the GitHub token to artifact storage.
        try:
            with request(url,token):
                raise ValueError("expected authenticated one-time artifact redirect")
        except urllib.error.HTTPError as e:
            require(e.code==302,"GitHub artifact redirect unavailable")
            location=e.headers.get("Location","")
            e.close()
        require(allowed_redirect(location),"unexpected artifact storage origin")
        with request(location) as r,dest.open("xb") as f:
            require(r.status==200,"artifact archive download unavailable")
            h=hashlib.sha256();n=0
            while True:
                block=r.read(1024*1024)
                if not block:break
                n+=len(block);require(n<=meta["bytes"] and n<=ZIP_MAX,"archive length exceeds authenticated limit")
                h.update(block);f.write(block)
            require(n==meta["bytes"] and h.hexdigest()==meta["sha256"],"archive bytes/digest mismatch")
    except (urllib.error.URLError,TimeoutError) as exc:
        raise ValueError("authenticated artifact download unavailable") from None
def load_zip(path,meta):
    # Decode only the exact held bytes whose archive digest was verified;
    # no second pathname open or extract-all TOCTOU.
    archive=custody.held(path,ZIP_MAX,contents=True)
    require(archive["bytes"]==meta["bytes"] and archive["sha256"]==meta["sha256"],"downloaded archive changed")
    with zipfile.ZipFile(io.BytesIO(archive["raw"])) as z:
        infos=z.infolist()
        require(len(infos)==len(ROSTER) and {i.filename for i in infos}==set(ROSTER),"unexpected/duplicate archive member roster")
        result={}
        for info in infos:
            mode=(info.external_attr>>16)&0xffff
            require(not info.is_dir() and stat.S_IFMT(mode) in (0,stat.S_IFREG) and not info.flag_bits&1 and
                info.compress_type in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED) and
                0<info.file_size<=ROSTER[info.filename],"unsafe or oversized archive member")
            with z.open(info) as entry:
                raw=entry.read(ROSTER[info.filename]+1)
                require(len(raw)==info.file_size and not entry.read(1),"truncated/oversized archive member")
            result[info.filename]=raw
    return result
def import_dir(temp):return temp/"fork-stable-mac-worker-import"
def zip_path(temp,arch):return import_dir(temp)/(arch+".zip")
def fetch():
    token=os.environ.pop("GH_TOKEN",None)
    require(isinstance(token,str) and bool(token),"missing read-only GitHub token")
    _,_,temp=host_scope("stage");b=binding(os.environ)
    run=api_json(f"/actions/runs/{b['runId']}/attempts/{b['attempt']}",token)
    verify_run(run,b)
    jobs=api_json(f"/actions/runs/{b['runId']}/attempts/{b['attempt']}/jobs?per_page=100",token)
    dest=import_dir(temp);dest.mkdir(mode=0o700)
    artifacts={}
    for arch in ARCHES:
        expected=expected_output(os.environ,arch);job=verify_job(jobs,arch,b)
        meta=verify_artifact(api_json(f"/actions/artifacts/{expected[0]}",token),arch,b,job,expected)
        download_zip(meta,zip_path(temp,arch),token)
        verify_payload(load_zip(zip_path(temp,arch),meta),arch,b)
        artifacts[arch]=meta
        print(f"Authenticated {arch} producer job {job['id']} artifact {meta['id']} archive {meta['sha256']}")
    require(artifacts[ARCHES[0]]["id"]!=artifacts[ARCHES[1]]["id"] and artifacts[ARCHES[0]]["job"]["id"]!=artifacts[ARCHES[1]]["job"]["id"],"reused producer identity")
    stage.write_new(dest/"authenticated.json",stage.canonical({"schema":AUTH_SCHEMA,"binding":b,"artifacts":artifacts}))
def authenticated(temp,b):
    root=custody.dir_exact(import_dir(temp))
    require({p.name for p in root.iterdir()}=={"authenticated.json",*(a+".zip" for a in ARCHES)},"wrong authenticated import roster")
    auth,receipt=custody.raw_json(root/"authenticated.json")
    exact_keys(auth,("schema","binding","artifacts"))
    require(auth["schema"]==AUTH_SCHEMA and auth["binding"]==b and set(auth["artifacts"])==set(ARCHES),"wrong authenticated receipt identity")
    checked={}
    for arch in ARCHES:
        meta=auth["artifacts"][arch];exact_keys(meta,("id","name","sha256","bytes","createdAt","job"))
        aid,sha256=expected_output(os.environ,arch)
        require(meta["id"]==aid and meta["sha256"]==sha256 and meta["name"]==artifact_name(arch,b) and 0<integer(meta["bytes"])<=ZIP_MAX,"wrong authenticated artifact pin")
        job=meta["job"];exact_keys(job,("id","name","startedAt","completedAt"))
        require(integer(job["id"]) and job["name"]==JOBS[arch] and timestamp(job["startedAt"])<=timestamp(meta["createdAt"])<=timestamp(job["completedAt"]),"wrong exact authenticated job")
        files=load_zip(zip_path(temp,arch),meta)
        producer=verify_payload(files,arch,b)
        checked[arch]=(meta,files,producer)
    require(checked[ARCHES[0]][0]["id"]!=checked[ARCHES[1]][0]["id"] and checked[ARCHES[0]][0]["job"]["id"]!=checked[ARCHES[1]][0]["job"]["id"],"duplicate producer identity")
    return checked,receipt["sha256"]
def transport_sha(meta,auth_sha):
    return {"schema":AUTH_SCHEMA,"authReceiptSha256":auth_sha,"artifactId":meta["id"],"archiveSha256":meta["sha256"],"producerJobId":meta["job"]["id"]}
def import_worker(temp,common,arch,meta,files,rec,auth_sha):
    rust,normal=local_toolchain(arch)
    require(rust==rec["rustc"] and normal==rec["normalizedGraphSha256"],"consumer exact compiler/locked graph differs")
    out=stable.output(temp,"macos",arch);out.mkdir(mode=0o700)
    payload=out/"candidate-resources";(payload/"workers").mkdir(parents=True)
    rel=stable.paths("macos",arch);worker=payload/rel[2]
    stage.write_new(worker,files["worker.bin"]);worker.chmod(0o755)
    binary=custody.held(worker,stage.MAX)
    require(binary["sha256"]==rec["binarySha256"] and binary["bytes"]==rec["binaryBytes"] and
        stage.header_ok("macos",arch,binary["header"]),"imported Worker bytes or architecture differ")
    require(stage.run("/usr/bin/lipo","-archs",str(worker))==("arm64" if arch=="aarch64" else "x86_64"),"wrong thin imported Mach-O")
    identity={**common,"platform":"macos","arch":arch}
    manifest=stable.manifest_for(identity,binary,"macos",arch)
    stage.write_new(payload/rel[0],stage.canonical(identity));stage.write_new(payload/rel[1],stage.canonical(manifest))
    stage.write_new(out/"normal-runtime-tree.txt",files["normal-runtime-tree.txt"])
    proof={"schemaVersion":1,"scope":"stable-user-worker-stage-only","runId":int(os.environ["GITHUB_RUN_ID"]),
        "runAttempt":identity["runAttempt"],"sourceSha":identity["sourceSha"],"sourceTree":identity["sourceTree"],
        "nativeTarget":rec["target"],"rustc":rust,"graphSha256":rec["graphSha256"],"manifestSha256":sha(stage.canonical(manifest)),
        "identitySha256":sha(stage.canonical(identity)),"binarySha256":binary["sha256"],"binaryBytes":binary["bytes"],
        "workerLockSha256":stage.LOCK,"linuxStatic":None,"packageInclusionVerified":False,"executionAuthorized":False,"protectedTrust":False}
    stage.write_new(out/"stage.json",stage.canonical(proof))
    stage.write_new(out/"transport.json",stage.canonical(transport_sha(meta,auth_sha)))
    return stable.verify_stage(temp,common,"macos",arch)[0]
def verify_imported(temp,common,b):
    checked,auth_sha=authenticated(temp,b)
    for arch in ARCHES:
        meta,files,rec=checked[arch]
        row,payload=stable.verify_stage(temp,common,"macos",arch)
        out=stable.output(temp,"macos",arch)
        transport,_=custody.raw_json(out/"transport.json")
        local_proof,_=custody.raw_json(out/"stage.json")
        local_graph=custody.held(out/"normal-runtime-tree.txt",GRAPH_MAX)
        require(transport==transport_sha(meta,auth_sha) and row["binarySha256"]==rec["binarySha256"] and row["binaryBytes"]==rec["binaryBytes"] and
            local_proof["rustc"]==rec["rustc"] and local_proof["graphSha256"]==local_graph["sha256"]==rec["graphSha256"] and
            custody.held(payload/stable.paths("macos",arch)[2],stage.MAX)["sha256"]==rec["binarySha256"],"imported stage custody differs")
    return checked
def consume():
    source,tree,temp=host_scope("stage");b=binding(os.environ)
    checked,auth_sha=authenticated(temp,b)
    config=stable.base_config(temp,"macos");stage.write_new(temp/stable.CONFIG,stage.canonical(config))
    common=stable.metadata(temp,"macos",source,tree,config)
    values=[]
    for arch in ARCHES:
        meta,files,rec=checked[arch];row=import_worker(temp,common,arch,meta,files,rec,auth_sha)
        values.append((stable.PINS[("macos",arch)],row["manifestSha256"]))
    require(host_scope("stage")[:2]==(source,tree) and stable.metadata(temp,"macos",source,tree,stable.base_config(temp,"macos"))==common,"consumer source/config drift")
    verify_imported(temp,common,b)
    env_path=Path(os.environ["GITHUB_ENV"]);require(env_path.resolve(strict=True)==env_path and env_path.is_file() and not env_path.is_symlink(),"wrong runner compile env file")
    with env_path.open("a",encoding="utf-8",newline="\n") as f:
        for name,value in values:require(stable.sha64(value),"invalid local compile pin");f.write(f"{name}={value}\n")
def recheck():
    source,tree,temp=host_scope("inspect");common=stable.metadata(temp,"macos",source,tree,stable.base_config(temp,"macos"))
    verify_imported(temp,common,binding(os.environ))
    for arch in ARCHES:
        row,_=stable.verify_stage(temp,common,"macos",arch)
        require(os.environ[stable.PINS[("macos",arch)]]==row["manifestSha256"],"imported compile pin changed")
def qualify():
    require(os.environ.get("GITHUB_JOB")=="mac-worker-qualification" and os.environ.get("GE_MAC_WORKER_ROUTE")=="qualification",
        "not exact no-signing qualification job")
    source,tree,temp=host_scope("inspect");b=binding(os.environ)
    recheck()
    common=stable.metadata(temp,"macos",source,tree,stable.base_config(temp,"macos"))
    auth,auth_raw=custody.raw_json(import_dir(temp)/"authenticated.json")
    targets=[]
    for arch in ARCHES:
        row,_=stable.verify_stage(temp,common,"macos",arch)
        transport,_=custody.raw_json(stable.output(temp,"macos",arch)/"transport.json")
        targets.append({"target":row,"transport":transport,"artifact":auth["artifacts"][arch]})
    stage.write_new(temp/"fork-stable-mac-worker-qualification.json",stage.canonical({
        "schema":"fork-stable-mac-worker-nonsigning-qualification-v1","binding":b,"targets":targets,
        "authenticatedReceiptSha256":auth_raw["sha256"],"appConfigSha256":common["appConfigSha256"],
        "nativeRuntimeVerified":False,"packageInclusionVerified":False,"signingAuthorized":False,"publicationAuthorized":False,
        "rawTransportVerified":True}))
    print("Exact Mac raw Worker transport qualified without App build, signing, or publication")
def main():
    p=argparse.ArgumentParser();p.add_argument("mode",choices=("produce","fetch","consume","recheck","qualify"));p.add_argument("arch",nargs="?",choices=ARCHES);a=p.parse_args()
    require((a.mode=="produce")==bool(a.arch),"wrong raw Worker command")
    if a.mode=="produce":produce(a.arch)
    else:{"fetch":fetch,"consume":consume,"recheck":recheck,"qualify":qualify}[a.mode]()
if __name__=="__main__":main()
