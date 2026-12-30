/** Read-only Core adapter for a future genuinely native-owned curated subscription.
 * No invoke command, global event channel, provider endpoint, process launch,
 * renderer-supplied session authority, or plugin API is implemented here.
 * Native attachment remains unavailable until a real issuer is deployed.
 */
export type CuratedProjectionProvider = "pi" | "opencode";
export type CuratedOutcome = "completed" | "failed" | "cancelled";
type ToolCategory = "read" | "write" | "edit" | "search" | "shell" | "other";
type ToolStatus = "declared" | "running" | "progress" | "completed" | "failed";

export interface CuratedProjectionBinding {
  subscriptionId: string;
  runId: string;
  generation: string;
  provider: CuratedProjectionProvider;
}
export interface CuratedProjectionTool {
  key: string;
  category: ToolCategory;
  status: ToolStatus;
}
export interface CuratedProjectionFrame extends CuratedProjectionBinding {
  deliverySequence: number;
  nativeSequence: number;
  assistantText: string;
  tools: CuratedProjectionTool[];
  checkoutChanges: string[] | null;
  outcome: CuratedOutcome | null;
}

/** Implemented by the Core native route only after actual owner selection.
 * An injected source is not proof of production support; no default source
 * and no user/renderer identifiers are accepted by open().
 */
export interface NativeCuratedProjectionSource {
  open(): Promise<{
    binding: unknown;
    // Native owner must bind this listener before delivering any frame.
    listen(onFrame: (frame: unknown) => void): () => void;
    close(): void | Promise<void>;
  }>;
}

const MAX_EVENTS = 1024;
const MAX_STREAM = 64 * 1024;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const categories = new Set<ToolCategory>([
  "read",
  "write",
  "edit",
  "search",
  "shell",
  "other",
]);
const statuses = new Set<ToolStatus>([
  "declared",
  "running",
  "progress",
  "completed",
  "failed",
]);
const outcomes = new Set<CuratedOutcome>(["completed", "failed", "cancelled"]);
const bindingFields = ["subscriptionId", "runId", "generation", "provider"];
const frameFields = [
  ...bindingFields,
  "deliverySequence",
  "nativeSequence",
  "assistantText",
  "tools",
  "checkoutChanges",
  "outcome",
];
const encoder = new TextEncoder();

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("curated-projection-record");
  return value as Record<string, unknown>;
}
function requireValue(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}
function exactKeys(value: Record<string, unknown>, fields: readonly string[]) {
  requireValue(
    Object.keys(value).length === fields.length &&
      fields.every((key) => Object.hasOwn(value, key)),
    "curated-projection-fields",
  );
}
function generation(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[1-9][0-9]{0,19}$/.test(value) &&
    BigInt(value) <= 18446744073709551615n
  );
}
function bindingFrom(value: Record<string, unknown>): CuratedProjectionBinding {
  const {
    subscriptionId,
    runId,
    generation: ownerGeneration,
    provider,
  } = value;
  requireValue(
    typeof subscriptionId === "string" &&
      UUID.test(subscriptionId) &&
      typeof runId === "string" &&
      UUID.test(runId) &&
      generation(ownerGeneration) &&
      (provider === "pi" || provider === "opencode"),
    "curated-projection-binding",
  );
  return { subscriptionId, runId, generation: ownerGeneration, provider };
}
export function parseCuratedProjectionBinding(
  value: unknown,
): CuratedProjectionBinding {
  const v = record(value);
  exactKeys(v, bindingFields);
  return bindingFrom(v);
}
function validSequence(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= MAX_EVENTS
  );
}
function relativeObservation(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    encoder.encode(value).length <= 4096 &&
    !value.includes("\0") &&
    !value.startsWith("/") &&
    !/^[A-Za-z]:[\\/]/.test(value) &&
    !value.split("/").some((part) => !part || part === "." || part === "..")
  );
}
export function parseCuratedProjectionFrame(
  value: unknown,
): CuratedProjectionFrame {
  const v = record(value);
  exactKeys(v, frameFields);
  const b = bindingFrom(v);
  const {
    deliverySequence,
    nativeSequence,
    assistantText,
    tools,
    checkoutChanges,
    outcome,
  } = v;
  requireValue(
    validSequence(deliverySequence) && validSequence(nativeSequence),
    "curated-projection-sequence",
  );
  requireValue(
    typeof assistantText === "string" &&
      encoder.encode(assistantText).length <= MAX_STREAM,
    "curated-projection-text",
  );
  requireValue(
    Array.isArray(tools) && tools.length <= 512,
    "curated-projection-tools",
  );
  const seen = new Set<string>();
  const safeTools = tools.map((input): CuratedProjectionTool => {
    const tool = record(input);
    exactKeys(tool, ["key", "category", "status"]);
    const { key, category, status } = tool;
    requireValue(
      typeof key === "string" &&
        /^[0-9a-f]{64}$/.test(key) &&
        !seen.has(key) &&
        categories.has(category as ToolCategory) &&
        statuses.has(status as ToolStatus),
      "curated-projection-tool",
    );
    seen.add(key);
    return {
      key,
      category: category as ToolCategory,
      status: status as ToolStatus,
    };
  });
  requireValue(
    checkoutChanges === null ||
      (Array.isArray(checkoutChanges) &&
        checkoutChanges.length <= 24 &&
        checkoutChanges.every(relativeObservation)),
    "curated-projection-checkout",
  );
  requireValue(
    outcome === null || outcomes.has(outcome as CuratedOutcome),
    "curated-projection-outcome",
  );
  return {
    ...b,
    deliverySequence,
    nativeSequence,
    assistantText,
    tools: safeTools,
    checkoutChanges:
      checkoutChanges === null ? null : ([...checkoutChanges] as string[]),
    outcome: outcome as CuratedOutcome | null,
  };
}
function sameBinding(a: CuratedProjectionBinding, b: CuratedProjectionBinding) {
  return (
    a.subscriptionId === b.subscriptionId &&
    a.runId === b.runId &&
    a.generation === b.generation &&
    a.provider === b.provider
  );
}
function snapshot(frame: CuratedProjectionFrame): CuratedProjectionFrame {
  return {
    ...frame,
    tools: frame.tools.map((tool) => ({ ...tool })),
    checkoutChanges:
      frame.checkoutChanges === null ? null : [...frame.checkoutChanges],
  };
}

/** One exact native-issued observation. It does not start or cancel a run.
 * Renderer consumes normalized snapshots only; all trust checks stay native.
 */
export class CuratedProjectionSubscription {
  private binding: CuratedProjectionBinding | null = null;
  private latest: CuratedProjectionFrame | null = null;
  private started = false;
  private closed = false;
  private stop: (() => void) | null = null;
  private closeNative: (() => void | Promise<void>) | null = null;
  readonly productionAvailable = false as const; // Not an installed production route.
  async start(
    source: NativeCuratedProjectionSource,
    onSnapshot: (frame: CuratedProjectionFrame) => void,
  ): Promise<void> {
    requireValue(!this.started && !this.closed, "curated-projection-started");
    this.started = true;
    const native = await source.open();
    if (this.closed) {
      await native.close();
      return;
    }
    this.closeNative = () => native.close();
    try {
      this.binding = parseCuratedProjectionBinding(native.binding);
      const stop = native.listen((value) => {
        if (this.closed || this.binding === null) return;
        let frame: CuratedProjectionFrame;
        try {
          const identity = bindingFrom(record(value));
          if (!sameBinding(identity, this.binding)) return; // Foreign generation/run has no effect.
          frame = parseCuratedProjectionFrame(value);
        } catch {
          void this.dispose().catch(() => {
            /* The local observation is already revoked; no renderer retry. */
          });
          return;
        }
        const last = this.latest;
        if (last !== null && frame.deliverySequence === last.deliverySequence) {
          // Native delivery retry is idempotent iff the exact normalized bytes agree.
          if (JSON.stringify(frame) !== JSON.stringify(last))
            void this.dispose().catch(() => {
              /* The local observation is already revoked; no renderer retry. */
            });
          return;
        }
        if (
          frame.deliverySequence !== (last?.deliverySequence ?? 0) + 1 ||
          (last !== null &&
            (last.outcome !== null ||
              frame.nativeSequence <= last.nativeSequence))
        ) {
          void this.dispose().catch(() => {
            /* The local observation is already revoked; no renderer retry. */
          });
          return;
        }
        this.latest = snapshot(frame);
        try {
          onSnapshot(snapshot(frame));
        } catch {
          void this.dispose().catch(() => {
            /* The local observation is already revoked; no renderer retry. */
          });
        }
      });
      // Listen may synchronously emit a malformed frame and retire us.
      if (this.closed) stop();
      else this.stop = stop;
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }
  read(): CuratedProjectionFrame | null {
    return this.latest === null ? null : snapshot(this.latest);
  }
  async dispose(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.binding = null;
    this.latest = null;
    const stop = this.stop;
    this.stop = null;
    const close = this.closeNative;
    this.closeNative = null;
    try {
      stop?.();
    } finally {
      await close?.();
    }
  }
}
