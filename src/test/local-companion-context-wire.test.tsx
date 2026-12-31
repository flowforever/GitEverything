import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ExtensionsSection } from "@/features/extensions/ExtensionsSection";
import { LocalCompanionContextPanel } from "@/features/extensions/LocalCompanionContextPanel";
import { installTransport } from "@/lib/transport";

const preview = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/lib/app-display-name", () => ({
  get isRefactorPreview() {
    return preview.enabled;
  },
  appDisplayName: "Synthetic preview fixture",
}));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const empty = {
  prepared: false,
  expiresInSeconds: 0,
  providerAccountVerified: false,
  connectionAuthorized: false,
  productionAuthority: false,
};
const prepared = { ...empty, prepared: true, expiresInSeconds: 599 };

it("uses actual Core invoke with only the three literal no-input routes in preview Extensions Settings", async () => {
  const calls: Array<[string, Record<string, unknown> | undefined]> = [];
  let status = empty;
  installTransport({
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push([command, args]);
      if (args !== undefined)
        throw new Error("Unexpected input on native context action");
      switch (command) {
        case "extension_list":
          return {
            developerMode: false,
            plugins: [],
            curatedHarnesses: [],
          } as T;
        case "preview_companion_context_status":
          return status as T;
        case "preview_prepare_companion_context":
          status = prepared;
          return status as T;
        case "preview_revoke_companion_context":
          status = empty;
          return status as T;
        default:
          throw new Error(`Unexpected fixture command: ${command}`);
      }
    },
  });
  const settings = () => (
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: 0 } },
        })
      }
    >
      <ExtensionsSection />
    </QueryClientProvider>
  );
  preview.enabled = false;
  const stable = render(settings());
  await waitFor(() => expect(calls).toEqual([["extension_list", undefined]]));
  expect(
    screen.queryByRole("region", { name: "Local companion context" }),
  ).toBeNull();
  stable.unmount();
  preview.enabled = true;
  render(settings());
  await screen.findByText("No local checkout prepared");
  const user = userEvent.setup();
  const prepare = screen.getByRole("button", { name: "Prepare local context" });
  await user.click(prepare);
  await screen.findByText("Local checkout prepared");
  expect(prepare).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: /connect|launch|send/i }),
  ).toBeNull();
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText("Local checkout prepared");
  await user.click(
    screen.getByRole("button", { name: "Revoke local context" }),
  );
  await screen.findByText("No local checkout prepared");
  expect(calls.filter(([name]) => name.startsWith("preview_"))).toEqual([
    ["preview_companion_context_status", undefined],
    ["preview_prepare_companion_context", undefined],
    ["preview_companion_context_status", undefined],
    ["preview_revoke_companion_context", undefined],
  ]);
  expect(
    calls.every(
      ([name]) =>
        name === "extension_list" ||
        name.startsWith("preview_companion_context_") ||
        name === "preview_prepare_companion_context" ||
        name === "preview_revoke_companion_context",
    ),
  ).toBe(true);
});

it("uses the actual Core transport for one explicit no-input metadata request", async () => {
  const calls: Array<[string, Record<string, unknown> | undefined]> = [];
  installTransport({
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push([command, args]);
      if (args !== undefined) throw new Error("Unexpected native Core input");
      if (command === "preview_companion_context_status") return prepared as T;
      if (command === "preview_read_core_repo_metadata") {
        return {
          capability: "giteverything.repo-context",
          revision: "a".repeat(40),
          generation: "2",
          fileContentAccess: false,
          connectionAuthorized: false,
          productionAuthority: false,
        } as T;
      }
      throw new Error("Unexpected native Core command");
    },
  });
  render(<LocalCompanionContextPanel developerMode />);
  await screen.findByText("Local checkout prepared");
  expect(calls).toEqual([["preview_companion_context_status", undefined]]);
  await userEvent
    .setup()
    .click(
      screen.getByRole("button", { name: "Read prepared repository metadata" }),
    );
  await screen.findByText("Verified local repository metadata");
  expect(calls).toEqual([
    ["preview_companion_context_status", undefined],
    ["preview_read_core_repo_metadata", undefined],
  ]);
});
