#!/usr/bin/env bash
# Run only the exact published AppImage, inside private offline runtime.
set -euo pipefail
test "${GE_PLUGIN_SMOKE_CONTAINER:-}" = offline-fixture
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_REPOSITORY_ID:-}" = 1460836179
test "${GITHUB_JOB:-}" = smoke
test "${GITHUB_EVENT_NAME:-}" = push
test "${GITHUB_REF:-}" = refs/heads/test/e2e-published-plugin-smoke-015112
test -d /evidence && test -w /evidence
umask 077
# Stable LocalAccount::current rejects uid zero or mismatched real/effective
# IDs before checkout confirmation. Qualify the real runtime account instead
# of weakening native checks. No additional device, capabilities or network.
python3 - <<'PYACCOUNT'
import os,pwd,stat
from pathlib import Path
uid=int(os.environ["GE_SMOKE_UID"]);gid=int(os.environ["GE_SMOKE_GID"])
assert uid>0 and gid>0 and os.getresuid()==(uid,)*3 and os.getresgid()==(gid,)*3
account=pwd.getpwuid(uid);assert account.pw_name=="ge-smoke" and account.pw_gid==gid
for name in ("/packages","/dashboard","/guest","/script.sh","/driver.py"):
 p=Path(name);assert p.exists() and not p.is_symlink() and os.access(p,os.R_OK)
 assert os.statvfs(p).f_flag & os.ST_RDONLY, name
for name in ("/packages","/evidence"):
 p=Path(name);m=p.stat();assert stat.S_ISDIR(m.st_mode) and m.st_uid==uid and m.st_gid==gid and stat.S_IMODE(m.st_mode)==0o700
assert not os.statvfs("/evidence").f_flag & os.ST_RDONLY
assert os.access("/evidence",os.W_OK|os.X_OK)
PYACCOUNT
root=$(mktemp -d /tmp/ge-published-plugin.XXXXXX)
export GE_PLUGIN_ROOT="$root"
export HOME="$root/home" XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/runtime"
export GD_SETTINGS_DIR="$XDG_DATA_HOME/io.github.flowforever.gitdesktop"
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file LANG=C.UTF-8 LC_ALL=C.UTF-8
export GTK_MODULES=atk-bridge NO_AT_BRIDGE=0
mkdir -m700 "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" "$GD_SETTINGS_DIR" "$root/FixtureRepo" "$root/dashboard" "$root/negative" "$root/status-consumer"
cleanup_root(){ rm -rf -- "$root"; find /evidence -maxdepth 1 -type f -exec chmod a+r {} +; }
trap cleanup_root EXIT
cat /proc/net/dev >/evidence/isolated-runtime-interfaces.txt
test "$(awk -F: 'NR>2{gsub(/[[:space:]]/,"",$1);print $1}' /proc/net/dev)" = lo
# Exact package digest verified again inside the read-only-mounted runtime.
python3 - <<'PY'
import hashlib,json,os,pathlib,shutil
r=pathlib.Path(os.environ["GE_PLUGIN_ROOT"])
p=pathlib.Path("/packages")
receipt=json.loads(pathlib.Path("/evidence/published-input.json").read_text())
assert receipt["stableSourceSha"]=="aac2f540665f6c282ac2887d21b29e463c2ac0cd" and receipt["releaseTag"]=="fork-v0.15.112"
assert receipt["stableUpdaterSignatureVerified"] is True and receipt["caseAdmitted"] is False
assert receipt["sourceSha"]==os.environ["GITHUB_SHA"] and str(receipt["runId"])==os.environ["GITHUB_RUN_ID"]
asset="GitDesktop-Flowforever-linux-x86_64.AppImage"
assert set(receipt["assets"])=={"BUILD.json","fork-stable.json",asset,asset+".sig"}
assert receipt["assets"][asset]=={"bytes":113674744,"sha256":"37958483ace80cb33a6025c878e6017c3c1fb6a7298ea816fdd9b77f1148e542"}
for n,pin in receipt["assets"].items():
 f=p/n; assert f.is_file() and not f.is_symlink()
 assert f.stat().st_size==pin["bytes"] and hashlib.sha256(f.read_bytes()).hexdigest()==pin["sha256"]
shutil.copyfile(p/asset,r/"app.AppImage")
dashboard=pathlib.Path("/dashboard/manifest.json").read_bytes()
assert hashlib.sha256(dashboard).hexdigest()=="c00c823b73ae88ec577a95e54a2cf352861444b631f85000fca1fec87c3e0fd2"
(r/"dashboard"/"manifest.json").write_bytes(dashboard)
negative=json.loads(dashboard)
negative["id"]="example.synthetic-permission-denial"
negative["displayName"]="Synthetic permission denial"
negative["permissions"]=[{"capability":"snapshot.read","scope":"activeRepo"}]
negative["contributes"]["views"][0]["id"]="synthetic-denial"
negative["contributes"]["views"][0]["title"]="Never enabled synthetic view"
(r/"negative"/"manifest.json").write_text(json.dumps(negative,indent=2)+"\n")
for n,sha in {"manifest.json":"4ae0c70b2545a5309315461fee343baa918efd3f5c7a1e553e16e85eefa5f406",
              "component.wasm":"9ff586ad0ebbca138d6b3dd574f6187428b8a2ac463c0f9afe5abd834b5dab7c"}.items():
 b=(pathlib.Path("/guest")/n).read_bytes(); assert hashlib.sha256(b).hexdigest()==sha
 (r/"status-consumer"/n).write_bytes(b)
seeds={str(x.relative_to(r)):hashlib.sha256(x.read_bytes()).hexdigest() for kind in ("dashboard","negative","status-consumer") for x in (r/kind).iterdir()}
pathlib.Path("/evidence/fixture-package-seed.json").write_text(json.dumps(seeds,indent=2))
# No pre-populated extension registry, permission grants or repo/provider accounts.
pathlib.Path(os.environ["GD_SETTINGS_DIR"],"settings.json").write_text(json.dumps({"settings":{"recentRepos":[{"path":str(r/"FixtureRepo"),"name":"FixtureRepo","lastOpenedAt":"2027-01-01T00:00:00Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}))
PY
repo="$root/FixtureRepo"
git -C "$repo" init --object-format=sha1 -b main
git -C "$repo" config user.name "GE Synthetic Test"
git -C "$repo" config user.email "test@example.invalid"
git -C "$repo" config commit.gpgsign false
printf "committed synthetic text\n" > "$repo/tracked.txt"
git -C "$repo" add tracked.txt
git -C "$repo" commit -m "synthetic staged count fixture"
printf "unstaged synthetic edit\n" > "$repo/tracked.txt"
printf "staged synthetic addition\n" > "$repo/staged.txt"
git -C "$repo" add staged.txt
printf "untracked synthetic addition\n" > "$repo/untracked.txt"
git -C "$repo" status --porcelain=v1 >/evidence/fixture-git-before.txt
# Actual synthetic ownership/canonical local roots before App launch.
python3 - <<'PYACCOUNT'
import os,stat
from pathlib import Path
uid=int(os.environ["GE_SMOKE_UID"]);gid=int(os.environ["GE_SMOKE_GID"])
root=Path(os.environ["GE_PLUGIN_ROOT"])
assert root.resolve(strict=True)==root
for p in [root,root/"FixtureRepo",root/"FixtureRepo"/".git",*[Path(os.environ[k]) for k in ("HOME","XDG_DATA_HOME","XDG_CONFIG_HOME","XDG_CACHE_HOME","XDG_RUNTIME_DIR","GD_SETTINGS_DIR")]]:
 m=p.stat();assert p.resolve(strict=True)==p and not p.is_symlink()
 assert stat.S_ISDIR(m.st_mode) and (m.st_uid,m.st_gid)==(uid,gid) and stat.S_IMODE(m.st_mode)==0o700
PYACCOUNT
chmod 700 "$root/app.AppImage"
(cd "$root" && ./app.AppImage --appimage-extract >/evidence/app-extract.log 2>&1)
test -x "$root/squashfs-root/AppRun"
# All input is synthetic. No external account, credentials, ambient network,
# test bridge or worker execution outside the actual user-visible prompts.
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
 python3 - "$app" <<PYACCOUNT
import os,json,sys
from pathlib import Path
uid=int(os.environ["GE_SMOKE_UID"]);gid=int(os.environ["GE_SMOKE_GID"])
pid=int(sys.argv[1]);status=Path(f"/proc/{pid}/status").read_text().splitlines()
ids={k:tuple(int(x) for x in next(line for line in status if line.startswith(k+":")).split()[1:]) for k in ("Uid","Gid")}
assert ids=={"Uid":(uid,)*4,"Gid":(gid,)*4}
assert os.getresuid()==(uid,)*3 and os.getresgid()==(gid,)*3
Path("/evidence/runtime-account.json").write_text(json.dumps({"uid":uid,"gid":gid,"appUid":ids["Uid"],"appGid":ids["Gid"],"syntheticOwnershipVerified":True,"inputsReadOnlyVerified":True,"caseAdmitted":False})+"\n")
PYACCOUNT
 pgrep -g "$app" -f WebKitWebProcess >/evidence/web-process.txt
 test -s /evidence/web-process.txt
 python3 /driver.py --pid "$app" --xid "$xid" --root "$root" --app-root "$root/squashfs-root" --output /evidence
'
# File integrity after all actions/cleanup. Native selected local data only.
git -C "$repo" status --porcelain=v1 >/evidence/fixture-git-after.txt
cmp /evidence/fixture-git-before.txt /evidence/fixture-git-after.txt
python3 - <<'PY'
import hashlib,json,os,pathlib
r=pathlib.Path(os.environ["GE_PLUGIN_ROOT"]);p=json.loads(pathlib.Path("/evidence/fixture-package-seed.json").read_text())
assert all(hashlib.sha256((r/n).read_bytes()).hexdigest()==h for n,h in p.items())
pathlib.Path("/evidence/fixture-package-integrity.json").write_text(json.dumps({"sourceFilesUnchanged":True,"files":p,"caseAdmitted":False},indent=2))
PY
