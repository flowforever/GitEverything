import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  autoMergeChange,
  sameAutoMergeTarget,
} from "@/features/pulls/auto-merge";
import { MergePrDialog } from "@/features/pulls/MergePrDialog";
import type {
  AutoMergeState,
  AutoMergeTarget,
} from "@/lib/git/types/auto-merge";

const head = "a".repeat(40);
const target: AutoMergeTarget = {
  provider: "github",
  lens: "origin",
  number: 42,
  url: "https://github.com/demo/repo/pull/42",
  viewer: "me",
};
const state: AutoMergeState = {
  enabled: false,
  canEnable: true,
  canDisable: false,
  status: "BLOCKED",
  pipelineStatus: "",
  state: "OPEN",
  headSha: head,
  requestKey: "",
  url: target.url,
  viewer: target.viewer,
  id: "PR42",
};

describe("provider-native auto-merge confirmation", () => {
  it("checks exact URL, viewer, revision, permissions, and provider strategy before writing", () => {
    expect(
      autoMergeChange(target, state, head, true, "rebase", true),
    ).toMatchObject({
      enable: true,
      headSha: head,
      strategy: "rebase",
      deleteBranch: false,
    });
    expect(
      autoMergeChange(
        { ...target, provider: "gitlab" },
        state,
        head,
        true,
        "rebase",
      ),
    ).toBeUndefined();
    expect(
      autoMergeChange(
        { ...target, provider: "gitlab" },
        state,
        head,
        true,
        "squash",
        true,
      ),
    ).toMatchObject({ deleteBranch: true });
    expect(
      autoMergeChange(
        target,
        { ...state, canEnable: false },
        head,
        true,
        "merge",
      ),
    ).toBeUndefined();
    expect(
      autoMergeChange(
        target,
        { ...state, state: "MERGED" },
        head,
        true,
        "merge",
      ),
    ).toBeUndefined();
    expect(
      autoMergeChange(
        target,
        { ...state, url: "https://github.com/other/repo/pull/42" },
        head,
        true,
        "merge",
      ),
    ).toBeUndefined();
    expect(
      autoMergeChange(
        target,
        { ...state, viewer: "other" },
        head,
        true,
        "merge",
      ),
    ).toBeUndefined();
    expect(
      autoMergeChange(target, state, "b".repeat(40), true, "merge"),
    ).toBeUndefined();
    const sha256 = "c".repeat(64);
    expect(
      autoMergeChange(
        target,
        { ...state, headSha: sha256 },
        sha256,
        true,
        "merge",
      )?.headSha,
    ).toBe(sha256);
    const abbreviated = "c".repeat(12);
    expect(
      autoMergeChange(
        target,
        { ...state, headSha: abbreviated },
        abbreviated,
        true,
        "merge",
      ),
    ).toBeUndefined();
    expect(sameAutoMergeTarget(target, { ...target, lens: "upstream" })).toBe(
      false,
    );
    expect(sameAutoMergeTarget(target, { ...target, number: 43 })).toBe(false);
  });

  it("cancels only the observed armed request, with exact request key", () => {
    const armed = {
      ...state,
      enabled: true,
      canEnable: false,
      canDisable: true,
      requestKey: "armed-at",
    };
    expect(autoMergeChange(target, armed, head, false)).toMatchObject({
      enable: false,
      requestKey: "armed-at",
    });
    expect(autoMergeChange(target, state, head, false)).toBeUndefined();
    expect(autoMergeChange(target, armed, head, true, "merge")).toBeUndefined();
    expect(
      autoMergeChange(target, { ...armed, canDisable: false }, head, false),
    ).toBeUndefined();
  });

  function dialog(auto: boolean, heldReason?: string) {
    const onConfirm = vi.fn();
    render(
      <MergePrDialog
        open
        onClose={vi.fn()}
        number={42}
        host="GitHub"
        prNoun="pull request"
        headRefName="feature"
        baseRefName="main"
        strategyLabel="Squash merge"
        deleteBranch={false}
        onDeleteBranchChange={vi.fn()}
        headIsDefault={auto}
        deletionBlocked={false}
        pending={false}
        onConfirm={onConfirm}
        auto={auto}
        heldReason={heldReason}
      />,
    );
    return onConfirm;
  }

  it("requires explicit consent and discloses immediate or later server-side merge, without GitHub delete option", () => {
    const onConfirm = dialog(true);
    expect(screen.getByText(/possibly immediately/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Enable auto-merge" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("holds a stale or disconnected confirmation without submitting", () => {
    const onConfirm = dialog(true, "Refresh before confirming");
    const button = screen.getByRole("button", { name: "Enable auto-merge" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("retains manual merge confirmation and delete-source option", () => {
    const onConfirm = dialog(false);
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
    expect(screen.queryByText(/possibly immediately/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Squash merge" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
