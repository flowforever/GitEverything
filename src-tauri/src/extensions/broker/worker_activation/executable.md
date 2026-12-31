# Native executable-only registry and operation join (closed activation)

This is the first native Core join between the existing immutable executable
Component snapshot and the existing worker wire codec. It replaces neither
the declarative v1 registry nor v2 external Harness descriptor path, and does
not expose any new renderer command, persisted installation or process launch.
The existing declarative worker-readiness diagnostic and its tests remain
unchanged. The actual Core-owned registry is in-memory and inert; installation
and execution authority constructors are test-only until real native
acquisition/user consent and authenticated OS launch are implemented.

## Actual native mechanics

- The verified Component snapshot retains exact immutable manifest, Component,
  independently approved source lock/material/origin and app version pins.
  Its registry identity contains publisher/id/version, package/component/source
  lock digests, opaque locator/material digests and exact app source/bundle.
  No code bytes are taken from a declarative record or operation caller.
  Snapshot validation is byte identity, not Wasmtime type or execution proof.
- An executable registry instance owns at most 32 inactive immutable packages.
  No overwrite by ID; exact removal compares registry instance, epoch,
  installation incarnation and all source/package identities under one lock.
  A byte-identical reinstall is a new incarnation and epoch. An observation can
  bind only the currently installed exact identity, never synthesize authority.
- Explicit approved operation + exact private launch receipt are independent
  affine inputs. Prepared dispatch uses the **same existing GEWASM1Q/R codec**,
  exact Component bytes from the registry, immutable input, native random
  operation, session, run and wire-generation IDs, exact current context,
  worker/deployment pins and a bounded monotonic lease. No arbitrary path,
  command, provider, capability or renderer input selects the worker.
- Registry mutation atomically rotates its epoch and marks every existing
  active operation's cancellation signal. Active registrations at most 64;
  duplicate operation registration and stale stamps fail closed. A future
  exact process owner can poll this read-only signal; the registry does not
  invoke any external callback, kill processes or hold its lock across I/O.
- Cancellation and result state are serialized under the operation lock.
  A retired prepared or dispatched operation requires its exact private
  cleanup receipt; cancel request is not cancel acknowledgement. Foreign
  pipe/run/worker pins cannot terminate the owner. Premature terminal frames
  retire the prepared operation. Untrusted raw output is discarded on stale
  context, registry epoch, cancellation, expiry, invalid frame or duplicate
  consumption. Only exact terminal receipt can clear cleanup requirement.
- Single terminal output is stamped natively with opaque session/run IDs,
  exact verified context and installed identity, registry epoch and
  sequence=1; worker status and at most 64 KiB bounded bytes are still
  **untrusted**. No ViewModel/renderer event may originate from guest fields.
  Future typed host output validation and atomic current UI publication must
  happen before exposing a visible result. Do not expose the opaque epoch as
  capability or authorization. This is the single-shot pure transform ABI,
  not streaming Agent Session/automation execution.

## Remaining production gates

The actual native source materializer must independently verify directory/
npm/GitHub immutable material, origin, package and exact explicit native
approval. A durable registry needs separate schema/transaction lock, app
compatibility, downgrade and collision policy, cross-window invalidation,
startup recovery, install/revoke UI and explicit consent revocation. This
in-memory state does not claim persistence or cross-process invalidation.

The context supplied to every operation must originate from a host-owned
current window/target resolver. The native launch receipt must be minted only
after exact authenticated installed worker identity, atomic process launch,
per-OS filesystem/network/IPC/process containment, hard CPU/RSS limits and
private pipe binding. The owner must honor immediate signal/deadline,
terminate and reap the exact process tree, and release a real cleanup receipt
before terminal publication. OCI synthetic Linux proof is not a desktop
installed sandbox. Production constructors remain uninhabited; existing
Codex, declarative contributions and provider routes remain unaffected.

Native tests exercise actual registry mutex/epoch, immutable source and
Component equality, exact shared frame bytes, context and foreign launch
denials, stale identity/A-B-A reinstall, duplicate/max active registration,
pre-dispatch/active cancellation, late cleanup, malformed result and expiry.
Fixture Components are header-only bytes and fixture receipts; they do not
execute Wasm or assert a real OS process or user modal. The independent Rust
Component worker fixture remains distinct from this native lifecycle proof.
