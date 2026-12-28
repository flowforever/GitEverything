"""Stage exact already-built Stable/V3/V4 packages on disposable ARM hosted CI.

No product packaging, no launch, no signing changes. Fetch and run are separate
steps so GitHub read token is never supplied to the application's launch.
"""
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import platform
import re
import tempfile
import urllib.parse
import stat
import subprocess
import sys
import zipfile

REPO="flowforever/GitEverything"
REPO_ID=1460836179
V4_SOURCE="945adf7ab98f0b07e299e3edfe681365901200b6"
V4_TREE="ec1cc98b3cfce0d6480cf0eec9f6229a5af6bf94"
BRANCH="refs/heads/test/refactor-preview-v4-arm-coexistence"
RELEASE=498429882
STABLE_SOURCE="12e765ef63790bd41900bcd0164e088ae2a8b520"
STABLE={"BUILD.json":(946542111,915,"052fc60d0d7c29fd99d10564c254fed6d6f0e42df0e237b8a5e2f11380fd9980"),
        "fork-stable.json":(946542054,5437,"12f47bb7253084f8ea445af1588aa3ed90cde012a26881fb4df6785ad603d00a"),
        "GitDesktop-Flowforever-macos-universal.dmg":(946541969,54890104,"5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83"),
        "GitDesktop-Flowforever-macos-universal.dmg.sig":(946542043,452,"0f3714a9b6b5871f3930148d3800e79395333f583cdd61c6b400c35e6f6d026c")}
V3={"run":52237470393,"job":161539242656,
    "source":"03bd5e32de82d734df70d76e333aa895b4e2e44a","tree":"db6ea5a577e1aa4a9e3c797dfa05e5daa04ab8ae",
    "zip":(18028591846,26570440,"d3092480cf64091826dc76a39ce0b3b31013c0eb623ebe7ad65e5a530825a3ac"),
    "dmg":("GitEverything Refactor Preview_3.44.1_aarch64.dmg",26774665,"a03bfec05add2756d45809c23fd84bb35d702fa78e1401f6be764278f7f2220b"),
    "branch":"experiment/plugin-refactor-preview"}
V4={"run":52299194799,"job":161741545284,"source":V4_SOURCE,"tree":V4_TREE,
    "zip":(18054604407,26608678,"7df293a48dd07912654c08e4b5dd191f9163551201b04ab9a8834e01b96ab130"),
    "dmg":("GitEverything Refactor Preview V4_4.0.1_aarch64.dmg",26812271,"70aa90524655d24041517b2b81ccaedebc6f7057581968df825db1800febbe7d"),
    "branch":"experiment/plugin-refactor-preview-v4"}
SAMPLES=(18053994897,5288,"3a921d8a5911d70705d5379b235a4360783ac94999e395b4895fb28713898758")
INNER_SAMPLES=(4907,"b9525f6513e77169213abf7a993e621c192c04081b736ea2a30082dc9b110468")
IDS={"stable":("GitEverything","io.github.flowforever.gitdesktop","gitdesktop-flowforever","0.15.111"),
     "v3":("GitEverything Refactor Preview","io.github.flowforever.giteverything.refactor-preview","giteverything-refactor-preview","3.44.1"),
     "v4":("GitEverything Refactor Preview V4","io.github.flowforever.giteverything.refactor-preview-v4","giteverything-refactor-preview-v4","4.0.1")}

def require(c,m):
    if not c: raise ValueError(m)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def pinned(raw,size,digest):require(len(raw)==size and sha(raw)==digest,"unexpected sealed bytes")
def command(*args,**kwargs):return subprocess.check_output(args,timeout=180,**kwargs)
def bearer(token):
    require(type(token) is str and 1<=len(token)<=4096 and re.fullmatch(r"[A-Za-z0-9._~+/-]+=*",token) is not None,"invalid GitHub token")
    return ("Authorization: Bearer "+token+"\nAccept: application/vnd.github+json\n").encode("ascii")

def approved_url(url,kind):
    u=urllib.parse.urlsplit(url);host=u.hostname or ""
    require(u.scheme=="https" and u.username is None and u.password is None and u.port in (None,443) and not u.fragment and re.fullmatch(r"[!-~]+",url) is not None,"unsafe download URL")
    if kind=="api":require(host=="api.github.com" and u.path.startswith("/repos/"+REPO+"/"),"foreign metadata endpoint")
    elif kind=="artifact":require(host.endswith(".blob.core.windows.net") or host.endswith(".actions.githubusercontent.com") or host.endswith(".githubusercontent.com"),"foreign signed artifact origin")
    elif kind=="release":require(host in ("github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"),"foreign release origin")
    else:raise ValueError("unknown transfer scope")
    return url

def redirect_location(raw,kind,allowed_codes=(302,)):
    require(len(raw)<=16384,"oversized response headers")
    blocks=[b for b in re.split(br"\r?\n\r?\n",raw) if b.startswith(b"HTTP/")]
    require(bool(blocks),"missing redirect response")
    match=re.fullmatch(br"HTTP/[0-9.]+ ([0-9]{3})(?: .*)?",blocks[-1].splitlines()[0])
    require(match is not None and int(match.group(1)) in allowed_codes,"unexpected redirect status")
    rows=[line.split(b":",1)[1].strip() for line in blocks[-1].splitlines()[1:] if line.lower().startswith(b"location:")]
    require(len(rows)==1 and re.fullmatch(br"[!-~]+",rows[0]) is not None,"invalid redirect")
    return approved_url(rows[0].decode("ascii"),kind)

def fixed_curl(url,kind,dest,limit,headers=None,header_path=None):
    approved_url(url,kind)
    require(headers is None or kind=="api","token outside exact GitHub REST")
    # The first --disable ignores ambient .curlrc. No automatic redirects,
    # credentials in argv, or inherited provider/proxy token environment.
    cmd=["curl","--disable","--fail","--silent","--show-error","--proto","=https","--proto-redir","=https","--max-time","120","--max-filesize",str(limit),"--write-out","%{http_code}"]
    if headers is not None:cmd+=["--header","@-"]
    if header_path is not None:cmd+=["--dump-header",str(header_path)]
    env={k:v for k,v in os.environ.items() if k.upper() not in ("GH_TOKEN","GITHUB_TOKEN","GH_DEBUG","DEBUG","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","NO_PROXY")}
    try:
        r=subprocess.run(cmd+[url,"-o",str(dest)],input=headers,env=env,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=130,check=False)
    except (OSError,subprocess.TimeoutExpired):raise ValueError("fixed transfer unavailable") from None
    require(r.returncode==0 and r.stdout in (b"200",b"301",b"302",b"303",b"307",b"308"),"fixed transfer failed")
    require(dest.exists() and dest.stat().st_size<=limit,"bounded transfer size exceeded")
    return int(r.stdout)

def api(path):
    require(not any(x in path for x in ("..","\\","\n","\r")),"foreign API route")
    with tempfile.TemporaryDirectory(prefix="v4-meta-",dir=os.environ["RUNNER_TEMP"]) as tmp:
        dest=Path(tmp)/"metadata"
        require(fixed_curl("https://api.github.com/repos/"+REPO+"/"+path,"api",dest,2*1024*1024,bearer(os.environ["GH_TOKEN"]))==200,"unexpected API redirect")
        return json.loads(dest.read_bytes())

def artifact_bytes(aid,limit):
    with tempfile.TemporaryDirectory(prefix="v4-artifact-",dir=os.environ["RUNNER_TEMP"]) as tmp:
        dest=Path(tmp)/"asset";head=Path(tmp)/"headers"
        code=fixed_curl(f"https://api.github.com/repos/{REPO}/actions/artifacts/{aid}/zip","api",dest,limit,bearer(os.environ["GH_TOKEN"]),head)
        if code==302:
            url=redirect_location(head.read_bytes(),"artifact")
            dest.unlink()
            require(fixed_curl(url,"artifact",dest,limit)==200,"signed artifact redirect refused")
        else:require(code==200,"unexpected artifact response")
        return dest.read_bytes()

def public_release_bytes(url,limit):
    with tempfile.TemporaryDirectory(prefix="v4-release-",dir=os.environ["RUNNER_TEMP"]) as tmp:
        dest=Path(tmp)/"asset";head=Path(tmp)/"headers"
        for _ in range(5):
            code=fixed_curl(url,"release",dest,limit,header_path=head)
            if code==200:return dest.read_bytes()
            url=redirect_location(head.read_bytes(),"release",allowed_codes=(301,302,303,307,308))
            dest.unlink();head.unlink()
        raise ValueError("too many public release redirects")

def guard(root):
    env=os.environ
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")=="macOS" and env.get("RUNNER_ARCH")=="ARM64" and platform.machine()=="arm64" and sys.platform=="darwin","actual Apple Silicon hosted consumer required")
    require(env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==BRANCH and env.get("GITHUB_WORKFLOW_REF")==REPO+"/.github/workflows/push-preview.yml@"+BRANCH,"wrong exact consumer scope")
    expected=env.get("GE_COEXIST_SOURCE","");tree=env.get("GE_COEXIST_TREE","")
    require(expected==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA")==command("git","rev-parse","HEAD",text=True).strip() and tree==command("git","rev-parse","HEAD^{tree}",text=True).strip(),"unreviewed source/tree")
    require(command("git","rev-parse",V4_SOURCE+"^{tree}",text=True).strip()==V4_TREE and command("git","merge-base","HEAD",V4_SOURCE,text=True).strip()==V4_SOURCE,"wrong V4 ancestor")
    allowed=[".github/scripts/refactor-preview-v4-arm-consumer.py",".github/scripts/refactor-preview-v4-arm-inputs.py",".github/scripts/refactor-preview-v4-arm-test.py",".github/scripts/refactor-preview-v4-arm-ui.swift",".github/workflows/push-preview.yml","docs/preview/refactor-preview-v4-arm-coexistence.md"]
    changes=command("git","diff","--no-renames","--name-only","-z",V4_SOURCE,"HEAD",text=True).split("\0")
    require(sorted(x for x in changes if x)==sorted(allowed),"unexpected consumer source delta")
    require(command("git","status","--porcelain","--untracked-files=no",text=True).strip()=="","modified tracked consumer checkout")
    require(command("uname","-m",text=True).strip()=="arm64" and command("sysctl","-n","hw.optional.arm64",text=True).strip()=="1","actual ARM hardware required")
    temp=Path(env["RUNNER_TEMP"]).resolve(strict=True);require(root.parent==temp and root.name.startswith("ge-v4-arm-coexistence-") and root.resolve()==root and not root.is_symlink(),"unsafe test root")
    require(os.getuid()!=0,"non-root disposable profile required")

def member(raw,basename,expected):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos=z.infolist()
        require(len(infos)==expected and sum(i.file_size for i in infos)<120*1024*1024 and z.testzip() is None,"zip members/CRC invalid")
        names=[]
        for i in infos:
            p=PurePosixPath(i.filename);mode=i.external_attr>>16
            require(not i.is_dir() and not p.is_absolute() and ".." not in p.parts and "\\" not in i.filename and p.as_posix()==i.filename and not stat.S_ISLNK(mode),"unsafe zip member")
            names.append(p.name)
        require(len(set(names))==len(names) and names.count(basename)==1,"ambiguous zip basename")
        return z.read(infos[names.index(basename)])

def fetch_artifact(pin,zip_pin):
    aid,size,digest=zip_pin
    r=api(f"actions/runs/{pin['run']}");j=api(f"actions/jobs/{pin['job']}");c=api("git/commits/"+pin["source"])
    require(r["id"]==pin["run"] and r["run_attempt"]==1 and r["repository"]["id"]==REPO_ID and r["head_repository"]["id"]==REPO_ID and r["status"]=="completed" and r["conclusion"]=="success" and r["head_sha"]==pin["source"] and r["head_branch"]==pin["branch"] and r["event"]=="workflow_dispatch" and r["path"].split("@")[0]==".github/workflows/push-preview.yml","wrong producer run")
    require(j["id"]==pin["job"] and j["run_id"]==pin["run"] and j["run_attempt"]==1 and j["head_sha"]==pin["source"] and j["status"]=="completed" and j["conclusion"]=="success","wrong producer job")
    require(c["sha"]==pin["source"] and c["tree"]["sha"]==pin["tree"],"wrong producer source/tree")
    a=api(f"actions/artifacts/{aid}");w=a["workflow_run"]
    require(a["id"]==aid and a["expired"] is False and a["size_in_bytes"]==size and a["digest"]=="sha256:"+digest and w["id"]==pin["run"] and w["repository_id"]==REPO_ID and w["head_sha"]==pin["source"],"unexpected actual artifact")
    raw=artifact_bytes(aid,size)
    pinned(raw,size,digest);return raw,{"run":pin["run"],"job":pin["job"],"artifact":aid,"source":pin["source"],"tree":pin["tree"],"rawBytes":len(raw),"rawSha256":sha(raw),"jobConclusion":j["conclusion"],"runConclusion":r["conclusion"]}

def write(path,raw):
    with path.open("xb") as f:f.write(raw)

def stage(root):
    guard(root);require(not root.exists(),"nonfresh inputs");require(bool(os.environ.get("GH_TOKEN")),"explicit read-only artifact token required")
    os.umask(0o077);observed=[]
    root.mkdir(mode=0o700);st=root/"stable";st.mkdir(mode=0o700)
    release=api("releases/tags/fork-v0.15.111")
    require(release["id"]==RELEASE and release["target_commitish"]==STABLE_SOURCE and release["tag_name"]=="fork-v0.15.111" and not release["draft"],"wrong published stable")
    for name,(aid,size,digest) in STABLE.items():
        matches=[a for a in release["assets"] if a["id"]==aid]
        require(len(matches)==1 and matches[0]["name"]==name and matches[0]["size"]==size and matches[0]["digest"]=="sha256:"+digest,"wrong released stable asset")
        url="https://github.com/"+REPO+"/releases/download/fork-v0.15.111/"+name
        raw=public_release_bytes(url,size)
        pinned(raw,size,digest);write(st/name,raw);observed.append({"release":RELEASE,"source":STABLE_SOURCE,"asset":aid,"name":name,"rawBytes":len(raw),"rawSha256":sha(raw)})
    build=json.loads((st/"BUILD.json").read_text());require(build["commit"]==STABLE_SOURCE and build["version"]=="0.15.111","wrong stable BUILD identity")
    require(all(build["files"][n]==d for n,(_,_,d) in STABLE.items() if n!="BUILD.json"),"stable BUILD digest mismatch")
    for version,pin,n in (("v3",V3,3),("v4",V4,5)):
        raw,proof=fetch_artifact(pin,pin["zip"]);name,size,digest=pin["dmg"];dmg=member(raw,name,n);pinned(dmg,size,digest);observed.append({**proof,"innerDmgSha256":sha(dmg),"innerDmgBytes":len(dmg),"crcVerified":True})
        p=root/version;p.mkdir(mode=0o700);write(p/name,dmg)
    sample_raw,proof=fetch_artifact(V4,SAMPLES);sample=member(sample_raw,"giteverything-refactor-v4-examples.zip",2);pinned(sample,*INNER_SAMPLES);observed.append({**proof,"innerSampleSha256":sha(sample),"innerSampleBytes":len(sample),"crcVerified":True})
    samples=root/"samples";samples.mkdir(mode=0o700)
    with zipfile.ZipFile(io.BytesIO(sample)) as z:
        names=z.namelist();require(len(names)==len(set(names))==7 and z.testzip() is None,"sample CRC/roster")
        for i in z.infolist():
            p=PurePosixPath(i.filename);require(not i.is_dir() and not p.is_absolute() and ".." not in p.parts and "\\" not in i.filename and p.as_posix()==i.filename and not stat.S_ISLNK(i.external_attr>>16) and i.file_size<=65536,"bad sample entry")
            target=samples.joinpath(*p.parts);target.parent.mkdir(parents=True,exist_ok=True,mode=0o700);data=z.read(i)
            if target.name=="manifest.json":
                m=json.loads(data);require(m["runtime"]=={"kind":"declarative"} and m["permissions"]==[] and m["activationEvents"]==[],"nondeclarative sample")
            write(target,data)
    write(root/"sealed-inputs.json",json.dumps({"stable":STABLE,"v3":V3,"v4":V4,"samples":SAMPLES,"observed":observed,"scope":"pinned package bytes only; actual consumer pending"},indent=2).encode())
if __name__=="__main__":
    if len(sys.argv)!=2:raise SystemExit("exact sealed input root required")
    stage(Path(sys.argv[1]))
