#!/usr/bin/env bash
# Exact public 0.15.114. One isolated normal launch, never rebuild App.
set -euo pipefail
test "${GE_POST_RELEASE_HISTORY:-}" = approved-offline-fixture
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_REPOSITORY_ID:-}" = 1460836179
test "${GITHUB_JOB:-}" = smoke
test "${GITHUB_EVENT_NAME:-}" = push
test "${GITHUB_REF:-}" = refs/heads/test/e2e-published-history-smoke-015114
test -d /evidence && test -w /evidence
umask 077
python3 -B - <<'PY'
import hashlib,json,os,pwd,stat
from pathlib import Path
uid=int(os.environ["GE_SMOKE_UID"]);gid=int(os.environ["GE_SMOKE_GID"])
assert uid>0 and gid>0 and os.getresuid()==(uid,)*3 and os.getresgid()==(gid,)*3
a=pwd.getpwuid(uid);assert a.pw_name=="ge-smoke" and a.pw_gid==gid
for name in ("/packages","/test","/base-driver.py"):
 p=Path(name);assert p.exists() and not p.is_symlink() and os.access(p,os.R_OK)
 assert os.statvfs(p).f_flag&os.ST_RDONLY,name
for name in ("/packages","/evidence"):
 p=Path(name);m=p.stat();assert stat.S_ISDIR(m.st_mode) and (m.st_uid,m.st_gid)==(uid,gid) and stat.S_IMODE(m.st_mode)==0o700
assert not os.statvfs("/evidence").f_flag&os.ST_RDONLY
assert os.access("/evidence",os.W_OK|os.X_OK)
assert hashlib.sha256(Path("/base-driver.py").read_bytes()).hexdigest()=="555588b2826aa0714bfbf82f668235f4727b9a06d9992e2981994902d233919d"
assert hashlib.sha256(Path("/test/release-pins.json").read_bytes()).hexdigest()=="06139e86d3112402db3edd63bb393075966b05a8b8222a34c446348a112a7f3e"
assert {line.split(":")[0].strip() for line in Path("/proc/net/dev").read_text().splitlines()[2:]}=={"lo"}
PY
root=$(mktemp -d /tmp/ge-published-plugin.XXXXXX)
export GE_PLUGIN_ROOT="$root"
export HOME="$root/home" XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/runtime"
export GD_SETTINGS_DIR="$XDG_DATA_HOME/io.github.flowforever.gitdesktop"
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file LANG=C.UTF-8 LC_ALL=C.UTF-8
export GTK_MODULES=atk-bridge NO_AT_BRIDGE=0 PYTHONDONTWRITEBYTECODE=1
cleanup(){ rm -rf -- "$root"; }
trap cleanup EXIT
cat /proc/net/dev >/evidence/isolated-runtime-interfaces.txt
python3 -B /test/history_fixture.py "$root" >/evidence/fixture-seed.json
python3 -B - <<'PY'
import hashlib,json,os,shutil
from pathlib import Path
r=Path(os.environ["GE_PLUGIN_ROOT"])
p=Path("/packages"); pin=json.loads(Path("/test/release-pins.json").read_text())
receipt=json.loads(Path("/evidence/published-input.json").read_text())
asset="GitDesktop-Flowforever-linux-x86_64.AppImage"
names={"BUILD.json","fork-stable.json",asset,asset+".sig"}
assert receipt["stableSourceSha"]=="e7b6dfd24c77337a849c967b13f4526ad66dcae6" and receipt["stableSourceTree"]=="0476e948c0ac13e502f037bdab42c18a9a880438"
assert receipt["releaseTag"]=="fork-v0.15.114" and receipt["releaseId"]==506091922 and receipt["releaseRunId"]==53060361693
assert receipt["publicPinSha256"]=="06139e86d3112402db3edd63bb393075966b05a8b8222a34c446348a112a7f3e"
assert receipt["stableUpdaterSignatureVerified"] is True and receipt["caseAdmitted"] is False
assert receipt["sourceSha"]==os.environ["GITHUB_SHA"] and receipt["runId"]==os.environ["GITHUB_RUN_ID"] and receipt["attempt"]==os.environ["GITHUB_RUN_ATTEMPT"]
assert receipt["asset"]==asset and set(receipt["assets"])==names and {f.name for f in p.iterdir()}==names
for name in names:
 f=p/name; expected=pin["assets"][name]
 assert receipt["assets"][name]==expected and f.is_file() and not f.is_symlink() and f.stat().st_size==expected["bytes"]
 assert hashlib.sha256(f.read_bytes()).hexdigest()==expected["sha256"]
assert pin["assets"][asset]=={"bytes":113687032,"sha256":"b15450d97c7b6f59701e64d905ea11ee9b50ea080942ec586b12434416b88e56"}
shutil.copyfile(p/asset,r/"app.AppImage")
PY
chmod 700 "$root/app.AppImage"
(cd "$root" && ./app.AppImage --appimage-extract >/evidence/app-extract.log 2>&1)
test -x "$root/squashfs-root/AppRun"
# Reuse the V13 actual Xvfb + D-Bus + accessibility entry, no direct IPC.
xvfb-run -a -s '-screen 0 1440x900x24' dbus-run-session -- bash -c '
 set -euo pipefail
 root="$GE_PLUGIN_ROOT"
 test -n "${DISPLAY:-}" && test -n "${XAUTHORITY:-}"
 dbus-update-activation-environment DISPLAY XAUTHORITY
 openbox --sm-disable >/evidence/window-manager.log 2>&1 & wm=$!
 app=""
 cleanup() {
   if test -n "$app"; then kill -TERM -- "-$app" 2>/dev/null || true; sleep .3; kill -KILL -- "-$app" 2>/dev/null || true; wait "$app" 2>/dev/null || true; fi
   kill "$wm" 2>/dev/null || true
 }
 trap cleanup EXIT
 if command -v gsettings >/dev/null; then
   gsettings set org.gnome.desktop.interface toolkit-accessibility true || true
 fi
 setsid "$root/squashfs-root/AppRun" >/evidence/app.log 2>&1 & app=$!
 xid=""
 for ((i=0;i<90;i++)); do
   kill -0 "$app" || { echo "App exited before accessibility qualification"; exit 1; }
   candidates=$(xdotool search --onlyvisible --name "^GitEverything$" 2>/dev/null || true)
   if test -n "$candidates" && test "$(wc -l <<< "$candidates")" -eq 1; then
     pid=$(xdotool getwindowpid "$candidates")
     exe=$(readlink -f "/proc/$pid/exe")
     if test "$pid" = "$app" && [[ "$exe" == "$root/squashfs-root/"* ]]; then xid="$candidates"; break; fi
   fi
   sleep .5
 done
 test -n "$xid" || { echo "No unique exact signed AppImage visible window"; exit 1; }
 python3 -B - "$app" <<PYACCOUNT
import os,json,sys
from pathlib import Path
uid=int(os.environ["GE_SMOKE_UID"]);gid=int(os.environ["GE_SMOKE_GID"])
pid=int(sys.argv[1]);status=Path(f"/proc/{pid}/status").read_text().splitlines()
ids={k:tuple(int(x) for x in next(line for line in status if line.startswith(k+":")).split()[1:]) for k in ("Uid","Gid")}
assert ids=={"Uid":(uid,)*4,"Gid":(gid,)*4}
assert os.getresuid()==(uid,)*3 and os.getresgid()==(gid,)*3
Path("/evidence/runtime-account.json").write_text(json.dumps({"uid":uid,"gid":gid,"appUid":ids["Uid"],"appGid":ids["Gid"],"inputsReadOnlyVerified":True,"caseAdmitted":False})+"\n")
PYACCOUNT
 pgrep -g "$app" -f WebKitWebProcess >/evidence/web-process.txt
 test -s /evidence/web-process.txt
 receiptsha=$(sha256sum /evidence/published-input.json | cut -d " " -f 1)
 test "$receiptsha" = "$GE_PUBLIC_INPUT_SHA"
 python3 -B /test/history_driver.py --pid "$app" --xid "$xid" --root "$root" --app-root "$root/squashfs-root" --output /evidence --base-driver /base-driver.py --published-receipt /evidence/published-input.json --receipt-sha "$receiptsha" --test-source-sha "$GITHUB_SHA" --public-source-sha e7b6dfd24c77337a849c967b13f4526ad66dcae6 --public-tag fork-v0.15.114
'
python3 -B /test/history_fixture.py "$root" --verify >/evidence/fixture-after.json
cmp /evidence/fixture-seed.json /evidence/fixture-after.json
