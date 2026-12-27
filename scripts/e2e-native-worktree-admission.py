"""Exact native Linux Worktree admission dispatcher. Never writes a row.

The general auditor reads the real GitHub API and ZIP. This module binds each
reviewed policy to the exact successful run attempt, raw source and landed tree.
"""
import base64
import hashlib
import importlib.util
import pathlib
import re
import subprocess

def _load(name):
    spec=importlib.util.spec_from_file_location(name,pathlib.Path(__file__).with_name(name+".py"))
    assert spec and spec.loader
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

_create=_load("e2e-native-worktree-create-policy")
_global=_load("e2e-native-global-worktrees-policy")
_SHA=re.compile(r"^[a-f0-9]{40}$")
_SAFE=tuple(re.compile(r) for r in (
    r"^test/e2e/",r"^src/test/",r"^test/(?:apple-review-browser|apple-repo-browser|desktop-layout-browser|modal-layout-browser)/",
    r"^docs/quality/",r"^\.github/workflows/e2e-[a-z-]+\.yml$",
    r"^scripts/e2e-native-macos-input-preflight\.swift$",
    r"^scripts/e2e-sec002-contract-policy(?:\.test)?\.(?:mjs|py)$",
    r"^scripts/e2e-(?:git-003|wt-001)-contract-policy(?:\.test)?\.(?:mjs|py)$",
    r"^scripts/(?:audit-e2e-schedule|check-e2e-catalog|check-e2e-pr-scope|e2e-[a-z-]+|run-e2e-[a-z-]+)(?:\.test)?\.(?:mjs|sh|py|ps1)$",
))

def native_worktree_policy(env):
    if _create.native_cross_repo_create_policy(env): return _create,"scripts/e2e-native-cross-repo-create.mjs"
    if _global.native_global_worktrees_policy(env): return _global,"scripts/e2e-native-global-worktrees.mjs"
    return None

def _proof(env):
    policy=native_worktree_policy(env);assert policy
    m,path=policy
    assert all(type(env[k]) is int and env[k]>0 for k in ("runId","attempt","jobId","artifactId"))
    assert env["jobConclusion"]=="success"
    expected={"scenario":m.SCENARIO,"producerPath":path,"producerSha256":m.PRODUCER_SHA256,
              "artifactName":f"e2e-native-linux-expanded-{m.SCENARIO}-{env['runId']}-attempt-{env['attempt']}",
              "runConclusion":"success","runAttempt":env["attempt"]}
    assert env["nativeProof"]==expected,"Wrong exact native source/attempt"
    return m,path

def validate_api(env,run,job,artifact,commit):
    m,_=_proof(env)
    # A later green retry must not lend its whole-run verdict to an earlier
    # attempt's partial artifact. Conservative: re-run the complete scenario.
    assert run["run_attempt"]==env["attempt"]
    m.verify_api(env,run,job,artifact,commit)
    assert artifact["name"]==env["nativeProof"]["artifactName"]

def validate_archive(env,archive):
    m,_=_proof(env)
    m.verify_archive(env,archive)

def _git(root,*args):
    return subprocess.check_output(["git",*args],cwd=root,timeout=60)

def verify_landed_source(env,source_blob,root):
    """source_blob is GitHub contents API for exact testedSourceSha; no caller-provided digest alone."""
    m,path=_proof(env)
    for k in ("baselineSha","baselineTree","testedSourceSha","testedTree","landedSourceSha"):
        assert _SHA.fullmatch(env[k]),k
    assert source_blob["path"]==path and source_blob["type"]=="file"
    assert source_blob["encoding"]=="base64"
    # GitHub chunks base64 with newlines. Reject any other corrupt bytes.
    raw=base64.b64decode("".join(source_blob["content"].splitlines()),validate=True)
    assert source_blob["size"]==len(raw)
    assert hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()==source_blob["sha"]
    m.verify_producer_bytes(raw)
    base=env["baselineSha"];landed=env["landedSourceSha"]
    assert _git(root,"rev-parse",base+"^{tree}").decode().strip()==env["baselineTree"]
    assert _git(root,"rev-parse",landed+"^{tree}").decode().strip()==env["testedTree"]
    _git(root,"merge-base","--is-ancestor",base,landed)
    _git(root,"merge-base","--is-ancestor",landed,"HEAD")
    paths=_git(root,"diff","--name-only","--no-renames","-z",base,landed).decode("utf-8").split("\0")
    assert all(any(rx.match(p) for rx in _SAFE) for p in paths if p),"Evidence source contains product changes"
    assert _git(root,"show",landed+":"+path)==raw,"Landed producer differs from exact tested producer"
    # If the tested commit is locally reachable, assert its tree independently
    # of API as well; the API commit check is mandatory even when it isn't.
    test_sha=env["testedSourceSha"]
    probe=subprocess.run(["git","cat-file","-e",test_sha+"^{commit}"],cwd=root,capture_output=True,timeout=60)
    if probe.returncode==0:
        assert _git(root,"rev-parse",test_sha+"^{tree}").decode().strip()==env["testedTree"]
        assert _git(root,"show",test_sha+":"+path)==raw
