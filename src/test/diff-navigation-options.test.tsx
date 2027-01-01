// Verify the shared persisted navigation preference through the actual settings API
// with a simulated store and serialized write chain.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffNavigationOptions } from "@/features/diff/DiffNavigationOptions";
import { type AppSettings, loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

// One in-memory settings.json behind the settings chain's seams: the lock and
// the rollback just run, and the next forced save can be made to fail.
const disk = vi.hoisted(() => ({
  settings: undefined as unknown,
  failNextSave: false,
}));
vi.mock("@/lib/plugin-store", () => {
  const store = {
    get: async () => structuredClone(disk.settings),
    set: async (_key: string, value: unknown) => {
      disk.settings = structuredClone(value);
    },
    save: async () => {
      if (!disk.failNextSave) return;
      disk.failNextSave = false;
      throw new Error("disk full");
    },
  };
  return {
    memoizedStoreLoader: () => async () => store,
    reloadToleratingEmptyStore: async () => undefined,
  };
});
vi.mock("@/lib/tauri/invoke", () => ({
  invoke: async (_cmd: string, { paths }: { paths: string[] }) =>
    paths.map((path) => {
      if (path === "C:/work/checkout" || path === "c:\\work\\checkout")
        return "windows:checkout";
      if (path === "/insensitive/Project" || path === "/insensitive/project")
        return "macos:checkout";
      return null;
    }),
}));
vi.mock("@/lib/app-store-lock", () => ({
  withAppStoreLock: (_file: string, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/plugin-store-rollback", () => ({
  writeWithRollback: (_store: unknown, fn: () => Promise<unknown>) => fn(),
}));

const base = (): AppSettings => ({
  ...structuredClone(DEFAULT_SETTINGS),
  bitbucketTokenExpiresAt: null,
});

beforeEach(() => {
  disk.settings = base();
  disk.failNextSave = false;
});

import {
  DEFAULT_DIFF_NAVIGATION,
  diffNavigationPreset,
  healDiffNavigation,
} from "@/lib/settings/diff-navigation-profile";

afterEach(cleanup);
describe("Diff navigation options", () => {
  it("updates every mounted diff preference and survives a fresh query client reload", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(settingsKeys.settings, await loadSettings());
    render(
      <QueryClientProvider client={client}>
        <div data-testid="mr-a">
          <DiffNavigationOptions />
        </div>
        <div data-testid="mr-b">
          <DiffNavigationOptions />
        </div>
      </QueryClientProvider>,
    );
    const a = within(screen.getByTestId("mr-a"));
    const b = within(screen.getByTestId("mr-b"));
    expect(a.getByRole("button", { name: "Balanced" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      a.getByRole("switch", { name: "Show edge progress" }),
    ).not.toBeChecked();
    fireEvent.click(a.getByRole("button", { name: "Steady" }));
    await waitFor(() =>
      expect(b.getByRole("button", { name: "Steady" })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    await waitFor(async () =>
      expect((await loadSettings()).diffNavigation?.preset).toBe("steady"),
    );
    fireEvent.click(b.getByRole("switch", { name: "Show edge progress" }));
    await waitFor(() =>
      expect(
        a.getByRole("switch", { name: "Show edge progress" }),
      ).toBeChecked(),
    );
    await waitFor(async () =>
      expect((await loadSettings()).diffNavigation?.showCue).toBe(true),
    );
    cleanup();
    disk.settings = JSON.parse(JSON.stringify(disk.settings));
    const fresh = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    fresh.setQueryData(settingsKeys.settings, await loadSettings());
    render(
      <QueryClientProvider client={fresh}>
        <DiffNavigationOptions />
      </QueryClientProvider>,
    );
    expect(
      screen.getByRole("switch", { name: "Show edge progress" }),
    ).toBeChecked();
    expect(screen.getByText("260 px · 150 ms")).toBeVisible();
  });
});
