#!/bin/sh
# Called only by the disposable Linux test runner. No production launch.
set -eu
root="$1"; source="$2"; runtime="$3"; state="$4"; sdk="$5"
shift 5
case "$#" in 0) ;; 1) case "$1" in complete|cancel|denied|queue) ;; *) exit 2;; esac;; *) exit 2;; esac
mount --make-rprivate /
for pair in /usr:usr "$runtime":runtime "$source":install; do
  from=${pair%:*}; to=${pair##*:}; mount --bind "$from" "$root/$to"; mount -o remount,bind,ro "$root/$to"
done
for d in plugin-sdk plugin-api; do mount --bind "$sdk/$d" "$root/sdkrepo/$d"; mount -o remount,bind,ro "$root/sdkrepo/$d"; done
mount --bind "$state" "$root/state"
mount -t proc proc "$root/proc"
for d in null random urandom zero; do mount --bind "/dev/$d" "$root/dev/$d"; done
exec chroot "$root" /usr/bin/env -i HOME=/state/home PATH=/runtime/bin:/usr/bin:/bin NODE_DISABLE_COMPILE_CACHE=1 /usr/bin/setpriv --no-new-privs --bounding-set=-all /runtime/bin/node /state/probe.mjs "$@"
