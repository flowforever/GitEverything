import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ActivityDock } from "@/features/activity/ActivityDock";
import {
  VerticalWorkTitleBar,
  WorkDocumentBar,
} from "@/features/mywork/WorkDocumentBar";
import { emitNotification } from "@/lib/notifications/emit";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import {
  clearAllNotifications,
  useNotifications,
} from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, structuredClone(DEFAULT_SETTINGS));
  const tree = (layout: "horizontal" | "vertical" | "compact") => (
    <QueryClientProvider client={client}>
      {layout !== "horizontal" && (
        <VerticalWorkTitleBar
          native={false}
          collapsed={layout === "compact"}
          title=""
          bindings={new Map()}
          onSwitchLayout={() => undefined}
          dockDragActive={false}
          activityControl={<ActivityDock />}
        />
      )}
      <WorkDocumentBar
        vertical={layout !== "horizontal"}
        collapsed={layout === "compact"}
        activityControl={layout === "horizontal" ? <ActivityDock /> : undefined}
      />
      <UnreadProbe />
    </QueryClientProvider>
  );
  const view = render(tree("horizontal"));
  return {
    changeLayout: (layout: "horizontal" | "vertical" | "compact") =>
      view.rerender(tree(layout)),
  };
}
function UnreadProbe() {
  const unread = useNotifications().filter((row) => !row.read).length;
  return <output data-testid="unread">{unread}</output>;
}
const bell = () =>
  screen.getByRole("button", { name: /activity & notifications/i });

beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState(), true);
  clearAllNotifications();
});

describe("global Activity bell", () => {
  it("keeps one available top-right anchor in every layout and on an empty inbox", async () => {
    const view = mount();
    const initial = bell();
    expect(initial).not.toHaveAccessibleName(/unread/i);
    expect(screen.queryByText("You're all caught up")).toBeNull();
    for (const layout of ["vertical", "compact", "horizontal"] as const) {
      view.changeLayout(layout);
      const buttons = screen.getAllByRole("button", {
        name: /activity & notifications/i,
      });
      expect(buttons).toHaveLength(1);
      const chrome = buttons[0].closest(".work-titlebar-tabs")!;
      expect(
        within(chrome as HTMLElement).queryByRole("button", {
          name: "Keyboard shortcuts",
        }),
      ).toBeNull();
      const search = within(chrome as HTMLElement).getByRole("button", {
        name: "Global search",
      });
      expect(
        search.compareDocumentPosition(buttons[0]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(chrome.querySelector("[data-global-activity]")).toBe(buttons[0]);
    }
    act(() => useUiStore.getState().toggleActivity());
    expect(await screen.findByText("You're all caught up")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(useUiStore.getState().activityOpen).toBe(false));
  });

  it("never reads on hover or opening, then keeps badge and keyboard actions in sync", async () => {
    const view = mount();
    act(() =>
      emitNotification({
        source: "prChecks",
        outcome: "success",
        row: {
          kind: "checks-passed",
          tone: "success",
          title: "Pipeline passed",
          repoPath: "/demo/repo",
          repoName: "repo",
        },
      }),
    );
    await waitFor(() => expect(bell()).toHaveAccessibleName(/1 unread/i));
    await userEvent.hover(bell());
    expect(useUiStore.getState().activityOpen).toBe(false);
    expect(screen.getByTestId("unread")).toHaveTextContent("1");
    bell().focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText("Pipeline passed")).toBeVisible();
    expect(screen.getByTestId("unread")).toHaveTextContent("1");
    view.changeLayout("compact");
    expect(
      screen.getAllByRole("button", { name: /activity & notifications/i }),
    ).toHaveLength(1);
    expect(await screen.findByText("Pipeline passed")).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all read" }),
    );
    expect(screen.getByTestId("unread")).toHaveTextContent("0");
    expect(bell()).not.toHaveAccessibleName(/unread/i);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(useUiStore.getState().activityOpen).toBe(false));
  });
});
