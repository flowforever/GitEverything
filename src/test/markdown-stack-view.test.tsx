import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ExtensionSummary,
  StructuredView,
} from "@/features/extensions/api";
import { deriveContributions } from "@/features/extensions/registry";
import { StructuredViewContent } from "@/features/extensions/StructuredViewContent";
import {
  validPassiveView,
  validStructuredView,
} from "@/features/extensions/structured-view";
import manifest from "../../examples/plugins/markdown-stack-guide/manifest.json";
import { structuredPlugin } from "./structured-view-fixture";

const sample = manifest.contributes.views as StructuredView[];
const progress = (id: string) => ({
  type: "progress",
  id,
  label: "Progress",
  value: 50,
});
const stack = (id: string, children: unknown[]) => ({
  type: "stack",
  id,
  label: "Group",
  children,
});
const markdown = (id: string, content: string) => ({
  type: "markdown",
  id,
  label: "Notes",
  content,
});
afterEach(() => document.documentElement.classList.remove("dark"));
describe("bounded passive Markdown/stack host UI", () => {
  for (const theme of ["light", "dark"])
    it(`renders accessible labelled groups and inert Markdown in ${theme}`, () => {
      document.documentElement.classList.toggle("dark", theme === "dark");
      const onAction = vi.fn();
      const { container } = render(
        <StructuredViewContent view={sample[0]!} onAction={onAction} />,
      );
      const group = screen.getByRole("region", { name: "Project checklist" });
      expect(
        within(group).getByRole("heading", { name: "Project checklist" }),
      ).toBeVisible();
      expect(
        within(group).getByRole("region", { name: "Read-only project guide" }),
      ).toBeVisible();
      expect(
        within(group).getByRole("heading", { name: "Prepare review" }),
      ).toBeVisible();
      expect(within(group).getAllByRole("listitem")).toHaveLength(2);
      expect(within(group).getByText("current branch").tagName).toBe("STRONG");
      expect(within(group).getByText("README.md").tagName).toBe("CODE");
      expect(
        within(group).getByRole("progressbar", { name: "Example progress" }),
      ).toHaveAttribute("value", "35");
      expect(container.querySelectorAll("script,iframe,img,a")).toHaveLength(0);
      expect(onAction).not.toHaveBeenCalled();
      // Structural DOM snapshot is the same in both themes: host token classes,
      // no inline style or package-controlled theme/DOM. Visual CSS checked separately.
      expect(group.className).toContain("border");
      expect(container.querySelector("[style]")).toBeNull();
    });
  it("renders literal hostile text, never creates HTML/link/image/handler or guest action; passive shelf valid", () => {
    const view = {
      ...sample[2]!,
      nodes: [
        markdown(
          "literal",
          "<script src=x></script> [link](https://example.invalid) ![img](https://example.invalid/x)",
        ),
      ],
    } as StructuredView;
    expect(validPassiveView(view)).toBe(true);
    const onAction = vi.fn(),
      { container } = render(
        <StructuredViewContent view={view} onAction={onAction} />,
      );
    expect(screen.getByText(/<script src=x>/)).toBeVisible();
    expect(
      container.querySelectorAll("script,iframe,img,a,button"),
    ).toHaveLength(0);
    expect(onAction).not.toHaveBeenCalled();
  });
  it("all three sample locations mount from exact enabled zero-permission registry", () => {
    const plugin = {
      ...structuredPlugin(),
      contributes: { views: sample },
    } as ExtensionSummary;
    const registry = deriveContributions({
      developerMode: true,
      plugins: [plugin],
    });
    expect(registry.dashboards).toHaveLength(1);
    expect(registry.workDashboards).toHaveLength(1);
    expect(registry.passiveDashboards).toHaveLength(1);
    expect(validStructuredView(structuredPlugin().contributes.views![0])).toBe(
      true,
    );
  });
  it("retains old structured labels and table cells containing internal FEFF", () => {
    const view = {
      ...sample[0]!,
      nodes: [
        { ...progress("p"), label: "a\ufeffb" },
        {
          type: "table",
          id: "t",
          label: "a\ufeffb",
          columns: [{ id: "c", label: "a\ufeffb" }],
          rows: [{ id: "r", cells: ["a\ufeffb"] }],
        },
      ],
    };
    expect(validStructuredView(view)).toBe(true);
    const { container } = render(
      <StructuredViewContent view={view as StructuredView} />,
    );
    expect(container.textContent).toContain("a\ufeffb");
  });
  it("rejects nested actions or groups, duplicate child/top-level IDs and bounded content before render", () => {
    const button = {
      type: "button",
      id: "action",
      label: "Open",
      commandId: "repo.history",
      enabled: true,
    };
    const bad = [
      [markdown("bad", "")],
      [markdown("bad", " \n ")],
      [markdown("bad", "a\u0000b")],
      [markdown("bad", "a\tb")],
      [markdown("bad", "a\rb")],
      [markdown("bad", "a\u202eb")],
      [markdown("bad", "a\ufeffb")],
      [markdown("bad", "a\u061cb")],
      [markdown("bad", "a\u200eb")],
      [markdown("bad", "a\u200fb")],
      [markdown("bad", "a\u2028b")],
      [markdown("bad", "a\u2029b")],
      [markdown("bad", "\ud800")],
      [markdown("bad", "é".repeat(257))],
      [markdown("bad", Array(65).fill("x").join("\n"))],
      [markdown("bad", Array(10).fill("x".repeat(512)).join("\n"))],
      [{ ...markdown("bad", "x"), url: "https://example.invalid" }],
      [stack("g", [])],
      [stack("g", [button])],
      [stack("g", [stack("nested", [progress("p")])])],
      [
        stack(
          "g",
          Array.from({ length: 9 }, (_, i) => progress("p" + i)),
        ),
      ],
      [stack("same", [progress("same")])],
      [stack("g", [progress("p")]), progress("p")],
      [
        stack(
          "g1",
          Array.from({ length: 8 }, (_, i) => progress("a" + i)),
        ),
        stack(
          "g2",
          Array.from({ length: 8 }, (_, i) => progress("b" + i)),
        ),
      ],
    ];
    const onAction = vi.fn();
    const result = render(
      <StructuredViewContent view={sample[0]!} onAction={onAction} />,
    );
    for (const nodes of bad) {
      const view = { ...sample[0]!, nodes } as unknown as StructuredView;
      expect(validStructuredView(view)).toBe(false);
      result.rerender(
        <StructuredViewContent view={view} onAction={onAction} />,
      );
      expect(screen.getByText("Unsupported extension view.")).toBeVisible();
      expect(screen.queryByRole("button")).toBeNull();
    }
    expect(onAction).not.toHaveBeenCalled();
  });
});
