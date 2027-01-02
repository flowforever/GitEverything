"""Mac-only held native crossover driver; same exact binary, fresh synthetic profiles.
Original strict real native fault/lifecycle fixture runs first in workflow.
Controlled native actor latency, not actual click-to-ready; no product claim.
"""
import argparse,hashlib,json,math,os,pathlib,queue,random,statistics,subprocess,sys,tempfile,threading,time
from run_fixture import prepare_mac_bundle
from process_family import FamilySampler,baseline_webkit
ROOT=pathlib.Path(__file__).resolve().parent
def payload(line):
    return dict(part.split("=",1) for part in line.split()[1:] if "=" in part)
def percentile(values,p):
    if not values:return None
    return sorted(values)[max(0,math.ceil(p*len(values))-1)]
def summary_samples(samples):
    out={}
    for phase in sorted({s["phase"] for s in samples}):
        rows=[s for s in samples if s["phase"]==phase];values=[r["known_bytes"] for r in rows]
        timed=[r for r in rows if r.get("same_phase") and r["cpu_core_equiv_lower_bound"] is not None]
        dur=sum(r["cpu_interval_ns"] for r in timed)
        out[phase]={"samples":len(rows),"metric":rows[0]["metric"],
            "known_bytes_min":min(values),"known_bytes_median":statistics.median(values),"known_bytes_max":max(values),"known_bytes_last":values[-1],
            "known_bytes_p95":percentile(values,.95),
            "unassigned_webkit_bytes_max":max(r["unassigned_webkit_bytes"] for r in rows),
            "unassigned_webkit_bytes_median":statistics.median([r["unassigned_webkit_bytes"] for r in rows]),
            "unassigned_webkit_bytes_last":rows[-1]["unassigned_webkit_bytes"],
            "unassigned_webkit_cpu_core_equiv_observed_peak_lower_bound":max((r["unassigned_webkit_cpu_core_equiv_observed_lower_bound"] for r in rows if r["unassigned_webkit_cpu_core_equiv_observed_lower_bound"] is not None),default=None),
            "samples_with_missing_descendants":sum(bool(r["missing"]) for r in rows),
            "cpu_core_equiv_lower_bound":sum(r["cpu_core_equiv_lower_bound"]*r["cpu_interval_ns"] for r in timed)/dur if dur else None,
            "cpu_core_equiv_sampled_peak_lower_bound":max((r["cpu_core_equiv_lower_bound"] for r in timed),default=None),
            "sampler_ms_p95":percentile([r["sampler_ms"] for r in rows],.95)}
    return out
def run_one(binary,root,cfg,measure,global_deadline,run_budget):
    remaining=int(global_deadline-time.monotonic())
    if remaining<60:raise RuntimeError("global benchmark budget reached; remaining scenario not run")
    cap=min(run_budget,remaining)
    root.mkdir(exist_ok=False)
    time.sleep(2) # same bounded cooldown; never kill detached helpers
    before=baseline_webkit() if measure else set()
    with tempfile.TemporaryDirectory(prefix="ge464-crossover-") as tmp:
        tmp=pathlib.Path(tmp);exe=prepare_mac_bundle(binary,tmp)
        if hashlib.sha256(exe.read_bytes()).hexdigest()!=hashlib.sha256(binary.read_bytes()).hexdigest():
            raise RuntimeError("bundle executable differs from benchmark binary")
        env=os.environ.copy()
        env.update({"GE464_EMBEDDED_PROBE":"yes","GE464_CROSSOVER_MODE":"yes","GE464_FIXTURE_JOURNAL":str(tmp/"fresh-journal"),
                    "GE464_BENCH_WARM":str(cfg["warm"]),"GE464_BENCH_DOCS":str(cfg["docs"]),"GE464_BENCH_STEPS":str(cfg["steps"]),
                    "GE464_BENCH_IDLE":str(cfg["idle"]),"GE464_BENCH_PATTERN":cfg["pattern"],"GE464_BENCH_RUN_TIMEOUT":str(cap)})
        p=subprocess.Popen([str(exe)],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env=env,encoding="utf-8",errors="replace",bufsize=1)
        q=queue.Queue()
        def reader():
            try:
                for line in p.stdout:q.put(line)
            finally:q.put(None)
        threading.Thread(target=reader,daemon=True).start()
        phase="startup";previous_phase=None;sample_due=time.monotonic();samples=[];switches=[];destroy_count=0;passed=None;ready=False
        deadline=min(global_deadline,time.monotonic()+cap)
        sampler=None;live=set();checkpointed=set();fenced=set();destroyed=set();doc_ready=0;doc_resumed=0;last_ready=None
        try:
            if measure:sampler=FamilySampler(p.pid,before)
            with (root/"native.log").open("w",encoding="utf-8") as log,(root/"process-samples.jsonl").open("w",encoding="utf-8") as raw:
                while time.monotonic()<deadline:
                    if measure and time.monotonic()>=sample_due and p.poll() is None:
                        try:row=sampler.sample()
                        except RuntimeError:
                            if p.poll() is None:raise
                            # Exited between poll and native sample; no fabricated zero.
                            row=None
                        if row is not None:
                            row["phase"]=phase;row["same_phase"]=previous_phase==phase;previous_phase=phase
                            samples.append(row);raw.write(json.dumps(row)+"\n");raw.flush()
                        sample_due=time.monotonic()+(.25 if phase=="switches" else 1.)
                    try:line=q.get(timeout=.05)
                    except queue.Empty:continue
                    if line is None:break
                    log.write(line);log.flush()
                    if line.startswith("BENCH_READY "):
                        if ready:raise RuntimeError("duplicate benchmark ready")
                        ready=True
                    if line.startswith("BENCH_PHASE "):
                        phase=line.split()[1];sample_due=0
                    if line.startswith("BENCH_DOC_READY "):
                        r=payload(line);l=r["label"]
                        if l!="ge-bench-doc-{}-g{}".format(r["doc"],r["gen"]) or l in live or l in destroyed or r.get("state_verified")!="true":raise RuntimeError("wrong fresh document ready receipt")
                        live.add(l);doc_ready+=1;last_ready=(int(r["doc"]),int(r["gen"]),False)
                    if line.startswith("BENCH_CHECKPOINT "):
                        r=payload(line);l=r["label"]
                        if l not in live or l in fenced or r.get("state_verified")!="true" or r.get("durable")!="true":raise RuntimeError("wrong actual durable checkpoint receipt")
                        checkpointed.add(l)
                    if line.startswith("BENCH_DOC_RESUMED "):
                        r=payload(line);l=r["label"]
                        if l!="ge-bench-doc-{}-g{}".format(r["doc"],r["gen"]) or l not in live or l not in checkpointed or l in fenced or r.get("state_verified")!="true":raise RuntimeError("wrong warm ready receipt")
                        checkpointed.remove(l);doc_resumed+=1;last_ready=(int(r["doc"]),int(r["gen"]),True)
                    if line.startswith("BENCH_FENCE "):
                        r=payload(line);l=r["label"]
                        if l not in live or l not in checkpointed or l in fenced or r.get("old_source_fenced")!="true":raise RuntimeError("fence without actual acknowledged checkpoint")
                        fenced.add(l)
                    if line.startswith("BENCH_NATIVE_DESTROY "):
                        if not all(k in line for k in ("weak_view_nil=true","weak_controller_nil=true","detached=true","peers_intact=true")):
                            raise RuntimeError("missing actual native destroy evidence")
                        l=payload(line)["label"]
                        if l not in live or l not in checkpointed or l not in fenced:raise RuntimeError("native destroy without matching checkpoint/fence")
                        live.remove(l);checkpointed.remove(l);destroyed.add(l);destroy_count+=1
                    if line.startswith("BENCH_SWITCH "):
                        r=payload(line)
                        if last_ready!=(int(r["doc"]),int(r["gen"]),r["hit"]=="true"):raise RuntimeError("switch without actual correct-state ready receipt")
                        switches.append(r);last_ready=None
                    if line.startswith("BENCH_PASS "):
                        if passed is not None:raise RuntimeError("duplicate benchmark pass")
                        passed=payload(line);print(root.name,line.strip(),flush=True)
            ret=p.wait(timeout=max(.1,deadline-time.monotonic()))
            if ret!=0 or not ready or passed is None:raise RuntimeError(f"actual benchmark failed: {root.name}, exit={ret}")
            if int(passed["policy"])!=cfg["warm"] or passed["pattern"].lower()!=cfg["pattern"] or int(passed["docs"])!=cfg["docs"]:raise RuntimeError("wrong scenario final receipt")
            if int(passed["switches"])!=cfg["steps"] or len(switches)!=cfg["steps"]:raise RuntimeError("missing actual selection receipts")
            hit_count=0;seen_gen={0:1}
            for i,row in enumerate(switches):
                d=(i+1)%(2 if cfg["pattern"]=="locality" else cfg["docs"])
                if int(row["index"])!=i or int(row["doc"])!=d:raise RuntimeError("wrong selected logical tab")
                hit=row["hit"]=="true";g=int(row["gen"]);hit_count+=int(hit)
                expected=seen_gen.get(d,0) if hit else seen_gen.get(d,0)+1
                if g!=expected or g==0:raise RuntimeError("incorrect native generation reuse")
                seen_gen[d]=g
                if int(row["live"])>1+cfg["warm"] or not math.isfinite(float(row["ready_ms"])) or float(row["ready_ms"])<0:
                    raise RuntimeError("unexpected live capacity or latency receipt")
            expect_hits=(cfg["steps"]-1) if cfg["warm"] and cfg["pattern"]=="locality" else 0
            if cfg["pattern"]=="roundrobin" and cfg["docs"]==2 and cfg["warm"]:expect_hits=max(0,cfg["steps"]-1)
            if hit_count!=max(0,expect_hits) or int(passed["hit"])!=hit_count:raise RuntimeError("unexpected measured warm hit count")
            creates=int(passed["creates"]);destroys=int(passed["destroys"])
            if creates!=destroys or destroys!=destroy_count or doc_ready!=creates or doc_resumed!=hit_count or live or checkpointed or len(destroyed)!=destroys or int(passed["final_content_live"])!=0 or int(passed["max_content_live"])>1+cfg["warm"]:
                raise RuntimeError("missing exact native lifetime receipt or reclaim shell-only state")
            if measure and not all(any(x["phase"]==ph for x in samples) for ph in ("idle","post_switch_idle","reclaim")):
                raise RuntimeError("required native process phase samples missing")
            values=[float(x["ready_ms"]) for x in switches]
            result={"cfg":cfg,"measure":measure,"binary_sha256":hashlib.sha256(binary.read_bytes()).hexdigest(),
              "fixture_pid":p.pid,"preexisting_unassigned_webkit_identities":sorted(before),"switches":switches,"actual_lifetime":passed,"native_destroy_receipts":destroy_count,
              "ready_ms_p50":percentile(values,.5),"ready_ms_p95":percentile(values,.95),"ready_ms_p99":percentile(values,.99),
              "known_memory_sampled_peak_bytes":max((q["known_bytes"] for q in samples),default=None),
              "known_cpu_sampled_peak_lower_bound":max((q["cpu_core_equiv_lower_bound"] for q in samples if q["cpu_core_equiv_lower_bound"] is not None),default=None),
              "phases":summary_samples(samples),"scope":"synthetic controlled native actor selection to actual correct-state DOM receipt; exact descendant metrics only, unassigned WebKit separate, no product/process reclaim claim"}
            (root/"result.json").write_text(json.dumps(result,indent=2))
            return result
        finally:
            if p.poll() is None:p.kill();p.wait(timeout=5) # only owned synthetic fixture
def main():
    if sys.platform!="darwin":raise RuntimeError("Mac-only upgraded native benchmark")
    p=argparse.ArgumentParser();p.add_argument("--full",action="store_true");p.add_argument("--pilot",action="store_true");p.add_argument("--scenario",choices=["locality20","roundrobin20","scale1","scale5","scale10","scale20"])
    args=p.parse_args()
    if args.full==args.pilot or args.full and not args.scenario:raise RuntimeError("select explicit pilot or full scenario shard")
    binary=ROOT/"target"/"debug"/"ge464-native-embedded-fixture"
    out=ROOT/"crossover-evidence";out.mkdir(exist_ok=False)
    rng=random.Random(464)
    # One build shared across each policy pair; sampled and unsampled control
    # fresh processes. Full 5 paired reps and 100 switches, 120s each idle phase.
    reps=5 if args.full else 1
    steps=100 if args.full else 40
    idle=120 if args.full else 5
    scenarios=[("locality20","locality",20,steps),("roundrobin20","roundrobin",20,steps),("scale1","idle",1,0)]
    # One real switch populates the spare in the scale scenarios; 20 logical
    # tabs never imply 20 resident views. Post-switch idle is comparable.
    scenarios+= [(f"scale{n}","roundrobin",n,1) for n in (5,10,20)]
    if args.scenario:scenarios=[x for x in scenarios if x[0]==args.scenario]
    results=[]
    global_deadline=time.monotonic()+(900 if args.pilot else 10800)
    run_budget=150 if args.pilot else 900
    for rep in range(reps):
        order=scenarios.copy();rng.shuffle(order)
        for scenario,pattern,docs,nsteps in order:
            policies=[0,1];rng.shuffle(policies)
            for warm in policies:
                cfg=dict(warm=warm,docs=docs,steps=nsteps,idle=idle,pattern=pattern,rep=rep,scenario=scenario)
                name=f"r{rep}-{scenario}-warm{warm}"
                results.append(run_one(binary,out/name,cfg,True,global_deadline,run_budget))
    for scenario,pattern,docs,nsteps in scenarios:
        if scenario not in (("locality20","roundrobin20") if args.full else ("locality20",)):continue
        for warm in (0,1):
            cfg=dict(warm=warm,docs=docs,steps=nsteps,idle=idle,pattern=pattern,rep=0,scenario=scenario)
            results.append(run_one(binary,out/f"control-{scenario}-warm{warm}",cfg,False,global_deadline,run_budget))
    (out/"summary.json").write_text(json.dumps({"pilot":args.pilot,"full":args.full,"actual":len(results),"results":results},indent=2))
if __name__=="__main__":main()
