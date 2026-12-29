#!/usr/bin/env python3
"""Fail-closed inert candidate scope, no workflow activation included."""
import hashlib, os, pathlib, subprocess
ROOT=pathlib.Path(__file__).resolve().parents[3]
PARENTS={'f15857313e180630ba33045b8588ed79c87db893','bb34adda4301039d42ea555cc0cdc77016af188b'}
TREE='f791246eee1ab30dbcf0a9eb20501002e054d0ef'
REL='test/e2e/hosted-opencode/'
PINS={'README.md': '0f15c38089d2bfebf7ff195d1f17ee770a1faa71c73aa12a02b9865fe8f9e892', 'probe.py': 'a0e24d105a835b9f570900575131825884269a194c7d16407f643a9fe73eba19', 'probe.test.py': 'bc6fdf2ac027299123d7068c0f7d0919d3fa4776c9ba6048ea2dc2bd1b9dc974', 'run-hosted.sh': 'b360ade6244e7672bace009d521b1e7b30f1a0f06894d1b6555e65609863ddbe'}

def need(ok,m):
    if not ok:raise RuntimeError(m)

def git(*args):return subprocess.check_output(['/usr/bin/git',*args],cwd=ROOT,env={'PATH':'/usr/bin:/bin','LC_ALL':'C','GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null'},timeout=30).decode().strip()

def verify_inert_source():
    parent=git('rev-parse','HEAD^');need(parent in PARENTS and git('rev-parse','HEAD^^{tree}')==TREE,'wrong pinned group parent')
    need(len(git('rev-list','--parents','-n','1','HEAD').split())==2,'unexpected merge ancestry')
    expected={REL+x for x in PINS}|{REL+'scope.py'}
    changed=git('diff','--name-status',parent,'HEAD').splitlines();need(set(changed)=={'A\t'+p for p in expected},'non-inert scope')
    for name,pin in PINS.items():
        f=ROOT/REL/name;need(f.is_file() and not f.is_symlink() and hashlib.sha256(f.read_bytes()).hexdigest()==pin,'changed pinned recipe file')
    need(not git('status','--porcelain','--untracked-files=all'),'dirty source')
    return {'parent':parent,'parentTree':TREE,'source':git('rev-parse','HEAD'),'tree':git('rev-parse','HEAD^{tree}'),'paths':sorted(expected),'activation':False}

if __name__=='__main__':
    print(verify_inert_source(),flush=True)
    # New/modified active workflow requires exact independent ancestry+scope
    # gate, including all job definitions and hosted event checks. Never let
    # inert recipe directly proceed just by setting a caller environment flag.
    raise SystemExit('inactive exact probe: independently pinned hosted activation required')
