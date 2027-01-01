import { invoke } from "@/lib/tauri/invoke";
import {
  PUBLIC_SETTING_KEYS,
  type PublicSettingKey,
  type PublicSettingSnapshot,
  type SettingProposal,
} from "./settings-agent-capability";

type GrantedValues = Readonly<Partial<PublicSettingSnapshot>>;
type Preference = Readonly<{
  key: PublicSettingKey;
  saved: boolean;
  draft: boolean;
}>;

/**
 * Core Settings UI owner token only. Never send it to a model or adapter.
 * Native verifies packaged main-window ownership, typed selected snapshot,
 * exact context and one-shot Stage receipt. This is not a CLI Agent grant.
 */
export type NativeSettingsSurface = Readonly<{
  contextId: string;
  section: string;
  saved: GrantedValues;
  draft: GrantedValues;
}>;

const id = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    value,
  );

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function closed(value: Record<string, unknown>, keys: readonly string[]) {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

export async function beginNativeSettingsSurface(
  section: string,
  saved: GrantedValues,
  draft: GrantedValues,
): Promise<NativeSettingsSurface> {
  const preferences: Preference[] = [];
  for (const key of PUBLIC_SETTING_KEYS) {
    const hasSaved = Object.hasOwn(saved, key),
      hasDraft = Object.hasOwn(draft, key);
    if (hasSaved !== hasDraft) throw new Error("Settings context mismatch");
    if (!hasSaved) continue;
    const savedValue = saved[key],
      draftValue = draft[key];
    if (typeof savedValue !== "boolean" || typeof draftValue !== "boolean")
      throw new Error("Settings context mismatch");
    preferences.push({ key, saved: savedValue, draft: draftValue });
  }
  // No hidden extra key may be serialized to native.
  if (
    !preferences.length ||
    Object.keys(saved).length !== preferences.length ||
    Object.keys(draft).length !== preferences.length
  )
    throw new Error("Settings context mismatch");
  const wire = record(
    await invoke<unknown>("settings_chat_begin", { section, preferences }),
  );
  try {
    if (
      !wire ||
      !closed(wire, ["contextId", "section", "preferences"]) ||
      !id(wire.contextId) ||
      wire.section !== section ||
      !Array.isArray(wire.preferences) ||
      wire.preferences.length !== preferences.length
    )
      throw new Error("Settings context mismatch");
    const grantedSaved: Partial<Record<PublicSettingKey, boolean>> = {};
    const grantedDraft: Partial<Record<PublicSettingKey, boolean>> = {};
    for (const raw of wire.preferences) {
      const row = record(raw);
      const expected = row && preferences.find((item) => item.key === row.key);
      if (
        !row ||
        !expected ||
        !closed(row, ["key", "saved", "draft"]) ||
        row.saved !== expected.saved ||
        row.draft !== expected.draft ||
        Object.hasOwn(grantedSaved, expected.key)
      )
        throw new Error("Settings context mismatch");
      grantedSaved[expected.key] = expected.saved;
      grantedDraft[expected.key] = expected.draft;
    }
    return Object.freeze({
      contextId: wire.contextId,
      section,
      saved: Object.freeze(grantedSaved),
      draft: Object.freeze(grantedDraft),
    });
  } catch (error) {
    if (wire && id(wire.contextId))
      void invoke<unknown>("settings_chat_revoke", {
        contextId: wire.contextId,
      }).catch(() => undefined);
    throw error;
  }
}

function proposalPayload(proposal: SettingProposal) {
  return {
    key: proposal.key,
    value: proposal.value,
    expectedSaved: proposal.expectedSaved,
    expectedDraft: proposal.expectedDraft,
  };
}

export async function prepareNativeSettingsOffer(
  context: NativeSettingsSurface,
  proposal: SettingProposal,
): Promise<string> {
  const wire = record(
    await invoke<unknown>("settings_chat_prepare", {
      contextId: context.contextId,
      section: context.section,
      proposal: proposalPayload(proposal),
    }),
  );
  if (!wire || !closed(wire, ["offerId"]) || !id(wire.offerId))
    throw new Error("Settings offer mismatch");
  return wire.offerId;
}

export async function stageNativeSettingsOffer(
  context: NativeSettingsSurface,
  offerId: string,
  proposal: SettingProposal,
  saved: boolean,
  draft: boolean,
): Promise<boolean> {
  return (
    (await invoke<unknown>("settings_chat_stage", {
      contextId: context.contextId,
      section: context.section,
      offerId,
      fresh: {
        key: proposal.key,
        value: proposal.value,
        expectedSaved: saved,
        expectedDraft: draft,
      },
    })) === true
  );
}

export function revokeNativeSettingsSurface(
  context: NativeSettingsSurface,
): void {
  void invoke<unknown>("settings_chat_revoke", {
    contextId: context.contextId,
  }).catch(() => undefined);
}
