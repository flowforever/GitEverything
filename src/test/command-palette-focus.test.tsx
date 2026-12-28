import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { FileRow } from "@/features/repository/FileRow";
import { TabPanel } from "@/features/repository/TabPanel";
import {
  CommandPalette,
  useCommandPalette,
} from "@/features/shortcuts/CommandPalette";
import { isMac } from "@/lib/hotkeys/binding";
import { useHotkeyAction, useHotkeysListener } from "@/lib/hotkeys/hotkeys";

const chord = isMac ? "{Meta>}k{/Meta}" : "{Control>}k{/Control}";
const onToggle = vi.fn();
const onSelect = vi.fn();
const onOpen = vi.fn();
const layoutKey = "giteverything.work-tab-layout";

afterEach(() => {
  localStorage.removeItem(layoutKey);
  vi.restoreAllMocks();
});

function Host() {
  const palette = useCommandPalette();
  const layout = useWorkTabLayout();
  const [visible, setVisible] = useState(true);
  const target = useRef<HTMLInputElement>(null);
  useHotkeysListener();
  useHotkeyAction("command-palette", palette.show);
  useHotkeyAction("show-help", () => target.current?.focus());
  return (
    <main data-layout={layout.mode}>
      <button type="button" onClick={() => setVisible(false)}>
        Hide checkout
      </button>
      <TabPanel active={visible}>
        <div role="listbox" aria-label="Changes">
          <FileRow
            entry={{ path: "e2e-file.txt", staged: null, unstaged: "modified" }}
            kind="modified"
            staged={false}
            selected
            active
            disabled={false}
            checking={false}
            tabStop
            onSelect={onSelect}
            onToggle={onToggle}
            onOpen={onOpen}
          />
        </div>
        <input aria-label="Commit title" defaultValue="private draft" />
      </TabPanel>
      <input aria-label="Next action target" ref={target} />
      <CommandPalette
        open={palette.open}
        onOpenChange={palette.onOpenChange}
        origin={palette.origin}
      />
    </main>
  );
}

function setup(mode: "horizontal" | "vertical" | "compact" = "horizontal") {
  localStorage.setItem(
    layoutKey,
    JSON.stringify({
      vertical: mode !== "horizontal",
      railCollapsed: mode === "compact",
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false } },
  });
  const result = render(
    <QueryClientProvider client={client}>
      <Host />
    </QueryClientProvider>,
  );
  expect(result.container.querySelector("main")).toHaveAttribute(
    "data-layout",
    mode,
  );
  return userEvent.setup();
}

async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard(chord);
  const search = await screen.findByRole("textbox", {
    name: "Search commands",
  });
  await waitFor(() => expect(search).toHaveFocus());
  return search;
}

async function close(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Command palette" }),
    ).not.toBeInTheDocument(),
  );
}

describe("Command palette focus restoration", () => {
  it.each(["horizontal", "vertical", "compact"] as const)(
    "returns to the exact changed-file row in %s layout",
    async (mode) => {
      const user = setup(mode);
      const row = screen.getByRole("option");
      expect(row).toHaveAttribute("data-row", "unstaged:e2e-file.txt");
      row.focus();
      expect(row).toHaveFocus();
      const search = await open(user);
      await user.type(search, "help");
      await close(user);
      await waitFor(() => expect(row).toHaveFocus());
      expect(row).toHaveAttribute("aria-selected", "true");
      expect(onToggle).not.toHaveBeenCalled();
      expect(onOpen).not.toHaveBeenCalled();
    },
  );
  it("preserves the actual editable field and its draft across repeated opens", async () => {
    const user = setup();
    const input = screen.getByRole("textbox", {
      name: "Commit title",
    }) as HTMLInputElement;
    input.focus();
    input.setSelectionRange(3, 8);
    await open(user);
    await close(user);
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue("private draft");
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 8]);
    const row = screen.getByRole("option");
    row.focus();
    await open(user);
    await close(user);
    await waitFor(() => expect(row).toHaveFocus());
  });
  it("does not let palette closure steal focus from the selected command", async () => {
    const user = setup();
    screen.getByRole("option").focus();
    const search = await open(user);
    await user.type(search, "Open user guide");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: "Next action target" }),
      ).toHaveFocus(),
    );
  });
  it("does not restore to another window's formerly focused row", async () => {
    const user = setup();
    const row = screen.getByRole("option");
    row.focus();
    await open(user);
    const focus = vi.spyOn(row, "focus");
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    await close(user);
    expect(focus).not.toHaveBeenCalled();
  });
  it("does not restore into a concealed retained panel", async () => {
    const user = setup();
    const row = screen.getByRole("option");
    row.focus();
    await open(user);
    const focus = vi.spyOn(row, "focus");
    const button = screen.getByRole("button", {
      name: "Hide checkout",
      hidden: true,
    });
    act(() => button.click());
    await close(user);
    expect(focus).not.toHaveBeenCalled();
  });
});
