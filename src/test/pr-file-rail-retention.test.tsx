import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { PrFilesTree } from "@/features/pulls/PrFilesTree";
import { loadSettings, saveSettingsMerged } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
  saveSettingsMerged: vi.fn(),
}));
Element.prototype.scrollIntoView ??= () => undefined;

it("retains the exact filtered rows selection and modeled scroll offset through hover Pin and shared rail resize", async () => {
  const user = userEvent.setup();
  const widthBefore = useDiffLayoutStore.getState().fileRailWidth;
  useDiffLayoutStore.setState(useDiffLayoutStore.getInitialState());
  let stored = { ...DEFAULT_SETTINGS, diffFileListCollapsed: false };
  vi.mocked(loadSettings).mockImplementation(async () => stored);
  vi.mocked(saveSettingsMerged).mockImplementation(async (settings) => {
    stored = { ...settings };
    return stored;
  });
  const files = Array.from({ length: 100 }, (_, i) => ({
    path: `src/large/example-${String(i).padStart(3, "0")}.ts`,
    additions: 1,
    deletions: 0,
  }));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffFileListCollapsed: false,
  });
  function Harness() {
    const [selected, setSelected] = useState(files[0]!.path);
    return (
      <PrFilesTree
        files={files}
        allFiles
        layout="flat"
        effectivePath={selected}
        onSelectPath={setSelected}
      />
    );
  }
  const view = render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  try {
    const filter = screen.getByRole("textbox", {
      name: "Filter files by path",
    });
    await user.type(filter, "src/large/example-");
    const row = screen.getByRole("treeitem", { name: /example-025\.ts/ });
    await user.click(row);
    expect(row).toHaveAttribute("aria-selected", "true");
    const viewport = row.closest<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    )!;
    expect(viewport).not.toBeNull();
    // jsdom does not perform visual scrolling; model a user scroll, then
    // assert the actual retained viewport's offset without manufacturing UI.
    viewport.scrollTop = 483;
    fireEvent.scroll(viewport);
    const grip = () =>
      screen.getByRole("separator", { name: "Resize file list" });
    const before = Number(grip().getAttribute("aria-valuenow"));
    expect(Number.isFinite(before)).toBe(true);
    const retained = () => {
      expect(
        screen.getByRole("textbox", { name: "Filter files by path" }),
      ).toBe(filter);
      expect(filter).toHaveValue("src/large/example-");
      expect(screen.getByRole("treeitem", { name: /example-025\.ts/ })).toBe(
        row,
      );
      expect(row).toHaveAttribute("aria-selected", "true");
      expect(row.closest('[data-slot="scroll-area-viewport"]')).toBe(viewport);
      expect(viewport.scrollTop).toBe(483);
    };
    await user.click(
      screen.getByRole("button", { name: "Collapse file list" }),
    );
    expect(filter.isConnected).toBe(true);
    expect(viewport.isConnected).toBe(true);
    await waitFor(() => expect(screen.queryByRole("separator")).toBeNull());
    await user.hover(screen.getByRole("button", { name: "Expand file list" }));
    retained();
    await user.click(screen.getByRole("button", { name: "Pin file list" }));
    retained();
    expect(Number(grip().getAttribute("aria-valuenow"))).toBe(before);
    grip().focus();
    fireEvent.keyDown(grip(), { key: "ArrowRight" });
    const resized = Number(grip().getAttribute("aria-valuenow"));
    expect(resized).toBe(before + 16);
    retained();
    await user.click(
      screen.getByRole("button", { name: "Collapse file list" }),
    );
    await user.hover(screen.getByRole("button", { name: "Expand file list" }));
    retained();
    await user.click(screen.getByRole("button", { name: "Pin file list" }));
    retained();
    expect(Number(grip().getAttribute("aria-valuenow"))).toBe(resized);
  } finally {
    view.unmount();
    client.clear();
    useDiffLayoutStore.setState({ fileRailWidth: widthBefore });
  }
});
