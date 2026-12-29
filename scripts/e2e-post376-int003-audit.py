"""Exact one-cell historical INT003 Linux join; no new product execution."""
import hashlib,importlib.util,json,pathlib,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="5108d272ac14c80ab342eb407f22e95d151c1232";TREE="735ff4227da2945d51bcc707c15a01dd0587e8df"
PRIOR=ROOT/"test/e2e/catalog/historical-functional-ledger-post375.json";PRIOR_SHA="88c0de68dcefc8c0d3994ae03c33238e18630fb97df6b0a2ecca4b310d5c71ef"
LEDGER=PRIOR.with_name("historical-functional-ledger-post376.json");LEDGER_SHA="03cfd192138ade80a3b04b00f5c287fa9ab98eaa8bf96f740081c69af340260b"
KEY="GE-INT-003/native/linux"
s=importlib.util.spec_from_file_location("int003",ROOT/"scripts/e2e-historical-native-int003-linux-audit.py");int003=importlib.util.module_from_spec(s);s.loader.exec_module(int003)
req=int003.req
def sha(b):return hashlib.sha256(b).hexdigest()
def raw(repo,ref,name):return subprocess.check_output(["git","-C",str(repo),"show",ref+":"+name],timeout=60)
def baseline(repo):
    req(subprocess.check_output(["git","-C",str(repo),"rev-parse",BASE+"^{tree}"],text=True,timeout=30).strip()==TREE,"wrong exact prior master")
    priorraw=raw(repo,BASE,str(PRIOR.relative_to(ROOT)));req(sha(priorraw)==PRIOR_SHA and PRIOR.read_bytes()==priorraw,"prior merged ledger changed")
    prior=json.loads(priorraw);keys=prior["historicalFunctionalKeys"]
    req(len(keys)==len(set(keys))==prior["verifiedHistoricalFunctionalCount"]==183 and prior["canonicalCount"]==15 and prior["historicalNativeCount"]==33 and prior["combinedNativeCount"]==36 and prior["signedCoreCount"]==19,"wrong prior merged counts")
    catalog=json.loads(raw(repo,BASE,"test/e2e/catalog/cases.json"));req((repo/"test/e2e/catalog/cases.json").read_bytes()==raw(repo,BASE,"test/e2e/catalog/cases.json"),"catalog changed")
    cases=catalog["cases"];required={f"{x['id']}/{r['level']}/{r['platform']}" for x in cases if x["scope"]=="existing-product" for r in x["required_matrix"]};canonical={f"{x['id']}/{r['level']}/{r['platform']}" for x in cases for r in x["verified_results"] if r.get('conclusion')=='passed' or r.get('status')=='passed'}
    old=json.loads(raw(repo,BASE,"test/e2e/catalog/historical-native.json"));new=json.loads((repo/"test/e2e/catalog/historical-native.json").read_bytes())
    native=lambda d:{f"{x['id']}/native/{x['platform']}" for x in d["verifiedResults"]}
    a,b=native(old),native(new)
    req(len(required)==288 and len(canonical)==15 and canonical<=set(keys)<=required and len(a)==len(old["verifiedResults"])==33 and a<=set(keys) and len(b)==len(new["verifiedResults"])==34 and b-a=={KEY} and a<b and len(b|{x for x in canonical if "/native/" in x})==37,"wrong exact native or canonical scope")
    req(KEY in required-set(keys),"INT003 already counted or not required")
    req({k:v for k,v in old.items() if k!="verifiedResults"}=={k:v for k,v in new.items() if k!="verifiedResults"},"other native metadata changed")
    remaining=[x for x in new["verifiedResults"] if (x["id"],x["platform"])!=("GE-INT-003","linux")];req(remaining==old["verifiedResults"],"prior native records changed")
    row=[x for x in new["verifiedResults"] if (x["id"],x["platform"])==("GE-INT-003","linux")];req(row==[int003.expected(repo,"GE-INT-003","linux")],"wrong exact INT003 native record")
    req((repo/"test/e2e/catalog/signed-core.json").read_bytes()==raw(repo,BASE,"test/e2e/catalog/signed-core.json"),"signed cohort changed")
    return sorted(keys),required
def expected_ledger(repo):
    old,required=baseline(repo)
    return {"schemaVersion":1,"policy":"historical-functional-ledger-post376-v1","base":BASE,"baseTree":TREE,"priorLedgerSha256":PRIOR_SHA,"priorCount":183,"requiredCount":288,"verifiedHistoricalFunctionalCount":184,"canonicalCount":15,"historicalNativeCount":34,"combinedNativeCount":37,"signedCoreCount":19,"newRows":[{"key":KEY,"level":"native","platform":"linux","policy":int003.POLICY,"proofSha256":int003.SHA}],"historicalFunctionalKeys":sorted(set(old)|{KEY}),"caseAdmitted":False,"canonicalAdmissionChanged":False,"signedCredit":False,"physicalCredit":False,"freshPerformanceCredit":False,"arbitraryGeneralEgressCredit":False,"historicalOnly":True,"gatesRequired":["exact-pr-source-scope","independent-live-int003-native-raw-and-log-replay","reviewed-merge"]}
def combined(repo,actual):
    req(actual==int003.proof(repo),"wrong actual exact INT003 raw/log receipt")
    b=LEDGER.read_bytes();req(sha(b)==LEDGER_SHA,"wrong exact candidate final ledger digest");d=json.loads(b);req(d==expected_ledger(repo) and len(d["historicalFunctionalKeys"])==184,"wrong exact single new historical cell union")
    return {**d,"ledgerSha256":LEDGER_SHA,"mergeRequired":True}
def audit(repo=ROOT):
    for ref in tuple({*int003.SOURCE_BLOBS,int003.PARENT,int003.d.f.PRIOR["head"]}):
        if subprocess.run(["git","-C",str(repo),"cat-file","-e",ref+"^{commit}"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:subprocess.run(["git","-C",str(repo),"fetch","--no-tags","https://github.com/flowforever/GitEverything.git",ref],check=True,timeout=120)
    return {**combined(repo,int003.audit(repo)),"independentLiveReplay":True}
if __name__=="__main__":print(json.dumps(audit(),indent=2))
