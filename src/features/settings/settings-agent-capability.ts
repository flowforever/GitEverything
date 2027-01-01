import type { SettingsDraft } from "./settings-form";

/**
 * Host-only Settings proposal contract. No generic IPC, secret or raw draft
 * serialization. Each HTTP assistant turn receives only fields the user chose.
 * Stage is a separate user action; normal Settings Save alone persists.
 */
export const SETTINGS_AGENT_CONTRACT = {
  id: "giteverything.settings-public-preferences",
  version: "1.0.0",
} as const;

export const PUBLIC_SETTING_KEYS = [
  "closeToTray",
  "createPrsAsDraft",
  "showSelectionHint",
  "showBoardSelectionHint",
  "showLineStageHint",
] as const;

export type PublicSettingKey = (typeof PUBLIC_SETTING_KEYS)[number];
export type PublicSettingSnapshot = Readonly<
  Pick<SettingsDraft, PublicSettingKey>
>;

/** Opaque renderer-local, per-turn selection; never serialize this authority. */
export type PublicSettingGrant = Readonly<{
  keys: readonly PublicSettingKey[];
}>;
const liveGrants = new WeakSet<PublicSettingGrant>();
const issuedProposals = new WeakMap<SettingProposal, PublicSettingGrant>();

export type SettingProposal = Readonly<{
  capabilityId: typeof SETTINGS_AGENT_CONTRACT.id;
  version: typeof SETTINGS_AGENT_CONTRACT.version;
  key: PublicSettingKey;
  value: boolean;
  expectedSaved: boolean;
  expectedDraft: boolean;
}>;

/** Trusted form projection; this is NOT the model-visible projection. */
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
  return (
    typeof key === "string" &&
    PUBLIC_SETTING_KEYS.some((candidate) => candidate === key)
  );
}

/** Only trusted Settings UI selection mints a grant. Empty means no disclosure. */
export function issuePublicSettingGrant(
  keys: readonly PublicSettingKey[],
): PublicSettingGrant | null {
  if (
    !Array.isArray(keys) ||
    keys.length > PUBLIC_SETTING_KEYS.length ||
    keys.some((key) => !isPublicSetting(key)) ||
    new Set(keys).size !== keys.length
  )
    return null;
  const grant = Object.freeze({ keys: Object.freeze([...keys]) });
  liveGrants.add(grant);
  return grant;
}

export function revokePublicSettingGrant(grant: PublicSettingGrant): void {
  liveGrants.delete(grant);
}

function allows(grant: PublicSettingGrant, key: PublicSettingKey): boolean {
  return liveGrants.has(grant) && grant.keys.includes(key);
}

/** The only projection sent to the HTTP provider. No unselected values. */
export function readGrantedPublicSettings(
  snapshot: PublicSettingSnapshot,
  grant: PublicSettingGrant,
): Readonly<Partial<PublicSettingSnapshot>> | null {
  if (!liveGrants.has(grant)) return null;
  const projection: Partial<Record<PublicSettingKey, boolean>> = {};
  for (const key of grant.keys) {
    if (typeof snapshot[key] !== "boolean") return null;
    projection[key] = snapshot[key];
  }
  return Object.freeze(projection);
}

/** Validate untrusted JSON proposal strictly and against that exact turn grant. */
export function previewPublicSetting(
  input: unknown,
  saved: PublicSettingSnapshot,
  draft: PublicSettingSnapshot,
  grant: PublicSettingGrant,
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
    !allows(grant, row.key) ||
    typeof row.value !== "boolean" ||
    typeof saved[row.key] !== "boolean" ||
    typeof draft[row.key] !== "boolean"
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
  issuedProposals.set(preview, grant);
  return preview;
}

/**
 * Trusted user confirmation handler only. Recheck exact grant and both values
 * at click time. Proposal and grant are consumed even on a stale attempt.
 * Staging touches one field in the existing form; it never writes to disk.
 */
export function stageConfirmedPublicSetting(
  proposal: SettingProposal,
  saved: PublicSettingSnapshot,
  draft: PublicSettingSnapshot,
  grant: PublicSettingGrant,
  setField: (key: PublicSettingKey, value: boolean) => void,
): boolean {
  const owner = issuedProposals.get(proposal);
  if (!owner || owner !== grant) return false;
  issuedProposals.delete(proposal);
  const permitted =
    liveGrants.delete(grant) && grant.keys.includes(proposal.key);
  if (
    !permitted ||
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
