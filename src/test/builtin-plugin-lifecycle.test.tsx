// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { describe, expect, it, vi } from "vitest";
import { extensionKey } from "@/features/extensions/api";
import { useBuiltinStatus } from "@/features/extensions/builtins";
import { BUILTIN_CONTRIBUTIONS } from "@/lib/extensions/builtin-contract";
import { currentBuiltinEnabled } from "@/lib/extensions/builtin-runtime";

const { list, nativeListen } = vi.hoisted(() => ({
  list: vi.fn(),
  nativeListen: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/event", () => ({ listen: nativeListen }));
vi.mock("@/features/extensions/api", async (original) => ({
  ...(await original<typeof import("@/features/extensions/api")>()),
  listExtensions: list,
}));

const state = (enabled: boolean) => ({
  developerMode: false,
  plugins: [],
  builtIns: Object.entries(BUILTIN_CONTRIBUTIONS).map(([id, capabilities]) => ({
    id,
    displayName: id,
    version: "0.15.1",
    source: "builtin",
    builtIn: true,
    digest: "a".repeat(64),
    epoch: enabled ? 1 : 2,
    enabled: id === "ge.repo-tasks" || enabled,
    capabilities,
  })),
});
describe("native built-in renderer admission", () => {
  it("revalidates both contributions on a registry event and retires navigation only", async () => {
    let changed: (() => void) | undefined;
    const stop = vi.fn();
    nativeListen.mockImplementation(async (_name, cb) => {
      changed = cb;
      return stop;
    });
    list.mockResolvedValue(state(true));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, unmount } = renderHook(
      () => ({
        navigation: useBuiltinStatus("ge.code-navigation.typescript"),
        tasks: useBuiltinStatus("ge.repo-tasks"),
      }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current).toEqual({
        navigation: "enabled",
        tasks: "enabled",
      }),
    );
    list.mockResolvedValue(state(false));
    await act(async () => {
      changed?.();
    });
    await waitFor(() =>
      expect(result.current).toEqual({
        navigation: "disabled",
        tasks: "enabled",
      }),
    );
    expect(client.getQueryData(extensionKey)).toEqual(state(false));
    unmount();
    await waitFor(() => expect(stop).toHaveBeenCalledOnce());
    client.clear();
  });
  it("checks action admission against fresh native state rather than a cached enabled row", async () => {
    list
      .mockResolvedValueOnce(state(true))
      .mockResolvedValueOnce(state(false))
      .mockRejectedValueOnce(new Error("unavailable"));
    expect(await currentBuiltinEnabled("ge.code-navigation.typescript")).toBe(
      true,
    );
    expect(await currentBuiltinEnabled("ge.code-navigation.typescript")).toBe(
      false,
    );
    expect(await currentBuiltinEnabled("ge.repo-tasks")).toBe(false);
  });
});
