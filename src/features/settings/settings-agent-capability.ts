import type { SettingsDraft } from "./settings-form";

/**
 * Host-only Settings proposal contract. Not a generic IPC endpoint. No secret,
 * path, account, arbitrary settings key, or raw SettingsDraft serialization is
 * exposed. A future permissioned harness bridge may read/preview; only trusted
 * Settings UI may stage after the user's affirmative action. Existing Save is
 * still the only persistence path.
 */
export const SETTINGS_AGENT_CONTRACT = {
  id: "giteverything.settings-public-preferences",
  version: "1.0.0",
} as const;

const keys = [
  "closeToTray",
  "createPrsAsDraft",
  "showSelectionHint",
  "showBoardSelectionHint",
  "showLineStageHint",
] as const;
export type PublicSettingKey = (typeof keys)[number];
export type PublicSettingSnapshot = Readonly<
  Pick<SettingsDraft, PublicSettingKey>
>;

const issuedProposals = new WeakSet<object>();

export type SettingProposal = Readonly<{
  capabilityId: typeof SETTINGS_AGENT_CONTRACT.id;
  version: typeof SETTINGS_AGENT_CONTRACT.version;
  key: PublicSettingKey;
  value: boolean;
  expectedSaved: boolean;
  expectedDraft: boolean;
}>;

/** Always reconstruct a projection, never return the supplied full form. */
export function readPublicSettings(
  draft: SettingsDraft,
): PublicSettingSnapshot {
  return {
    closeToTray: draft.closeToTray,
    createPrsAsDraft: draft.createPrsAsDraft,
    showSelectionHint: draft.showSelectionHint,
    showBoardSelectionHint: draft.showBoardSelectionHint,
    showLineStageHint: draft.showLineStageHint,
  };
}

function isPublicSetting(key: unknown): key is PublicSettingKey {
  return typeof key === "string" && keys.some((candidate) => candidate === key);
}

/** Validate untrusted JSON proposal strictly; no unknown properties/version. */
export function previewPublicSetting(
  input: unknown,
  saved: PublicSettingSnapshot,
  draft: PublicSettingSnapshot,
): SettingProposal | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const row = input as Record<string, unknown>;
  if (
    Object.keys(row).length !== 4 ||
    !["capabilityId", "version", "key", "value"].every((k) =>
      Object.hasOwn(row, k),
    ) ||
    row.capabilityId !== SETTINGS_AGENT_CONTRACT.id ||
    row.version !== SETTINGS_AGENT_CONTRACT.version ||
    !isPublicSetting(row.key) ||
    typeof row.value !== "boolean"
  )
    return null;
  const preview = Object.freeze({
    capabilityId: SETTINGS_AGENT_CONTRACT.id,
    version: SETTINGS_AGENT_CONTRACT.version,
    key: row.key,
    value: row.value,
    expectedSaved: saved[row.key],
    expectedDraft: draft[row.key],
  });
  issuedProposals.add(preview);
  return preview;
}

/**
 * Called only by the trusted, rendered Settings confirmation handler (never
 * registered as an Agent operation). Re-read both values at click time: a
 * concurrent edit or persisted update invalidates this preview. Stage one
 * field through the existing form; this function never writes to disk.
 */
export function stageConfirmedPublicSetting(
  proposal: SettingProposal,
  saved: PublicSettingSnapshot,
  draft: PublicSettingSnapshot,
  setField: (key: PublicSettingKey, value: boolean) => void,
): boolean {
  // Exact host-created object, not a deserialized or forged approval. A
  // proposal is single-use even when its saved/draft comparison fails.
  if (!issuedProposals.delete(proposal)) return false;
  if (
    proposal.capabilityId !== SETTINGS_AGENT_CONTRACT.id ||
    proposal.version !== SETTINGS_AGENT_CONTRACT.version ||
    !isPublicSetting(proposal.key) ||
    typeof proposal.value !== "boolean" ||
    saved[proposal.key] !== proposal.expectedSaved ||
    draft[proposal.key] !== proposal.expectedDraft
  )
    return false;
  setField(proposal.key, proposal.value);
  return true;
}
