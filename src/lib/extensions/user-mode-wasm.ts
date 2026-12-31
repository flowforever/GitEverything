import {
  type DisabledExecutableExact,
  decodeDisabledExecutableExact,
} from "./executable-quarantine-inspection";
/** Decoder for the separate, user-approved language-only Worker lane.
 * A status receipt is presentation, not an authorization token. */
export type UserModeWasmStatus = Readonly<{
  kind: "user-mode";
  exact: DisabledExecutableExact;
  enabled: boolean;
  workerAvailable: boolean;
  role:
    | "pure-transform"
    | "typed-consumer"
    | "provider-only"
    | "action-only"
    | "unsupported-mixed";
  targetPrepared: boolean;
  languageSandbox: true;
  osContainment: false;
  protectedMode: false;
  reason:
    | "ready"
    | "disabled"
    | "worker-unavailable"
    | "developer-mode-required"
    | "incompatible-package"
    | "unsupported-profile";
}>;
export type UserModeWasmResult = Readonly<{
  kind: "user-mode";
  capability: "giteverything.worktree-status";
  requestId: string;
  revision: string;
  generation: string;
  summary: string;
  reviewNoteProposal?: Readonly<{ token: string }>;
  languageSandbox: true;
  osContainment: false;
  protectedMode: false;
}>;
const flags = ["languageSandbox", "osContainment", "protectedMode"] as const;
function exact(value: unknown, keys: readonly string[]) {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return null;
  const row = value as Record<string, unknown>;
  return Object.keys(row).length === keys.length &&
    keys.every((key) => Object.hasOwn(row, key))
    ? row
    : null;
}
function userMode(row: Record<string, unknown>) {
  return (
    row.kind === "user-mode" &&
    row.languageSandbox === true &&
    row.osContainment === false &&
    row.protectedMode === false
  );
}
function boundedText(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Array.from(value).length <= max &&
    Array.from(value).every((ch) => {
      const n = ch.codePointAt(0)!;
      return (
        n >= 32 &&
        !(n >= 127 && n <= 159) &&
        !(n >= 0x202a && n <= 0x202e) &&
        !(n >= 0x2066 && n <= 0x2069) &&
        !(n >= 0xd800 && n <= 0xdfff)
      );
    })
  );
}
export function decodeUserModeWasmStatus(
  raw: unknown,
): UserModeWasmStatus | null {
  const row = exact(raw, [
    "kind",
    "exact",
    "enabled",
    "workerAvailable",
    "role",
    "targetPrepared",
    "reason",
    ...flags,
  ]);
  const identity = row ? decodeDisabledExecutableExact(row.exact) : null;
  if (
    !row ||
    !identity ||
    !userMode(row) ||
    typeof row.enabled !== "boolean" ||
    typeof row.workerAvailable !== "boolean" ||
    typeof row.targetPrepared !== "boolean" ||
    !(
      row.role === "pure-transform" ||
      row.role === "typed-consumer" ||
      row.role === "provider-only" ||
      row.role === "action-only" ||
      row.role === "unsupported-mixed"
    ) ||
    !(
      (row.reason === "ready" &&
        row.enabled &&
        row.workerAvailable &&
        row.role !== "unsupported-mixed") ||
      (row.reason === "disabled" && !row.enabled && row.workerAvailable) ||
      (row.reason === "worker-unavailable" && !row.workerAvailable) ||
      (row.reason === "developer-mode-required" &&
        row.enabled &&
        row.workerAvailable) ||
      row.reason === "incompatible-package" ||
      (row.reason === "unsupported-profile" && row.role === "unsupported-mixed")
    )
  )
    return null;
  return Object.freeze({
    kind: "user-mode",
    exact: identity,
    enabled: row.enabled,
    workerAvailable: row.workerAvailable,
    role: row.role,
    targetPrepared: row.targetPrepared,
    reason: row.reason,
    languageSandbox: true,
    osContainment: false,
    protectedMode: false,
  });
}
export function decodeUserModeWasmResult(
  raw: unknown,
  requestId: string,
): UserModeWasmResult | null {
  const hasOffer =
    raw !== null &&
    typeof raw === "object" &&
    Object.hasOwn(raw, "reviewNoteProposal");
  const row = exact(raw, [
    "kind",
    "capability",
    "requestId",
    "revision",
    "generation",
    "summary",
    ...flags,
    ...(hasOffer ? ["reviewNoteProposal"] : []),
  ]);
  if (
    !row ||
    !userMode(row) ||
    row.capability !== "giteverything.worktree-status" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      requestId,
    ) ||
    row.requestId !== requestId ||
    !boundedText(row.revision, 64) ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(row.revision) ||
    !boundedText(row.generation, 20) ||
    !/^[1-9][0-9]{0,19}$/.test(row.generation) ||
    BigInt(row.generation) > 18446744073709551615n ||
    !boundedText(row.summary, 256)
  )
    return null;
  const offer = hasOffer ? exact(row.reviewNoteProposal, ["token"]) : null;
  if (
    hasOffer &&
    (!offer ||
      typeof offer.token !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        offer.token,
      ))
  )
    return null;
  return Object.freeze({
    kind: "user-mode",
    capability: "giteverything.worktree-status",
    requestId,
    revision: row.revision,
    generation: row.generation,
    summary: row.summary,
    ...(offer
      ? { reviewNoteProposal: Object.freeze({ token: offer.token as string }) }
      : {}),
    languageSandbox: true,
    osContainment: false,
    protectedMode: false,
  });
}

export function decodeUserModeReviewNoteCreated(raw: unknown): boolean {
  const row = exact(raw, ["kind", "created"]);
  return row?.kind === "review-note-created" && row.created === true;
}

export function decodeUserModeCancel(raw: unknown): boolean | null {
  const row = exact(raw, ["kind", "requested"]);
  return row?.kind === "cancel-requested" && typeof row.requested === "boolean"
    ? row.requested
    : null;
}

export type UserModeProviderSelection = Readonly<{
  provider: DisabledExecutableExact;
  capabilityId: string;
  version: string;
  operation: string;
  schemaDigest: string;
}>;
export type UserModeProviderChoice = UserModeProviderSelection &
  Readonly<{ selected: boolean }>;
const contractId = /^[a-z0-9][a-z0-9-]{0,62}\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const stableVersion =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;
const operationName = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export function userModeChoiceKey(choice: UserModeProviderSelection): string {
  return JSON.stringify([
    choice.provider.identity.id,
    choice.provider.identity.version,
    choice.provider.identity.packageSha256,
    choice.provider.incarnation,
    choice.provider.epoch,
    choice.capabilityId,
    choice.version,
    choice.operation,
    choice.schemaDigest,
  ]);
}
export function decodeUserModeProviderChoices(
  raw: unknown,
  consumer: DisabledExecutableExact,
): UserModeProviderChoice[] | null {
  if (!Array.isArray(raw) || raw.length > 64) return null;
  const result: UserModeProviderChoice[] = [];
  const unique = new Set<string>();
  const selected = new Set<string>();
  for (const value of raw) {
    const row = exact(value, [
      "provider",
      "capabilityId",
      "version",
      "operation",
      "schemaDigest",
      "selected",
    ]);
    const provider = row ? decodeDisabledExecutableExact(row.provider) : null;
    if (
      !row ||
      !provider ||
      provider.identity.id === consumer.identity.id ||
      typeof row.capabilityId !== "string" ||
      row.capabilityId.length > 104 ||
      !contractId.test(row.capabilityId) ||
      row.capabilityId.split(".")[1]!.length > 40 ||
      typeof row.version !== "string" ||
      row.version.length > 32 ||
      !stableVersion.test(row.version) ||
      row.version.split(".").some((part) => Number(part) > 0xffffffff) ||
      typeof row.operation !== "string" ||
      row.operation.length > 40 ||
      !operationName.test(row.operation) ||
      typeof row.schemaDigest !== "string" ||
      !/^[0-9a-f]{64}$/.test(row.schemaDigest) ||
      row.schemaDigest === "0".repeat(64) ||
      typeof row.selected !== "boolean"
    )
      return null;
    const choice: UserModeProviderChoice = Object.freeze({
      provider,
      capabilityId: row.capabilityId,
      version: row.version,
      operation: row.operation,
      schemaDigest: row.schemaDigest,
      selected: row.selected,
    });
    const key = userModeChoiceKey(choice);
    const group = JSON.stringify([choice.capabilityId, choice.operation]);
    if (unique.has(key) || (choice.selected && selected.has(group)))
      return null;
    unique.add(key);
    if (choice.selected) selected.add(group);
    if (selected.size > 4) return null;
    result.push(choice);
  }
  return result;
}
export function userModeProviderSelection(
  choice: UserModeProviderChoice,
): UserModeProviderSelection {
  return {
    provider: choice.provider,
    capabilityId: choice.capabilityId,
    version: choice.version,
    operation: choice.operation,
    schemaDigest: choice.schemaDigest,
  };
}
