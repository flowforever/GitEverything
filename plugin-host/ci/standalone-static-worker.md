# Standalone static Worker closure (inactive, unsigned)

This recipe produces **only** a standalone Linux x86_64 Worker candidate, not
a GitEverything installer or authorization to run a Worker. The existing
GNU dynamic host binary cannot satisfy Core's strict static ELF profile.
Windows/macOS header sanity helpers remain inactive, not compatibility proof.

The exact current frozen source is 91a91212eda85298bbeefa65e2b8047c587264b1,
tree a75d74bd3d71157ea4ce982f3e12ddc671759b51. The older preview-package lock
receipt is **not** substituted for this source's lock. Source/manifest/lock/
unchanged parser are pinned and checked before and after compilation.

- A separately reviewed, manual GitHub-hosted Ubuntu 24.04 x86_64 workflow
  (the adjacent YAML is purposely inactive) installs musl-tools from apt's
  signed indexes; the script verifies exact installed package versions,
  checksums, selected execution/linker files against downloaded .deb bytes
  and official Rust 1.98.0 host/target archives against distribution hashes.
- Cargo fetch is locked, native runtime graph is checked offline, then two
  fresh release builds target x86_64-unknown-linux-musl. No App build or
  dynamic fallback. CRT-static, non-PIE, separate code, non-executable stack,
  RELRO, NOW, max-page 64 KiB/common-page 4 KiB, and exact remapping are fixed.
  The 64 KiB segment spacing is a conservative attempt to avoid GNU ld file
  page overlap; **the unchanged parser is authoritative**. If real musl
  output is incompatible or bytes differ, stop; no weakened profile.
- The original Core static_elf.rs is imported by a tiny separate Rust
  wrapper. The parser's own synthetic tests must run; the wrapper checks an
  inherited held file descriptor, never executes the candidate. The Python
  parent verifies regular single-link identity and size/SHA before and after
  inspection and after copying; each stage write is bounded by the retained
  descriptor’s original byte length and binary-size ceiling. Two fresh digests must match. A static shape
  is neither machine-code validation nor confinement evidence.
- The resulting raw artifact is non-executable mode 0400, and a separate
  unsigned evidence manifest records exact sources, actual tools/archives,
  target libraries, package versions, commands, env, graph, shim, tests and
  binary checksums. Artifact upload is only reached after full success.
  No keys, deployment receipt, signing, installer, production process,
  real provider, installed plugin or ledger admission. A real authenticated
  installation receipt requires the actual app and installer identity;
  the host-verifier trust path is deliberately untouched.

Local guard tests: `python -B plugin-host/ci/standalone_static_worker.test.py`.
Hosted run is not authorized by this proposal. Actual standalone musl Worker
compile/reproduction remains pending until the exact manually authorized
workflow runs successfully on the supported host. Offline validation includes
the unchanged Core parser's three synthetic native Rust tests and the shim's
held-descriptor acceptance of a synthetic static GNU ELF/rejection of a
dynamic one using verified Rust 1.98.0; these are NOT Worker build evidence.
No macOS/Windows native behavior or production launch claim.
