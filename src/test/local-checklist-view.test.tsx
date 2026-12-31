import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ExtensionSummary,
  StructuredView,
} from "@/features/extensions/api";
import { ExtensionDashboardPanel } from "@/features/extensions/ExtensionDashboardPanel";
import { deriveContributions } from "@/features/extensions/registry";
import { StructuredViewContent } from "@/features/extensions/StructuredViewContent";
import {
  type StructuredHostContext,
  StructuredViewHost,
} from "@/features/extensions/StructuredViewHost";
import {
  validPassiveView,
  validStructuredView,
} from "@/features/extensions/structured-view";
import { useUiStore } from "@/lib/stores/ui";
import manifest from "../../examples/plugins/local-checklist/manifest.json";
import { structuredPlugin } from "./structured-view-fixture";

const sample = manifest.contributes.views as StructuredView[];
const initialUi = useUiStore.getState();
afterEach(() => {
  cleanup();
  useUiStore.setState(initialUi);
});
describe("local checklist declarative UI", () => {
  it("mounts the enabled zero-permission installed views and changes only host-local state", () => {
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
    const action = vi.fn();
    const { rerender } = render(
      <StructuredViewContent
        view={sample[0]!}
        onAction={action}
        localInteractions
      />,
    );
    const first = screen.getByRole("checkbox", { name: "Confirm comparison" });
    expect(first).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Inspect draft" }),
    ).toBeChecked();
    expect(screen.getByText("1/2")).toBeVisible();
    fireEvent.click(first);
    expect(first).toBeChecked();
    expect(screen.getByText("2/2")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(first).not.toBeChecked();
    fireEvent.click(first);
    rerender(
      <StructuredViewContent
        key="different-scope"
        view={sample[1]!}
        onAction={action}
        localInteractions
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: "Confirm comparison" }),
    ).not.toBeChecked();
    expect(action).not.toHaveBeenCalled();
  });
  for (const surface of ["repo", "myWork"] as const) {
    it(`automatically resets actual ${surface} Host scope and denies stale context or disabled owner`, () => {
      const plugin = {
        ...structuredPlugin(),
        contributes: { views: sample },
      } as ExtensionSummary;
      const registry = (owner = plugin) =>
        deriveContributions({ developerMode: true, plugins: [owner] });
      const entries = (owner = plugin) =>
        surface === "repo"
          ? registry(owner).dashboards
          : registry(owner).workDashboards;
      const navigate = vi.fn();
      const context = (second: boolean): StructuredHostContext =>
        surface === "repo"
          ? {
              kind: "repo",
              repoPath: second ? "/fixture/b" : "/fixture/a",
              navigate,
            }
          : { kind: "myWork", queue: second ? "watched" : "mine", navigate };
      const switchScope = (second: boolean, wrongRoute = false) => {
        act(() => {
          if (surface === "repo") {
            useUiStore.setState({
              view: "repo",
              repoPath: second ? "/fixture/b" : "/fixture/a",
              repoTab: wrongRoute ? "changes" : "extensions",
            });
          } else {
            useUiStore.setState({
              view: wrongRoute ? "repo" : "mywork",
              workCategory: second ? "watched" : "mine",
            });
          }
        });
      };
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 } },
      });
      const first = () =>
        screen.getByRole("checkbox", { name: "Confirm comparison" });
      const direct = (second: boolean) => (
        <QueryClientProvider client={client}>
          <StructuredViewHost entry={entries()[0]!} context={context(second)} />
        </QueryClientProvider>
      );
      switchScope(false);
      const result = render(direct(false));
      expect(first()).toBeEnabled();
      fireEvent.click(first());
      expect(first()).toBeChecked();
      // A lost scope must retire input even if React observes only the final A.
      act(() => {
        if (surface === "repo") {
          useUiStore.setState({ repoPath: "/fixture/b" });
          useUiStore.setState({ repoPath: "/fixture/a" });
        } else {
          useUiStore.setState({ workCategory: "watched" });
          useUiStore.setState({ workCategory: "mine" });
        }
      });
      expect(first()).toBeEnabled();
      expect(first()).not.toBeChecked();
      fireEvent.click(first());
      // The Core store can move before the still-mounted host receives new props.
      switchScope(true);
      expect(first()).toBeDisabled();
      expect(first()).not.toBeChecked();
      result.rerender(direct(true));
      expect(first()).toBeEnabled();
      fireEvent.click(first());
      expect(first()).toBeChecked();
      switchScope(false);
      result.rerender(direct(false));
      expect(first()).toBeEnabled();
      expect(first()).not.toBeChecked();
      fireEvent.click(first());
      switchScope(false, true);
      expect(first()).toBeDisabled();
      expect(first()).not.toBeChecked();
      switchScope(false);
      expect(first()).toBeEnabled();
      result.unmount();

      const panel = (owner: ExtensionSummary) => (
        <QueryClientProvider client={client}>
          <ExtensionDashboardPanel
            dashboards={entries(owner)}
            verifying={false}
            surface={surface}
            actionContext={context(false)}
          />
        </QueryClientProvider>
      );
      const mounted = render(panel(plugin));
      fireEvent.click(first());
      expect(first()).toBeChecked();
      mounted.rerender(
        panel({ ...plugin, version: "1.1.0", digest: "b".repeat(64) }),
      );
      expect(first()).not.toBeChecked();
      fireEvent.click(first());
      mounted.rerender(panel({ ...plugin, enabled: false }));
      expect(screen.queryByRole("checkbox")).toBeNull();
      mounted.rerender(panel(plugin));
      expect(first()).toBeEnabled();
      expect(first()).not.toBeChecked();
      expect(navigate).not.toHaveBeenCalled();
      mounted.unmount();
      client.clear();
    });
  }
  it("keeps settings previews read-only and rejects passive or nested interactive controls", () => {
    render(<StructuredViewContent view={sample[0]!} />);
    expect(
      screen.getByRole("checkbox", { name: "Confirm comparison" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
    const node = sample[0]!.nodes[0]!;
    expect(validPassiveView({ ...sample[0]!, location: "mr.review" })).toBe(
      false,
    );
    expect(
      validStructuredView({
        ...sample[0]!,
        nodes: [
          { type: "stack", id: "group", label: "Group", children: [node] },
        ],
      }),
    ).toBe(false);
    expect(
      validStructuredView({
        ...sample[0]!,
        nodes: [{ ...node, onChange: "run" }],
      }),
    ).toBe(false);
  });
});
