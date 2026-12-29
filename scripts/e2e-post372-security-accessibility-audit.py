"""Exact two-cell historical ledger join; prior immutable proof retained, no new native/fixture execution."""
import hashlib,importlib.util,json,pathlib,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="a1a6927d75348ce0a128859a5e9cdd9c2df13cbc"
TREE="9a670c2f1fd7ccd627e0ed9ae204574074628e45"
PRIOR=ROOT/"test/e2e/catalog/historical-functional-ledger.json"
PRIOR_SHA="4ce0f423ffb97d012e1883d61ca0044520987010d788828f65eff02786efa0c0"
LEDGER=PRIOR.with_name("historical-functional-ledger-post372.json")
LEDGER_SHA="df36b16656b71060d6a0d596372e54df9458b39c84ce7c89de6a42f7a4b9df67"
SEC= "GE-SEC-001/native/linux"
def mod(name,path):
 s=importlib.util.spec_from_file_location(name,ROOT/"scripts"/path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
nat=mod("nat008","e2e-historical-nat008-renderer-audit.py")
sec=mod("sec001","e2e-historical-native-sec001-linux-audit.py")
req=nat.req
def sha(v):return hashlib.sha256(v).hexdigest()
def parse(v):return nat.parse(v)
def raw(repo,ref,name):return subprocess.check_output(["git","-C",str(repo),"show",ref+":"+name],timeout=60)
def baseline(repo):
 req(nat.text(repo,"rev-parse",BASE+"^{tree}")==TREE,"wrong prior merged tree")
 priorraw=raw(repo,BASE,str(PRIOR.relative_to(ROOT)))
 req(sha(priorraw)==PRIOR_SHA and PRIOR.read_bytes()==priorraw,"prior merged ledger changed")
 prior=parse(priorraw);keys=prior["historicalFunctionalKeys"]
 req(len(keys)==len(set(keys))==prior["verifiedHistoricalFunctionalCount"]==180 and prior["canonicalCount"]==15 and prior["historicalNativeCount"]==31 and prior["combinedNativeCount"]==34 and prior["signedCoreCount"]==19,"wrong exact prior ledger counts")
 cases=parse(raw(repo,BASE,"test/e2e/catalog/cases.json"))["cases"]
 required={f"{x['id']}/{r['level']}/{r['platform']}" for x in cases if x["scope"]=="existing-product" for r in x["required_matrix"]}
 canonical={f"{x['id']}/{r['level']}/{r['platform']}" for x in cases for r in x['verified_results'] if r.get('conclusion')=='passed' or r.get('status')=='passed'}
 old=parse(raw(repo,BASE,"test/e2e/catalog/historical-native.json"))
 new=parse((repo/"test/e2e/catalog/historical-native.json").read_bytes())
 native=lambda d:{f"{x['id']}/native/{x['platform']}" for x in d["verifiedResults"]}
 oldn,nwn=native(old),native(new)
 req(len(required)==288 and len(canonical)==15 and canonical<=set(keys)<=required and len(oldn)==31 and oldn<=set(keys) and len(nwn)==32 and nwn-oldn=={SEC} and oldn<nwn and len(nwn|{x for x in canonical if "/native/" in x})==35,"wrong native ledger or canonical scope")
 req({k:v for k,v in old.items() if k!="verifiedResults"}=={k:v for k,v in new.items() if k!="verifiedResults"},"other native ledger metadata changed")
 prev=[x for x in new["verifiedResults"] if x["id"]!="GE-SEC-001" or x["platform"]!="linux"]
 req(prev==old["verifiedResults"],"prior native receipts changed")
 row=[x for x in new["verifiedResults"] if x["id"]=="GE-SEC-001" and x["platform"]=="linux"]
 req(row==[sec.expected(repo,"GE-SEC-001","linux")],"wrong exact SEC native receipt")
 return sorted(keys),required
def combined(repo,natresult,secresult):
 p=nat.proof()
 req(natresult==nat.result(p,[p["modes"][mode]["result"]["actualMarkers"][0] for mode in ("frozen","current")]),"wrong exact NAT008 receipt")
 req(secresult==sec.proof(repo),"wrong exact SEC001 receipt")
 old,required=baseline(repo)
 added=sorted([nat.KEY,SEC]);req(len(set(added))==2 and set(added)<=required-set(old),"wrong new cells or prior overlap")
 b=LEDGER.read_bytes();req(sha(b)==LEDGER_SHA,"wrong exact merged candidate ledger pin")
 d=parse(b)
 proofsha=sha((repo/"test/e2e/catalog/historical-native-sec001-linux-proof.json").read_bytes())
 rows=[{"key":nat.KEY,"level":"renderer-e2e","platform":"linux","policy":p["policy"],"proofSha256":nat.PROOF_SHA},{"key":SEC,"level":"native","platform":"linux","policy":"native-frozen-sec001-linux-v1","proofSha256":proofsha}]
 expected={"schemaVersion":1,"policy":"historical-functional-ledger-post372-v1","base":BASE,"baseTree":TREE,"priorLedgerSha256":PRIOR_SHA,"priorCount":180,"requiredCount":288,"verifiedHistoricalFunctionalCount":182,"canonicalCount":15,"historicalNativeCount":32,"combinedNativeCount":35,"signedCoreCount":19,"newRows":rows,"historicalFunctionalKeys":sorted(set(old)|set(added)),"caseAdmitted":False,"canonicalAdmissionChanged":False,"signedCredit":False,"physicalCredit":False,"freshPerformanceCredit":False,"nat006SupplementalOnly":True,"historicalOnly":True,"gatesRequired":["exact-pr-source-scope","independent-live-nat008-renderer-raw-replay","independent-live-sec001-native-raw-replay","reviewed-merge"]}
 req(d==expected and len(d["historicalFunctionalKeys"])==182,"wrong exact post372 ledger row/count/gates")
 return {**d,"ledgerSha256":LEDGER_SHA,"mergeRequired":True}
def audit(repo=ROOT):
 for ref in ("8293521f41191dad54faecc152bf8aa1d4967093","00a3bd801ed58c95c38cb5b9dd83d64d073a4006","daa9a81ae704f0580e3c2aa00e1b02854b38ad75","b2a6be1cf1b495a7c156af8b8f8893f53fba989b"):
  if subprocess.run(["git","-C",str(repo),"cat-file","-e",ref+"^{commit}"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:subprocess.run(["git","-C",str(repo),"fetch","--no-tags","https://github.com/flowforever/GitEverything.git",ref],check=True,timeout=120)
 return {**combined(repo,nat.audit(repo),sec.audit(repo)),"independentLiveReplay":True}
if __name__=="__main__":print(json.dumps(audit(),indent=2))
