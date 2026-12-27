import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  type CellPatch,
  LifecycleEditor,
} from "@/features/automations/LifecycleEditor";
import {
  ACTION_LABELS,
  type ActionId,
  ALL_ACTION_IDS,
  type AutomationsConfigV2,
  anyAutomationEnabled,
  type BranchConditions,
  branchConditionsPass,
  effectiveActions,
  LIFECYCLE_EVENTS,
  type LifecycleEvent,
  repoEntry,
} from "@/lib/automations/types";
import {
  AUTOMATION_RULES_CONTRIBUTION,
  AUTOMATION_RULES_ID,
  hostAutomationRules,
} from "@/lib/extensions/automation-rules-adapter";

const rules = hostAutomationRules.resolve(AUTOMATION_RULES_ID);
const filters: BranchConditions = {
  include: [" release/** "],
  exclude: ["release/private/*"],
  match: "head",
};
const base: AutomationsConfigV2 = {
  schemaVersion: 2,
  lifecycles: {
    commit: {
      actions: {
        general: { enabled: true, conditions: filters },
        security: { enabled: false },
      },
    },
    "pr-open": {
      actions: {
        general: { enabled: true, conditions: filters },
        security: { enabled: true },
      },
    },
  },
  repos: {},
};

describe("fixed host-owned automation rules", () => {
  it("catalog preserves exact lifecycle/action ordering and labels; no guest registration", () => {
    expect(AUTOMATION_RULES_CONTRIBUTION.id).toBe("ge.automation-rules");
    expect(AUTOMATION_RULES_CONTRIBUTION.contributes).toEqual([
      "automation.lifecycle.grid",
      "automation.rule.eligibility",
    ]);
    expect(rules.lifecycleEvents).toEqual(["commit", "pr-open", "pr-sync"]);
    expect(LIFECYCLE_EVENTS).toEqual(rules.lifecycleEvents);
    expect(ALL_ACTION_IDS).toEqual(["general", "security"]);
    expect(ACTION_LABELS).toEqual({
      general: "AI code review",
      security: "AI security audit",
    });
    expect(Object.isFrozen(rules.actions)).toBe(true);
    expect(() =>
      hostAutomationRules.resolve("guest.rules" as typeof AUTOMATION_RULES_ID),
    ).toThrow();
    expect(rules.allowsPatch("pr-open", "general", { enabled: true })).toBe(
      true,
    );
    expect(
      rules.allowsPatch("pr-open", "security", { conditions: undefined }),
    ).toBe(true);
    for (const [lc, action, patch] of [
      ["unknown", "general", { enabled: true }],
      ["commit", "guest", { enabled: true }],
      ["commit", "general", { run: "arbitrary" }],
      ["commit", "general", { enabled: "true" }],
      [
        "commit",
        "general",
        { conditions: { include: [], exclude: [], match: "guest" } },
      ],
      [
        "commit",
        "general",
        Object.create(
          { enabled: true },
          { conditions: { value: filters, enumerable: true } },
        ),
      ],
    ] as const)
      expect(rules.allowsPatch(lc, action, patch)).toBe(false);
  });
  it("Core compatibility selectors retain inheritance, override enable/disable, stable repo identity and legacy fallback", () => {
    expect(effectiveActions(base, undefined, "commit")).toEqual([
      { action: "general", conditions: filters },
    ]);
    const override = {
      lifecycles: {
        commit: {
          general: { enabled: false },
          security: {
            enabled: true,
            conditions: { include: [], exclude: [], match: "base" as const },
          },
        },
      },
    };
    const config = {
      ...base,
      repos: { "/common/.git": override, "/legacy": { lifecycles: {} } },
    };
    expect(repoEntry(config, "/common/.git", "/worktree")).toBe(override);
    expect(repoEntry(config, "/unregistered", "/legacy")).toEqual({
      lifecycles: {},
    });
    expect(repoEntry(config, "constructor", "/none")).toBeUndefined();
    expect(effectiveActions(config, override, "commit")).toEqual([
      {
        action: "security",
        conditions: { include: [], exclude: [], match: "base" },
      },
    ]);
    expect(
      effectiveActions(base, undefined, "pr-open").map((row) => row.action),
    ).toEqual(["general", "security"]);
    expect(
      rules.resolveCell(
        { enabled: true, conditions: filters },
        { enabled: false },
      ),
    ).toEqual({ enabled: false, conditions: filters, overridden: true });
    expect(
      anyAutomationEnabled({
        schemaVersion: 2,
        lifecycles: {},
        repos: { "/r": override },
      }),
    ).toBe(true);
  });
  it("exact branch parity for include, exclude precedence, commit, source/target/either, unknown and blank branches", () => {
    expect(
      branchConditionsPass(filters, { kind: "commit", branch: "release/27" }),
    ).toBe(true);
    expect(
      branchConditionsPass(filters, {
        kind: "commit",
        branch: "release/private/a",
      }),
    ).toBe(false);
    expect(
      branchConditionsPass(filters, { kind: "commit", branch: "feature/a" }),
    ).toBe(false);
    expect(
      branchConditionsPass(filters, {
        kind: "pr-open",
        head: "release/27",
        base: "main",
      }),
    ).toBe(true);
    expect(
      branchConditionsPass(
        { ...filters, match: "base" },
        { kind: "pr-open", head: "main", base: "release/27" },
      ),
    ).toBe(true);
    expect(
      branchConditionsPass(
        { ...filters, match: "either" },
        { kind: "pr-sync", head: "release/27", base: "release/private/a" },
      ),
    ).toBe(false);
    expect(branchConditionsPass(filters, { kind: "commit" })).toBe(false);
    expect(branchConditionsPass(undefined, { kind: "commit" })).toBe(true);
    expect(
      branchConditionsPass(
        { include: [" "], exclude: [], match: "head" },
        { kind: "commit", branch: "release/27" },
      ),
    ).toBe(false);
    expect(
      branchConditionsPass(
        { ...filters, match: "arbitrary" as BranchConditions["match"] },
        { kind: "pr-open", head: "release/27" },
      ),
    ).toBe(false);
    expect(
      branchConditionsPass(undefined, { kind: "guest" as LifecycleEvent }),
    ).toBe(false);
  });
  it("unrecognized, malformed and inherited rules cannot add eligibility", () => {
    const invalid = {
      schemaVersion: 2,
      lifecycles: {
        commit: {
          actions: {
            general: { enabled: "yes" },
            security: {
              enabled: true,
              conditions: { include: [], exclude: [], match: "guest" },
            },
            guest: { enabled: true },
          },
        },
        guest: { actions: { general: { enabled: true } } },
      },
      repos: {},
    } as unknown as AutomationsConfigV2;
    expect(effectiveActions(invalid, undefined, "commit")).toEqual([]);
    expect(
      effectiveActions(invalid, undefined, "guest" as LifecycleEvent),
    ).toEqual([]);
    const inherited = {
      schemaVersion: 2,
      lifecycles: {
        commit: { actions: Object.create({ general: { enabled: true } }) },
      },
      repos: {},
    } as AutomationsConfigV2;
    expect(effectiveActions(inherited, undefined, "commit")).toEqual([]);
    expect(anyAutomationEnabled(inherited)).toBe(false);
    expect(rules.resolveCell(Object.create({ enabled: true })).enabled).toBe(
      false,
    );
    expect(
      effectiveActions(
        base,
        { lifecycles: { commit: { general: { enabled: false } } } },
        "commit",
      ),
    ).toEqual([]);
  });
  it("actual LifecycleEditor global/override draft rules keep exact labels, branch preview and patch identities", () => {
    const edit = vi.fn();
    function Grid() {
      const [cell, setCell] = useState({
        enabled: true,
        conditions: filters,
        overridden: true,
      });
      return (
        <LifecycleEditor
          cellState={(lifecycle, action) =>
            lifecycle === "commit" && action === "general"
              ? cell
              : { enabled: false, overridden: false }
          }
          onCellPatch={(
            lifecycle: LifecycleEvent,
            action: ActionId,
            patch: CellPatch,
          ) => {
            edit(lifecycle, action, patch);
            if (lifecycle === "commit" && action === "general")
              setCell((prev) => ({
                ...prev,
                enabled: patch.enabled ?? prev.enabled,
                conditions: patch.conditions ?? prev.conditions,
              }));
          }}
        />
      );
    }
    render(<Grid />);
    expect(screen.getAllByRole("heading").map((n) => n.textContent)).toEqual([
      "On commit",
      "On pull request opened",
      "On new commits to a reviewed PR",
    ]);
    expect(screen.getAllByRole("checkbox")).toHaveLength(6);
    expect(screen.getByText("Overridden")).toBeVisible();
    const commit = screen.getByRole("heading", { name: "On commit" })
      .parentElement?.parentElement;
    if (!commit) throw new Error("missing commit group");
    fireEvent.click(within(commit).getByRole("button", { name: /Conditions/ }));
    const branch = within(commit).getByRole("textbox", {
      name: "Try a branch",
    });
    fireEvent.change(branch, { target: { value: "release/27" } });
    expect(within(commit).getByText("runs")).toBeVisible();
    fireEvent.change(branch, { target: { value: "release/private/a" } });
    expect(within(commit).getByText(/skipped — excluded by/)).toBeVisible();
    expect(edit).not.toHaveBeenCalled();
    fireEvent.click(
      within(commit).getByRole("checkbox", { name: "AI code review" }),
    );
    expect(edit).toHaveBeenCalledWith("commit", "general", { enabled: false });
    expect(
      within(commit).queryByRole("textbox", { name: "Try a branch" }),
    ).toBeNull();
    fireEvent.click(
      within(commit).getByRole("checkbox", { name: "AI security audit" }),
    );
    expect(edit).toHaveBeenCalledWith("commit", "security", { enabled: true });
    expect(edit).toHaveBeenCalledTimes(2);
  });
});
