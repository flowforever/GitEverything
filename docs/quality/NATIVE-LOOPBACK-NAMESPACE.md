# Supplemental native Linux loopback-only namespace wrapper

Standalone, **not wired into the proven core native regression**. Run only
inside owner repository flowforever/GitEverything on a disposable actual
GitHub-hosted Linux runner, after dependency installation, Tauri build and
synthetic checkout creation. No network fetch/build inside this wrapper.
No real GitHub/GitLab auth or token is needed or copied.

`scripts/e2e-native-network-namespace.py` accepts only the fixed approved
supplemental child command `/bin/bash scripts/e2e-native-linux-display.sh`
(the latter is supplied by the separate supplemental job). It checks that
both files are tracked and unchanged at the exact GITHUB_SHA checkout.
No arbitrary root shell, command, externally supplied executable or host
firewall/route/DNS configuration changes.

## Hosted workflow integration

The caller prepares and owns (exact runner UID/GID, no symlinks, private
root mode 0700):

- GITHUB_WORKSPACE exact canonical checkout; GITHUB_ACTIONS=true,
  RUNNER_OS=Linux, RUNNER_ENVIRONMENT=github-hosted, GITHUB_REPOSITORY,
  GITHUB_SHA, GITHUB_RUN_ID are the actual GitHub runner values.
- GE_NATIVE_DIR is a direct canonical child of RUNNER_TEMP, name beginning
  `ge-native-`; contains `home,cache,config,data,runtime` fixture dirs.
- GE_NATIVE_REPO = GE_NATIVE_DIR/home/FixtureCheckout, actual owned .git
  directory, initially no remote, credential/http/SSH or included Git
  configuration. GE_NATIVE_BIN = GE_NATIVE_DIR/gitdesktop (existing
  prebuilt synthetic test app). GE_E2E_OUTPUT_DIR is a distinct direct
  runner-temp child with `ge-native-` prefix, outside fixture cleanup.
- GE_NATIVE_SCENARIO is the explicit supplemental scenario label
  (lowercase alphanumerics/hyphens, ≤64 chars). The display dispatcher must
  separately allowlist its supported scenarios.
- No preexisting GH_CONFIG_DIR/GLAB_CONFIG_DIR, credentials, or tmp under
  fixture root. Wrapper creates fresh private `gh-config`, `glab-config`,
  and `tmp` directories. Do not reuse a fixture after a failed namespace
  attempt, or recover by pointing it at a real profile.

Example after build/fixture setup, in the actual checkout:

```bash
python3 scripts/e2e-native-network-namespace.py \
  --path-entry "$(dirname "$(readlink -f "$(command -v node)")")" \
  --path-entry "$HOME/.cargo/bin" \
  -- /bin/bash scripts/e2e-native-linux-display.sh
```

Use path-entry only for canonical setup-node bin directories under actual
GitHub hosted tool cache `/opt/hostedtoolcache` and the exact passwd runner's
`~/.cargo/bin` (tauri-driver). Fixed system executable PATH otherwise.
No setup-pnpm/install command is needed inside the display child. The
wrapper constructs a clean explicit environment; it does not preserve the
whole parent PATH, proxy/SSH/D-Bus/X11 session variables, GH/GITHUB/GitLab
tokens, credential helper env, Bash injection env, or personal profile.
Git only allows local file transport, ignores system/global config and
disables prompts. Fresh synthetic XDG/HOME, GH_CONFIG_DIR, GLAB_CONFIG_DIR
and TMPDIR are explicitly set.

## Guarded kernel and privilege sequence

1. Check hosted runner and exact fixture/checkout identity. Reject personal
   or self-hosted runners, missing executable/tool, credential files,
   remote-configured fixture, malformed paths or stale proof/config.
2. Execute actual `sudo -n unshare --net --mount --propagation private`
   with trusted OS-owned absolute tools, no preserved incoming environment.
   Inside, verify actual sudo UID/GID/user, net namespace and mount
   namespace both differ from their recorded original AND actual sudo
   parent namespace. Verify mount propagation is private. No modification
   takes place if namespace identity differs unexpectedly or cannot be read.
3. In that new net namespace, require only lo before enabling it. Inspect
   kernel netlink JSON for interfaces, addresses and IPv4/IPv6 all routing
   tables. Require only up loopback, 127.0.0.1, all routes limited to
   127.0.0.0/8 or ::1/128, no gateway/default route, no other interfaces.
   Verify `/sys/class/net` contains only lo as well. If the kernel's sysfs
   view retained the original mount network context, a read-only
   nosuid/nodev/noexec sysfs view may be mounted **only inside the newly
   verified private mount namespace**. No mount event propagates to host.
4. Use `setpriv` with exact real/effective runner UID/GID, empty supplementary
   groups, no-new-privileges and zero inheritable/ambient/bounding
   capabilities. Recheck actual process credentials and CapInh/CapPrm/
   CapEff/CapBnd/CapAmb from /proc/self/status, actual net+mount namespace,
   kernel network routes, and sysfs before child execution. Only then add
   `GE_NATIVE_NETWORK_ISOLATED=1` to scrubbed child env.
5. Run the fixed child as original unprivileged runner, no retained
   privileged descriptors. Check network/mount identity and all routes
   again after child returns. Proof files are opened exclusively before
   child execution, held by the original inode, and cannot be rewritten
   through a substituted symlink. Child failure or failed postcheck is
   nonzero. There is no software-only/fake-env/host-network fallback.

Kernel references: [network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html),
[unshare](https://man7.org/linux/man-pages/man1/unshare.1.html),
[mount namespaces](https://man7.org/linux/man-pages/man7/mount_namespaces.7.html).
This is a disposable network isolation guard, not a general filesystem or
process sandbox. Do not execute unknown/unreviewed plugins or packages
through this wrapper. Native fixture display code owns and cleans its
synthetic Xvfb/DBus/app process lifecycle. NNP and capability drop can
prevent privileged helpers such as privileged FUSE operations; if the
supplemental scenario requires them and cannot run, report blocked rather
than weaken the isolation. The core existing native job stays independent.

## Deterministic evidence schema

Identical initial JSON is written before child runs to
`$GE_NATIVE_DIR/network-isolation.json` and
`$GE_E2E_OUTPUT_DIR/network-isolation.json`. During child execution:

```json
{
  "schemaVersion": 1,
  "scope": "disposable hosted Linux loopback-only network namespace",
  "sourceSha": "<exact GITHUB_SHA>",
  "githubRunId": "<actual GITHUB_RUN_ID>",
  "scenario": "<GE_NATIVE_SCENARIO>",
  "fixtureRoot": "<canonical GE_NATIVE_DIR>",
  "parentNetns": "net:[123]",
  "privateNetns": "net:[456]",
  "parentMountns": "mnt:[123]",
  "privateMountns": "mnt:[456]",
  "sysfsRemountedPrivate": false,
  "uid": 1001,
  "gid": 1001,
  "supplementaryGroups": [],
  "capabilitiesDropped": true,
  "noNewPrivileges": true,
  "credentialEnvironmentAllowlistOnly": true,
  "freshGhConfig": true,
  "freshGlabConfig": true,
  "loopbackOnly": true,
  "noNonLoopbackRoutes": true,
  "defaultRoute": false,
  "networkBefore": {
    "interfaces": ["lo"],
    "loopbackAddresses": ["127.0.0.1", "::1"],
    "allRoutes": ["127.0.0.0/8", "127.0.0.1/32", "::1/128"],
    "nonLoopbackRoutes": 0,
    "defaultRoute": false,
    "sysfsInterfaces": ["lo"]
  },
  "result": "running"
}
```

The numeric identities, route list, IPv6 existence and sysfs remount flag
above are illustrative only; the actual proof records observed values.
Node consumers independently require actual non-root UID, marker,
canonical fixtureRoot, selected source/scenario, /proc/self/ns/net equal
privateNetns and different from parentNetns, and /sys/class/net only lo.
After child finishes, both proof files additionally record childExitCode,
networkAfter (same schema) and final result passed/failed. Only the complete
actual hosted evidence can prove isolation; the example above and unit
tests cannot.

## Local validation

Local guard tests exercise actual policy inputs and synthetic ip JSON:
8 tests, including unknown/non-hosted runner, wrong source/scenario,
non-loopback/down interface, external address/default/gateway route,
shared mount namespace/propagation, retained credentials/groups/caps,
unsafe/symlink fixture paths, stale auth configuration and arbitrary PATH
rejection. Actual local invocation refuses non-hosted runner. This executor
has no sudo and is not a GitHub-hosted runner: **no actual unshare, root
network configuration, native display execution or isolation proof was
performed locally.** Hosted pilot must prove the real mechanism before any
supplemental evidence is accepted.
