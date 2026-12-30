import type { ExtensionState, ViewNode } from "./api";
import { createDynamicViewSession } from "./dynamic-view-session";
import type { ContributionIdentity } from "./registry";

/**
 * Fixture-only normalized Core output adapter. The executable registry and
 * declarative UI registry are DIFFERENT authorities. A trusted host explicitly
 * binds an exact installed executable to an exact permitted UI slot; no
 * executable registration/enable or contribution grant is inferred here.
 * No production caller, IPC, raw worker decoder, runtime or Git access.
 */
export type ExecutableIdentity = Readonly<{
  id: string;
  publisher: string;
  version: string;
  packageDigest: string;
  componentDigest: string;
  sourceLockDigest: string;
  sourceLocatorDigest: string;
  resolvedMaterialDigest: string;
  appSourceVersion: string;
  appBundleVersion: string;
}>;
type CoreWorktreeContext = Readonly<{
  repository: string;
  worktree: string;
  mr: null;
  base: string;
  head: string;
  // Rust u64 must not be narrowed to a JS number.
  generation: string;
}>;
type WorktreeSnapshot = Readonly<{
  call: string;
  head: string;
  generation: string;
  staged: number;
  unstaged: number;
  untracked: number;
  conflicted: number;
}>;
type WorktreeSummary = Readonly<{
  snapshot: WorktreeSnapshot;
  status: "clean" | "dirty" | "conflicted";
}>;
/** The Core must create this only AFTER native WorkerResult status is OK,
 * typed native Summary::verify succeeds and exact context/epoch/operation is
 * revalidated at publication. It is not a guest-supplied envelope. */
export type CoreWorktreeStatusResult = Readonly<{
  installed: ExecutableIdentity;
  context: CoreWorktreeContext;
  registryEpoch: string;
  session: string;
  run: string;
  sequence: 1;
  summary: WorktreeSummary;
}>;

type FixtureBinding = Readonly<{
  installed: ExecutableIdentity;
  context: CoreWorktreeContext;
  registryEpoch: string;
  session: string;
  run: string;
  snapshot: WorktreeSnapshot;
  checkout: string;
  // Exact fresh declarative fixture slot. Real executable contribution
  // registration/permission policy is intentionally not implemented.
  uiRegistry: ExtensionState;
  contribution: ContributionIdentity;
}>;

function exactFields(
  value: unknown,
  fields: readonly string[],
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((key) => Object.hasOwn(value, key))
  );
}
function sameFields(value: unknown, expected: Record<string, unknown>) {
  return (
    exactFields(value, Object.keys(expected)) &&
    Object.entries(expected).every(([k, v]) => Object.is(value[k], v))
  );
}
function opaque(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
function uuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      value,
    )
  );
}
function hex(value: unknown, length: number): value is string {
  return (
    typeof value === "string" &&
    value.length === length &&
    /^[a-f0-9]+$/.test(value) &&
    !/^0+$/.test(value)
  );
}
function generation(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[1-9][0-9]{0,19}$/.test(value) &&
    BigInt(value) <= 18446744073709551615n
  );
}
function validIdentity(value: ExecutableIdentity) {
  return (
    exactFields(value, [
      "id",
      "publisher",
      "version",
      "packageDigest",
      "componentDigest",
      "sourceLockDigest",
      "sourceLocatorDigest",
      "resolvedMaterialDigest",
      "appSourceVersion",
      "appBundleVersion",
    ]) &&
    [
      value.id,
      value.publisher,
      value.version,
      value.appSourceVersion,
      value.appBundleVersion,
    ].every((s) => typeof s === "string" && s.length > 0 && s.length <= 256) &&
    [
      value.packageDigest,
      value.componentDigest,
      value.sourceLockDigest,
      value.sourceLocatorDigest,
      value.resolvedMaterialDigest,
    ].every((d) => hex(d, 64))
  );
}
function validContext(c: CoreWorktreeContext) {
  return (
    exactFields(c, [
      "repository",
      "worktree",
      "mr",
      "base",
      "head",
      "generation",
    ]) &&
    opaque(c.repository) &&
    opaque(c.worktree) &&
    c.mr === null &&
    (hex(c.base, 40) || hex(c.base, 64)) &&
    hex(c.head, c.base.length) &&
    generation(c.generation)
  );
}
function validSnapshot(s: WorktreeSnapshot, c: CoreWorktreeContext) {
  if (
    !exactFields(s, [
      "call",
      "head",
      "generation",
      "staged",
      "unstaged",
      "untracked",
      "conflicted",
    ]) ||
    !hex(s.call, 32) ||
    s.head !== c.head ||
    s.generation !== c.generation
  )
    return false;
  const counts = [s.staged, s.unstaged, s.untracked, s.conflicted];
  return (
    counts.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 4096) &&
    counts.reduce((a, b) => a + b, 0) <= 4096
  );
}
function status(s: WorktreeSnapshot): WorktreeSummary["status"] {
  return s.conflicted > 0
    ? "conflicted"
    : s.staged || s.unstaged || s.untracked
      ? "dirty"
      : "clean";
}
function project(s: WorktreeSnapshot): ViewNode[] {
  // Values and labels are host-derived; no guest controls labels, UI type,
  // navigation, callback, command, URL, path, HEAD display or capability.
  return [
    {
      type: "table",
      id: "worktree-status",
      label: "Worktree status",
      columns: [
        { id: "field", label: "Field" },
        { id: "value", label: "Value" },
      ],
      rows: [
        { id: "status", cells: ["Status", status(s)] },
        { id: "staged", cells: ["Staged", String(s.staged)] },
        { id: "unstaged", cells: ["Unstaged", String(s.unstaged)] },
        { id: "untracked", cells: ["Untracked", String(s.untracked)] },
        { id: "conflicted", cells: ["Conflicted", String(s.conflicted)] },
      ],
    },
  ];
}

/** A first-party fixture adapter for one-shot typed status publication. It
 * only accepts the host-owned normalized result for this exact run. Every
 * authoritative host transition retires the previous renderer lease. A future
 * native publisher still must guarantee ordering/revocation across the bridge;
 * this constructor is not a production authority. */
export function createWorktreeStatusViewFixture() {
  const controller = createDynamicViewSession();
  type Lease = NonNullable<ReturnType<typeof controller.begin>>;
  let bound: { binding: FixtureBinding; lease: Lease; owner: symbol } | null =
    null;
  function retire() {
    bound = null;
    controller.replaceAuthority(null);
  }
  return {
    subscribe: controller.subscribe,
    getSnapshot: controller.getSnapshot,
    retire,
    bind(binding: FixtureBinding): symbol | null {
      retire();
      if (
        !validIdentity(binding.installed) ||
        !validContext(binding.context) ||
        !validSnapshot(binding.snapshot, binding.context) ||
        !opaque(binding.checkout) ||
        !uuid(binding.registryEpoch) ||
        !uuid(binding.session) ||
        !uuid(binding.run)
      )
        return null;
      const frozen = structuredClone(binding);
      controller.replaceAuthority({
        registryEpoch: frozen.registryEpoch,
        context: {
          kind: "worktree",
          repo: frozen.context.repository,
          checkout: frozen.checkout,
          worktree: frozen.context.worktree,
        },
        registry: frozen.uiRegistry,
      });
      const lease = controller.begin(
        frozen.contribution,
        frozen.session,
        frozen.run,
      );
      if (!lease) {
        retire();
        return null;
      }
      const owner = Symbol();
      bound = { binding: frozen, lease, owner };
      return owner;
    },
    publish(owner: symbol, result: CoreWorktreeStatusResult): boolean {
      const current = bound;
      if (!current || current.owner !== owner) return false;
      const { binding: b, lease } = current;
      if (
        !exactFields(result, [
          "installed",
          "context",
          "registryEpoch",
          "session",
          "run",
          "sequence",
          "summary",
        ]) ||
        !sameFields(result.installed, b.installed) ||
        !sameFields(result.context, b.context) ||
        result.registryEpoch !== b.registryEpoch ||
        result.session !== b.session ||
        result.run !== b.run ||
        result.sequence !== 1 ||
        !exactFields(result.summary, ["snapshot", "status"]) ||
        !sameFields(result.summary.snapshot, b.snapshot) ||
        result.summary.status !== status(b.snapshot)
      )
        return false;
      // A single-shot native result maps to one full, host-constructed
      // update. Same run replay is refused by sequence validation.
      return controller.accept(lease, {
        ...lease,
        sequence: 1,
        nodesJson: JSON.stringify(project(b.snapshot)),
      });
    },
  };
}
