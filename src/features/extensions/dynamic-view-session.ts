import type { ExtensionState, StructuredView, ViewNode } from "./api";
import {
  type ContributionIdentity,
  contributionKey,
  deriveContributions,
} from "./registry";
import { validStructuredView } from "./structured-view";

/** These are opaque host-owned bindings, not paths, MR URLs, account secrets,
 * worker arguments, or IDs interpreted as authority by the guest. A context
 * transition (including A→B→A) retires the lease even if the IDs later match. */
export type DynamicViewContext =
  | { kind: "repo"; repo: string; checkout: string }
  | { kind: "mr"; repo: string; mr: string; checkout: string | null }
  | { kind: "worktree"; repo: string; checkout: string; worktree: string };

type HostAuthority = {
  registryEpoch: string;
  context: DynamicViewContext;
  registry: ExtensionState;
};

/** Metadata is stamped by the trusted host, not accepted from guest output.
 * Only nodesJson is worker-originated; there is no callback/dispatch authority.
 * This is an internal boundary prototype, not a production IPC/guest API. */
export type DynamicViewUpdate = {
  registryEpoch: string;
  context: DynamicViewContext;
  identity: ContributionIdentity;
  sessionId: string;
  runId: string;
  sequence: number;
  nodesJson: string;
};

type Session = Readonly<{
  registryEpoch: string;
  context: DynamicViewContext;
  identity: ContributionIdentity;
  sessionId: string;
  runId: string;
}>;
type Snapshot = Readonly<{
  sequence: number;
  view: StructuredView;
}>;
const MAX_BYTES = 128 * 1024;
const MAX_UPDATES = 4096;
function opaque(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
function exact(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
function validContext(value: unknown): value is DynamicViewContext {
  if (value === null || typeof value !== "object" || !("kind" in value))
    return false;
  const candidate = value as Record<string, unknown>;
  switch (candidate.kind) {
    case "repo":
      return (
        exact(candidate, ["kind", "repo", "checkout"]) &&
        opaque(candidate.repo) &&
        opaque(candidate.checkout)
      );
    case "mr":
      return (
        exact(candidate, ["kind", "repo", "mr", "checkout"]) &&
        opaque(candidate.repo) &&
        opaque(candidate.mr) &&
        (candidate.checkout === null || opaque(candidate.checkout))
      );
    case "worktree":
      return (
        exact(candidate, ["kind", "repo", "checkout", "worktree"]) &&
        opaque(candidate.repo) &&
        opaque(candidate.checkout) &&
        opaque(candidate.worktree)
      );
    default:
      return false;
  }
}
function contextKey(value: DynamicViewContext) {
  return value.kind === "repo"
    ? JSON.stringify([value.kind, value.repo, value.checkout])
    : value.kind === "mr"
      ? JSON.stringify([value.kind, value.repo, value.mr, value.checkout])
      : JSON.stringify([
          value.kind,
          value.repo,
          value.checkout,
          value.worktree,
        ]);
}
function validIdentity(value: unknown): value is ContributionIdentity {
  return (
    exact(value, [
      "pluginId",
      "version",
      "digest",
      "lockDigest",
      "contributionId",
    ]) &&
    typeof value.pluginId === "string" &&
    typeof value.version === "string" &&
    typeof value.digest === "string" &&
    /^[a-f0-9]{64}$/.test(value.digest) &&
    (value.lockDigest === null ||
      (typeof value.lockDigest === "string" &&
        /^[a-f0-9]{64}$/.test(value.lockDigest))) &&
    typeof value.contributionId === "string"
  );
}
function immutable<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const item of Object.values(value)) immutable(item);
  }
  return value;
}
function matchingView(
  registry: ExtensionState,
  identity: ContributionIdentity,
) {
  const entry = deriveContributions(registry).dashboards.find(
    (candidate) =>
      contributionKey(candidate.identity) === contributionKey(identity),
  );
  return entry?.view.kind === "structured" ? entry.view : null;
}
function allowedNodes(view: StructuredView, installed: StructuredView) {
  // Dynamic output may never create a new host action or expand one that
  // the exact installed declaration had disabled. Actual dynamic dispatch
  // remains deliberately unimplemented; fixture rendering is read-only.
  return view.nodes.every(
    (node) =>
      node.type !== "checklist" &&
      (node.type !== "button" ||
        installed.nodes.some(
          (original) =>
            original.type === "button" &&
            original.id === node.id &&
            original.commandId === node.commandId &&
            original.label === node.label &&
            (!node.enabled || original.enabled),
        )),
  );
}

/** Internal, single-slot host lease; no global singleton, listener, IPC,
 * worker spawn, or production consumer. A future native owner must publish
 * registry/context transitions synchronously before accepting a normalized
 * envelope; neither the registry nor the context can come from a guest.
 * The returned session object is a host-owned reference, never serialized to
 * a worker. Retirement destroys result and lease together before notification. */
export function createDynamicViewSession() {
  let authority: HostAuthority | null = null;
  let active: Session | null = null;
  let installed: StructuredView | null = null;
  let snapshot: Snapshot | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  function retire() {
    active = null;
    installed = null;
    const changed = snapshot !== null;
    snapshot = null;
    if (changed) notify();
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    /** A new authoritative read, including failed/unavailable refresh, retires
     * the preceding generation. New activation requires explicit host begin. */
    replaceAuthority(next: HostAuthority | null) {
      authority = null;
      try {
        if (next && opaque(next.registryEpoch) && validContext(next.context))
          authority = immutable(structuredClone(next));
      } finally {
        retire();
      }
    },
    begin(
      identity: ContributionIdentity,
      sessionId: string,
      runId: string,
    ): Session | null {
      if (
        !authority ||
        !validIdentity(identity) ||
        !opaque(sessionId) ||
        !opaque(runId)
      )
        return null;
      const view = matchingView(authority.registry, identity);
      if (!view) return null;
      const changed = snapshot !== null;
      snapshot = null;
      installed = immutable(structuredClone(view));
      const session = immutable({
        registryEpoch: authority.registryEpoch,
        context: structuredClone(authority.context),
        identity: structuredClone(identity),
        sessionId,
        runId,
      });
      active = session;
      if (changed) notify();
      return session;
    },
    cancel(lease: Session) {
      if (active === lease) retire();
    },
    accept(lease: Session, update: DynamicViewUpdate): boolean {
      if (
        !authority ||
        !active ||
        !installed ||
        active !== lease ||
        !exact(update, [
          "registryEpoch",
          "context",
          "identity",
          "sessionId",
          "runId",
          "sequence",
          "nodesJson",
        ]) ||
        update.registryEpoch !== active.registryEpoch ||
        !validContext(update.context) ||
        contextKey(update.context) !== contextKey(active.context) ||
        !validIdentity(update.identity) ||
        contributionKey(update.identity) !== contributionKey(active.identity) ||
        update.sessionId !== active.sessionId ||
        update.runId !== active.runId ||
        !Number.isSafeInteger(update.sequence) ||
        update.sequence !== (snapshot?.sequence ?? 0) + 1 ||
        update.sequence > MAX_UPDATES ||
        typeof update.nodesJson !== "string" ||
        update.nodesJson.length > MAX_BYTES ||
        new TextEncoder().encode(update.nodesJson).length > MAX_BYTES
      )
        return false;
      let nodes: unknown;
      try {
        nodes = JSON.parse(update.nodesJson);
      } catch {
        return false;
      }
      const view = { ...installed, nodes: nodes as ViewNode[] };
      if (!validStructuredView(view) || !allowedNodes(view, installed))
        return false;
      snapshot = immutable({ sequence: update.sequence, view });
      notify();
      return true;
    },
  };
}
