# Installed Node toolchain trust

Native packaged main window, active registered checkout lease, current account,
enabled built-in epoch and native user dialog are the only trust admission
path. The UI can request project_tools_trust_node_toolchain with only its
current opaque lease. The native owner picks an explicit node/node.exe file
and the existing manager package folder containing package.json. It shows the
exact canonical executable, installed package metadata version, distribution,
entry and bounded verified file count, and asks for explicit per-project trust.
No auto-discovery, PATH fallback, Corepack, downloads, installation or version
process is run. No active Run UI is introduced by this step.

The selected Node must be regular no-follow/no-reparse, single-link, named
node/node.exe, executable on Unix and have the platform executable-format
header. The installed manager requires strict duplicate-free package metadata,
recognized package name, exact stable version and its known bin declaration:
npm 10/11 bin/npm-cli.js, pnpm 10 bin/pnpm.cjs, Yarn classic 1 bin/yarn.js
or Yarn 4 @yarnpkg/cli-dist bin/yarn.js. These are deliberate supported profile
candidates; actual package distribution/profile execution and Node runtime
version compatibility remain unverified. The installed package root is distinct
from the selected checkout (neither ancestor nor descendant), forbids .git,
symlinks, hardlinks, reparse points, special files, traversals and over-budget
trees. The Node path cannot be inside the checkout; a script shim cannot pass
the binary header gate. Files and directory membership and identities are
compared on verification; the full distribution is bounded to 16,384 files,
4,096 directories, 512 MiB and 30 seconds per scan. Node binary file is separately
bounded at 256 MiB. Node executable-format header and distribution metadata
are NOT signatures, cryptographic vendor authenticity, proof of Node version,
or proof against a deliberately malicious chosen executable. The user is
trusting software they installed from a trusted source. No false authenticity
claim or unconsented probe.

Trust is session-local, tied to native registration/worktree/account and
built-in epoch. A legitimate later selection of the same registered checkout
can reuse its proof with native identity/epoch revalidation; removing the repo,
changing registration, disabling the built-in, destroying the owner window or
restarting invalidates the applicable entry. Exact source plan rechecks all
bytes/identity at prepare and consume; no old trust if any file or membership
changed. The trusted toolchain record is native only, never a renderer-provided
digest or path. Missing, changed, unsupported or too-large distributions are
unavailable until user chooses a supported installed distribution.

## Next: actual Run supervisor (not included)

Use the existing native owner, actual clicked Run descriptor bound to visible
manifest identity and exact script key, and native plan/one-use grant. The
trust issuer is not a Run grant. Keep only one native owner, no generic arbitrary
command IPC. Before spawn, verify project and current built-in epoch, manifest
and manager config, current trusted full toolchain and working directory.
Launch absolute verified node with direct argv [absolute manager JS, run,
exact script], never shell interpolation or .cmd/.bat. Clear ambient environment,
explicitly establish vetted OS/user environment, avoid NODE_OPTIONS, NODE_PATH,
untrusted manager defaults/download/redirects and external manager imports.
Account for the platform loader/shared-library dependencies and JS resolution
outside the selected distribution (not yet verified or confined). Do not claim
same-user malicious replacement resistance; this is ordinary user-level trust.
Normal explicit user project scripts can themselves execute programs, access
files/network and write as normal. No automatic Run, install or edit action.
Use a bounded native run ID, stdout/stderr stream and capped output, process
group on Unix / Job Object on Windows supporting Stop without killing unrelated
processes. Rerun starts new plan and revalidates, not cached argv authority.
If any required environment/profile proof cannot be satisfied, keep Run
unavailable rather than launch an arbitrary shell. Native candidate tests are
authored but not compiled here; real platform/package tests need hosted CI.
