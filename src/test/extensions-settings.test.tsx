// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  agentAdapterDescriptor,
  type ExtensionSummary,
  extensionKey,
  retiredHarnessDescriptor,
  validExtensionSource,
  validSourcePreview,
} from "@/features/extensions/api";
import { ExtensionsSection } from "@/features/extensions/ExtensionsSection";
import {
  boundInstallPreviewDisposition,
  installPreviewDisposition,
} from "@/features/extensions/install-preview";
import { deriveContributions } from "@/features/extensions/registry";
import { structuredPlugin } from "./structured-view-fixture";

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
const fixtureIdentity = {
  id: fixture.id,
  version: fixture.version,
  expectedDigest: fixture.digest,
  expectedLockDigest: null,
};

function setup(onOpenAiSettings?: () => void) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <ExtensionsSection onOpenAiSettings={onOpenAiSettings} />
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

const curatedHost = {
  id: "giteverything.opencode",
  provider: "opencode",
  source: "host-catalog",
  existingIntegration: "unchanged",
  readiness: "native-selection-unavailable",
  grant: "unavailable",
  executionAuthorized: false,
};
const curatedPiHost = {
  ...curatedHost,
  id: "giteverything.pi",
  provider: "pi",
  existingIntegration: "not-integrated",
};
describe("Curated native Harness catalog in actual Extensions Settings", () => {
  const region = () =>
    screen.getByRole("region", { name: "Host-managed Harness integrations" });

  it("presents the native closed status, explicitly navigates to legacy settings without execution", async () => {
    invoke.mockResolvedValueOnce({
      developerMode: false,
      plugins: [],
      curatedHarnesses: [curatedHost],
    });
    const openAi = vi.fn();
    const user = setup(openAi);
    await screen.findByText("Host catalog");
    expect(
      within(region()).getByText("Plugin activation unavailable"),
    ).toBeVisible();
    expect(
      within(region()).getByText(
        "The signed, version-pinned adapter and native selection authority are not available.",
      ),
    ).toBeVisible();
    expect(within(region()).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(region()).getAllByRole("button")).toHaveLength(1);
    expect(openAi).not.toHaveBeenCalled();
    await user.click(
      within(region()).getByRole("button", { name: "Open AI settings" }),
    );
    expect(openAi).toHaveBeenCalledExactlyOnceWith();
    expect(invoke).toHaveBeenCalledExactlyOnceWith("extension_list");
  });

  it("shows the exact Pi host catalog row without an execution or saved-default action", async () => {
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [{ ...fixture, enabled: true }],
      curatedHarnesses: [curatedHost, curatedPiHost],
    });
    const openAi = vi.fn();
    const user = setup(openAi);
    await screen.findByRole("heading", { name: "Pi Agent (adapter preview)" });
    expect(
      within(region()).getByText("Pi Agent activation unavailable"),
    ).toBeVisible();
    expect(
      within(region()).getByText(
        "Pi Agent has no built-in execution route. Preparing a local context does not connect a provider or authorize a run.",
      ),
    ).toBeVisible();
    expect(within(region()).getAllByText("Host catalog")).toHaveLength(2);
    expect(within(region()).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(region()).getAllByRole("button")).toHaveLength(1);
    await user.click(
      within(region()).getByRole("button", { name: "Open AI settings" }),
    );
    expect(openAi).toHaveBeenCalledExactlyOnceWith();
    expect(invoke).toHaveBeenCalledExactlyOnceWith("extension_list");
  });

  it("shows only closed native operations and distinct local launch boundaries", async () => {
    const nativeSession = {
      state: "native-authority-unavailable",
      attach: false,
      send: false,
      cancel: false,
      resume: false,
      stream: false,
    };
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [],
      curatedHarnesses: [
        { ...curatedHost, nativeSession },
        { ...curatedPiHost, nativeSession },
      ],
    });
    const openAi = vi.fn();
    setup(openAi);
    await screen.findByRole("heading", { name: "Pi Agent (adapter preview)" });
    expect(
      within(region()).getAllByText(
        "Native session operations unavailable: Attach · Send · Cancel · Stream · Resume",
      ),
    ).toHaveLength(2);
    expect(
      within(region()).getByText(
        "Local Pi launch awaits independent native launch authority; unavailable.",
      ),
    ).toBeVisible();
    expect(
      within(region()).getByText(
        "External OpenCode is attach-only; verified isolated startup is unavailable.",
      ),
    ).toBeVisible();
    expect(within(region()).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(region()).getAllByRole("button")).toHaveLength(1);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("extension_list");
    expect(openAi).not.toHaveBeenCalled();
  });

  it.each([
    ["no host status", undefined],
    ["duplicate Pi", [curatedHost, curatedPiHost, curatedPiHost]],
    [
      "foreign Pi provider",
      [curatedHost, { ...curatedPiHost, provider: "opencode" }],
    ],
    [
      "legacy route claim for Pi",
      [curatedHost, { ...curatedPiHost, existingIntegration: "unchanged" }],
    ],
    [
      "fake Pi execution grant",
      [
        curatedHost,
        { ...curatedPiHost, grant: "approved", executionAuthorized: true },
      ],
    ],
    ["reversed catalog", [curatedPiHost, curatedHost]],

    ["duplicate host", [curatedHost, curatedHost]],
    ["foreign identity", [{ ...curatedHost, id: "example.opencode" }]],
    ["unknown runtime", [{ ...curatedHost, readiness: "verified" }]],
    [
      "fake grant",
      [{ ...curatedHost, grant: "approved", executionAuthorized: true }],
    ],
    ["unexpected path", [{ ...curatedHost, binPath: "/untrusted" }]],
    ["inexact provider", [{ ...curatedHost, provider: "pi" }]],
  ])(
    "refuses %s without consulting installed declarative metadata",
    async (_name, raw) => {
      invoke.mockResolvedValueOnce({
        developerMode: true,
        plugins: [
          { ...fixture, displayName: "OpenCode lookalike", enabled: true },
        ],
        curatedHarnesses: raw,
      });
      setup();
      await screen.findByRole("heading", { name: "OpenCode lookalike" });
      expect(
        within(region()).getByText("Activation status unavailable."),
      ).toBeVisible();
      expect(
        within(region()).getByText("Plugin activation unavailable"),
      ).toBeVisible();
      expect(
        within(region()).queryByText("Host catalog"),
      ).not.toBeInTheDocument();
      expect(within(region()).queryByRole("button")).not.toBeInTheDocument();
      expect(invoke).toHaveBeenCalledExactlyOnceWith("extension_list");
    },
  );

  it("never turns Developer Mode or an enabled declarative extension into a grant", async () => {
    invoke.mockResolvedValueOnce({
      developerMode: false,
      plugins: [],
      curatedHarnesses: [curatedHost],
    });
    const user = setup();
    await screen.findByText("Host catalog");
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [{ ...fixture, enabled: true }],
      curatedHarnesses: [curatedHost],
    });
    await user.click(screen.getByRole("switch", { name: "Developer mode" }));
    await screen.findByRole("heading", { name: "Fixture review tools" });
    expect(
      within(region()).getByText("Plugin activation unavailable"),
    ).toBeVisible();
    expect(within(region()).queryByRole("switch")).not.toBeInTheDocument();
    expect(invoke.mock.calls.map(([name]) => name)).toEqual([
      "extension_list",
      "extension_set_dev_mode",
    ]);
  });
});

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

  it("previews the exact My Work dashboard slot distinctly from the repository slot without installing or granting", async () => {
    const work = {
      ...fixture.contributes.views![0]!,
      id: "work-guide",
      title: "My Work guide",
      location: "myWork.queue" as const,
    };
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [] });
    const user = setup();
    await screen.findByText("No extensions installed");
    open.mockResolvedValueOnce("/synthetic/work-extension");
    invoke.mockResolvedValueOnce({
      ...fixture,
      contributes: {
        ...fixture.contributes,
        views: [...fixture.contributes.views!, work],
      },
    });
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    const preview = within(
      await screen.findByRole("dialog", {
        name: "Review extension before installing",
      }),
    );
    expect(preview.getByText("My Work guide")).toBeVisible();
    expect(preview.getByText("My Work dashboard")).toBeVisible();
    expect(preview.getByText("Repository dashboard")).toBeVisible();
    expect(
      preview.getByRole("button", { name: "Install disabled" }),
    ).toBeEnabled();
    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      "extension_list",
      "extension_preview_directory",
    ]);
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
      identity: fixtureIdentity,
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
      identity: fixtureIdentity,
    });
  });

  it("keeps the exact pending mutation identity and waits for authoritative error refresh before another write", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const key = ["extensions", "mutation"];
    const state = { developerMode: true, plugins: [fixture] };
    const enabled = {
      developerMode: true,
      plugins: [{ ...fixture, enabled: true }],
    };
    invoke.mockResolvedValueOnce(state);
    const tree = () => (
      <QueryClientProvider client={client}>
        <ExtensionsSection />
      </QueryClientProvider>
    );
    const view = render(tree());
    const user = userEvent.setup();
    await screen.findByRole("article", { name: "Extension details" });
    let complete!: (value: typeof enabled) => void;
    invoke.mockImplementationOnce(
      () =>
        new Promise<typeof enabled>((resolve) => {
          complete = resolve;
        }),
    );
    await user.click(screen.getByRole("button", { name: "Enable" }));
    await waitFor(() =>
      expect(client.isMutating({ mutationKey: key, exact: true })).toBe(1),
    );
    view.rerender(tree());
    expect(screen.getByRole("button", { name: "Enable" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Uninstall" })).toBeDisabled();
    expect(
      screen.getByRole("switch", { name: "Developer mode" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      invoke.mock.calls.filter(
        ([command]) => command === "extension_set_enabled",
      ),
    ).toEqual([
      ["extension_set_enabled", { identity: fixtureIdentity, enabled: true }],
    ]);
    complete(enabled);
    await screen.findByRole("button", { name: "Disable" });
    await waitFor(() =>
      expect(client.isMutating({ mutationKey: key, exact: true })).toBe(0),
    );

    let refresh!: (value: typeof enabled) => void;
    invoke.mockRejectedValueOnce(new Error("Synthetic write failed"));
    invoke.mockImplementationOnce(
      () =>
        new Promise<typeof enabled>((resolve) => {
          refresh = resolve;
        }),
    );
    await user.click(screen.getByRole("button", { name: "Disable" }));
    await waitFor(() =>
      expect(invoke).toHaveBeenLastCalledWith("extension_list"),
    );
    // Error invalidation is awaited before the mutation settles; the UI must
    // not send another write while its authoritative registry refresh is pending.
    expect(client.isMutating({ mutationKey: key, exact: true })).toBe(1);
    expect(screen.getByRole("button", { name: "Disable" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Uninstall" })).toBeDisabled();
    view.rerender(tree());
    refresh(enabled);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Synthetic write failed",
      ),
    );
    expect(screen.getByRole("button", { name: "Disable" })).toBeEnabled();
    expect(client.isMutating({ mutationKey: key, exact: true })).toBe(0);
    expect(invoke.mock.calls).toEqual([
      ["extension_list"],
      ["extension_set_enabled", { identity: fixtureIdentity, enabled: true }],
      ["extension_set_enabled", { identity: fixtureIdentity, enabled: false }],
      ["extension_list"],
    ]);
  });
});

const remoteFixture: ExtensionSummary = {
  ...fixture,
  source: "github-directory",
  lockDigest: "b".repeat(64),
  sourceLock: {
    schemaVersion: 1,
    kind: "github-directory",
    canonicalURL: `https://github.com/fixture/review/tree/${"c".repeat(40)}`,
    signatureState: "unverified",
    pluginId: fixture.id,
    publisher: fixture.publisher,
    pluginVersion: fixture.version,
    pluginApiVersion: "1.0.0",
    packageDigest: fixture.digest,
    integrity: fixture.digest,
    integrityAlgorithm: "sha256-package",
    resolvedCommit: "c".repeat(40),
  },
};
const remotePreview = {
  token: "dddddddd-dddd-4ddd-addd-dddddddddddd",
  expiresInSeconds: 120,
  summary: remoteFixture,
};
const npmFixture: ExtensionSummary = {
  ...remoteFixture,
  source: "npm",
  sourceLock: {
    ...remoteFixture.sourceLock!,
    kind: "npm",
    canonicalURL:
      "https://registry.npmjs.org/@fixture/review/-/review-1.0.0.tgz",
    packageName: "@fixture/review",
    resolvedVersion: "1.0.0",
    archiveSha256: "e".repeat(64),
    integrityAlgorithm: "sha512-tarball",
    integrity: "sha512-" + "A".repeat(86) + "==",
    resolvedCommit: undefined,
  },
};
const assetFixture: ExtensionSummary = {
  ...remoteFixture,
  source: "github-asset",
  sourceLock: {
    ...remoteFixture.sourceLock!,
    kind: "github-asset",
    canonicalURL:
      "https://api.github.com/repos/fixture/review/releases/assets/32",
    assetId: 32,
    releaseId: 12,
    observedTagCommit: "c".repeat(40),
    archiveSha256: "e".repeat(64),
    integrityAlgorithm: "sha256-asset",
    integrity: "sha256:" + "e".repeat(64),
    resolvedCommit: undefined,
  },
};

describe("Remote extension source consent", () => {
  it("validates exact remote lock bindings and refuses invalid previews", () => {
    expect(
      [remoteFixture, npmFixture, assetFixture].every(validExtensionSource),
    ).toBe(true);
    expect(validSourcePreview(remotePreview)).toBe(true);
    for (const token of [
      "d".repeat(64),
      "DDDDDDDD-dddd-4ddd-addd-dddddddddddd",
      "dddddddd-dddd-1ddd-addd-dddddddddddd",
      "dddddddd-dddd-4ddd-7ddd-dddddddddddd",
    ])
      expect(validSourcePreview({ ...remotePreview, token })).toBe(false);
    for (const bad of [
      { ...remoteFixture, lockDigest: undefined },
      {
        ...remoteFixture,
        sourceLock: {
          ...remoteFixture.sourceLock!,
          signatureState: "verified",
        },
      },
      {
        ...remoteFixture,
        sourceLock: { ...remoteFixture.sourceLock!, publisher: "Other" },
      },
      {
        ...remoteFixture,
        sourceLock: {
          ...remoteFixture.sourceLock!,
          canonicalURL: "https://example.invalid/review",
        },
      },
      {
        ...npmFixture,
        sourceLock: {
          ...npmFixture.sourceLock!,
          canonicalURL: "https://registry.npmjs.org/other/-/other-1.0.0.tgz",
        },
      },
      {
        ...assetFixture,
        sourceLock: { ...assetFixture.sourceLock!, assetId: 16 },
      },
      { ...remoteFixture, digest: "e".repeat(64) },
    ])
      expect(validExtensionSource(bad as ExtensionSummary)).toBe(false);
    expect(
      validSourcePreview({ ...remotePreview, expiresInSeconds: 121 }),
    ).toBe(false);
    expect(
      validSourcePreview({
        ...remotePreview,
        summary: { ...remoteFixture, enabled: true },
      }),
    ).toBe(false);
  });

  it.each([
    ["https://github.com/fixture/review", remoteFixture],
    ["npm:@fixture/review@1.0.0", npmFixture],
  ])(
    "requires explicit network preview and exact second consent for %s",
    async (source, plugin) => {
      invoke.mockResolvedValueOnce({ developerMode: true, plugins: [] });
      const user = setup();
      await screen.findByText("No extensions installed");
      await user.click(
        screen.getByRole("button", { name: "Install from GitHub or npm" }),
      );
      const form = screen.getByRole("dialog", {
        name: "Install from GitHub or npm",
      });
      await user.type(
        within(form).getByRole("textbox", {
          name: "GitHub URL or npm package",
        }),
        source,
      );
      expect(invoke).toHaveBeenCalledTimes(1);
      invoke.mockResolvedValueOnce({ ...remotePreview, summary: plugin });
      await user.click(
        within(form).getByRole("button", { name: "Allow network and preview" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Review extension before installing",
      });
      expect(
        within(dialog).getByText(
          "Content integrity verified. Publisher signature is unverified.",
        ),
      ).toBeVisible();
      expect(
        within(dialog).getByText(plugin.sourceLock!.canonicalURL),
      ).toBeVisible();
      expect(within(dialog).getByText(plugin.lockDigest!)).toBeVisible();
      expect(invoke).toHaveBeenCalledWith("extension_preview_source", {
        source,
        networkApproved: true,
      });
      expect(
        invoke.mock.calls.some(([name]) => name === "extension_install_source"),
      ).toBe(false);
      invoke.mockResolvedValueOnce({ developerMode: true, plugins: [plugin] });
      await user.click(
        within(dialog).getByRole("button", { name: "Install disabled" }),
      );
      await screen.findByRole("article", { name: "Extension details" });
      expect(invoke).toHaveBeenCalledWith("extension_install_source", {
        token: remotePreview.token,
        expectedDigest: plugin.digest,
        expectedLockDigest: plugin.lockDigest,
      });
      expect(
        invoke.mock.calls.some(([name]) => name === "extension_set_enabled"),
      ).toBe(false);
      expect(screen.getByText("Disabled")).toBeVisible();
      expect(recordDiagnostic.mock.calls.flat()).not.toContain(source);
      expect(recordDiagnostic.mock.calls.flat()).not.toContain(
        remotePreview.token,
      );
    },
  );

  it("discards canceled late native receipt without installing or reopening", async () => {
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [] });
    const user = setup();
    await screen.findByText("No extensions installed");
    await user.click(
      screen.getByRole("button", { name: "Install from GitHub or npm" }),
    );
    const form = screen.getByRole("dialog", {
      name: "Install from GitHub or npm",
    });
    await user.type(
      within(form).getByRole("textbox"),
      "https://github.com/fixture/review",
    );
    let resolve!: (value: typeof remotePreview) => void;
    invoke.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    await user.click(
      within(form).getByRole("button", { name: "Allow network and preview" }),
    );
    await user.click(within(form).getByRole("button", { name: "Cancel" }));
    resolve(remotePreview);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("extension_cancel_source", {
        token: remotePreview.token,
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      invoke.mock.calls.some(([name]) => name === "extension_install_source"),
    ).toBe(false);
  });

  it("requires a new explicit preview after a rejected installation", async () => {
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [] });
    const user = setup();
    await screen.findByText("No extensions installed");
    await user.click(
      screen.getByRole("button", { name: "Install from GitHub or npm" }),
    );
    const form = screen.getByRole("dialog", {
      name: "Install from GitHub or npm",
    });
    await user.type(
      within(form).getByRole("textbox"),
      "https://github.com/fixture/review",
    );
    invoke.mockResolvedValueOnce(remotePreview);
    await user.click(
      within(form).getByRole("button", { name: "Allow network and preview" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Review extension before installing",
    });
    invoke.mockImplementation((name) =>
      name === "extension_install_source"
        ? Promise.reject(new Error("Source preview expired"))
        : Promise.resolve({ developerMode: true, plugins: [] }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Install disabled" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Source preview expired",
    );
    expect(
      invoke.mock.calls.filter(([name]) => name === "extension_install_source"),
    ).toHaveLength(1);
  });
});

describe("Downgrade-isolated passive slot registry", () => {
  const passive: ExtensionSummary = {
    ...fixture,
    digest: "b".repeat(64),
    passiveSlotSessionOnly: true,
  };
  it("refuses cross-namespace replacement and unresolved duplicate preview", () => {
    const candidate = { ...passive, version: "2.0.0", digest: "c".repeat(64) };
    expect(
      installPreviewDisposition(
        { developerMode: true, plugins: [fixture] },
        candidate,
      ).kind,
    ).toBe("conflicting");
    expect(
      installPreviewDisposition(
        { developerMode: true, plugins: [passive] },
        candidate,
      ).kind,
    ).toBe("upgradeable");
    expect(
      installPreviewDisposition(
        {
          developerMode: true,
          plugins: [fixture],
          passiveSlotConflicts: [passive],
        },
        candidate,
      ).kind,
    ).toBe("unavailable");
    expect(
      installPreviewDisposition(
        {
          developerMode: true,
          plugins: [],
          passiveSlotRegistryAvailable: false,
        },
        candidate,
      ).kind,
    ).toBe("unavailable");
    const unrelated = { ...fixture, id: "fixture.unrelated", enabled: true };
    const projected = deriveContributions({
      developerMode: true,
      plugins: [{ ...fixture, enabled: true }, unrelated],
      passiveSlotConflicts: [passive],
    });
    expect(projected.reviews.map((r) => r.owner.pluginId)).toEqual([
      unrelated.id,
    ]);
  });
  it("shows the exact isolated collision and uninstalls only its snapshot", async () => {
    const state = {
      developerMode: true,
      plugins: [fixture],
      passiveSlotConflicts: [passive],
      passiveSlotRegistryAvailable: true,
    };
    invoke.mockResolvedValue(state);
    const user = setup();
    const conflict = await screen.findByRole("region", {
      name: "Passive extension conflicts",
    });
    expect(screen.getByRole("button", { name: "Enable" })).toBeDisabled();
    await user.click(
      within(conflict).getByRole("button", {
        name: "Uninstall isolated extension",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Uninstall extension?",
    });
    invoke.mockResolvedValue({ developerMode: true, plugins: [fixture] });
    await user.click(within(dialog).getByRole("button", { name: "Uninstall" }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("extension_uninstall", {
        identity: { ...fixtureIdentity, expectedDigest: passive.digest },
      }),
    );
  });
});

describe("Installed snapshot conflict preview", () => {
  it("keeps exact package and provenance identity separate from same-ID conflicts", () => {
    const state = (installed: ExtensionSummary) => ({
      developerMode: true,
      plugins: [installed],
    });
    expect(
      installPreviewDisposition(state({ ...fixture, enabled: true }), fixture)
        .kind,
    ).toBe("already-installed");
    expect(
      installPreviewDisposition(
        state({ ...fixture, version: "2.0.0", digest: "b".repeat(64) }),
        fixture,
      ).kind,
    ).toBe("conflicting");
    expect(
      installPreviewDisposition(state(remoteFixture), remoteFixture).kind,
    ).toBe("already-installed");
    expect(
      installPreviewDisposition(state(remoteFixture), npmFixture).kind,
    ).toBe("conflicting");
    expect(
      installPreviewDisposition(state(remoteFixture), {
        ...remoteFixture,
        lockDigest: "f".repeat(64),
      }).kind,
    ).toBe("conflicting");
    expect(
      installPreviewDisposition(
        state({ ...fixture, id: "other.fixture" }),
        fixture,
      ).kind,
    ).toBe("installable");
    expect(
      installPreviewDisposition(
        { developerMode: false, plugins: [fixture] },
        fixture,
      ).kind,
    ).toBe("unavailable");
    expect(
      installPreviewDisposition(
        { developerMode: true, plugins: [fixture, fixture] },
        fixture,
      ).kind,
    ).toBe("unavailable");
    expect(
      installPreviewDisposition(
        { developerMode: true, plugins: [] },
        { ...fixture, digest: "bad" },
      ).kind,
    ).toBe("unavailable");
  });

  it("offers update only for strictly newer declarative snapshots within the same source family", () => {
    const d = (old: ExtensionSummary, next: ExtensionSummary) =>
      installPreviewDisposition({ developerMode: true, plugins: [old] }, next)
        .kind;
    const local = { ...fixture, version: "1.10.0", digest: "f".repeat(64) };
    expect(d(fixture, local)).toBe("upgradeable");
    expect(d(local, fixture)).toBe("conflicting");
    expect(d(fixture, { ...local, publisher: "foreign" })).toBe("conflicting");
    expect(d(fixture, { ...local, version: "1.0.0" })).toBe("conflicting");
    const remote = {
      ...remoteFixture,
      version: "2.0.0",
      digest: "f".repeat(64),
      lockDigest: "e".repeat(64),
      sourceLock: {
        ...remoteFixture.sourceLock!,
        pluginVersion: "2.0.0",
        packageDigest: "f".repeat(64),
        integrity: "f".repeat(64),
        resolvedCommit: "d".repeat(40),
        canonicalURL: `https://github.com/fixture/review/tree/${"d".repeat(40)}`,
      },
    };
    expect(d(remoteFixture, remote)).toBe("upgradeable");
    expect(d(fixture, remote)).toBe("conflicting");
    expect(
      d(remoteFixture, {
        ...remote,
        sourceLock: {
          ...remote.sourceLock,
          canonicalURL: remote.sourceLock.canonicalURL + "/different",
        },
      }),
    ).toBe("conflicting");
    expect(
      d(remoteFixture, {
        ...remote,
        sourceLock: {
          ...remote.sourceLock,
          canonicalURL: remote.sourceLock.canonicalURL.replace(
            "/review/",
            "/other/",
          ),
        },
      }),
    ).toBe("conflicting");
    const npm = {
      ...npmFixture,
      version: "2.0.0",
      digest: "f".repeat(64),
      lockDigest: "d".repeat(64),
      sourceLock: {
        ...npmFixture.sourceLock!,
        pluginVersion: "2.0.0",
        packageDigest: "f".repeat(64),
        resolvedVersion: "2.0.0",
        canonicalURL:
          "https://registry.npmjs.org/@fixture/review/-/review-2.0.0.tgz",
      },
    };
    expect(d(npmFixture, npm)).toBe("upgradeable");
    expect(
      d(npmFixture, {
        ...npm,
        sourceLock: {
          ...npm.sourceLock,
          packageName: "other",
          canonicalURL: "https://registry.npmjs.org/other/-/other-2.0.0.tgz",
        },
      }),
    ).toBe("conflicting");
    const asset = {
      ...assetFixture,
      version: "2.0.0",
      digest: "f".repeat(64),
      lockDigest: "d".repeat(64),
      sourceLock: {
        ...assetFixture.sourceLock!,
        pluginVersion: "2.0.0",
        packageDigest: "f".repeat(64),
        assetId: 33,
        releaseId: 13,
        canonicalURL:
          "https://api.github.com/repos/fixture/review/releases/assets/33",
      },
    };
    expect(d(assetFixture, asset)).toBe("upgradeable");
    expect(
      d(assetFixture, {
        ...asset,
        sourceLock: {
          ...asset.sourceLock,
          canonicalURL:
            "https://api.github.com/repos/other/review/releases/assets/33",
        },
      }),
    ).toBe("conflicting");
    expect(
      boundInstallPreviewDisposition(
        { developerMode: true, plugins: [fixture] },
        local,
        null,
      ).kind,
    ).toBe("conflicting");
    expect(
      boundInstallPreviewDisposition(
        { developerMode: true, plugins: [] },
        local,
        fixtureIdentity,
      ).kind,
    ).toBe("unavailable");
  });
  it("local update displays both exact snapshots and sends a single disabled replacement", async () => {
    const installed = { ...fixture, enabled: true },
      replacement = { ...fixture, version: "2.0.0", digest: "c".repeat(64) };
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [installed] });
    const user = setup();
    await screen.findByRole("article", { name: "Extension details" });
    open.mockResolvedValueOnce("/synthetic/new-version");
    invoke.mockResolvedValueOnce(replacement);
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    const dialog = await screen.findByRole("dialog", {
        name: "Review extension before installing",
      }),
      old = within(dialog).getByRole("region", {
        name: "Installed snapshot conflict",
      }),
      next = within(dialog).getByRole("region", {
        name: "New snapshot identity",
      });
    expect(
      within(old).getByText("A newer version can be installed."),
    ).toBeVisible();
    expect(within(old).getByText("1.0.0")).toBeVisible();
    expect(within(old).getByText(fixture.digest)).toBeVisible();
    expect(within(next).getByText("/synthetic/new-version")).toBeVisible();
    expect(within(next).getByText(replacement.digest)).toBeVisible();
    expect(within(dialog).getByText("Fixture developer · 2.0.0")).toBeVisible();
    expect(invoke.mock.calls.map(([name]) => name)).toEqual([
      "extension_list",
      "extension_preview_directory",
    ]);
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [replacement],
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Update disabled" }),
    );
    await screen.findByRole("article", { name: "Extension details" });
    expect(invoke).toHaveBeenCalledWith("extension_install_directory", {
      path: "/synthetic/new-version",
      expectedDigest: replacement.digest,
      replaceIdentity: fixtureIdentity,
    });
    expect(invoke.mock.calls.map(([name]) => name)).toEqual([
      "extension_list",
      "extension_preview_directory",
      "extension_install_directory",
    ]);
    expect(screen.getByText("Disabled")).toBeVisible();
  });
  it("remote update consumes exact source token and old lock without repeat acquisition", async () => {
    const replacement: ExtensionSummary = {
      ...remoteFixture,
      version: "2.0.0",
      digest: "f".repeat(64),
      lockDigest: "e".repeat(64),
      sourceLock: {
        ...remoteFixture.sourceLock!,
        pluginVersion: "2.0.0",
        packageDigest: "f".repeat(64),
        integrity: "f".repeat(64),
        resolvedCommit: "d".repeat(40),
        canonicalURL: `https://github.com/fixture/review/tree/${"d".repeat(40)}`,
      },
    };
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [{ ...remoteFixture, enabled: true }],
    });
    const user = setup();
    await screen.findByRole("article", { name: "Extension details" });
    await user.click(
      screen.getByRole("button", { name: "Install from GitHub or npm" }),
    );
    const form = screen.getByRole("dialog", {
      name: "Install from GitHub or npm",
    });
    await user.type(
      within(form).getByRole("textbox", { name: "GitHub URL or npm package" }),
      replacement.sourceLock!.canonicalURL,
    );
    invoke.mockResolvedValueOnce({ ...remotePreview, summary: replacement });
    await user.click(
      within(form).getByRole("button", { name: "Allow network and preview" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Review extension before installing",
    });
    expect(within(dialog).getByText(remoteFixture.lockDigest!)).toBeVisible();
    expect(within(dialog).getByText(replacement.lockDigest!)).toBeVisible();
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [replacement],
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Update disabled" }),
    );
    await screen.findByRole("article", { name: "Extension details" });
    expect(invoke).toHaveBeenCalledWith("extension_install_source", {
      token: remotePreview.token,
      expectedDigest: replacement.digest,
      expectedLockDigest: replacement.lockDigest,
      replaceIdentity: {
        ...fixtureIdentity,
        expectedLockDigest: remoteFixture.lockDigest,
      },
    });
    expect(invoke.mock.calls.map(([name]) => name)).toEqual([
      "extension_list",
      "extension_preview_source",
      "extension_install_source",
    ]);
    expect(screen.getByText("Disabled")).toBeVisible();
  });
  it("stale open update cannot retarget a replaced old snapshot or fall back to fresh install", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [fixture] });
    render(
      <QueryClientProvider client={client}>
        <ExtensionsSection />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await screen.findByRole("article", { name: "Extension details" });
    open.mockResolvedValueOnce("/synthetic/target");
    invoke.mockResolvedValueOnce({
      ...fixture,
      version: "3.0.0",
      digest: "e".repeat(64),
    });
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Review extension before installing",
    });
    expect(
      within(dialog).getByRole("button", { name: "Update disabled" }),
    ).toBeEnabled();
    act(() =>
      client.setQueryData(extensionKey, {
        developerMode: true,
        plugins: [{ ...fixture, version: "2.0.0", digest: "b".repeat(64) }],
      }),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Install disabled" }),
      ).toBeDisabled(),
    );
    expect(
      within(dialog).queryByRole("button", { name: "Update disabled" }),
    ).toBeNull();
    act(() =>
      client.setQueryData(extensionKey, { developerMode: true, plugins: [] }),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Install disabled" }),
      ).toBeDisabled(),
    );
    expect(invoke.mock.calls.map(([name]) => name)).toEqual([
      "extension_list",
      "extension_preview_directory",
    ]);
  });
  it("already-installed local snapshot has exact identity and View installed, never repeats install or modifies enable state", async () => {
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [{ ...fixture, enabled: true }],
    });
    const user = setup();
    await screen.findByRole("article", { name: "Extension details" });
    // The existing list search may hide the installed row; View installed restores it.
    await user.type(
      screen.getByRole("textbox", { name: "Search extensions" }),
      "nonmatching",
    );
    expect(screen.getByText("No matching extensions")).toBeVisible();
    open.mockResolvedValueOnce("/synthetic/extension");
    invoke.mockResolvedValueOnce(fixture);
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Review extension before installing",
    });
    const conflict = within(dialog).getByRole("region", {
      name: "Installed snapshot conflict",
    });
    expect(
      within(conflict).getByText("This snapshot is already installed."),
    ).toBeVisible();
    expect(within(conflict).getByText(fixture.digest)).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "Install disabled" }),
    ).toBeDisabled();
    await user.click(
      within(dialog).getByRole("button", { name: "View installed extension" }),
    );
    await screen.findByRole("article", { name: "Extension details" });
    expect(screen.getByRole("button", { name: "Disable" })).toBeEnabled();
    expect(
      screen.getByRole("textbox", { name: "Search extensions" }),
    ).toHaveValue("");
    expect(invoke.mock.calls.map(([name]) => name)).toEqual([
      "extension_list",
      "extension_preview_directory",
    ]);
  });

  it("remote same-ID conflict with different locked origin is displayed and canceled on View installed, not uninstalled or replaced", async () => {
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [remoteFixture],
    });
    const user = setup();
    await screen.findByRole("article", { name: "Extension details" });
    await user.click(
      screen.getByRole("button", { name: "Install from GitHub or npm" }),
    );
    const form = screen.getByRole("dialog", {
      name: "Install from GitHub or npm",
    });
    await user.type(
      within(form).getByRole("textbox", { name: "GitHub URL or npm package" }),
      "npm:@fixture/review@1.0.0",
    );
    invoke.mockResolvedValueOnce({ ...remotePreview, summary: npmFixture });
    await user.click(
      within(form).getByRole("button", { name: "Allow network and preview" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Review extension before installing",
    });
    const conflict = within(dialog).getByRole("region", {
      name: "Installed snapshot conflict",
    });
    expect(
      within(conflict).getByText(
        "An extension with this ID is already installed.",
      ),
    ).toBeVisible();
    expect(
      within(conflict).getByText(remoteFixture.sourceLock!.canonicalURL),
    ).toBeVisible();
    expect(
      within(dialog).getByText(npmFixture.sourceLock!.canonicalURL),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "Install disabled" }),
    ).toBeDisabled();
    invoke.mockResolvedValueOnce(undefined);
    await user.click(
      within(dialog).getByRole("button", { name: "View installed extension" }),
    );
    await screen.findByRole("article", { name: "Extension details" });
    expect(invoke.mock.calls.map(([name]) => name)).toEqual([
      "extension_list",
      "extension_preview_source",
      "extension_cancel_source",
    ]);
    expect(invoke).toHaveBeenCalledWith("extension_cancel_source", {
      token: remotePreview.token,
    });
  });

  it("blocks an open preview while registry revalidation is pending/failed and reclassifies a newly installed ID after retry", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    invoke.mockResolvedValueOnce({ developerMode: true, plugins: [] });
    render(
      <QueryClientProvider client={client}>
        <ExtensionsSection />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await screen.findByText("No extensions installed");
    open.mockResolvedValueOnce("/synthetic/extension");
    invoke.mockResolvedValueOnce(fixture);
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Review extension before installing",
    });
    const install = within(dialog).getByRole("button", {
      name: "Install disabled",
    });
    expect(install).toBeEnabled();
    let fail: (cause: Error) => void = () => {
      throw new Error("missing registry request");
    };
    invoke.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    act(() => {
      void client.invalidateQueries({ queryKey: extensionKey, exact: true });
    });
    await waitFor(() => expect(install).toBeDisabled());
    await act(async () => fail(new Error("Registry unavailable")));
    expect(
      await within(dialog).findByText(
        "Installation requires a current extension registry and Developer mode.",
      ),
    ).toBeVisible();
    expect(install).toBeDisabled();
    invoke.mockResolvedValueOnce({
      developerMode: true,
      plugins: [{ ...fixture, version: "2.0.0", digest: "f".repeat(64) }],
    });
    await user.click(within(dialog).getByRole("button", { name: "Retry" }));
    const conflict = await within(dialog).findByRole("region", {
      name: "Installed snapshot conflict",
    });
    expect(within(conflict).getByText("2.0.0")).toBeVisible();
    expect(install).toBeDisabled();
    expect(invoke.mock.calls.map(([name]) => name)).toEqual([
      "extension_list",
      "extension_preview_directory",
      "extension_list",
      "extension_list",
    ]);
  });
});

const descriptorPreview: ExtensionSummary = {
  ...fixture,
  id: "fixture.companion",
  publisher: "fixture",
  displayName: "Fixture Harness companion",
  manifestSchemaVersion: 2,
  digest: "f".repeat(64),
  contributes: {
    reviewProfiles: [],
    views: [],
    agentAdapters: [
      {
        id: "adapter",
        provider: "pi",
        providerVersion: "1.2.3",
        protocolVersion: 1,
        transport: "local-companion",
        declaredProfileSha256: "a".repeat(64),
        capabilities: ["subscribeEvents", "sendMessage", "cancelRun"],
      },
    ],
  },
};
const descriptorInstalled = { ...descriptorPreview, descriptorConflict: false };
const descriptorState = (
  descriptors: ExtensionSummary[] = [],
  developerMode = true,
  plugins: ExtensionSummary[] = [],
) => ({
  developerMode,
  plugins,
  harnessDescriptors: descriptors,
  harnessDescriptorRegistryAvailable: true,
});
const descriptorRegion = () =>
  screen.getByRole("region", { name: "Installed Harness descriptors" });
describe("Versioned separate Harness descriptors in actual Extensions Settings", () => {
  it("preserves a native-marked retired descriptor for exact removal only, without exposing capabilities or blocking other installs", async () => {
    const old: ExtensionSummary = {
      ...descriptorInstalled,
      descriptorRetired: true,
      displayName: "Legacy fixture",
      contributes: {
        agentAdapters: [
          { ...agentAdapterDescriptor(descriptorPreview)!, provider: "python" },
        ],
      },
    };
    const remoteOld: ExtensionSummary = {
      ...old,
      source: "github-directory",
      lockDigest: "d".repeat(64),
      sourceLock: {
        ...remoteFixture.sourceLock!,
        pluginId: old.id,
        publisher: old.publisher,
        packageDigest: old.digest,
        pluginVersion: old.version,
        integrity: old.digest,
      },
    };
    expect(validExtensionSource(remoteOld)).toBe(true);
    expect(validSourcePreview({ ...remotePreview, summary: remoteOld })).toBe(
      false,
    );
    expect(retiredHarnessDescriptor(old)).toBe(true);
    expect(agentAdapterDescriptor(old)).toBeNull();
    expect(validExtensionSource(old)).toBe(true);
    expect(
      agentAdapterDescriptor({ ...old, descriptorRetired: undefined }),
    ).toBeNull();
    expect(validExtensionSource({ ...old, descriptorRetired: undefined })).toBe(
      false,
    );
    expect(
      retiredHarnessDescriptor({
        ...descriptorInstalled,
        descriptorRetired: true,
      }),
    ).toBe(false);
    expect(installPreviewDisposition(descriptorState([old]), old).kind).toBe(
      "unavailable",
    );
    expect(
      installPreviewDisposition(descriptorState([old]), fixture).kind,
    ).toBe("installable");
    expect(
      installPreviewDisposition(descriptorState([old]), descriptorPreview).kind,
    ).toBe("conflicting");
    expect(deriveContributions(descriptorState([old])).dashboards).toEqual([]);
    invoke.mockResolvedValueOnce(
      descriptorState(
        [
          old,
          {
            ...descriptorInstalled,
            id: "fixture.other",
            displayName: "Other fixture",
          },
        ],
        false,
      ),
    );
    const user = setup();
    await within(descriptorRegion()).findByText(
      "Retired Harness descriptor · removal only",
    );
    const card = within(descriptorRegion())
      .getByRole("heading", { name: "Legacy fixture" })
      .closest("article")!;
    expect(within(card).queryByText("sendMessage")).toBeNull();
    expect(within(card).queryByRole("button", { name: "Enable" })).toBeNull();
    expect(
      within(card).queryByText("Declared Harness capabilities (not granted)"),
    ).toBeNull();
    expect(
      within(descriptorRegion()).getByRole("heading", {
        name: "Other fixture",
      }),
    ).toBeVisible();
    await user.click(
      within(card).getByRole("button", { name: "Uninstall descriptor" }),
    );
    const confirm = await screen.findByRole("dialog", {
      name: "Uninstall extension?",
    });
    invoke.mockResolvedValueOnce(
      descriptorState(
        [
          {
            ...descriptorInstalled,
            id: "fixture.other",
            displayName: "Other fixture",
          },
        ],
        false,
      ),
    );
    await user.click(
      within(confirm).getByRole("button", { name: "Uninstall" }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Legacy fixture")).toBeNull(),
    );
    expect(invoke).toHaveBeenCalledWith(
      "extension_uninstall_harness_descriptor",
      { id: old.id, version: old.version, expectedDigest: old.digest },
    );
    expect(invoke.mock.calls.map(([name]) => name)).not.toContain(
      "extension_set_enabled",
    );
  });
  it("refuses a retired descriptor masquerading as a directory preview", async () => {
    const old: ExtensionSummary = {
      ...descriptorInstalled,
      descriptorRetired: true,
      contributes: {
        agentAdapters: [
          { ...agentAdapterDescriptor(descriptorPreview)!, provider: "python" },
        ],
      },
    };
    invoke.mockResolvedValueOnce(descriptorState());
    const user = setup();
    await screen.findByText(
      "No Harness descriptors installed. Use the existing folder, GitHub or npm installation action.",
    );
    open.mockResolvedValueOnce("/synthetic/retired");
    invoke.mockResolvedValueOnce(old);
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    await screen.findByText("Extension preview is no longer valid.");
    expect(
      screen.queryByRole("dialog", {
        name: "Review extension before installing",
      }),
    ).toBeNull();
    expect(invoke.mock.calls.map(([name]) => name)).not.toContain(
      "extension_install_directory",
    );
  });
  it("installs an exact local v2 descriptor, stays disabled across Developer Mode off, and uninstalls exact version/digest", async () => {
    invoke.mockResolvedValueOnce(descriptorState());
    const user = setup();
    await screen.findByText(
      "No Harness descriptors installed. Use the existing folder, GitHub or npm installation action.",
    );
    open.mockResolvedValueOnce("/synthetic/companion");
    invoke.mockResolvedValueOnce(descriptorPreview);
    await user.click(
      screen.getByRole("button", { name: "Install from folder" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Review extension before installing",
    });
    expect(
      within(dialog).getByText("Not paired · activation unavailable"),
    ).toBeVisible();
    expect(
      within(dialog).getByText("Declared Harness capabilities (not granted)"),
    ).toBeVisible();
    expect(within(dialog).getByText("sendMessage")).toBeVisible();
    expect(
      within(dialog).queryByRole("button", { name: "Enable" }),
    ).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalledWith(
      "extension_install_directory",
      expect.anything(),
    );
    invoke.mockResolvedValueOnce(descriptorState([descriptorInstalled]));
    await user.click(
      within(dialog).getByRole("button", { name: "Install disabled" }),
    );
    await within(descriptorRegion()).findByRole("heading", {
      name: "Fixture Harness companion",
    });
    expect(invoke).toHaveBeenCalledWith("extension_install_directory", {
      path: "/synthetic/companion",
      expectedDigest: descriptorPreview.digest,
    });
    expect(
      within(descriptorRegion()).getByText(
        "Not paired · activation unavailable",
      ),
    ).toBeVisible();
    expect(
      within(descriptorRegion()).queryByRole("button", { name: "Enable" }),
    ).not.toBeInTheDocument();
    invoke.mockResolvedValueOnce(descriptorState([descriptorInstalled], false));
    await user.click(screen.getByRole("switch", { name: "Developer mode" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Install from folder" }),
      ).toBeDisabled(),
    );
    expect(
      within(descriptorRegion()).getByText(
        "Not paired · activation unavailable",
      ),
    ).toBeVisible();
    await user.click(
      within(descriptorRegion()).getByRole("button", {
        name: "Uninstall descriptor",
      }),
    );
    const confirm = await screen.findByRole("dialog", {
      name: "Uninstall extension?",
    });
    expect(
      within(confirm).getByText("Fixture Harness companion"),
    ).toBeVisible();
    invoke.mockResolvedValueOnce(descriptorState([], false));
    await user.click(
      within(confirm).getByRole("button", { name: "Uninstall" }),
    );
    await within(descriptorRegion()).findByText(
      "No Harness descriptors installed. Use the existing folder, GitHub or npm installation action.",
    );
    expect(invoke).toHaveBeenCalledWith(
      "extension_uninstall_harness_descriptor",
      {
        id: descriptorPreview.id,
        version: descriptorPreview.version,
        expectedDigest: descriptorPreview.digest,
      },
    );
    expect(invoke.mock.calls.map(([name]) => name)).not.toContain(
      "extension_set_enabled",
    );
    expect(invoke.mock.calls.map(([name]) => name)).not.toContain(
      "extension_uninstall",
    );
  });

  it.each([
    ["https://github.com/fixture/review", remoteFixture],
    ["npm:@fixture/review@1.0.0", npmFixture],
  ])(
    "installs %s metadata only after the exact remote source lock consent",
    async (source, base) => {
      const descriptor: ExtensionSummary = {
        ...descriptorPreview,
        source: base.source,
        lockDigest: base.lockDigest,
        sourceLock: {
          ...base.sourceLock!,
          pluginId: descriptorPreview.id,
          publisher: descriptorPreview.publisher,
          packageDigest: descriptorPreview.digest,
          integrity:
            base.source === "github-directory"
              ? descriptorPreview.digest
              : base.sourceLock!.integrity,
        },
      };
      invoke.mockResolvedValueOnce(descriptorState());
      const user = setup();
      await screen.findByText("No extensions installed");
      await user.click(
        screen.getByRole("button", { name: "Install from GitHub or npm" }),
      );
      const form = screen.getByRole("dialog", {
        name: "Install from GitHub or npm",
      });
      await user.type(
        within(form).getByRole("textbox", {
          name: "GitHub URL or npm package",
        }),
        source,
      );
      invoke.mockResolvedValueOnce({ ...remotePreview, summary: descriptor });
      await user.click(
        within(form).getByRole("button", { name: "Allow network and preview" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Review extension before installing",
      });
      expect(
        within(dialog).getByText("Not paired · activation unavailable"),
      ).toBeVisible();
      expect(
        within(dialog).getByText(
          "Content integrity verified. Publisher signature is unverified.",
        ),
      ).toBeVisible();
      expect(
        within(dialog).getByText(descriptor.sourceLock!.canonicalURL),
      ).toBeVisible();
      expect(invoke).not.toHaveBeenCalledWith(
        "extension_install_source",
        expect.anything(),
      );
      invoke.mockResolvedValueOnce(
        descriptorState([{ ...descriptor, descriptorConflict: false }]),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Install disabled" }),
      );
      await within(descriptorRegion()).findByRole("heading", {
        name: "Fixture Harness companion",
      });
      expect(invoke).toHaveBeenCalledWith("extension_install_source", {
        token: remotePreview.token,
        expectedDigest: descriptor.digest,
        expectedLockDigest: descriptor.lockDigest,
      });
      expect(
        within(descriptorRegion()).queryByRole("button", { name: "Enable" }),
      ).not.toBeInTheDocument();
      expect(invoke.mock.calls.map(([name]) => name)).not.toContain(
        "extension_set_enabled",
      );
    },
  );

  it("isolates downgrade collisions, corrupt descriptor status, and never mounts into legacy contributions", async () => {
    const ordinary = { ...fixture, id: descriptorPreview.id, enabled: true };
    const collision = { ...descriptorInstalled, descriptorConflict: true };
    expect(
      installPreviewDisposition(
        descriptorState([collision], true, [ordinary]),
        descriptorPreview,
      ).kind,
    ).toBe("unavailable");
    expect(
      installPreviewDisposition(
        descriptorState([descriptorInstalled]),
        ordinary,
      ).kind,
    ).toBe("unavailable");
    expect(
      deriveContributions(
        descriptorState([descriptorInstalled], true, [descriptorPreview]),
      ).dashboards,
    ).toEqual([]);
    expect(
      deriveContributions(
        descriptorState([descriptorInstalled], true, [
          { ...descriptorPreview, enabled: true },
        ]),
      ).reviews,
    ).toEqual([]);
    invoke.mockResolvedValueOnce(
      descriptorState([collision], true, [ordinary]),
    );
    const user = setup();
    await within(descriptorRegion()).findByRole("alert");
    expect(
      within(descriptorRegion()).getByText(
        "An existing extension has the same ID. This descriptor is isolated and cannot be activated.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Disable" })).toBeVisible();
    invoke.mockResolvedValueOnce({
      ...descriptorState([], false, [{ ...ordinary, enabled: false }]),
      harnessDescriptorRegistryAvailable: false,
    });
    await user.click(screen.getByRole("switch", { name: "Developer mode" }));
    await within(descriptorRegion()).findByText(
      "Harness descriptor status unavailable.",
    );
    expect(
      screen.getByRole("heading", { name: ordinary.displayName }),
    ).toBeVisible();
    expect(
      installPreviewDisposition(
        { ...descriptorState(), harnessDescriptorRegistryAvailable: false },
        fixture,
      ).kind,
    ).toBe("unavailable");
  });

  it("rejects spoofed descriptor grants, endpoints, versions, capability IDs and v1 mixing", () => {
    const adapter = agentAdapterDescriptor(descriptorPreview)!;
    expect(adapter.provider).toBe("pi");
    for (const a of [
      { ...adapter, provider: "codex" },
      { ...adapter, providerVersion: "latest" },
      { ...adapter, providerVersion: "1.2.3\n" },
      { ...adapter, endpoint: "http://localhost:1234" },
      { ...adapter, credentials: "secret" },
      { ...adapter, binPath: "/bin/sh" },
      { ...adapter, capabilities: ["process.launch"] },
      { ...adapter, capabilities: ["sendMessage", "sendMessage"] },
    ])
      expect(
        agentAdapterDescriptor({
          ...descriptorPreview,
          contributes: { agentAdapters: [a] },
        }),
      ).toBeNull();
    for (const bad of [
      { ...descriptorPreview, enabled: true },
      { ...descriptorPreview, manifestSchemaVersion: 1 },
      {
        ...descriptorPreview,
        permissions: [{ capability: "ai.run", scope: "repo" }],
      },
      {
        ...descriptorPreview,
        contributes: {
          ...descriptorPreview.contributes,
          views: fixture.contributes.views,
        },
      },
    ])
      expect(validExtensionSource(bad as ExtensionSummary)).toBe(false);
  });
});

it("previews a structured view with native controls but all package navigation buttons disabled before installation", async () => {
  invoke.mockResolvedValueOnce({ developerMode: true, plugins: [] });
  const user = setup();
  await screen.findByText("No extensions installed");
  open.mockResolvedValueOnce("/synthetic/structured");
  invoke.mockResolvedValueOnce({ ...structuredPlugin(), enabled: false });
  await user.click(screen.getByRole("button", { name: "Install from folder" }));
  const preview = within(
    await screen.findByRole("dialog", {
      name: "Review extension before installing",
    }),
  );
  expect(preview.getByText("Fixture structured view")).toBeVisible();
  expect(preview.getByRole("table", { name: "Fixture records" })).toBeVisible();
  expect(
    preview.getByRole("progressbar", { name: "Fixture progress" }),
  ).toHaveValue(45);
  expect(
    preview.getByRole("button", { name: "Open fixture History" }),
  ).toBeDisabled();
  expect(
    preview.getByRole("button", { name: "Disabled fixture action" }),
  ).toBeDisabled();
  expect(
    preview.getByRole("button", { name: "Install disabled" }),
  ).toBeEnabled();
  expect(invoke.mock.calls.map(([command]) => command)).toEqual([
    "extension_list",
    "extension_preview_directory",
  ]);
});

describe("actual Settings built-in controls", () => {
  const epoch = 4;
  const rows = [
    {
      id: "ge.code-navigation.typescript",
      displayName: "JavaScript / TypeScript Navigation",
      version: "0.15.1",
      digest: "a".repeat(64),
      source: "builtin",
      builtIn: true,
      enabled: true,
      epoch,
      capabilities: [
        "diff.goToDefinition",
        "diff.findReferences",
        "diff.peekSymbols",
      ],
    },
    {
      id: "ge.repo-tasks",
      displayName: "Repository Tasks",
      version: "0.15.1",
      digest: "b".repeat(64),
      source: "builtin",
      builtIn: true,
      enabled: true,
      epoch,
      capabilities: ["repo.tools.tasks", "app.palette.runTask"],
    },
    {
      id: "ge.project.node",
      displayName: "Node Project Tools",
      version: "0.15.1",
      digest: "c".repeat(64),
      source: "builtin",
      builtIn: true,
      enabled: true,
      epoch,
      capabilities: ["project.node.discover"],
    },
    ...[
      ["maven", "Maven"],
      ["gradle", "Gradle"],
      ["cargo", "Rust / Cargo"],
      ["python", "Python"],
      ["go", "Go"],
      ["dotnet", ".NET"],
      ["swift", "Swift"],
      ["composer", "PHP / Composer"],
      ["ruby", "Ruby"],
      ["cmake", "CMake"],
      ["make", "Make"],
    ].map(([id, name]) => ({
      id: `ge.project.${id}`,
      displayName: `${name} Project Tools`,
      version: "0.15.1",
      digest: "d".repeat(64),
      source: "builtin",
      builtIn: true,
      enabled: true,
      epoch,
      capabilities: [`project.${id}.discover`],
    })),
    {
      id: "ge.repo-terminal",
      displayName: "Terminal",
      version: "0.15.1",
      digest: "e".repeat(64),
      source: "builtin",
      builtIn: true,
      enabled: true,
      epoch,
      capabilities: ["repo.terminal.interactive"],
    },
  ];
  it("toggles one exact compiled row while Developer Mode remains off", async () => {
    const updated = rows.map((row, index) => ({
      ...row,
      enabled: index !== 0,
      epoch: epoch + 1,
    }));
    invoke.mockImplementation(async (command: string) => ({
      developerMode: false,
      plugins: [],
      builtIns: command === "extension_set_builtin_enabled" ? updated : rows,
    }));
    const user = setup();
    const region = await screen.findByRole("region", {
      name: "Built-in plugins",
    });
    const navigation = within(region).getByRole("switch", {
      name: rows[0].displayName,
    });
    const tasks = within(region).getByRole("switch", {
      name: rows[1].displayName,
    });
    expect(navigation).toBeChecked();
    expect(tasks).toBeChecked();
    expect(
      within(region).getByRole("switch", {
        name: "Rust / Cargo Project Tools",
      }),
    ).toBeChecked();
    expect(
      within(region).getByRole("switch", { name: "Maven Project Tools" }),
    ).toBeChecked();
    expect(
      within(region).queryByRole("button", { name: "Uninstall" }),
    ).not.toBeInTheDocument();
    await user.click(navigation);
    await waitFor(() => expect(navigation).not.toBeChecked());
    expect(tasks).toBeChecked();
    expect(invoke).toHaveBeenCalledWith("extension_set_builtin_enabled", {
      identity: {
        id: rows[0].id,
        version: rows[0].version,
        expectedDigest: rows[0].digest,
        expectedEpoch: epoch,
      },
      enabled: false,
    });
    expect(
      invoke.mock.calls.some(
        ([command]) =>
          command === "extension_set_dev_mode" ||
          command === "extension_uninstall",
      ),
    ).toBe(false);
  });
  it("refuses malformed native built-in metadata without a toggle", async () => {
    invoke.mockResolvedValueOnce({
      developerMode: false,
      plugins: [],
      builtIns: [rows[0], rows[0]],
    });
    setup();
    const region = await screen.findByRole("region", {
      name: "Built-in plugins",
    });
    expect(within(region).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(region).getByRole("alert")).toHaveTextContent(
      "Built-in plugin preferences unavailable.",
    );
  });
});
