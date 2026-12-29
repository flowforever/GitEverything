#!/usr/bin/bash
# Activated only by the independently reviewed dedicated hosted scope.
# Builtins only before pinning the executable search path. The registered
# workflow also invokes this file under env -i, so no BASH_ENV startup hook
# can run before these lines on the authorized route.
export PATH=/usr/bin:/bin
unset BASH_ENV ENV CDPATH PYTHONPATH PYTHONHOME PYTHONSTARTUP PYTHONUSERBASE PYTHONINSPECT PYTHONBREAKPOINT PYTHONWARNINGS PYTHONPYCACHEPREFIX PYTHONPLATLIBDIR PYTHONEXECUTABLE LD_PRELOAD LD_LIBRARY_PATH LD_AUDIT LD_DEBUG
set -euo pipefail
here=$(builtin cd -- "$(/usr/bin/dirname -- "$0")" && builtin pwd -P)
/usr/bin/python3 -I -B "$here/scope.py"
# Scope passes before any network access or root namespace provisioning.
work=$(/usr/bin/mktemp -d "${RUNNER_TEMP:?}/ge-opencode-probe.XXXXXXXX")
trap '/usr/bin/rm -rf -- "$work"' EXIT
/usr/bin/chmod 700 "$work"
/usr/bin/mkdir -m700 "$work/fixture" "$work/bin" "$work/bootstrap"
# No auth token, credential header, user config, or caller proxy. Download
# exclusively these immutable official release assets before isolation.
get() { /usr/bin/env -i PATH=/usr/bin:/bin HOME="$work/bootstrap" /usr/bin/curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 20 --max-time 180 --max-filesize "$2" "$1" -o "$3"; }
get 'https://api.github.com/repos/anomalyco/opencode/releases/tags/v2.3.2' 1048576 "$work/release.json"
get 'https://api.github.com/repos/anomalyco/opencode/git/ref/tags/v2.3.2' 65536 "$work/tag.json"
url=$(/usr/bin/env -i PATH=/usr/bin:/bin HOME="$work/bootstrap" /usr/bin/python3 -I -B - "$here" "$work" <<'PY'
import json,sys,pathlib
sys.path.insert(0,sys.argv[1]);import probe
w=pathlib.Path(sys.argv[2]);print(probe.validate_metadata(probe.decode((w/'release.json').read_bytes()),probe.decode((w/'tag.json').read_bytes())))
PY
)
get "$url" 122641607 "$work/archive.tgz"
identity=$(/usr/bin/env -i PATH=/usr/bin:/bin HOME="$work/bootstrap" /usr/bin/python3 -I -B - "$here" "$work" <<'PY'
import json,sys,pathlib
sys.path.insert(0,sys.argv[1]);import probe
w=pathlib.Path(sys.argv[2]);print(json.dumps(probe.extract_bin(w/'archive.tgz',w/'bin/opencode'),separators=(',',':')))
PY
)
# No code from the release runs on the network-enabled host. Release archive
# is never passed to inner environment; only its exact verified executable.
test -x /usr/bin/bwrap
witness_sha=$(/usr/bin/env -i PATH=/usr/bin:/bin HOME="$work/bootstrap" /usr/bin/python3 -I -B - "$here" "$work" <<'PYOUTER'
import sys,pathlib
sys.path.insert(0,sys.argv[1]);import probe
w=pathlib.Path(sys.argv[2]);p=w/'witness.json';probe.write_json(p,probe.outer_witness(pathlib.Path(sys.argv[1])/'probe.py',w));p.chmod(0o400);print(probe.digest(p))
PYOUTER
)
parent_net=$(/usr/bin/readlink /proc/self/ns/net)
uid=$(/usr/bin/id -u); gid=$(/usr/bin/id -g)
[[ "$uid" != 0 ]]
# Shell is fixed and only on a disposable GitHub-hosted runner. Root creates
# the private network namespace and enables its sole loopback; then drops
# credentials/capabilities and enters private filesystem/pid/IPC sandbox.
# Any inability to establish one of these primitives fails closed.
/usr/bin/sudo -n /usr/bin/unshare --net --mount --pid --fork --kill-child /usr/bin/bash --noprofile --norc -ceu '
  export PATH=/usr/bin:/bin
  unset BASH_ENV ENV CDPATH PYTHONPATH PYTHONHOME LD_PRELOAD LD_LIBRARY_PATH LD_AUDIT
  parent=$1; uid=$2; gid=$3; here=$4; work=$5; witness_sha=$6
  [[ $(/usr/bin/readlink /proc/self/ns/net) != "$parent" ]]
  /usr/sbin/ip link set lo up
  # Require routing/links from actual kernel before dropping privileges.
  [[ $(/usr/sbin/ip -o link show | /usr/bin/wc -l) == 1 ]]
  [[ -z $(/usr/sbin/ip -4 route show) ]]
  exec /usr/bin/setpriv --reuid "$uid" --regid "$gid" --clear-groups --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs \
    /usr/bin/env -i PATH=/usr/bin:/bin /usr/bin/bwrap --unshare-user --unshare-pid --unshare-ipc --unshare-uts --disable-userns --assert-userns-disabled --cap-drop ALL --die-with-parent --new-session \
      --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/sbin /sbin \
      --dev /dev --proc /proc --tmpfs /tmp --dir /etc --dir /home --dir /root --dir /var --dir /run \
      --ro-bind "$here/probe.py" /fixture-controller.py --ro-bind "$work/witness.json" /fixture-witness.json --ro-bind "$work/bin" /fixture-bin --bind "$work/fixture" /fixture --remount-ro /proc --remount-ro / \
      --clearenv --setenv PATH /usr/bin:/bin --setenv LANG C.UTF-8 --chdir /fixture \
      /usr/bin/python3 -I -B /fixture-controller.py --inside --witness-sha "$witness_sha"
' bash "$parent_net" "$uid" "$gid" "$here" "$work" "$witness_sha" </dev/null 2>&1 | /usr/bin/cat
# Copy *only* bounded evidence, never private fake HOME, worktrees or binary.
# Failure does not produce an admission artifact. The outer original release
# artifact digest and final inode are rechecked by the independently scoped job.
/usr/bin/python3 -I -B - "$work" "${RUNNER_TEMP:?}/ge-opencode-probe-evidence" <<'PY'
import hashlib,json,pathlib,sys,shutil,stat
w,d=map(pathlib.Path,sys.argv[1:]);d.mkdir(mode=0o700)
p=w/'fixture/probe-result.json';s=p.stat(follow_symlinks=False)
assert stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_size<8*1024*1024
r=json.loads(p.read_bytes());assert r['success'] is True and r['providerInteropVerified'] is False and r['productionAuthority'] is False
with (w/'archive.tgz').open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==r['assetSha256']
with (w/'bin/opencode').open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==r['executable']['sha256']
shutil.copyfile(p,d/'probe-result.json');shutil.copyfile(w/'release.json',d/'release.json');shutil.copyfile(w/'tag.json',d/'tag.json')
PY
