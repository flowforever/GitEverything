import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { BrowserIntegrationSection } from "@/features/settings/BrowserIntegrationSection";
import { installTransport } from "@/lib/transport";

const native = vi.hoisted(() => ({
  copy: vi.fn(),
  log: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@/lib/clipboard", () => ({ writeClipboard: native.copy }));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: native.log }));

let status = {
  supported: true,
  knownHosts: ["git.example.test"],
  config: {
    chrome: false,
    edge: false,
    hosts: ["git.example.test"],
    automatic: true,
    background: false,
  },
  chromeRegistered: false,
  edgeRegistered: false,
  chromeLastSeen: null,
  edgeLastSeen: null,
  updateAvailable: false,
};
let commands: Array<{ command: string; args?: Record<string, unknown> }>;
beforeEach(() => {
  vi.clearAllMocks();
  native.copy.mockResolvedValue(undefined);
  status = {
    ...status,
    config: {
      chrome: false,
      edge: false,
      hosts: ["git.example.test"],
      automatic: true,
      background: false,
    },
    chromeRegistered: false,
    edgeRegistered: false,
  };
  commands = [];
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      commands.push({ command, args });
      if (command === "browser_integration_status") return status as T;
      if (command === "browser_integration_install") {
        status = {
          ...status,
          config: { ...status.config, chrome: true },
          chromeRegistered: true,
        };
        return {
          directory: "/local/extension",
          settingsPage: "chrome://extensions/",
          browserOpened: true,
        } as T;
      }
      if (command === "browser_integration_settings") {
        status = {
          ...status,
          config: {
            ...status.config,
            ...(args as Pick<
              typeof status.config,
              "hosts" | "automatic" | "background"
            >),
          },
        };
        return status as T;
      }
      if (command === "browser_integration_remove") {
        status = {
          ...status,
          config: { ...status.config, chrome: false },
          chromeRegistered: false,
        };
        return status as T;
      }
      throw new Error("Unexpected operation");
    },
  });
});

it("guides automatic connection and preserves manual host disable", async () => {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <BrowserIntegrationSection />
    </QueryClientProvider>,
  );
  const installs = await screen.findAllByRole("button", { name: "Install" });
  expect(installs).toHaveLength(2);
  expect(
    commands.every(({ command }) => command !== "browser_integration_install"),
  ).toBe(true);
  fireEvent.click(installs[0]);
  await screen.findByText("Complete browser setup");
  await waitFor(() =>
    expect(native.copy).toHaveBeenCalledWith("/local/extension"),
  );
  expect(screen.getByText("chrome://extensions/")).toBeVisible();
  expect(commands).toContainEqual({
    command: "browser_integration_install",
    args: { browser: "chrome" },
  });
  const host = await screen.findByRole("switch", { name: "git.example.test" });
  expect(host).toHaveAttribute("aria-checked", "true");
  expect(
    screen.getByRole("switch", { name: "Open in background" }),
  ).toHaveAttribute("aria-checked", "false");
  fireEvent.click(host);
  await waitFor(() =>
    expect(commands).toContainEqual({
      command: "browser_integration_settings",
      args: { hosts: [], automatic: true, background: false },
    }),
  );
  await waitFor(() => expect(host).toHaveAttribute("aria-checked", "false"));
  fireEvent.click(host);
  await waitFor(() => expect(host).toHaveAttribute("aria-checked", "true"));
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  await waitFor(() =>
    expect(commands).toContainEqual({
      command: "browser_integration_remove",
      args: { browser: "chrome" },
    }),
  );
  expect(
    await screen.findByText(
      "Native host disconnected. Remove the extension from your browser separately.",
    ),
  ).toBeVisible();
  expect(native.log).toHaveBeenCalledWith("browser_install_succeeded");
});
