import { describe, expect, it, vi } from "vitest";
import {
  issuePublicSettingGrant,
  previewPublicSetting,
  readGrantedPublicSettings,
  readPublicSettings,
  revokePublicSettingGrant,
  SETTINGS_AGENT_CONTRACT,
  stageConfirmedPublicSetting,
} from "@/features/settings/settings-agent-capability";
import { toDraft } from "@/features/settings/settings-form";
import { DEFAULT_SETTINGS } from "@/lib/settings/api";

const draft = toDraft(DEFAULT_SETTINGS);
const snapshot = readPublicSettings(draft);
const request = {
  capabilityId: SETTINGS_AGENT_CONTRACT.id,
  version: SETTINGS_AGENT_CONTRACT.version,
  key: "createPrsAsDraft",
  value: !snapshot.createPrsAsDraft,
};

describe("Settings agent host-only typed proposal", () => {
  it("shares no values without selection and only the selected field with its actual grant", () => {
    const none = issuePublicSettingGrant([])!;
    expect(readGrantedPublicSettings(snapshot, none)).toEqual({});
    expect(previewPublicSetting(request, snapshot, snapshot, none)).toBeNull();
    const grant = issuePublicSettingGrant(["closeToTray"])!;
    expect(readGrantedPublicSettings(snapshot, grant)).toEqual({
      closeToTray: snapshot.closeToTray,
    });
    expect(previewPublicSetting(request, snapshot, snapshot, grant)).toBeNull();
    expect(readGrantedPublicSettings(snapshot, { ...grant })).toBeNull();
    expect(issuePublicSettingGrant(["closeToTray", "closeToTray"])).toBeNull();
    expect(issuePublicSettingGrant(["mcpServers" as never])).toBeNull();
  });

  it("revokes a granted proposal on context loss and denies a different same-key grant", () => {
    const setField = vi.fn();
    const first = issuePublicSettingGrant(["createPrsAsDraft"])!;
    const offer = previewPublicSetting(request, snapshot, snapshot, first)!;
    const replacement = issuePublicSettingGrant(["createPrsAsDraft"])!;
    expect(
      stageConfirmedPublicSetting(
        offer,
        snapshot,
        snapshot,
        replacement,
        setField,
      ),
    ).toBe(false);
    revokePublicSettingGrant(first);
    expect(readGrantedPublicSettings(snapshot, first)).toBeNull();
    expect(previewPublicSetting(request, snapshot, snapshot, first)).toBeNull();
    expect(
      stageConfirmedPublicSetting(offer, snapshot, snapshot, first, setField),
    ).toBe(false);
    expect(setField).not.toHaveBeenCalled();
  });

  it("returns an allowlisted projection and refuses arbitrary keys, values and versions", () => {
    expect(Object.keys(snapshot).sort()).toEqual([
      "closeToTray",
      "createPrsAsDraft",
      "showBoardSelectionHint",
      "showLineStageHint",
      "showSelectionHint",
    ]);
    const grant = issuePublicSettingGrant(["createPrsAsDraft"])!;
    for (const invalid of [
      { ...request, key: "mcpServers" },
      { ...request, key: "hideAi" },
      { ...request, value: "true" },
      { ...request, version: "2.0.0" },
      { ...request, extra: true },
      { ...request, capabilityId: "other" },
    ])
      expect(
        previewPublicSetting(invalid, snapshot, snapshot, grant),
      ).toBeNull();
  });
  it("previews without writing and stages one confirmed field only", () => {
    const setField = vi.fn();
    const grant = issuePublicSettingGrant(["createPrsAsDraft"])!;
    const proposal = previewPublicSetting(request, snapshot, snapshot, grant);
    expect(proposal).not.toBeNull();
    expect(setField).not.toHaveBeenCalled();
    expect(
      stageConfirmedPublicSetting(
        proposal!,
        snapshot,
        snapshot,
        grant,
        setField,
      ),
    ).toBe(true);
    expect(setField).toHaveBeenCalledTimes(1);
    expect(setField).toHaveBeenCalledWith("createPrsAsDraft", request.value);
    expect(
      stageConfirmedPublicSetting(
        proposal!,
        snapshot,
        snapshot,
        grant,
        setField,
      ),
    ).toBe(false);
    expect(setField).toHaveBeenCalledTimes(1);
  });
  it("refuses stale saved or draft values before staging", () => {
    const setField = vi.fn();
    const changed = { ...snapshot, createPrsAsDraft: request.value };
    const grant = issuePublicSettingGrant(["createPrsAsDraft"])!;
    const proposal = previewPublicSetting(request, snapshot, snapshot, grant)!;
    expect(
      stageConfirmedPublicSetting(proposal, changed, snapshot, grant, setField),
    ).toBe(false);
    const secondGrant = issuePublicSettingGrant(["createPrsAsDraft"])!;
    const second = previewPublicSetting(
      request,
      snapshot,
      snapshot,
      secondGrant,
    )!;
    expect(
      stageConfirmedPublicSetting(
        second,
        snapshot,
        changed,
        secondGrant,
        setField,
      ),
    ).toBe(false);
    const thirdGrant = issuePublicSettingGrant(["createPrsAsDraft"])!;
    const forged = {
      ...previewPublicSetting(request, snapshot, snapshot, thirdGrant)!,
    };
    expect(
      stageConfirmedPublicSetting(
        forged,
        snapshot,
        snapshot,
        thirdGrant,
        setField,
      ),
    ).toBe(false);
    expect(setField).not.toHaveBeenCalled();
  });
});
