"""Actual .719 GUI and process measurement. Never run on personal host."""
import json,os,pathlib,subprocess,sys,time,threading,statistics
P=pathlib.Path
root=P(sys.argv[1]); out=P(sys.argv[2]); binary=P(sys.argv[3]); pid=int(sys.argv[4]); helper=root/'proc-sample'; ui=root/'native-ui'
names=[f'GE-MEM-{i:02}' for i in range(1,21)]
def cmd(args,timeout=25):return subprocess.check_output([str(x) for x in args],text=True,stderr=subprocess.STDOUT,timeout=timeout)
def proc():
    result={}
    for line in cmd([helper],timeout=10).splitlines():
        p,pp,sec,usec,w,ok,mem,usr,sy=map(int,line.split('\t'))
        result[p]={'pid':p,'ppid':pp,'identity':f'{p}:{sec}:{usec}','webkit':bool(w),'read':bool(ok),'phys_footprint_bytes':mem if ok else None,'cpu_ns':usr+sy if ok else None}
    return result
base=json.loads((root/'before.json').read_text())
base_ids={r['identity'] for r in base}
identity=proc()[pid]['identity']
known={identity}
def aggregate(rows):
    if pid not in rows or rows[pid]['identity']!=identity:raise RuntimeError('root PID identity changed')
    current={pid}
    while True:
        children={p for p,r in rows.items() if r['ppid'] in current and r['identity'] not in base_ids}
        if children<=current:break
        current |= children
    known.update(rows[p]['identity'] for p in current)
    family=[r for r in rows.values() if r['identity'] in known]
    unknown=[r for r in rows.values() if r['webkit'] and r['identity'] not in known and r['identity'] not in base_ids]
    prior=[r for r in rows.values() if r['webkit'] and r['identity'] in base_ids]
    return {'family':family,'family_footprint_sum_bytes':sum(r['phys_footprint_bytes'] for r in family) if all(r['read'] for r in family) else None,
            'unassignedNewWebKitPPID1':[r for r in unknown if r['ppid']==1],
            'unassignedNewWebKitOther':[r for r in unknown if r['ppid']!=1],
            'preexistingWebKit':[r['identity'] for r in prior]}
phase='startup'; lock=threading.Lock(); samples=[]; errors=[]; stop=threading.Event()
def collect():
    while not stop.is_set():
        try:
            with lock: current=phase
            sample=aggregate(proc());sample.update(phase=current,monotonic_ns=time.monotonic_ns());samples.append(sample)
            # Incrementally persist each sample before the next OS operation.
            with (out/'raw-samples.jsonl').open('a',encoding='utf8') as log:
                log.write(json.dumps(sample,separators=(',',':'))+'\n');log.flush();os.fsync(log.fileno())
        except Exception as e:errors.append(str(e));return
        stop.wait(1)
thread=threading.Thread(target=collect,daemon=True);thread.start()
def stage(name):
    global phase
    with lock: phase=name
def ax(mode,name='unused'):
    try:return cmd([ui,pid,binary,mode,name])
    except subprocess.CalledProcessError as error:
        with (out/'native-ax-errors.log').open('a') as f:
            f.write(f'{mode} {name}: exit={error.returncode} {error.output or ""}\n');f.flush();os.fsync(f.fileno())
        raise

def ax_ready(action,name):
    # Only availability/readiness polling; never repeat a click/keypress.
    until=time.monotonic()+20
    while time.monotonic()<until:
        try: return ax('verify-'+action,name)
        except subprocess.CalledProcessError: time.sleep(.5)
    raise RuntimeError('native exact control readiness unavailable: '+action+' '+name)

def ax_press(action,name):
    ax_ready(action,name);return ax(action,name)

def failure_evidence():
    try:(out/'native-ax-failure-diagnostics.json').write_text(ax('diagnostic'))
    except Exception as e:(out/'native-ax-failure-diagnostics.err').write_text(str(e))
    try:
        win=cmd([root/'window',pid]).strip()
        if not win.isdigit():raise RuntimeError('exact window unavailable')
        subprocess.run(['screencapture','-x','-l',win,str(out/'native-ax-failure.png')],check=True,timeout=10)
    except Exception as e:(out/'native-ax-failure-screenshot.err').write_text(str(e))
def tabs():
    a=json.loads(ax('tabs'))['tabs'];seen=[r['name'] for r in a]
    if len(seen)!=len(set(seen)):raise RuntimeError('ambiguous native tab identities')
    return {r['name']:r['selected'] for r in a}
def await_tabs(expected,active=None):
    until=time.monotonic()+15
    last={}
    while time.monotonic()<until:
        last=tabs()
        if set(last)==set(expected) and (active is None or last.get(active) is True):
            return last
        time.sleep(.35)
    raise RuntimeError(f'native tabs mismatch expected {expected}, observed {last}, active {active}')
def await_content(name):
    until=time.monotonic()+15
    while time.monotonic()<until:
        try: return ax('verify-content',name+'-file.txt')
        except subprocess.CalledProcessError: time.sleep(.35)
    raise RuntimeError('actual rendered repo file unavailable: '+name)
def evidence(label,expected,active=None):
    actual=await_tabs(expected,active)
    (out/f'{label}.json').write_text(json.dumps({'actualNativeAXTabs':actual,'expected':expected,'rootIdentity':identity},indent=2))
    # Real OS screenshot restricted to matching native app window.
    win=cmd([root/'window',pid]).strip()
    if not win.isdigit():raise RuntimeError('exact window unavailable')
    subprocess.run(['screencapture','-x','-l',win,str(out/f'{label}.png')],check=True,timeout=10)
    if (out/f'{label}.png').stat().st_size<1024:raise RuntimeError('screenshot unavailable')
def idle(label,seconds=15):
    stage(label); time.sleep(seconds)
    if errors: raise RuntimeError(errors[0])
try:
    # Exact released source defaults to horizontal on a fresh WebView.
    # Expanded layout has explicit named Repo page tabs in AX. No storage injection.
    ax_press('button','Use vertical tabs')
    ax_ready('button','Use compact vertical tabs')
    evidence('00-before',[])
    idle('idle0')
    stage('opening')
    for i,name in enumerate(names):
        ax_press('tab','Repositories')
        ax_press('open',name)
        await_tabs(names[:i+1],name)
        await_content(name)
    evidence('20-open',names,names[-1])
    idle('idle20')
    stage('closing')
    for i in range(19,-1,-1):
        name=names[i];ax_press('tab',name);await_tabs(names[:i+1],name);ax('close',name);await_tabs(names[:i])
    evidence('00-after-close',[])
    idle('idleAfterClose')
    stage('completed')
except Exception:
    failure_evidence()
    raise
finally:
    stop.set();thread.join(timeout=20)
    (out/'raw-samples.json').write_text(json.dumps({'samples':samples,'errors':errors,'complete':phase=='completed','rootIdentity':identity,'scope':'exact root and observed descendants only, unassigned new Apple WebKit helpers separate'},indent=2))
if phase!='completed' or errors:raise RuntimeError('incomplete measurement')
def phase_summary(label):
    subset=[r for r in samples if r['phase']==label]
    if len(subset)<5 or subset[-1]['monotonic_ns']-subset[0]['monotonic_ns']<5e9:raise RuntimeError('insufficient phase observation')
    sums=[s['family_footprint_sum_bytes'] for s in subset]
    if any(x is None or x<=0 for x in sums):raise RuntimeError('observable family footprint incomplete')
    # CPU lower bound: only identities with cumulative endpoint observations.
    first={r['identity']:r['cpu_ns'] for r in subset[0]['family']}
    last={r['identity']:r['cpu_ns'] for r in subset[-1]['family']}
    shared=first.keys()&last.keys()
    cpu=sum(last[k]-first[k] for k in shared if first[k] is not None and last[k] is not None and last[k]>=first[k])
    duration=(subset[-1]['monotonic_ns']-subset[0]['monotonic_ns'])/1e9
    return {'observedFamilyMedianBytes':statistics.median(sums),'observedFamilyPeakBytes':max(sums),
            'observedStableIdentityCpuSeconds':cpu/1e9,'sampleSeconds':duration,'stableIdentityOneCoreCpuPercent':100*cpu/1e9/duration,
            'unassignedWebKitPPID1Observed':sorted({r['identity'] for s in subset for r in s['unassignedNewWebKitPPID1']}),
            'unassignedWebKitOtherObserved':sorted({r['identity'] for s in subset for r in s['unassignedNewWebKitOther']})}
report={k:phase_summary(k) for k in ['idle0','idle20','idleAfterClose']}
report['openingIncompleteSamples']=sum(x['family_footprint_sum_bytes'] is None for x in samples if x['phase'] in ('opening','idle20'))
report['observedFamilyOpenPeakBytes']=max(x['family_footprint_sum_bytes'] for x in samples if x['phase'] in ('opening','idle20') and x['family_footprint_sum_bytes'] is not None)
report.update(version='1.7.19',configuration='legacy single WebView (Independent WebViews feature absent)',wholeAppTotalClaimed=False,
              workload='20 real UI-opened tiny local Repo tabs in Expanded vertical layout, not MR/remote workload',scope='observed descendant sum (not unique physical pages); unassigned WebKit and short-lived unsampled processes excluded; CPU stable-identity lower bound; no ON comparison')
(out/'memory-off-summary.json').write_text(json.dumps(report,indent=2))
