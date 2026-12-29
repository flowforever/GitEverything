"""Exact one-cell historical SEC002 Linux join; no new product execution."""
import hashlib,importlib.util,json,pathlib,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="ab2bbccabc7d3571b821c328023915192dbc4fe6";TREE="501ace47e6cec8decb670fa1f1c894f548240556"
PRIOR=ROOT/"test/e2e/catalog/historical-functional-ledger-post372.json";PRIOR_SHA="df36b16656b71060d6a0d596372e54df9458b39c84ce7c89de6a42f7a4b9df67"
LEDGER=PRIOR.with_name("historical-functional-ledger-post375.json");LEDGER_SHA="88c0de68dcefc8c0d3994ae03c33238e18630fb97df6b0a2ecca4b310d5c71ef"
KEY="GE-SEC-002/native/linux"
s=importlib.util.spec_from_file_location("sec002",ROOT/"scripts/e2e-historical-native-sec002-linux-audit.py");sec=importlib.util.module_from_spec(s);s.loader.exec_module(sec)
req=sec.req
def sha(b):return hashlib.sha256(b).hexdigest()
def raw(repo,ref,name):return subprocess.check_output(["git","-C",str(repo),"show",ref+":"+name],timeout=60)
def baseline(repo):
    req(subprocess.check_output(["git","-C",str(repo),"rev-parse",BASE+"^{tree}"],text=True,timeout=30).strip()==TREE,"wrong exact prior master")
    priorraw=raw(repo,BASE,str(PRIOR.relative_to(ROOT)));req(sha(priorraw)==PRIOR_SHA and PRIOR.read_bytes()==priorraw,"prior merged ledger changed")
    prior=json.loads(priorraw);keys=prior["historicalFunctionalKeys"]
    req(len(keys)==len(set(keys))==prior["verifiedHistoricalFunctionalCount"]==182 and prior["canonicalCount"]==15 and prior["historicalNativeCount"]==32 and prior["combinedNativeCount"]==35 and prior["signedCoreCount"]==19,"wrong prior merged counts")
    catalog=json.loads(raw(repo,BASE,"test/e2e/catalog/cases.json"));req((repo/"test/e2e/catalog/cases.json").read_bytes()==raw(repo,BASE,"test/e2e/catalog/cases.json"),"catalog changed")
    cases=catalog["cases"];required={f"{x['id']}/{r['level']}/{r['platform']}" for x in cases if x["scope"]=="existing-product" for r in x["required_matrix"]};canonical={f"{x['id']}/{r['level']}/{r['platform']}" for x in cases for r in x["verified_results"] if r.get('conclusion')=='passed' or r.get('status')=='passed'}
    old=json.loads(raw(repo,BASE,"test/e2e/catalog/historical-native.json"));new=json.loads((repo/"test/e2e/catalog/historical-native.json").read_bytes())
    native=lambda d:{f"{x['id']}/native/{x['platform']}" for x in d["verifiedResults"]}
    a,b=native(old),native(new)
    req(len(required)==288 and len(canonical)==15 and canonical<=set(keys)<=required and len(a)==len(old["verifiedResults"])==32 and a<=set(keys) and len(b)==len(new["verifiedResults"])==33 and b-a=={KEY} and a<b and len(b|{x for x in canonical if "/native/" in x})==36,"wrong exact native or canonical scope")
    req(KEY in required-set(keys),"SEC002 already counted or not required")
    req({k:v for k,v in old.items() if k!="verifiedResults"}=={k:v for k,v in new.items() if k!="verifiedResults"},"other native metadata changed")
    remaining=[x for x in new["verifiedResults"] if (x["id"],x["platform"])!=("GE-SEC-002","linux")];req(remaining==old["verifiedResults"],"prior native records changed")
    row=[x for x in new["verifiedResults"] if (x["id"],x["platform"])==("GE-SEC-002","linux")];req(row==[sec.expected(repo,"GE-SEC-002","linux")],"wrong exact SEC002 native record")
    req((repo/"test/e2e/catalog/signed-core.json").read_bytes()==raw(repo,BASE,"test/e2e/catalog/signed-core.json"),"signed cohort changed")
    return sorted(keys),required
def expected_ledger(repo):
    old,required=baseline(repo)
    return {"schemaVersion":1,"policy":"historical-functional-ledger-post375-v1","base":BASE,"baseTree":TREE,"priorLedgerSha256":PRIOR_SHA,"priorCount":182,"requiredCount":288,"verifiedHistoricalFunctionalCount":183,"canonicalCount":15,"historicalNativeCount":33,"combinedNativeCount":36,"signedCoreCount":19,"newRows":[{"key":KEY,"level":"native","platform":"linux","policy":sec.POLICY,"proofSha256":sec.SHA}],"historicalFunctionalKeys":sorted(set(old)|{KEY}),"caseAdmitted":False,"canonicalAdmissionChanged":False,"signedCredit":False,"physicalCredit":False,"freshPerformanceCredit":False,"arbitraryGeneralEgressCredit":False,"historicalOnly":True,"gatesRequired":["exact-pr-source-scope","independent-live-sec002-native-raw-and-log-replay","reviewed-merge"]}
def combined(repo,actual):
    req(actual==sec.proof(repo),"wrong actual exact SEC002 raw/log receipt")
    b=LEDGER.read_bytes();req(sha(b)==LEDGER_SHA,"wrong exact candidate final ledger digest");d=json.loads(b);req(d==expected_ledger(repo) and len(d["historicalFunctionalKeys"])==183,"wrong exact single new historical cell union")
    return {**d,"ledgerSha256":LEDGER_SHA,"mergeRequired":True}
def audit(repo=ROOT):
    for ref in tuple({*sec.SOURCE_BLOBS,sec.d.f.PRIOR["head"]}):
        if subprocess.run(["git","-C",str(repo),"cat-file","-e",ref+"^{commit}"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:subprocess.run(["git","-C",str(repo),"fetch","--no-tags","https://github.com/flowforever/GitEverything.git",ref],check=True,timeout=120)
    return {**combined(repo,sec.audit(repo)),"independentLiveReplay":True}
if __name__=="__main__":print(json.dumps(audit(),indent=2))
