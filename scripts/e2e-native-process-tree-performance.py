"""Scoped Linux app-tree measurement helper; not a benchmark or Case admission."""
import math,os,time
from pathlib import Path
def require(v,m):
    if not v:raise RuntimeError(m)
def parse_stat(raw,pid):
    left,sep,right=raw.rpartition(')');require(sep and left.startswith(str(pid)+' ('),'wrong proc identity')
    v=right.strip().split();require(len(v)>=22 and len(v[0])==1,'malformed proc stat')
    ppid,pgrp,ut,st,birth,rss=map(int,(v[1],v[2],v[11],v[12],v[19],v[21]))
    require(ppid>=0 and pgrp>0 and min(ut,st,birth,rss)>=0 and birth>0,'invalid proc fields')
    return {'pid':pid,'ppid':ppid,'pgrp':pgrp,'cpuTicks':ut+st,'birthTicks':birth,'rssPages':rss}
def proc(pid):return parse_stat(Path(f'/proc/{pid}/stat').read_text(),pid)
def children(pid):
    found=set()
    for tid in Path(f'/proc/{pid}/task').iterdir():
        require(tid.name.isdecimal(),'unexpected thread id')
        found.update(int(x) for x in (tid/'children').read_text().split())
    require(pid not in found and all(i>1 for i in found),'invalid descendants');return found
def snapshot(root,own_app):
    # Callers must independently assert actual isolated application identity.
    require(callable(own_app) and own_app(root),'unverified app root')
    rows={};pending=[root]
    while pending:
        pid=pending.pop(0);require(pid not in rows and len(rows)<512,'duplicate/excess processes')
        before=proc(pid);c=children(pid);after=proc(pid)
        require(before['birthTicks']==after['birthTicks'] and before['ppid']==after['ppid'],'process replaced while sampling')
        rows[pid]=after
        for child in sorted(c):
            require(proc(child)['ppid']==pid,'descendant parent changed');pending.append(child)
    require(own_app(root),'app root replaced')
    return {'monotonicNs':time.monotonic_ns(),'rootPid':root,'rows':[rows[k] for k in sorted(rows)],'clockTicks':os.sysconf('SC_CLK_TCK'),'pageBytes':os.sysconf('SC_PAGE_SIZE')}
def stable_idle(a,b):
    require(a['rootPid']==b['rootPid'] and a['clockTicks']==b['clockTicks'] and a['pageBytes']==b['pageBytes'],'different sample identity/platform')
    x={(r['pid'],r['birthTicks']):r for r in a['rows']};y={(r['pid'],r['birthTicks']):r for r in b['rows']}
    require(x.keys()==y.keys() and len(x)==len(a['rows'])==len(b['rows']) and len(x)>1,'tree changed or WebView descendants absent')
    elapsed=(b['monotonicNs']-a['monotonicNs'])/1e9;require(elapsed>=5,'idle duration too short')
    deltas=[y[k]['cpuTicks']-x[k]['cpuTicks'] for k in x];require(min(deltas)>=0,'CPU counters regressed')
    return {'scope':'sampled stable app-tree endpoints; transient process lifetime not proven; aggregate RSS not PSS','idleSeconds':elapsed,'cpuSeconds':sum(deltas)/a['clockTicks'],'peakEndpointRssBytes':max(sum(r['rssPages'] for r in a['rows']),sum(r['rssPages'] for r in b['rows']))*a['pageBytes'],'before':a,'after':b}
def nearest(values):
    require(len(values)>=20 and all(math.isfinite(x) and x>=0 for x in values),'insufficient/invalid samples')
    a=sorted(values);return {'count':len(a),'p50':a[math.ceil(len(a)*.5)-1],'p95':a[math.ceil(len(a)*.95)-1]}
