"""Supplemental actual published pair cryptographic negative checks only.

No execution of payloads, package creation, updater network redirection, or
formal GE-NAT-005 admission. Reuses independently pinned producer archives
or the already downloaded exact signed pair in its existing hosted consumer.
"""
import base64,hashlib,importlib.util,json,os,pathlib,stat,subprocess,sys,zipfile
P=pathlib.Path
ROOT=P(__file__).resolve().parent.parent
HERE=ROOT/"scripts"
spec=importlib.util.spec_from_file_location("offline",HERE/"e2e-offline-updater-signatures.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
PRODUCERS={
 "linux":(17972805481,212510138,"5f4ba909246a5016228f1709475a6ae87268d5e2069914f487e914eef467471f"),
 "windows":(17971993640,41310084,"b8f6f39979b09aacf7b6712339407bc8b27752ab1bdc99f6c82e50e8f80f8af1"),
 "macos":(17972436745,109381455,"336daf16c14e0f3cec5f277c7e7d7baa29e8d472e6bc1b420918e542ded2ac97"),
}
JOBS={"linux":161099105427,"windows":161099105479,"macos":161099105469}
KEY_SHA="804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91"
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def filebytes(p,limit):
    need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)(),"nonregular exact input")
    st=p.stat();need(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and 0<st.st_size<=limit,"wrong exact input size")
    return p.read_bytes()
def inputs(platform):
    def canonical(name,limit):
        actual=filebytes(ROOT/name,2*limit)
        raw=subprocess.check_output(["git","-C",str(ROOT),"cat-file","blob","HEAD:"+name],timeout=15)
        need(0<len(raw)<=limit and b"\r" not in raw and (actual==raw or os.name=="nt" and actual==raw.replace(b"\n",b"\r\n")),"wrong exact reviewed pin checkout")
        return raw
    public=canonical("test/e2e/packaged/fork-updater-public-key.b64",8192)
    pins=canonical("test/e2e/packaged/releases.json",1024*1024)
    need(sha(public)==KEY_SHA and sha(pins)==m.RELEASE_PINS_SHA256,"wrong exactly reviewed public key/release pin bytes")
    return public,json.loads(pins)
def verify(platform,reader,provenance):
    public,pins=inputs(platform);asset=m.SLOTS[platform][0];versions=("0.15.110","0.15.111")
    payload={};signatures={};assetrows=[]
    for ver,pin in zip(versions,(pins["previous"],pins["baseline"])):
        need(pin["version"]==ver,"wrong version pin")
        expected={a["name"]:a for a in pin["assets"]}
        for name in ("BUILD.json","fork-stable.json",asset,asset+".sig"):
            row=expected[name];data=reader(ver+"/"+name,row["bytes"])
            need(len(data)==row["bytes"] and "sha256:"+sha(data)==row["digest"],"wrong exact released asset bytes "+name)
            if name==asset:payload[ver]=data
            if name==asset+".sig":signatures[ver]=data
            if name=="fork-stable.json":manifest=json.loads(data)
        for slot in m.SLOTS[platform][1]:
            # Existing published manifest must agree byte-for-byte with its
            # pinned sidecar on every supported slot for this platform.
            need(manifest["platforms"][slot]["signature"].strip().encode()==signatures[ver].strip(),"published manifest signature sidecar mismatch")
        result=m.verify_bytes(payload[ver],signatures[ver],public,fingerprint=m.FORK_KEY_SHA256,version=ver,installed="0.15.110" if ver=="0.15.111" else None)
        need(result["payloadSignatureVerified"] is True and result["trustedCommentSignatureVerified"] is True and result["signedVersion"]==ver,"actual signature not verified")
        assetrows.append({"version":ver,"payloadSha256":sha(payload[ver]),"signatureSha256":sha(signatures[ver]),"manifestMatchesAllPlatformSlots":True,"payloadSignatureVerified":True,"trustedCommentSignatureVerified":True})
    old,new=versions;data=payload[new];sig=signatures[new];lines=base64.b64decode(sig.strip(),validate=True).splitlines()
    need(len(lines)==4 and b"version:0.15.111" in lines[2],"wrong exact trusted version")
    def alter(index,position):
        copy=list(lines);raw=bytearray(base64.b64decode(copy[index],validate=True));raw[position]^=1;copy[index]=base64.b64encode(raw)
        return base64.b64encode(b"\n".join(copy))
    modified_comment=list(lines);modified_comment[2]=modified_comment[2].replace(b"version:0.15.111",b"version:0.15.112",1)
    negatives=[
        ("modified-actual-payload",bytes([data[0]^1])+data[1:],sig,new,old),
        ("modified-actual-payload-signature",data,alter(1,-1),new,old),
        ("modified-actual-trusted-comment-signature",data,alter(3,0),new,old),
        ("modified-actual-signed-version-comment",data,base64.b64encode(b"\n".join(modified_comment)),"0.15.112",old),
        ("swapped-actual-sidecar",data,signatures[old],new,old),
        ("mismatched-requested-version",data,sig,"0.15.112",old),
        ("signed-downgrade-rejected-offline",payload[old],signatures[old],old,new),
        ("same-version-rejected-offline",data,sig,new,new),
    ]
    rows=[]
    for label,body,signature,version,installed in negatives:
        try:m.verify_bytes(body,signature,public,fingerprint=m.FORK_KEY_SHA256,version=version,installed=installed)
        except ValueError:rows.append({"check":label,"rejected":True})
        else:raise ValueError("actual negative signature accepted: "+label)
    return {"schemaVersion":1,"platform":platform,"functionalCase":"GE-NAT-005","scope":"offline independent cryptographic checks on actual signed released bytes; not in-app Updater","provenance":provenance,"positive":assetrows,"negative":rows,"actualUpdaterExecuted":False,"tamperedPayloadExecuted":False,"caseAdmitted":False,"baselineAdmission":False}
def archive(platform,path):
    ident,size,digest=PRODUCERS[platform];need(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink() and path.stat().st_size==size,"wrong exact producer ZIP size/path")
    with path.open("rb") as f:need(hashlib.file_digest(f,"sha256").hexdigest()==digest,"wrong exact producer ZIP digest")
    with zipfile.ZipFile(path) as z:
        names=z.namelist();asset=m.SLOTS[platform][0]
        expected={v+"/"+n for v in ("0.15.110","0.15.111") for n in ("BUILD.json","fork-stable.json",asset,asset+".sig")}|{"download.json","source-identity.json","transfer-manifest.json","updater-signature-verification.json"}
        need(len(names)==len(expected) and set(names)==expected and z.testzip() is None,"wrong exact ZIP roster or CRC")
        def read(name,size):
            need(z.getinfo(name).file_size==size,"wrong exact ZIP member size")
            return z.read(name)
        return verify(platform,read,{"kind":"pinned-prior-producer-zip","run":52100149088,"artifactId":ident,"bytes":size,"sha256":digest,"crcEntries":len(names)})
def directory(platform,root):
    env=os.environ
    need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("RUNNER_OS")=={"linux":"Linux","windows":"Windows","macos":"macOS"}[platform],"not actual hosted consumer")
    parent=P(env["RUNNER_TEMP"]).resolve(strict=True);need(root==parent/"ge-packaged-input" and root.resolve(strict=True)==root,"wrong exact hosted input root")
    def read(name,size):
        return filebytes(root/name,size)
    ident,size,digest=PRODUCERS[platform]
    out=P(env["GE_E2E_OUTPUT_DIR"]);need(out==parent/f"ge-packaged-{platform}-evidence" and out.resolve(strict=True)==out,"wrong exact hosted evidence root")
    provenance=json.loads(filebytes(out/"producer-artifact-provenance.json",1024*1024))
    producer=provenance["producer"];ctx=provenance["context"]
    need(provenance["platform"]==platform and provenance["consumerSignatureReverified"] is True and provenance["caseResultsReused"] is False and provenance["reusePolicy"]=="immutable-published-release-prior-producer-v1" and provenance["producerContext"]["run"]==52100149088 and provenance["producerContext"]["attempt"]==1 and provenance["producerContext"]["ref"]=="refs/heads/test/e2e-signed-package-pilot" and producer["artifactId"]==ident and producer["jobId"]==JOBS[platform] and producer["metadataSize"]==size and producer["sha256"]==digest and producer["conclusion"]=="success" and ctx["source"]==ctx["head"]==env["GITHUB_SHA"] and ctx["run"]==int(env["GITHUB_RUN_ID"]) and ctx["attempt"]==int(env["GITHUB_RUN_ATTEMPT"]) and ctx["ref"]==env["GITHUB_REF"]=="refs/heads/test/e2e-signed-delivery-perf" and ctx["profile"]=="daily" and provenance["tree"]==subprocess.check_output(["git","-C",str(ROOT),"rev-parse","HEAD^{tree}"],text=True,timeout=15).strip(),"wrong same-job exact prior producer receipt")
    return verify(platform,read,{"kind":"same-job-pinned-released-pair","sourceSha":env["GITHUB_SHA"],"run":env["GITHUB_RUN_ID"],"attempt":env["GITHUB_RUN_ATTEMPT"],"priorProducer":{"run":52100149088,"artifactId":ident,"bytes":size,"sha256":digest}})
if __name__=="__main__":
    need(len(sys.argv)==4 and sys.argv[1] in ("--archive","--directory") and sys.argv[2] in PRODUCERS,"exact mode platform path required")
    print(json.dumps((archive if sys.argv[1]=="--archive" else directory)(sys.argv[2],P(sys.argv[3]).resolve(strict=True)),sort_keys=True))
