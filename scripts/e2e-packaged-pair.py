#!/usr/bin/env python3
"""Fail-closed package pair reader for unchanged frozen and product-PR runners."""
import hashlib
import json
import os
import pathlib
import re
import sys

NAMES={
    "linux":"GitDesktop-Flowforever-linux-x86_64.AppImage",
    "windows":"GitDesktop-Flowforever-windows-x86_64.exe",
    "macos":"GitDesktop-Flowforever-macos-universal.dmg",
}
OLD="0.15.111"
CANDIDATE="0.15.112"

def require(value):
    if not value:
        raise ValueError("Invalid verified package pair")

def sha(file):
    require(file.is_file() and not file.is_symlink())
    h=hashlib.sha256()
    with file.open("rb") as f:
        for block in iter(lambda:f.read(1024*1024), b""):
            h.update(block)
    return h.hexdigest()

POST365_BASE="a005f610b14ff1d3afe0f501bdf67b56d5bc3951"
POST365_POLICY="post365-exact-current-test-maintenance-package-reuse"
POST365_SOURCE=dict(sourceSha="dd4289fac3b111c38632e111d16d74f0f466e07e",sourceTree="67909d9214391424c2f5fffd7ec6cc2a0d32262c",baseSha="f47453c72a499c6abba8c74979ade7cf51e90cc8",headSha="8b3dd0e84426b51929d914abd39e8bdbdba8d50a",prNumber=365,runId="52312487471",attempt="1")
# Exact #365 successful consumer receipts, independently replayed against raw archive bytes.
POST365_RECEIPTS={'linux': {'producerJobId': 161786301765,
           'artifact': {'artifactId': 18057457526,
                        'name': 'unpublished-pr-candidate-linux-52312487471-attempt-1',
                        'metadataSize': 105630909,
                        'sha256': 'fde12e3e14c82446a7e248f1b61939898aa93160f2399ad30ea0a122270a0305'},
           'consumer': {'artifactId': 18058670829,
                        'name': 'e2e-packaged-linux-52312487471-attempt-1',
                        'metadataSize': 905172,
                        'sha256': '6d370315aac4d3e6f251df7ec350ae510933ae0484758138eac15ade5ac30891'},
           'checks': 3,
           'priorPairSha256': 'dee26dbde0d41e7d8c9acc483afce20637db23976d91abbed071c92d519af008',
           'candidateAsset': {'name': 'GitDesktop-Flowforever-linux-x86_64.AppImage',
                              'bytes': 106306040,
                              'sha256': 'e782dc6be50a31ba26f6eeb4d7afe6c17462fde8b219efd172cc7ec4203093b7',
                              'signatureSha256': '1493387a472a238225608343bf0e4962291a7f35b42cccb7d13f8305cc0125e4'},
           'oldAsset': {'name': 'GitDesktop-Flowforever-linux-x86_64.AppImage',
                        'bytes': 106289656,
                        'sha256': 'cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2',
                        'signatureSha256': 'cf6850fb560314c9fff2af8b94bf66f33938469fb6746c2b171c5f8a7c4b0f0f'},
           'signing': {'oldStableSignatureVerified': True,
                       'ephemeralCandidateSignatureVerified': True,
                       'candidatePublicKeySha256': '52ef6158fce5263373fd8584686c38b077069e09ab63297ee886ab7dc15e9879',
                       'candidateConfigSha256': '9cd5b731be4c438799eb8f09794948df57da7b565b6188dacf9996949e4cbc59'}},
 'windows': {'producerJobId': 161786301376,
             'artifact': {'artifactId': 18058042962,
                          'name': 'unpublished-pr-candidate-windows-52312487471-attempt-1',
                          'metadataSize': 20643267,
                          'sha256': '39233fc9d0c64e2ae7447074ce9d2a277bd6be3665e76831a1542e70c76cc5a5'},
             'consumer': {'artifactId': 18057629043,
                          'name': 'e2e-packaged-windows-52312487471-attempt-1',
                          'metadataSize': 131433,
                          'sha256': '777dd4eca97b7e36e3d7d0826756f44c5b58d05c446ff77dfdca4ac509633c5d'},
             'checks': 5,
             'priorPairSha256': '6d179b0572bd4174d20d8fb62d31b47233508c913fce88e6c88fc18859db4b42',
             'candidateAsset': {'name': 'GitDesktop-Flowforever-windows-x86_64.exe',
                                'bytes': 20653187,
                                'sha256': 'a095bf7e6e9bfcc2ff794808b706de090201ce15951497ddf20dc4ed549b9ec5',
                                'signatureSha256': '175e05b85bc0c695353e1756ec93c72594e2aed93d8ffaee8e9cdf11f0d5533f'},
             'oldAsset': {'name': 'GitDesktop-Flowforever-windows-x86_64.exe',
                          'bytes': 20805855,
                          'sha256': 'c2a39084d1592c0a514ec2c2b710b895c1e2caebdc625547d8ee2e2bde3325ea',
                          'signatureSha256': '9b1d66612625faa2424b065d4bb4cfe8ede7c10f086f4fc18dedf4a4c2608719'},
             'signing': {'oldStableSignatureVerified': True,
                         'ephemeralCandidateSignatureVerified': True,
                         'candidatePublicKeySha256': '502a969aeccd5aa15e63cb6af836b8151c1b42dbfeed30781513d3d45060ee72',
                         'candidateConfigSha256': '95a50a4dc3a8e58bab64e6445275f68e98ca3996c1e957402181f3e0cc2ed2df'}},
 'macos': {'producerJobId': 161786301664,
           'artifact': {'artifactId': 18063695826,
                        'name': 'unpublished-pr-candidate-macos-52312487471-attempt-1',
                        'metadataSize': 54452350,
                        'sha256': 'ad74acf334a0f4a03f2a461b4d8c6f238ecd7a3afe7bcb10bd175123434a1590'},
           'consumer': {'artifactId': 18062222652,
                        'name': 'e2e-packaged-macos-52312487471-attempt-1',
                        'metadataSize': 345721,
                        'sha256': 'e074b7ec4194f4c467f6917f1e7f3899845ac57fbf17d180625ee6175deeacfd'},
           'checks': 3,
           'priorPairSha256': '4c14669f6f5703ad524eb140bfa88978c1507b87f01b3963b5658e20f15dc728',
           'candidateAsset': {'name': 'GitDesktop-Flowforever-macos-universal.dmg',
                              'bytes': 54888635,
                              'sha256': '6b02f4444de341b05b233f2d213d4944499f7062ffa304e4696b944043eff3ea',
                              'signatureSha256': '64f2938823945c1f83aa492191b5296f28b95acd29af2f5293b833b9972babf4'},
           'oldAsset': {'name': 'GitDesktop-Flowforever-macos-universal.dmg',
                        'bytes': 54890104,
                        'sha256': '5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83',
                        'signatureSha256': '0f3714a9b6b5871f3930148d3800e79395333f583cdd61c6b400c35e6f6d026c'},
           'signing': {'oldStableSignatureVerified': True,
                       'ephemeralCandidateSignatureVerified': True,
                       'candidatePublicKeySha256': '15a3deebba4c3746b06e6bf28675a830108ad2a0857a6a7511bbe25376165689',
                       'candidateConfigSha256': '32eeb4c6c972eec60922e9955b94a2b05d900fc01a07e84e8e9688c0a895f48e'}}}

def verify_post365_reuse(d,r,platform):
    pin=POST365_RECEIPTS[platform]
    require(d["baseSha"]==POST365_BASE and d["prNumber"]>365 and d["job"]=="packaged-"+platform)
    require(all(type(r[k]) is int for k in ("producerRunId","producerAttempt","producerJobId")) and r["producerRunId"]==int(POST365_SOURCE["runId"]) and r["producerAttempt"]==1 and r["producerHeadSha"]==POST365_SOURCE["headSha"] and r["producerSourceSha"]==POST365_SOURCE["sourceSha"] and r["producerSourceTree"]==POST365_SOURCE["sourceTree"])
    require(r["producerJobId"]==pin["producerJobId"] and r["artifact"]==pin["artifact"] and r["priorPairSha256"]==pin["priorPairSha256"])
    require(d["candidateAsset"]==pin["candidateAsset"] and d["oldAsset"]==pin["oldAsset"] and d["signing"]==pin["signing"] and r["priorCandidateAsset"]==pin["candidateAsset"])
    c=r["priorConsumer"]
    require(c["historicalOnly"] is True and type(c["checks"]) is int and type(c["source"]["prNumber"]) is int)
    require(c==dict(historicalOnly=True,source={**POST365_SOURCE,"job":d["job"]},artifact=pin["consumer"],checks=pin["checks"],originalProducer=pin["artifact"],candidateAsset=pin["candidateAsset"]))

def read_pair(root, platform, env=os.environ, verify_files=True):
    root=pathlib.Path(root)
    require(platform in NAMES and root.is_dir() and not root.is_symlink())
    route=env.get("GE_PACKAGED_ROUTE")
    if route=="published-smoke":
        # Separate public version pair; never classify as frozen or PR candidate.
        import runpy
        helper=runpy.run_path(str(pathlib.Path(__file__).with_name("e2e-published-smoke.py")))
        return helper["read_pair"](root,platform,env,verify_files)
    require(route in ("frozen","candidate"))
    descriptor=root/"pr-candidate-pair.json"
    if not descriptor.exists():
        require(route=="frozen" and not descriptor.is_symlink())
        require(all((root/v).is_dir() and not (root/v).is_symlink() for v in ("0.15.110","0.15.111")))
        return {"oldVersion":"0.15.110","candidateVersion":"0.15.111","layer":"packaged","candidate":False}
    require(route=="candidate" and descriptor.is_file() and not descriptor.is_symlink())
    d=json.loads(descriptor.read_text(encoding="utf-8"))
    require(set(d)-{"reuse"}=={"schemaVersion","sourceSha","sourceTree","baseSha","headSha","prNumber","job","runId","attempt","oldVersion","oldSourceSha","oldReleaseTag","candidateVersion","channel","releaseVerified","stableUpdaterContinuity","caseAdmitted","platform","oldAsset","candidateAsset","signing"})
    require(d["job"]=="packaged-"+platform and env.get("GITHUB_JOB")==d["job"])
    require(d["schemaVersion"]==1 and d["platform"]==platform and d["channel"]=="unpublished-disposable-pr-candidate")
    require(d["oldVersion"]==OLD and d["candidateVersion"]==CANDIDATE and d["oldSourceSha"]=="12e765ef63790bd41900bcd0164e088ae2a8b520" and d["oldReleaseTag"]=="fork-v"+OLD)
    require(all(d[k] is False for k in ("releaseVerified","stableUpdaterContinuity","caseAdmitted")))
    require(env.get("GITHUB_EVENT_NAME")=="pull_request" and env.get("GITHUB_SHA")==d["sourceSha"] and env.get("GITHUB_RUN_ID")==d["runId"] and env.get("GITHUB_RUN_ATTEMPT")==d["attempt"])
    require(env.get("GITHUB_ACTIONS")=="true" or env.get("GE_PACKAGED_CONTAINER")=="offline-fixture")
    require(all(re.fullmatch(r"[0-9a-f]{40}",d[k]) for k in ("sourceSha","sourceTree","baseSha","headSha")))
    require(type(d["prNumber"]) is int and d["prNumber"]>0)
    require(all(re.fullmatch(r"[1-9]\d*",d[k]) for k in ("runId","attempt")))
    sign=d["signing"]
    require(set(sign)=={"oldStableSignatureVerified","ephemeralCandidateSignatureVerified","candidatePublicKeySha256","candidateConfigSha256"})
    require(sign["oldStableSignatureVerified"] is True and sign["ephemeralCandidateSignatureVerified"] is True)
    require(all(re.fullmatch(r"[0-9a-f]{64}",sign[k]) for k in ("candidatePublicKeySha256","candidateConfigSha256")))
    require(set(p.name for p in root.iterdir())=={OLD,CANDIDATE,descriptor.name})
    for version,key,expected in [(OLD,"oldAsset",{"BUILD.json","fork-stable.json",NAMES[platform],NAMES[platform]+".sig"}),(CANDIDATE,"candidateAsset",{NAMES[platform],NAMES[platform]+".sig"})]:
        asset=d[key]
        require(set(asset)=={"name","bytes","sha256","signatureSha256"} and asset["name"]==NAMES[platform])
        require(type(asset["bytes"]) is int and 0<asset["bytes"]<=200*1024*1024)
        require(all(re.fullmatch(r"[0-9a-f]{64}",asset[k]) for k in ("sha256","signatureSha256")))
        folder=root/version
        require(folder.is_dir() and not folder.is_symlink() and set(p.name for p in folder.iterdir())==expected)
        file=folder/NAMES[platform]
        if verify_files:
            require(file.stat().st_size==asset["bytes"] and sha(file)==asset["sha256"] and sha(file.with_name(file.name+".sig"))==asset["signatureSha256"])
    require(d["oldAsset"]["sha256"]!=d["candidateAsset"]["sha256"])
    if "reuse" in d:
        r=d["reuse"];post365=r["policy"]==POST365_POLICY;post363=r["policy"]=="post363-exact-evidence-maintenance-package-reuse";post362=r["policy"]=="post362-exact-evidence-only-package-reuse";exact362=d["prNumber"]==362 or post362 or post363
        require(r["schemaVersion"]==1 and r["policy"]==(POST365_POLICY if post365 else "post363-exact-evidence-maintenance-package-reuse" if post363 else "post362-exact-evidence-only-package-reuse" if post362 else "pr362-exact-registry-only-package-reuse" if exact362 else "app008-one-time-reviewed-test-only-package-reuse"))
        require(all(r[k] is False for k in ("caseResultsReused","releaseVerified","stableUpdaterContinuity","caseAdmitted")))
        if post365:
            verify_post365_reuse(d,r,platform)
        elif exact362:
            require(d["baseSha"]==("fbfb7e081b4f180fd20bb7cbbcc634606b1d193e" if post363 else "a3561f64e70c341bf88a2aac978aeb42d7605a43" if post362 else "e40b43774b5e29bbb8bbe375f2233ae5c8b0d407") and r["producerRunId"]==52231993987 and r["producerAttempt"]==1 and r["producerHeadSha"]=="e9a6eae19148210d71484924103cb2207b781aba" and r["producerSourceSha"]=="a4950a69748e15c73456f00a23b914665841f478" and r["producerSourceTree"]=="0ce2cd6ac7eca731eb6bb7ee5d810c0f71fffc7d" and r["producerJobId"]=={"linux":161521733709,"windows":161521733810,"macos":161521733430}[platform])
            if post363:
                require(d["prNumber"]>363)
                pins={"linux":(18033922535,908881,"d7122c823e182bc72a8d1369af09c6dd0bf1fb2f766122481b98bf68658b9c10",3),"windows":(18034665929,135139,"68eacf5c212e047be66019eed7fdd5b65a3aa148894343ebb29ce9380db3ffc4",5),"macos":(18034641610,349403,"5e0aa86f2d1dcad6d0245c5f2adfa5bd16c94cc8c2ec2b4a1ffb67bc81704c69",3)}
                aid,size,digest,checks=pins[platform];c=r["priorConsumer"]
                require(c["historicalOnly"] is True and c["source"]==dict(sourceSha="4394dcf30003e019e0db1381c0a5b6656e751708",sourceTree="dc64ebc7c64ddebf52e99417c72a8111e4c700fc",baseSha="a3561f64e70c341bf88a2aac978aeb42d7605a43",headSha="c0f607f9b99e47c531635338a90ab20cd0de520a",prNumber=363,job=d["job"],runId="52256519069",attempt="1") and c["artifact"]==dict(artifactId=aid,name=f"e2e-packaged-{platform}-52256519069-attempt-1",metadataSize=size,sha256=digest) and c["checks"]==checks and c["originalProducer"]==r["artifact"] and c["candidateAsset"]==d["candidateAsset"])
            elif post362:
                require(d["prNumber"]>362)
                pins={"linux":(18027313510,908601,"b55ed5eeb4d677248f30f747d7d7ba7f996e21ce833790a6daeb7579b5443df2",3),"windows":(18029125142,134895,"d2f6e77214f797a87c42438f9c04eb554f415ceae307706553430e976f6fb0b2",5),"macos":(18027578242,349152,"60fd86a5b7f465c6f92555480b54534fefc2df4a9dcd3d515bb5c5ab149f9e13",3)}
                aid,size,digest,checks=pins[platform];c=r["priorConsumer"]
                require(c["historicalOnly"] is True and c["source"]==dict(sourceSha="2d53053ba0bdbe854672c90ebbab764c08e2a156",sourceTree="09f3b9acbc0baef3ed18b2f5372e6be21d558124",baseSha="e40b43774b5e29bbb8bbe375f2233ae5c8b0d407",headSha="b128e0c18b5e99b34fa8a4d46c9d229a7c37424e",prNumber=362,job=d["job"],runId="52241484497",attempt="1") and c["artifact"]==dict(artifactId=aid,name=f"e2e-packaged-{platform}-52241484497-attempt-1",metadataSize=size,sha256=digest) and c["checks"]==checks and c["originalProducer"]==r["artifact"] and c["candidateAsset"]==d["candidateAsset"])
            else:
                c=r["priorConsumer"];require(c["historicalOnly"] is True and c["source"]["sourceSha"]==r["producerSourceSha"] and c["source"]["sourceTree"]==r["producerSourceTree"] and c["source"]["headSha"]==r["producerHeadSha"] and c["source"]["prNumber"]==362 and c["source"]["runId"]==str(r["producerRunId"]) and c["source"]["job"]==d["job"] and c["candidateAsset"]==d["candidateAsset"] and c["checks"]=={"linux":3,"windows":5,"macos":3}[platform])
        elif platform=="windows":
            require(r["producerRunId"]==52208398567 and r["producerAttempt"]==1 and r["producerHeadSha"]=="1dc32350738ca6a5efb70c37d0d753667d3050ff" and r["producerSourceSha"]=="3e385ccdef7094418c2518fb5097ca748fd3c6c9" and r["producerSourceTree"]=="21e6b8cb8d83c807bab1b715fe9adca2b543dfeb" and r["producerJobId"]==161446206906)
        else:
            require(r["producerRunId"]==52197058340 and r["producerAttempt"]==1 and r["producerHeadSha"]=="e67ab2349170c10a9049424233d9ece4e37f7f87" and r["producerSourceSha"]=="ba9895a524c25c852cc09047cfa30893b2bad903" and r["producerSourceTree"]=="26db3b2a10e62a2629b239527f8abec7d1bab5ae")
            require(platform in ("linux","macos") and r["producerJobId"]=={"linux":161409889925,"macos":161409890354}[platform])
        require(r["producerSourceSha"]!=d["sourceSha"] and r["priorCandidateAsset"]==d["candidateAsset"])
        require(re.fullmatch(r"[0-9a-f]{64}",r["priorPairSha256"]))
        now=r["currentSource"]
        require(all(now[k]==d[k] for k in ("sourceSha","sourceTree","headSha","baseSha","prNumber","job","runId","attempt")))
        require(re.fullmatch(r"[0-9a-f]{64}",now["inputFingerprint"]) and now["inputFingerprint"]==now["priorInputFingerprint"])
    return {"oldVersion":OLD,"candidateVersion":CANDIDATE,"layer":"packaged-pr-candidate","candidate":True,"pair":d}

def main():
    require(len(sys.argv)==3)
    print(json.dumps(read_pair(sys.argv[1],sys.argv[2])))
if __name__=="__main__":
    main()
