"""Current retained-only artifact GET; exact known original producer, no app launch."""
import hashlib,importlib.util,json,os,stat,sys,time,urllib.error,urllib.parse,urllib.request
from pathlib import Path
p=Path(__file__).with_name("e2e-current-native-forward-source.py");s=importlib.util.spec_from_file_location("source",p);source=importlib.util.module_from_spec(s);s.loader.exec_module(source)
REPO="flowforever/GitEverything";WORKFLOW=".github/workflows/e2e-regression.yml"
PRODUCER="8856ae5f375749a76775d15ea72058feaffacd13";RUN=52519335445;JOB=162484496130;ART=18145295730
SIZE=103321687;DIGEST="46cdbd5c1d090933e7f529b719f88f2b597d6ed9984a938baa41a85ff63750b3"
NAME="e2e-current-linux-native-retained-52519335445-attempt-1"
PRIOR_RUN=52557025387
PRIOR_SHA="16aea77a1ead74a9f55185d0f51626430755fcf2"
PRIOR_BRANCH="test/e2e-current-app006-app008-retained"
PRIOR_ROWS={
 "repo-close":(162614475580,"native (repo-close, app-window-handoff, close)","success",18160756176,95006,"90369f07ecff79388b41a4efebb0189e6646a49499539b0392560e9e05da49eb"),
 "mr-dock":(162614475608,"native (mr-dock, forge-gui-mr-detach, dock)","success",18160117649,1141233,"76e2b80f7632a62536f6a46bcf260b3e06cc1f79fd2426b72ec0ea2b1c0b1e28"),
 "mr-close":(162614475610,"native (mr-close, forge-gui-mr-detach, close)","failure",18160980085,768392,"ab7162c49403dcc397f36672f5780ce98001957c4c9c170dca2fc9a42749b4f6"),
 "repo-dock":(162614475640,"native (repo-dock, app-window-handoff, dock)","failure",18159921879,1436,"bdce66e0cc97c819f98e18045af67ee37fd6b443e7424c68b9ba708b719cb77f"),
 "app008":(162614475783,"native (app008, current-app008)","failure",18159003255,3684,"1e0a8b57166ab8e054507eee7a1a3473fb8a18df7e566116eb40fcf1f925d692"),
}
PRIOR_PATHS={f"actions/runs/{PRIOR_RUN}"}|{f"actions/jobs/{v[0]}" for v in PRIOR_ROWS.values()}|{f"actions/artifacts/{v[3]}" for v in PRIOR_ROWS.values()}
def validate_prior(run,jobs,artifacts,row):
    req(row in ("repo-dock","app008"),"only exact failed driver/host rows")
    req(run.get("id")==PRIOR_RUN and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion")=="failure" and run.get("event")=="workflow_dispatch" and run.get("head_sha")==PRIOR_SHA and run.get("head_branch")==PRIOR_BRANCH and run.get("path","").split("@")[0]==WORKFLOW and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179,"wrong exact previous five-row run")
    req(set(jobs)==set(artifacts)==set(PRIOR_ROWS),"wrong exact prior row roster")
    for name,(jid,jname,result,aid,size,digest) in PRIOR_ROWS.items():
        j=jobs[name];a=artifacts[name];wr=a.get("workflow_run",{})
        req(j.get("id")==jid and j.get("name")==jname and j.get("run_id")==PRIOR_RUN and j.get("run_attempt")==1 and j.get("status")=="completed" and j.get("conclusion")==result,"wrong prior row status")
        steps={s["name"]:(s["status"],s["conclusion"]) for s in j.get("steps",[])}
        req(steps.get("Current Native exact retained fixture (one new row only)")==("completed",result) and steps.get("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9")==("completed","success"),"wrong prior row execution/receipt")
        req(a.get("id")==aid and a.get("name")==f"current-native-forward-{name}-{PRIOR_RUN}-attempt-1" and a.get("size_in_bytes")==size and a.get("digest")=="sha256:"+digest and a.get("expired") is False and wr.get("id")==PRIOR_RUN and wr.get("head_sha")==PRIOR_SHA and wr.get("head_branch")==PRIOR_BRANCH and wr.get("repository_id")==1460836179 and wr.get("head_repository_id")==1460836179,"wrong retained prior row artifact")
def req(v,m):
 if not v:raise ValueError(m)
def verify_image():
 req(os.environ.get("ImageOS")=="ubuntu24" and os.environ.get("ImageVersion")=="20261129.29.1","wrong original runner image")
 req(hashlib.sha256(Path("/etc/os-release").read_bytes()).hexdigest()=="87458b3b1f1ca0e5c693ade771de7007c3783bdc692fa6b39eb6414bf2af2763","wrong original OS release")
def filehash(p):
 with Path(p).open("rb") as f:
  st=os.fstat(f.fileno());req(stat.S_ISREG(st.st_mode) and st.st_size==SIZE and st.st_nlink==1,"wrong exact artifact file")
  digest=hashlib.file_digest(f,"sha256").hexdigest()
  end=os.fstat(f.fileno());req((st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns)==(end.st_dev,end.st_ino,end.st_size,end.st_mtime_ns),"artifact changed while hashing")
  return {"size":st.st_size,"sha256":digest}
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**kw):return None

def response(path,opener,sleep=time.sleep):
    req(path in PRIOR_PATHS or path in (f"actions/runs/{RUN}",f"actions/jobs/{JOB}",f"actions/artifacts/{ART}",f"actions/artifacts/{ART}/zip"),"unexpected API path")
    token=os.environ.get("GH_TOKEN","");req(bool(token),"missing read-only token")
    for delay in (1,2,4,8,0):
        request=urllib.request.Request(f"https://api.github.com/repos/{REPO}/{path}",headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"})
        try: return opener.open(request,timeout=30)
        except urllib.error.HTTPError as exc:
            if path.endswith("/zip") and exc.code==302:return exc
            code=exc.code;exc.close()
            print(f"Retained GitHub API GET status {code}",flush=True)
            if delay and (code in {429,500,502,503,504} or (path==f"actions/artifacts/{ART}" and code==404)):
                sleep(delay);continue
            raise ValueError("retained GitHub API GET rejected: HTTP "+str(code)) from None
        except (urllib.error.URLError,TimeoutError,OSError):
            raise ValueError("retained GitHub API transport failed") from None
    raise ValueError("bounded retained API GET exhausted")

def json_get(path,opener):
    with response(path,opener) as r:
        req(r.code==200,"unexpected metadata status")
        data=r.read(2*1024*1024+1);req(len(data)<=2*1024*1024,"metadata too large")
        return json.loads(data)

def validate_producer(run,job,artifact):
    req(run.get("id")==RUN and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion")=="failure" and run.get("event")=="workflow_dispatch" and run.get("head_sha")==PRODUCER and run.get("head_branch")=="test/e2e-current-linux-discard-retained" and run.get("path","").split("@")[0]==WORKFLOW and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179,"wrong producer run")
    req(job.get("id")==JOB and job.get("run_id")==RUN and job.get("run_attempt")==1 and job.get("status")=="completed" and job.get("conclusion")=="failure" and job.get("name")=="Current Linux Native failed-slot retained producer and consumer","wrong producer job")
    steps={s["name"]:(s["status"],s["conclusion"]) for s in job.get("steps",[])}
    for name in ("Verify exact reviewed current Linux source and scope","Authenticate exact previous failed native slot","Verify exact native fixture guards and diagnostic","Build one instrumented nonproduction Linux test executable","Upload immutable native test executable BEFORE the consumer"):
        req(steps.get(name)==("completed","success"),"producer prerequisite absent")
    req(steps.get("Authenticate exact uploaded artifact service and archive")==("completed","failure") and steps.get("Verify retained executable and run original full native scenario prerequisites")==("completed","skipped"),"producer consumer already ran or different failure")
    wr=artifact.get("workflow_run",{})
    req(artifact.get("id")==ART and artifact.get("name")==NAME and artifact.get("size_in_bytes")==SIZE and artifact.get("digest")=="sha256:"+DIGEST and artifact.get("expired") is False and wr.get("id")==RUN and wr.get("head_sha")==PRODUCER and wr.get("head_branch")=="test/e2e-current-linux-discard-retained" and wr.get("repository_id")==1460836179 and wr.get("head_repository_id")==1460836179,"wrong immutable producer artifact")

def fetch(path):
    source.scope();verify_image();req(Path(path)==Path(os.environ["RUNNER_TEMP"])/"ge-native-retained.zip","wrong fixed output path")
    opener=urllib.request.build_opener(NoRedirect())
    validate_prior(json_get(f"actions/runs/{PRIOR_RUN}",opener),{k:json_get(f"actions/jobs/{v[0]}",opener) for k,v in PRIOR_ROWS.items()},{k:json_get(f"actions/artifacts/{v[3]}",opener) for k,v in PRIOR_ROWS.items()},os.environ.get("GE_CURRENT_FORWARD_ROW"))
    validate_producer(json_get(f"actions/runs/{RUN}",opener),json_get(f"actions/jobs/{JOB}",opener),json_get(f"actions/artifacts/{ART}",opener))
    with response(f"actions/artifacts/{ART}/zip",opener) as r:
        req(r.code==302,"expected GitHub signed artifact redirect")
        location=r.headers.get("Location","");url=urllib.parse.urlsplit(location)
        req(url.scheme=="https" and url.hostname and not url.username and not url.password and not url.fragment and url.port in (None,443),"invalid signed artifact redirect")
    # Fresh request without Bearer; never forward the GitHub token or print
    # signed URL/error body. No redirects are permitted at the storage host.
    try:
        with opener.open(urllib.request.Request(location),timeout=30) as r,Path(path).open("xb") as out:
            req(r.code==200,"unexpected signed storage status")
            remaining=SIZE;deadline=time.monotonic()+180
            while remaining:
                req(time.monotonic()<deadline,"retained download deadline")
                b=r.read(min(1024*1024,remaining));req(b,"truncated retained archive");out.write(b);remaining-=len(b)
            req(not r.read(1),"oversized retained archive")
    except (urllib.error.URLError,TimeoutError,OSError):
        raise ValueError("signed artifact download failed (sanitized)") from None
    req(filehash(path)=={"size":SIZE,"sha256":DIGEST},"downloaded producer archive differs")

if __name__=="__main__":
 req(len(sys.argv)==2,"fixed artifact output only");fetch(sys.argv[1])
