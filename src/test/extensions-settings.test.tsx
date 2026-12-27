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
  type ExtensionSummary,
  extensionKey,
  validExtensionSource,
  validSourcePreview,
} from "@/features/extensions/api";
import { ExtensionsSection } from "@/features/extensions/ExtensionsSection";
import { installPreviewDisposition } from "@/features/extensions/install-preview";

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

  it.each([
    ["no host status", undefined],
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
    ).toEqual([["extension_set_enabled", { id: fixture.id, enabled: true }]]);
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
      ["extension_set_enabled", { id: fixture.id, enabled: true }],
      ["extension_set_enabled", { id: fixture.id, enabled: false }],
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
