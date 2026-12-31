#!/usr/bin/env python3
"""Observe real packaged window startup and idle main-process resources.

A visible native window is not renderer-ready, and this is neither a cold OS
cache test nor a complete process-tree measure. Never admit GE-PERF-001 from
these observations alone. All inputs are synthetic runner paths.
"""
import json
import math
import os
import pathlib
import platform
import re
import subprocess
import sys
import time


def command(args):
    return subprocess.run(args, check=True, capture_output=True, text=True, timeout=15).stdout.strip()


def cpu_seconds(value):
    # POSIX ps CPU time can include an optional days prefix, and can have
    # two or three colon-delimited fields with fractional seconds.
    match = re.fullmatch(r"(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)", value)
    if not match:
        raise ValueError(f"Invalid CPU time: {value}")
    days, hours, minutes, seconds = match.groups()
    return int(days or 0) * 86400 + int(hours or 0) * 3600 + int(minutes) * 60 + float(seconds)


def snapshot(pid):
    if not isinstance(pid, int) or pid <= 1:
        raise ValueError("Invalid fixture PID")
    if platform.system() == "Windows":
        raw = command(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                       f"$p=Get-Process -Id {pid} -ErrorAction Stop; "
                       "@{pid=$p.Id;identity=$p.StartTime.ToUniversalTime().Ticks.ToString();"
                       "rssBytes=$p.WorkingSet64;cpuSeconds=$p.TotalProcessorTime.TotalSeconds} | ConvertTo-Json -Compress"])
        row = json.loads(raw)
    else:
        # Locale-independent PID, RSS KiB, CPU and fixed process birth time.
        fields = command(["ps", "-p", str(pid), "-o", "pid=,rss=,time=,lstart="]).split(maxsplit=3)
        if len(fields) != 4:
            raise ValueError("Missing exact process snapshot")
        row = dict(pid=int(fields[0]), rssBytes=int(fields[1]) * 1024,
                   cpuSeconds=cpu_seconds(fields[2]), identity=fields[3])
    if (row['pid'] != pid or not row['identity'] or row['rssBytes'] <= 0 or
            not math.isfinite(row['cpuSeconds']) or row['cpuSeconds'] < 0):
        raise ValueError("Malformed fixture process snapshot")
    row['observedMonotonicNs'] = time.monotonic_ns()
    return row


def summarize(pid, start, visible, before, after):
    if (not 0 < start <= visible <= before['observedMonotonicNs'] < after['observedMonotonicNs'] or
            before['pid'] != pid or after['pid'] != pid or before['identity'] != after['identity'] or
            after['cpuSeconds'] < before['cpuSeconds']):
        raise ValueError("Process identity, timing or cumulative CPU mismatch")
    idle_seconds = (after['observedMonotonicNs'] - before['observedMonotonicNs']) / 1e9
    if idle_seconds < 5:
        raise ValueError("Idle observation shorter than five seconds")
    return dict(schemaVersion=1, platform=platform.system(), architecture=platform.machine(),
                scope="Existing exact released package; process launch to matched visible native window (not renderer ready or OS-cold); five-second settled idle main process only (excludes WebView/child processes)",
                launchToVisibleMs=(visible-start)/1e6, idleObservationMs=idle_seconds*1000,
                idleMainProcessCpuSeconds=after['cpuSeconds']-before['cpuSeconds'],
                idleMainProcessRssBytes=max(before['rssBytes'], after['rssBytes']),
                startMonotonicNs=start, visibleMonotonicNs=visible,
                before=before, after=after, githubRunId=os.getenv('GITHUB_RUN_ID'), sourceSha=os.getenv('GITHUB_SHA'))


def main(argv):
    if argv == ['stamp']:
        print(time.monotonic_ns())
        return
    if len(argv) == 3 and argv[0] == 'visible':
        visible_ns = time.monotonic_ns()
        initial = snapshot(int(argv[1]))
        pathlib.Path(argv[2]).write_text(json.dumps(dict(visibleMonotonicNs=visible_ns, initial=initial))+'\n')
        return
    if len(argv) != 7 or argv[0] != 'measure':
        raise SystemExit('measure <pid> <launch ns> <visible identity file> <phase> <version> <out>')
    _, pid, launch, visible, phase, version, dest = argv
    # Candidate phases use a previously validated, exact private pair. No
    # arbitrary caller-selected version; runtime scripts verify bytes before launch.
    pair=json.loads(os.environ.get('GE_PACKAGE_PAIR','{}'))
    if pair.get('candidate') is True:
        if pair.get('layer')!='packaged-pr-candidate' or pair.get('oldVersion')!='0.15.111' or pair.get('candidateVersion')!='0.15.112':
            raise ValueError('Invalid candidate pair')
        expected=pair['candidateVersion'] if phase=='upgrade' else pair['oldVersion']
    elif pair.get('publishedSmoke') is True:
        if (pair.get('candidate') is not False or pair.get('caseAdmitted') is not False or pair.get('qualificationOnly') is not True or
                pair.get('layer')!='packaged-published-qualification' or not isinstance(pair.get('releasePins'),dict) or
                set(pair['releasePins'])!={pair.get('oldVersion'),pair.get('candidateVersion')}):
            raise ValueError('Invalid published smoke pair')
        expected=pair['candidateVersion'] if phase=='upgrade' else pair['oldVersion']
    else:
        expected='0.15.111' if phase=='upgrade' else '0.15.110'
    if phase not in ('old','upgrade','rollback') or (pair.get('publishedSmoke') is not True and version not in ('0.15.110','0.15.111','0.15.112')):
        raise ValueError('Only exact synthetic release phases allowed')
    if version != expected:
        raise ValueError('Version mismatch')
    if os.getenv('GITHUB_ACTIONS') != 'true' and os.getenv('GE_PACKAGED_CONTAINER') != 'offline-fixture':
        raise ValueError('Hosted or isolated packaged runner only')
    pid = int(pid)
    marker = json.loads(pathlib.Path(visible).read_text())
    initial = marker['initial']
    before = snapshot(pid)
    if (initial['pid'] != pid or initial['identity'] != before['identity'] or
            not int(launch) <= marker['visibleMonotonicNs'] <= initial['observedMonotonicNs'] <= before['observedMonotonicNs']):
        raise ValueError('Visible window process identity changed before idle observation')
    time.sleep(5)
    after = snapshot(pid)
    report = summarize(pid, int(launch), marker['visibleMonotonicNs'], before, after)
    report.update(phase=phase, version=version, atVisible=initial)
    if pair.get('candidate') is True:
        report.update(scope=report['scope'].replace('Existing exact released package', 'Unpublished exact candidate pair'), candidateDelivery=True)
    if pair.get('publishedSmoke') is True:
        report.update(publishedSmoke=True, layer=pair['layer'], caseAdmitted=False, releasePins=pair['releasePins'])
    pathlib.Path(dest).write_text(json.dumps(report, indent=2)+'\n')


if __name__ == '__main__':
    main(sys.argv[1:])
