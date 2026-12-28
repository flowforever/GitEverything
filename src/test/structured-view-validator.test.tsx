import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  ExtensionSummary,
  StructuredView,
} from "@/features/extensions/api";
import { deriveContributions } from "@/features/extensions/registry";
import { StructuredViewContent } from "@/features/extensions/StructuredViewContent";
import { validStructuredView } from "@/features/extensions/structured-view";
import { structuredPlugin } from "./structured-view-fixture";

describe("structured view renderer safety", () => {
  it("refuses hostile shape, unsupported route, ambiguous IDs, row width and bounds before mounting", () => {
    const plugin = structuredPlugin();
    const base = plugin.contributes.views![0] as StructuredView;
    expect(validStructuredView(base)).toBe(true);
    const bad: unknown[] = [
      { ...base, sections: [] },
      { ...base, nodes: null },
      {
        ...base,
        nodes: [
          {
            type: "html",
            id: "raw",
            label: "Raw",
            content: "<script>alert(1)</script>",
          },
        ],
      },
      {
        ...base,
        nodes: [
          {
            type: "button",
            id: "wrong",
            label: "Wrong",
            enabled: true,
            commandId: "myWork.mine",
          },
        ],
      },
      {
        ...base,
        nodes: [
          {
            type: "button",
            id: "wrong",
            label: "Wrong",
            enabled: true,
            commandId: "repo.history",
            handler: "execute",
          },
        ],
      },
      {
        ...base,
        nodes: [{ type: "progress", id: "bad", label: "Bad", value: 101 }],
      },
      {
        ...base,
        nodes: [{ type: "progress", id: "bad", label: "Bad", value: 0.5 }],
      },
      {
        ...base,
        nodes: [{ type: "progress", id: "bad", label: "Bad", value: "45" }],
      },
      { ...base, nodes: [base.nodes[0], base.nodes[0]] },
      {
        ...base,
        nodes: [
          {
            type: "table",
            id: "table",
            label: "Table",
            columns: [{ id: "a", label: "A" }],
            rows: [{ id: "row", cells: ["too", "many"] }],
          },
        ],
      },
      {
        ...base,
        nodes: Array.from({ length: 17 }, (_, i) => ({
          type: "progress",
          id: `p${i}`,
          label: "P",
          value: 1,
        })),
      },
      {
        ...base,
        nodes: [
          {
            type: "table",
            id: "table",
            label: "Table",
            columns: [{ id: "a", label: "A" }],
            rows: [{ id: "row", cells: ["é".repeat(257)] }],
          },
        ],
      },
    ];
    const onAction = vi.fn();
    const result = render(
      <StructuredViewContent
        view={bad[0] as StructuredView}
        onAction={onAction}
      />,
    );
    for (const candidate of bad) {
      expect(validStructuredView(candidate)).toBe(false);
      const malformed = {
        ...plugin,
        contributes: { views: [candidate] },
      } as unknown as ExtensionSummary;
      expect(
        deriveContributions({ developerMode: true, plugins: [malformed] })
          .dashboards,
      ).toEqual([]);
      result.rerender(
        <StructuredViewContent
          view={candidate as StructuredView}
          onAction={onAction}
        />,
      );
      expect(screen.getByText("Unsupported extension view.")).toBeVisible();
      expect(screen.queryByRole("button")).toBeNull();
    }
    expect(onAction).not.toHaveBeenCalled();
  });
  it("keeps requested permissions, disabled and wrong developer-mode views unmounted", () => {
    const plugin = structuredPlugin();
    for (const state of [
      { developerMode: false, plugins: [plugin] },
      { developerMode: true, plugins: [{ ...plugin, enabled: false }] },
      {
        developerMode: true,
        plugins: [
          {
            ...plugin,
            permissions: [{ capability: "ui.contribute", scope: "activeRepo" }],
          },
        ],
      },
    ])
      expect(deriveContributions(state).dashboards).toEqual([]);
  });
});
