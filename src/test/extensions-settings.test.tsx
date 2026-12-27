// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionSummary } from "@/features/extensions/api";
import { ExtensionsSection } from "@/features/extensions/ExtensionsSection";

const { invoke, open, recordDiagnostic } = vi.hoisted(() => ({
  invoke: vi.fn(),
  open: vi.fn(),
  recordDiagnostic: vi.fn(),
}));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke,
  errorMessage: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open }));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic }));

const fixture: ExtensionSummary = {
  id: "fixture.review-tools",
  displayName: "Fixture review tools",
  publisher: "Fixture developer",
  version: "1.0.0",
  runtimeKind: "declarative",
  source: "local-directory",
  digest: "a".repeat(64),
  builtIn: false,
  enabled: false,
  permissions: [],
  contributes: {
    reviewProfiles: [
      {
        id: "review",
        title: "Review fixture",
        prompt: "Synthetic review focus",
      },
    ],
    views: [
      {
        id: "dashboard",
        title: "Fixture dashboard",
        location: "repo.tab",
        kind: "dashboard",
        sections: [
          {
            title: "Summary",
            items: [{ label: "Status", value: "Fixture only" }],
          },
        ],
      },
    ],
  },
};

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <ExtensionsSection />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  invoke.mockReset();
  open.mockReset();
  recordDiagnostic.mockReset();
});
afterEach(cleanup);

describe("Extensions Settings native transport contract", () => {
  it("is off by default, requires explicit folder selection and confirms digest-bound disabled install", async () => {
    invoke.mockResolvedValueOnce({ developerMode: false, plugins: [] });
    const user = setup();
    await screen.findByText("No extensions installed");
    expect(
      screen.getByRole("switch", { name: "Developer mode" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: "Install from folder" }),
    ).toBeDisabled();
    expect(invoke).toHaveBeenCalledExactlyOnceWith("extension_list");
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [] });
    await user.click(screen.getByRole("switch", { name: "Developer mode" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Install from folder" }),
      ).toBeEnabled(),
    );
    expect(invoke).toHaveBeenCalledWith("extension_set_dev_mode", {
      enabled: true,
    });
    open.mockResolvedValueOnce("/synthetic/extension");
    invoke.mockResolvedValueOnce(fixture);
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    const preview = await screen.findByRole("dialog", {
      name: "Review extension before installing",
    });
    expect(within(preview).getByText("Review fixture")).toBeVisible();
    expect(within(preview).getByText("Fixture dashboard")).toBeVisible();
    expect(within(preview).getByText("Fixture only")).toBeVisible();
    await user.click(within(preview).getByText("Review prompt"));
    expect(within(preview).getByText("Synthetic review focus")).toBeVisible();
    expect(open).toHaveBeenCalledWith({
      directory: true,
      multiple: false,
      title: "Choose extension directory",
    });
    expect(invoke).toHaveBeenCalledWith("extension_preview_directory", {
      path: "/synthetic/extension",
    });
    expect(
      invoke.mock.calls.some(
        ([name]) => name === "extension_install_directory",
      ),
    ).toBe(false);
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [fixture] });
    await user.click(
      within(preview).getByRole("button", { name: "Install disabled" }),
    );
    await screen.findByRole("article", { name: "Extension details" });
    expect(invoke).toHaveBeenCalledWith("extension_install_directory", {
      path: "/synthetic/extension",
      expectedDigest: fixture.digest,
    });
    expect(screen.getByText("Disabled")).toBeVisible();
    expect(screen.getByRole("button", { name: "Enable" })).toBeEnabled();
    expect(
      invoke.mock.calls.some(([name]) => name === "extension_set_enabled"),
    ).toBe(false);
    expect(recordDiagnostic.mock.calls.flat()).not.toContain(
      "/synthetic/extension",
    );
  });

  it("permission requests are visible and never enabled; cancel and failed previews do not install", async () => {
    const denied = {
      ...fixture,
      permissions: [{ capability: "git.read", scope: "repository" }],
    };
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [denied] });
    const user = setup();
    expect(await screen.findByText("git.read")).toBeVisible();
    expect(screen.getByRole("button", { name: "Enable" })).toBeDisabled();
    open.mockResolvedValueOnce(null);
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Install from folder" }),
      ).toBeEnabled(),
    );
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      "extension_manager_cancelled",
    );
    open.mockResolvedValueOnce("/synthetic/extension");
    invoke.mockRejectedValueOnce(new Error("Manifest rejected"));
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Manifest rejected",
    );
    expect(
      invoke.mock.calls.some(
        ([name]) => name === "extension_install_directory",
      ),
    ).toBe(false);
  });

  it("explicit enable, deactivate and confirmed uninstall consume authoritative returned state", async () => {
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [fixture] });
    const user = setup();
    await screen.findByRole("article", { name: "Extension details" });
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [{ ...fixture, enabled: true }],
    });
    await user.click(screen.getByRole("button", { name: "Enable" }));
    await screen.findByRole("button", { name: "Disable" });
    expect(invoke).toHaveBeenCalledWith("extension_set_enabled", {
      id: fixture.id,
      enabled: true,
    });
    invoke.mockResolvedValueOnce({ developerMode: false, plugins: [fixture] });
    await user.click(screen.getByRole("switch", { name: "Developer mode" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Enable" })).toBeDisabled(),
    );
    await user.click(screen.getByRole("button", { name: "Uninstall" }));
    const confirmation = await screen.findByRole("dialog", {
      name: "Uninstall extension?",
    });
    expect(
      within(confirmation).getByText(/Only the installed snapshot is removed/),
    ).toBeVisible();
    expect(
      invoke.mock.calls.some(([name]) => name === "extension_uninstall"),
    ).toBe(false);
    invoke.mockResolvedValueOnce({ developerMode: false, plugins: [] });
    await user.click(
      within(confirmation).getByRole("button", { name: "Uninstall" }),
    );
    await screen.findByText("No extensions installed");
    expect(invoke).toHaveBeenCalledWith("extension_uninstall", {
      id: fixture.id,
    });
  });
});
