#!/usr/bin/env bash
# Actual extracted signed stable + independent preview AppImage on one isolated desktop.
set -euo pipefail
test "$GE_PACKAGED_CONTAINER" = offline-fixture && test "$(id -u)" = 0
root=$(mktemp -d /tmp/ge-packaged-ui.XXXXXX)
export GE_COEXIST_ROOT="$root" GE_UI_ROOT="$root" GE_UI_EVIDENCE=/evidence
export HOME="$root/home" XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/runtime"
export LANG=C.UTF-8 LC_ALL=C.UTF-8 GIT_CONFIG_GLOBAL="$root/gitconfig" GIT_CONFIG_NOSYSTEM=1 GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0
export GD_SETTINGS_DIR="$XDG_DATA_HOME/io.github.flowforever.gitdesktop" # inherited stable override must not affect preview
mkdir -m 700 -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" "$root/stable" "$root/release"
touch "$GIT_CONFIG_GLOBAL"
for role in stable preview;do
  repo="$root/$role-FixtureRepo";mkdir "$repo";git -C "$repo" init -b main;git -C "$repo" -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false commit --allow-empty -m fixture
 done
preview=$(python3 /profile.py input linux)
python3 /profile.py seed linux
case "${GE_COEXIST_EXTENSION_UI:-0}" in
  0) ;;
  1) python3 /extensions.py prepare ;;
  *) exit 1 ;;
esac
cp /packages/0.15.111/GitDesktop-Flowforever-linux-x86_64.AppImage "$root/stable/app.AppImage"
cp "$preview" "$root/release/app.AppImage"
for dir in stable release;do chmod 700 "$root/$dir/app.AppImage";(cd "$root/$dir" && ./app.AppImage --appimage-extract >"/evidence/$dir-extract.log");done
stable_bin="$root/stable/squashfs-root/usr/bin/gitdesktop-flowforever";preview_bin="$root/release/squashfs-root/usr/bin/giteverything-refactor-preview"
test -x "$stable_bin" && test -x "$preview_bin"
sha256sum "$stable_bin" > /evidence/stable-bin.sha256
export GE_STABLE_BIN="$stable_bin" GE_PREVIEW_BIN="$preview_bin"
# Both processes really share Xvfb and profile parent, not separate HOME namespaces.
dbus-run-session -- xvfb-run -a -s '-screen 0 1440x900x24' bash -c '
set -euo pipefail
openbox --sm-disable >/evidence/wm.log 2>&1 & wm=$!
s="";p=""
stop_group(){ local pid="$1";kill -TERM -- "-$pid" 2>/dev/null || true;for _ in $(seq 1 80);do if ! kill -0 "$pid" 2>/dev/null;then wait "$pid" 2>/dev/null || true;return;fi;sleep .25;done;echo "Exact fixture process did not stop";return 1; }
cleanup(){ for pid in "$p" "$s";do if test -n "$pid" && kill -0 "$pid" 2>/dev/null; then stop_group "$pid" || true;fi;done;kill "$wm" 2>/dev/null || true; }
trap cleanup EXIT
findwindow(){
  local group="$1" exe="$2" name="$3" win pid matches count
  for _ in $(seq 1 100);do
    kill -0 "$group" || return 1;matches="";count=0
    for win in $(xdotool search --onlyvisible --name "$name" 2>/dev/null || true);do
      pid=$(xdotool getwindowpid "$win" || true);test -n "$pid" || continue
      test "$(readlink -f "/proc/$pid/exe" 2>/dev/null || true)" = "$exe" || continue
      test "$(ps -p "$pid" -o pgid= | tr -d " ")" = "$group" || continue
      count=$((count+1));matches="$win $pid"
    done
    if test "$count" = 1;then echo "$matches";return;fi
    sleep .25
  done
  return 1
}
setsid "$GE_COEXIST_ROOT/stable/squashfs-root/AppRun" >/evidence/stable-app.log 2>&1 & s=$!
read -r sw sp <<<"$(findwindow "$s" "$GE_STABLE_BIN" GitEverything)"
xdotool windowactivate --sync "$sw";test "$(xdotool getactivewindow)" = "$sw"
sleep 3;pgrep -g "$s" -f WebKitWebProcess >/evidence/stable-web-process.txt;import -window "$sw" /evidence/stable-initial.png
python3 /profile.py snapshot linux stable-running light
python3 /profile.py registrations linux before
setsid "$GE_COEXIST_ROOT/release/squashfs-root/AppRun" >/evidence/preview-app.log 2>&1 & p=$!
read -r pw pp <<<"$(findwindow "$p" "$GE_PREVIEW_BIN" GitEverything)"
test "$sw" != "$pw" && test "$sp" != "$pp";kill -0 "$s" "$p"
export GE_UI_WINDOW_ID="$pw" GE_UI_PID="$pp" GE_UI_EXE="$GE_PREVIEW_BIN" GE_UI_CASE=preview-coexistence
xdotool windowactivate --sync "$pw";test "$(xdotool getactivewindow)" = "$pw"
pgrep -g "$p" -f WebKitWebProcess >/evidence/preview-web-process.txt
python3 /profile.py snapshot linux both-running light
python3 /linux-ui.py
python3 /profile.py wait-theme linux;python3 /profile.py snapshot linux preview-theme dark
if test "${GE_COEXIST_EXTENSION_UI:-0}" = 1;then python3 /extensions.py install;fi
kill -0 "$s";stop_group "$p";p=""
# Actual restart while stable remains alive. Identity must be observed again.
setsid "$GE_COEXIST_ROOT/release/squashfs-root/AppRun" >/evidence/preview-restart.log 2>&1 & p=$!
read -r rw rp <<<"$(findwindow "$p" "$GE_PREVIEW_BIN" GitEverything)"
test "$rw" != "$sw" && test "$rp" != "$sp";kill -0 "$s" "$p"
xdotool windowactivate --sync "$rw";import -window "$rw" /evidence/preview-restarted.png
python3 /profile.py snapshot linux preview-restarted dark
if test "${GE_COEXIST_EXTENSION_UI:-0}" = 1;then
  export GE_UI_WINDOW_ID="$rw" GE_UI_PID="$rp"
  python3 /extensions.py restart
fi
stop_group "$p";p=""
rm -rf -- "$GE_COEXIST_ROOT/release";test ! -e "$GE_COEXIST_ROOT/release"
kill -0 "$s";test "$(readlink -f /proc/$sp/exe)" = "$GE_STABLE_BIN";test "$(xdotool getwindowpid "$sw")" = "$sp"
xdotool windowactivate --sync "$sw";import -window "$sw" /evidence/stable-after-preview-removal.png
sha256sum -c /evidence/stable-bin.sha256;python3 /profile.py snapshot linux preview-uninstalled dark;python3 /profile.py registrations linux after
printf "{\"stablePid\":%s,\"previewPid\":%s,\"stableWindow\":%s,\"previewWindow\":%s,\"stableSurvived\":true,\"scope\":\"AppImage extraction removal, no FUSE or physical install claim\"}\n" "$sp" "$pp" "$sw" "$pw" > /evidence/coexistence-result.json
'
rm -rf -- "$root"
