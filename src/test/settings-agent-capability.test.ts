import { describe, expect, it, vi } from "vitest";
import {
  previewPublicSetting,
  readPublicSettings,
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
  it("returns an allowlisted projection and refuses arbitrary keys, values and versions", () => {
    expect(Object.keys(snapshot).sort()).toEqual([
      "closeToTray",
      "createPrsAsDraft",
      "showBoardSelectionHint",
      "showLineStageHint",
      "showSelectionHint",
    ]);
    for (const invalid of [
      { ...request, key: "mcpServers" },
      { ...request, key: "hideAi" },
      { ...request, value: "true" },
      { ...request, version: "2.0.0" },
      { ...request, extra: true },
      { ...request, capabilityId: "other" },
    ])
      expect(previewPublicSetting(invalid, snapshot, snapshot)).toBeNull();
  });
  it("previews without writing and stages one confirmed field only", () => {
    const setField = vi.fn();
    const proposal = previewPublicSetting(request, snapshot, snapshot);
    expect(proposal).not.toBeNull();
    expect(setField).not.toHaveBeenCalled();
    expect(
      stageConfirmedPublicSetting(proposal!, snapshot, snapshot, setField),
    ).toBe(true);
    expect(setField).toHaveBeenCalledTimes(1);
    expect(setField).toHaveBeenCalledWith("createPrsAsDraft", request.value);
    expect(
      stageConfirmedPublicSetting(proposal!, snapshot, snapshot, setField),
    ).toBe(false);
    expect(setField).toHaveBeenCalledTimes(1);
  });
  it("refuses stale saved or draft values before staging", () => {
    const setField = vi.fn();
    const changed = { ...snapshot, createPrsAsDraft: request.value };
    const proposal = previewPublicSetting(request, snapshot, snapshot)!;
    expect(
      stageConfirmedPublicSetting(proposal, changed, snapshot, setField),
    ).toBe(false);
    const second = previewPublicSetting(request, snapshot, snapshot)!;
    expect(
      stageConfirmedPublicSetting(second, snapshot, changed, setField),
    ).toBe(false);
    const forged = { ...previewPublicSetting(request, snapshot, snapshot)! };
    expect(
      stageConfirmedPublicSetting(forged, snapshot, snapshot, setField),
    ).toBe(false);
    expect(setField).not.toHaveBeenCalled();
  });
});
