import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import {
  type ExtensionState,
  type ExtensionSummary,
  extensionKey,
} from "@/features/extensions/api";
import { ExtensionDashboardPanel } from "@/features/extensions/ExtensionDashboardPanel";
import { ExtensionsSection } from "@/features/extensions/ExtensionsSection";
import { useExtensionContributions } from "@/features/extensions/registry";
import { installTransport } from "@/lib/transport";

vi.mock("@/lib/app-display-name", () => ({
  isRefactorPreview: false,
  appDisplayName: "Synthetic lifecycle fixture",
}));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const local: ExtensionSummary = {
  id: "fixture.tools",
  displayName: "Original fixture",
  publisher: "fixture",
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
        id: "focus",
        title: "Fixture review",
        prompt: "Synthetic review prompt",
      },
    ],
    views: [
      {
        id: "board",
        title: "Fixture dashboard",
        kind: "dashboard",
        location: "repo.tab",
        sections: [
          {
            title: "Static",
            items: [{ label: "Text", value: "Original contribution" }],
          },
        ],
      },
    ],
  },
};
function remote(
  snapshot: ExtensionSummary,
  commit: string,
  lockDigest: string,
): ExtensionSummary {
  return {
    ...snapshot,
    source: "github-directory",
    lockDigest,
    sourceLock: {
      schemaVersion: 1,
      kind: "github-directory",
      canonicalURL: `https://github.com/fixture/tools/tree/${commit}`,
      signatureState: "unverified",
      pluginId: snapshot.id,
      publisher: snapshot.publisher,
      pluginVersion: snapshot.version,
      pluginApiVersion: "1.0.0",
      packageDigest: snapshot.digest,
      integrity: snapshot.digest,
      integrityAlgorithm: "sha256-package",
      resolvedCommit: commit,
    },
  };
}
const calls: Array<[string, Record<string, unknown> | undefined]> = [];
let installed: ExtensionSummary[];
const state = (): ExtensionState => ({
  developerMode: true,
  plugins: structuredClone(installed),
});
const identity = (snapshot: ExtensionSummary) => ({
  id: snapshot.id,
  version: snapshot.version,
  expectedDigest: snapshot.digest,
  expectedLockDigest: snapshot.lockDigest ?? null,
});
beforeEach(() => {
  calls.length = 0;
  installed = [structuredClone(local)];
  installTransport({
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push([command, args]);
      if (command === "extension_list") return state() as T;
      if (
        command === "extension_set_enabled" ||
        command === "extension_uninstall"
      ) {
        // Synthetic native boundary models the identity contract. Actual native
        // Store.mutate checks are separately exercised by Rust fixtures.
        const index = installed.findIndex(
          (row) =>
            JSON.stringify(identity(row)) === JSON.stringify(args?.identity),
        );
        if (index < 0)
          throw {
            kind: "invalidArgument",
            message: "Installed extension changed; refresh before continuing.",
          };
        if (command === "extension_set_enabled")
          installed[index] = {
            ...installed[index],
            enabled: args?.enabled === true,
          };
        else installed.splice(index, 1);
        return state() as T;
      }
      throw new Error(`Unexpected fixture IPC: ${command}`);
    },
  });
});
function LiveContribution() {
  const registry = useExtensionContributions();
  return (
    <>
      <ExtensionDashboardPanel
        dashboards={registry.dashboards}
        verifying={registry.registry.isFetching}
      />
      <output aria-label="Review contributions">
        {registry.reviews.map((row) => row.profile.title).join(",")}
      </output>
    </>
  );
}
function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <ExtensionsSection />
      <LiveContribution />
    </QueryClientProvider>,
  );
  return { client, user: userEvent.setup() };
}
const mutationCalls = () =>
  calls.filter(
    ([command]) =>
      command === "extension_set_enabled" || command === "extension_uninstall",
  );

it("enables and deactivates exact installed declarative contributions only from authoritative state and explicitly uninstalls with bound local identity", async () => {
  const { user } = setup();
  await screen.findByRole("article", { name: "Extension details" });
  expect(
    screen.queryByRole("article", { name: "Fixture dashboard" }),
  ).toBeNull();
  expect(screen.getByLabelText("Review contributions")).toHaveTextContent(/^$/);
  await user.click(screen.getByRole("button", { name: "Enable" }));
  await screen.findByRole("article", { name: "Fixture dashboard" });
  expect(screen.getByLabelText("Review contributions")).toHaveTextContent(
    "Fixture review",
  );
  await user.click(screen.getByRole("button", { name: "Disable" }));
  await screen.findByText("No enabled repository dashboards.");
  expect(screen.getByLabelText("Review contributions")).toHaveTextContent(/^$/);
  await user.click(screen.getByRole("button", { name: "Uninstall" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Uninstall extension?",
  });
  expect(mutationCalls()).toHaveLength(2);
  await user.click(within(dialog).getByRole("button", { name: "Uninstall" }));
  await screen.findByText("No extensions installed");
  expect(installed).toEqual([]);
  expect(mutationCalls()).toEqual([
    ["extension_set_enabled", { identity: identity(local), enabled: true }],
    ["extension_set_enabled", { identity: identity(local), enabled: false }],
    ["extension_uninstall", { identity: identity(local) }],
  ]);
});

it("rejects an old same-ID confirmation after another window refreshes a replacement snapshot and leaves its contribution active", async () => {
  installed = [{ ...local, enabled: true }];
  const { client, user } = setup();
  await screen.findByRole("article", { name: "Fixture dashboard" });
  await user.click(screen.getByRole("button", { name: "Uninstall" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Uninstall extension?",
  });
  const replacement = {
    ...local,
    displayName: "Replacement fixture",
    digest: "b".repeat(64),
    enabled: true,
  };
  installed = [replacement];
  await act(async () => {
    client.setQueryData(extensionKey, state());
  });
  await user.click(within(dialog).getByRole("button", { name: "Uninstall" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Extension preview is no longer valid.",
  );
  expect(mutationCalls()).toEqual([]);
  expect(installed).toEqual([replacement]);
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(
    await screen.findByRole("article", { name: "Fixture dashboard" }),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Disable" }));
  await screen.findByText("No enabled repository dashboards.");
  expect(mutationCalls()).toEqual([
    [
      "extension_set_enabled",
      { identity: identity(replacement), enabled: false },
    ],
  ]);
});

it("binds remote source lock in an explicit uninstall and never removes a same-package replacement racing the cached confirmation", async () => {
  const original = remote(local, "c".repeat(40), "d".repeat(64));
  const replacement = remote(local, "e".repeat(40), "f".repeat(64));
  installed = [original];
  const { user } = setup();
  await screen.findByRole("article", { name: "Extension details" });
  await user.click(screen.getByRole("button", { name: "Uninstall" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Uninstall extension?",
  });
  // Native store changes while this window still holds the old cache.
  installed = [replacement];
  await user.click(within(dialog).getByRole("button", { name: "Uninstall" }));
  await waitFor(() =>
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Installed extension changed",
    ),
  );
  expect(mutationCalls()).toEqual([
    ["extension_uninstall", { identity: identity(original) }],
  ]);
  expect(installed).toEqual([replacement]);
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Uninstall" }));
  const fresh = await screen.findByRole("dialog", {
    name: "Uninstall extension?",
  });
  await user.click(within(fresh).getByRole("button", { name: "Uninstall" }));
  await screen.findByText("No extensions installed");
  expect(mutationCalls()).toEqual([
    ["extension_uninstall", { identity: identity(original) }],
    ["extension_uninstall", { identity: identity(replacement) }],
  ]);
});
