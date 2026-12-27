#!/usr/bin/env bash
# Actual V2 package only, one offline disposable desktop; no stable launch.
set -euo pipefail
test "$GE_PACKAGED_CONTAINER" = offline-fixture && test "$(id -u)" = 0
root=$(mktemp -d /tmp/ge-packaged-ui.XXXXXX)
export GE_UI_ROOT="$root" GE_UI_REPO="$root/FixtureRepo" GE_UI_EVIDENCE=/evidence GE_UI_CASE=preview-v2-plugin-ui
export HOME="$root/home" XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/runtime"
export LANG=C.UTF-8 LC_ALL=C.UTF-8 GIT_CONFIG_GLOBAL="$root/gitconfig" GIT_CONFIG_NOSYSTEM=1 GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0
unset GD_SETTINGS_DIR GH_TOKEN GITHUB_TOKEN GITLAB_TOKEN GLAB_TOKEN OPENAI_API_KEY ANTHROPIC_API_KEY
export GE_UI_PROFILE="$XDG_DATA_HOME/io.github.flowforever.giteverything.refactor-preview"
mkdir -m 700 -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" "$GE_UI_REPO" "$GE_UI_PROFILE" "$root/release"
touch "$GIT_CONFIG_GLOBAL"
git config --file "$GIT_CONFIG_GLOBAL" user.name Fixture
git config --file "$GIT_CONFIG_GLOBAL" user.email fixture@example.invalid
git config --file "$GIT_CONFIG_GLOBAL" commit.gpgsign false
git -C "$GE_UI_REPO" init -b main
printf 'Base fixture\n' > "$GE_UI_REPO/fixture.txt";git -C "$GE_UI_REPO" add fixture.txt;git -C "$GE_UI_REPO" commit -m 'fixture base'
git -C "$GE_UI_REPO" switch -c FixtureReview
printf 'Base fixture\nReview fixture\n' > "$GE_UI_REPO/fixture.txt";git -C "$GE_UI_REPO" add fixture.txt;git -C "$GE_UI_REPO" commit -m 'fixture head'
preview=$(python3 /plugin-ui.py seed)
cp "$preview" "$root/release/app.AppImage"
chmod 700 "$root/release/app.AppImage"
(cd "$root/release" && ./app.AppImage --appimage-extract >/evidence/extract.log)
export GE_UI_EXE="$root/release/squashfs-root/usr/bin/giteverything-refactor-preview"
test -x "$GE_UI_EXE" && test ! -e "$root/release/squashfs-root/usr/bin/gitdesktop-flowforever"
sha256sum "$GE_UI_EXE" >/evidence/actual-preview-executable.sha256
dbus-run-session -- xvfb-run -a -s '-screen 0 1440x900x24' bash -c '
set -euo pipefail
openbox --sm-disable >/evidence/wm.log 2>&1 & wm=$!
p=""
stop_group(){ local pid="$1";kill -TERM -- "-$pid" 2>/dev/null || true;for _ in $(seq 1 80);do if ! kill -0 "$pid" 2>/dev/null;then wait "$pid" 2>/dev/null || true;return;fi;sleep .25;done;echo "Exact fixture process did not stop";return 1; }
cleanup(){ if test -n "$p" && kill -0 "$p" 2>/dev/null;then stop_group "$p" || true;fi;kill "$wm" 2>/dev/null || true; }
trap cleanup EXIT
launch(){
  local label="$1" matches count win pid
  setsid "$GE_UI_ROOT/release/squashfs-root/AppRun" >"/evidence/app-$label.log" 2>&1 & p=$!
  for _ in $(seq 1 100);do
    kill -0 "$p" || return 1;matches="";count=0
    for win in $(xdotool search --onlyvisible --name GitEverything 2>/dev/null || true);do
      pid=$(xdotool getwindowpid "$win" || true);test -n "$pid" || continue
      test "$(readlink -f "/proc/$pid/exe" 2>/dev/null || true)" = "$GE_UI_EXE" || continue
      test "$(ps -p "$pid" -o pgid= | tr -d " ")" = "$p" || continue
      count=$((count+1));matches="$win $pid"
    done
    if test "$count" = 1;then
      read -r GE_UI_WINDOW_ID GE_UI_PID <<<"$matches";export GE_UI_WINDOW_ID GE_UI_PID
      xdotool windowactivate --sync "$GE_UI_WINDOW_ID";test "$(xdotool getactivewindow)" = "$GE_UI_WINDOW_ID"
      pgrep -g "$p" -f WebKitWebProcess >"/evidence/webprocess-$label.txt"
      return
    fi
    sleep .25
  done
  return 1
}
launch first
firstpid="$GE_UI_PID";firstwin="$GE_UI_WINDOW_ID"
python3 /plugin-ui.py install-use
stop_group "$p";p=""
launch restart
test "$GE_UI_PID" != "$firstpid"
python3 /plugin-ui.py restart-remove
stop_group "$p";p=""
sha256sum -c /evidence/actual-preview-executable.sha256
printf "{\"firstPid\":%s,\"firstWindow\":%s,\"restartPid\":%s,\"restartWindow\":%s,\"independentRuntime\":true}\n" "$firstpid" "$firstwin" "$GE_UI_PID" "$GE_UI_WINDOW_ID" > /evidence/actual-window-restart.json
'
# Only remove the fixture root that this script created.
rm -rf -- "$root"
