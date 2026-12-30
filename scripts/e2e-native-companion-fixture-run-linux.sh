#!/usr/bin/env bash
# Dedicated synthetic fixture after-build only. No app build, install, real
# user home, provider, signed release or production E2E admission.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
die(){ echo "GE_NATIVE_COMPANION_FIXTURE_BLOCKED $*" >&2; exit 1; }
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux ]] || die "hosted Linux fixture only"
script="$(realpath -e -- "${BASH_SOURCE[0]}")"
driver="$(dirname -- "$script")/e2e-native-companion-fixture-driver.py"
[[ "$(basename -- "$script")" == e2e-native-companion-fixture-run-linux.sh && -f "$driver" ]] || die "exact reviewed runner required"

if [[ "${1:-}" != --inside ]]; then
  [[ $# == 5 ]] || die "usage: host peer host-sha peer-sha private-output"
  host="$1"; peer="$2"; host_sha="$3"; peer_sha="$4"; output="$5"
  uid="$(id -u)"; gid="$(id -g)"; (( uid > 0 )) || die "non-root hosted caller required"
  temp="$(realpath -e -- "${RUNNER_TEMP:?}")"
  [[ "$host" == "$(realpath -e -- "$host")" && "$peer" == "$(realpath -e -- "$peer")" && "$output" == "$(realpath -e -- "$output")" ]] || die "canonical exact paths required"
  [[ "$(basename -- "$host")" == ge-native-companion-fixture && "$peer" == "$(dirname -- "$host")/ge-native-companion-fixture-peer" ]] || die "exact fixed sibling binaries required"
  [[ "$output" == "$temp/"* && "$host" == "$temp/"* && "$peer" == "$temp/"* ]] || die "private hosted paths required"
  [[ "$host_sha" =~ ^[a-f0-9]{64}$ && "$peer_sha" =~ ^[a-f0-9]{64}$ ]] || die "exact artifact digests required"
  [[ "$(stat -c '%u:%a:%h' -- "$host")" == "$uid:700:1" && "$(stat -c '%u:%a:%h' -- "$peer")" == "$uid:700:1" &&
     "$(stat -c '%u:%a' -- "$output")" == "$uid:700" ]] || die "private owned binaries/output required"
  [[ "$(sha256sum -- "$host" | cut -d ' ' -f1)" == "$host_sha" && "$(sha256sum -- "$peer" | cut -d ' ' -f1)" == "$peer_sha" ]] || die "artifact bytes mismatch"
  [[ -z "$(find "$output" -mindepth 1 -maxdepth 1 -print -quit)" ]] || die "fresh empty output root required"
  for d in home config data cache runtime tmp; do mkdir -m 700 -- "$output/$d"; done
  parent_ns="$(readlink /proc/self/ns/net)"
  [[ "$parent_ns" =~ ^net:\[[0-9]+\]$ ]] || die "parent namespace unavailable"
  # Only the new namespace may be configured. The privileged fragment is
  # fixed, no caller-provided command, path to non-fixture executable, or
  # host firewall/user config changes.
  /usr/bin/sudo -n /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin \
    /usr/bin/unshare --net -- /bin/bash --noprofile --norc -ceu '
      script=$1; uid=$2; gid=$3; parent=$4; temp=$5; output=$6; host=$7; peer=$8; hs=$9; ps=${10}
      [[ $(id -u) == 0 && $uid =~ ^[1-9][0-9]*$ && $gid =~ ^[0-9]+$ ]]
      private=$(readlink /proc/self/ns/net)
      [[ "$private" != "$parent" && "$private" =~ ^net:\[[0-9]+\]$ ]]
      # Actual kernel network inventory, never environment-only isolation.
      test "$(ip -j link show | python3 -c "import json,sys; print(\" \".join(x[\"ifname\"] for x in json.load(sys.stdin)))")" = lo
      ip link set dev lo up
      exec /usr/bin/setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all \
        /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin GITHUB_ACTIONS=true RUNNER_OS=Linux RUNNER_TEMP="$temp" \
          HOME="$output/home" XDG_CONFIG_HOME="$output/config" XDG_DATA_HOME="$output/data" XDG_CACHE_HOME="$output/cache" \
          XDG_RUNTIME_DIR="$output/runtime" TMPDIR="$output/tmp" LANG=C.UTF-8 LC_ALL=C.UTF-8 NO_AT_BRIDGE=0 \
          /bin/bash --noprofile --norc "$script" --inside "$uid" "$gid" "$parent" "$private" "$output" "$host" "$peer" "$hs" "$ps"
    ' fixture-root "$script" "$uid" "$gid" "$parent_ns" "$temp" "$output" "$host" "$peer" "$host_sha" "$peer_sha" \
    || die "private network namespace / dropped privilege / actual native fixture failed (no fallback)"
  exit 0
fi

[[ $# == 10 ]] || die "exact internal fixture args required"
shift
uid="$1"; gid="$2"; parent_ns="$3"; private_ns="$4"; output="$5"; host="$6"; peer="$7"; host_sha="$8"; peer_sha="$9"
[[ "$(id -u)" == "$uid" && "$(id -g)" == "$gid" && "$uid" != 0 && "$parent_ns" != "$private_ns" &&
   "$(readlink /proc/self/ns/net)" == "$private_ns" ]] || die "private namespace/user identity failed"

network_evidence(){
  /usr/bin/python3 - "$output/$1" "$parent_ns" "$private_ns" "$uid" "$gid" <<'PY'
import json, os, pathlib, subprocess, sys
out,parent,private,uid,gid=sys.argv[1:]
assert os.geteuid()==int(uid)>0 and os.getegid()==int(gid)
assert not os.getgroups(), "supplementary groups retained"
assert parent!=private==os.readlink("/proc/self/ns/net")
status=dict(x.split(":",1) for x in pathlib.Path("/proc/self/status").read_text().splitlines() if ":" in x)
assert status["NoNewPrivs"].strip()=="1"
assert all(int(status[k].strip(),16)==0 for k in ("CapInh","CapPrm","CapEff","CapBnd","CapAmb"))
links=json.loads(subprocess.check_output(["ip","-j","link","show"]))
assert len(links)==1 and links[0]["ifname"]=="lo" and "LOOPBACK" in links[0]["flags"] and "UP" in links[0]["flags"]
# sysfs may be mounted in the inherited mount namespace. proc/self/net
# reports the calling process's current network namespace, independently
# of that sysfs mount (proc_pid_net(5); kernel interface statistics docs).
def proc_net_interfaces(text):
    rows=text.splitlines()
    assert len(rows)>=3 and [x.strip() for x in rows[0].split("|")]==["Inter-","Receive","Transmit"]
    headers=[x.split() for x in rows[1].split("|")]
    assert headers==[["face"],["bytes","packets","errs","drop","fifo","frame","compressed","multicast"],
        ["bytes","packets","errs","drop","fifo","colls","carrier","compressed"]]
    names=[]
    for row in rows[2:]:
        name,sep,counters=row.rpartition(":")
        name=name.strip()
        values=counters.split()
        assert sep==":" and name and name not in names and len(values)==16
        assert all(v.isascii() and v.isdecimal() for v in values)
        names.append(name)
    return names
with open("/proc/self/net/dev",encoding="ascii",errors="strict") as proc:
    raw=proc.read(65537)
assert len(raw)<=65536
proc_interfaces=proc_net_interfaces(raw)
assert proc_interfaces==[link["ifname"] for link in links]==["lo"], "process-current proc/net and netlink interface inventories differ"
v4=json.loads(subprocess.check_output(["ip","-4","-j","route","show","table","main"]))
v6=json.loads(subprocess.check_output(["ip","-6","-j","route","show","table","main"]))
assert not v4 and not v6
e={"parentNetns":parent,"privateNetns":private,"uid":int(uid),"gid":int(gid),"supplementaryGroups":[],
   "interfaces":["lo"],"procNetInterfaces":proc_interfaces,"loopbackUp":True,"ipv4MainRoutes":v4,"ipv6MainRoutes":v6,"noNewPrivileges":True,
   "capabilitySetsZero":True,"scope":"synthetic-fixture-only"}
with open(out,"x",encoding="utf8") as f:json.dump(e,f,indent=2);f.write("\n")
PY
}
network_evidence network-before.json
set +e
/usr/bin/xvfb-run -a -s '-screen 0 1600x1200x24 -nolisten tcp' /usr/bin/dbus-run-session -- /bin/bash --noprofile --norc -ceu '
  driver=$1; output=$2; host=$3; peer=$4; hs=$5; ps=$6
  # Check the actual private Xvfb process, owned display and readiness
  # before opening the window manager. Do not expose the Xauth cookie.
  /usr/bin/python3 - <<'"'"'PY'"'"'
import os,pathlib,subprocess,time
display=os.environ["DISPLAY"]; auth=pathlib.Path(os.environ["XAUTHORITY"])
assert auth.is_file() and auth.stat().st_uid==os.geteuid()
end=time.monotonic()+12
while time.monotonic()<end:
    matches=[]
    for p in pathlib.Path("/proc").iterdir():
        if not p.name.isdigit():continue
        try:
            if (p/"comm").read_text().strip()!="Xvfb" or p.stat().st_uid!=os.geteuid():continue
            cmd=(p/"cmdline").read_bytes().split(b"\0")
            if (not cmd or os.path.basename(os.fsdecode(cmd[0]))!="Xvfb" or os.fsencode(display) not in cmd or b"-auth" not in cmd):continue
            i=cmd.index(b"-auth")
            if i+1>=len(cmd) or os.fsdecode(cmd[i+1])!=str(auth):continue
            if os.readlink(p/"ns/net")!=os.readlink("/proc/self/ns/net"):continue
            matches.append(p.name)
        except (OSError,ValueError):continue
    if len(matches)==1 and subprocess.run(["xdpyinfo"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=2).returncode==0:
        print("GE_NATIVE_COMPANION_FIXTURE_OWNED_X_DISPLAY_READY");break
    time.sleep(.1)
else:raise RuntimeError("owned private X display unavailable")
PY
  openbox --sm-disable >"$output/window-manager.log" 2>&1 &
  wm=$!
  trap '"'"'kill "$wm" 2>/dev/null || true; wait "$wm" 2>/dev/null || true'"'"' EXIT
  ready=false
  for attempt in $(seq 1 80); do
    kill -0 "$wm" || exit 1
    if xprop -root _NET_SUPPORTING_WM_CHECK | grep -q "window id"; then ready=true; break; fi
    sleep .1
  done
  [[ "$ready" == true ]]
  exec_status=0
  /usr/bin/python3 "$driver" --host "$host" --peer "$peer" --host-sha "$hs" --peer-sha "$ps" --output "$output" || exec_status=$?
  exit "$exec_status"
' fixture-display "$driver" "$output" "$host" "$peer" "$host_sha" "$peer_sha"
result=$?
set -e
network_evidence network-after.json
exit "$result"
