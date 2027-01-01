import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { createAiClient } from "@/lib/ai/client";
import type { AiStreamRequest } from "@/lib/ai/types";
import { emitNotification } from "@/lib/notifications/emit";
import {
  type AppSettings,
  loadSettings,
  saveSettingsMerged,
} from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { clearAllNotifications } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, focusedWorkDocument } from "@/lib/stores/work-documents";
import { installTransport } from "@/lib/transport";
import { unmockedCommands } from "./setup";

const nativeSettings = vi.hoisted(() => ({
  begin: vi.fn(),
  prepare: vi.fn(),
  stage: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock("@/lib/tauri/invoke", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/tauri/invoke")>();
  return {
    ...actual,
    invoke: (cmd: string, args?: Record<string, unknown>) => {
      switch (cmd) {
        case "settings_chat_begin":
          return nativeSettings.begin(args);
        case "settings_chat_prepare":
          return nativeSettings.prepare(args);
        case "settings_chat_stage":
          return nativeSettings.stage(args);
        case "settings_chat_revoke":
          return nativeSettings.revoke(args);
        default:
          return actual.invoke(cmd, args);
      }
    },
  };
});
const NATIVE_CONTEXT = "00000000-0000-4000-8000-000000000001";
const NATIVE_OFFER = "00000000-0000-4000-8000-000000000002";
const nativeRevision = (index: number) =>
  (index + 1).toString(16).padStart(64, "0");
const NATIVE_REVISION = nativeRevision(0);
function nativePreferenceReceipt(preferences: unknown) {
  return (preferences as Record<string, unknown>[]).map((p, index) => ({
    ...p,
    revision: nativeRevision(index),
  }));
}

// The api modules are the seam: the screen's read and write stay real hooks
// over mocked store calls, and everything else in those modules stays real.
vi.mock("@/lib/settings/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
  saveSettingsMerged: vi.fn(),
}));
vi.mock("@/lib/ai/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/client")>()),
  createAiClient: vi.fn(),
}));
vi.mock("@/lib/automations/store", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/automations/store")>();
  return {
    ...actual,
    loadAutomations: vi.fn(async () => actual.normalizeAutomations(undefined)),
  };
});

// The value the mocked store holds: reads get a copy, a resolving write lands.
let stored: AppSettings;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Mirrors the app's view switch, so leaving Settings unmounts the screen. */
function Host({
  activity,
  titlebarHost,
}: {
  activity: boolean;
  titlebarHost?: HTMLElement;
}) {
  const view = useUiStore((s) => s.view);
  return (
    <>
      <WorkDocumentBar
        activityControl={activity ? <ActivityDock /> : undefined}
      />
      {view === "settings" && <SettingsScreen titlebarHost={titlebarHost} />}
    </>
  );
}

const view = () => useUiStore.getState().view;
const leaveGuard = () => useUiStore.getState().settingsLeaveGuard;
const prompt = () => screen.findByRole("dialog", { name: "Unsaved changes" });

beforeEach(() => {
  stored = structuredClone(DEFAULT_SETTINGS);
  vi.mocked(createAiClient).mockReset();
  nativeSettings.begin
    .mockReset()
    .mockImplementation(async (args: Record<string, unknown>) => ({
      contextId: NATIVE_CONTEXT,
      section: args.section,
      preferences: nativePreferenceReceipt(args.preferences),
    }));
  nativeSettings.prepare
    .mockReset()
    .mockResolvedValue({ offerId: NATIVE_OFFER });
  nativeSettings.stage.mockReset().mockResolvedValue(true);
  nativeSettings.revoke.mockReset().mockResolvedValue(true);

  vi.mocked(saveSettingsMerged).mockClear();
  vi.mocked(loadSettings).mockImplementation(async () =>
    structuredClone(stored),
  );
  vi.mocked(saveSettingsMerged).mockImplementation(async (next) => {
    stored = structuredClone(next);
    return structuredClone(stored);
  });
  useUiStore.setState(useUiStore.getInitialState(), true);
});

afterAll(() => {
  // A backend call no api mock covered is a finding to report, not a test of
  // these flows, so it is surfaced here rather than asserted.
  if (unmockedCommands.length > 0)
    console.warn(`unmocked commands: ${unmockedCommands.join(", ")}`);
});

let activeTestQueryClient: QueryClient;
async function openSettings(activity = false, titlebarHost?: HTMLElement) {
  const user = userEvent.setup();
  // Mutations take no client defaults (the mutation-defaults guard), and
  // react-query already never retries one.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  activeTestQueryClient = client;
  render(
    <QueryClientProvider client={client}>
      <Host activity={activity} titlebarHost={titlebarHost} />
    </QueryClientProvider>,
  );
  act(() => useUiStore.getState().openSettings());
  await screen.findByText("Create pull requests as drafts");
  return user;
}

async function makeDirty(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByText("Create pull requests as drafts"));
  await screen.findByText("You have unsaved changes");
}

it("keeps Settings Chat in one top toolbar icon with no redundant heading and no implicit native grant", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  try {
    const user = await openSettings(false, host);
    const toggle = within(host).getByRole("button", { name: "AI Chat" });
    expect(screen.getAllByRole("button", { name: "AI Chat" })).toEqual([
      toggle,
    ]);
    expect(toggle).toHaveTextContent("");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle.closest(".ge-settings-toolbar")).not.toHaveAttribute(
      "data-inline",
    );
    expect(
      screen.queryByText("Personalize GitEverything and manage integrations"),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector(".ge-settings-frame .ge-page-heading"),
    ).toBeNull();
    expect(
      screen.getByRole("navigation", { name: "Settings sections" }),
    ).toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("complementary", { name: "Settings AI Chat" }),
    ).toBeInTheDocument();
    expect(nativeSettings.begin).not.toHaveBeenCalled();
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.queryByRole("complementary", { name: "Settings AI Chat" }),
    ).not.toBeInTheDocument();
    expect(nativeSettings.revoke).not.toHaveBeenCalled();
  } finally {
    host.remove();
  }
});

it("uses a fixed inline toolbar seat when Settings has no titlebar host", async () => {
  await openSettings();
  const toggle = screen.getByRole("button", { name: "AI Chat" });
  const toolbar = toggle.closest(".ge-settings-toolbar");
  expect(toolbar).toHaveAttribute("data-inline", "true");
  expect(toolbar).not.toBeNull();
  expect(toolbar?.parentElement?.classList.contains("contents")).toBe(true);
  expect(
    document.querySelector(".ge-settings-frame .ge-page-heading"),
  ).toBeNull();
});

describe("Settings HTTP AI assistance", () => {
  function modelReply(
    stream: (request: AiStreamRequest) => AsyncIterable<string>,
  ) {
    vi.mocked(createAiClient).mockResolvedValue({
      stream,
      testConnection: async () => ({ ok: true }),
    });
  }
  const answer = JSON.stringify({
    answer: "Start new pull requests as drafts.",
    proposal: {
      capabilityId: "giteverything.settings-public-preferences",
      version: "1.0.0",
      key: "createPrsAsDraft",
      value: true,
    },
  });

  async function openAssistant() {
    const user = await openSettings();
    await user.click(screen.getByRole("button", { name: "AI Chat" }));
    return {
      user,
      panel: screen.getByRole("complementary", { name: "Settings AI Chat" }),
    };
  }

  async function shareDraftPreference(
    user: ReturnType<typeof userEvent.setup>,
    panel: HTMLElement,
  ) {
    await user.click(
      within(panel).getByRole("checkbox", {
        name: "Create pull requests as drafts",
      }),
    );
  }

  it("opens Settings AI Chat, discloses only public preferences, stages on explicit consent, and reads back after Save", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    stored.globalInstructions = "synthetic-private-settings-marker";
    let captured: AiStreamRequest | undefined;
    modelReply(async function* (request) {
      captured = request;
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Start PRs as draft",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    expect(captured?.repoPath).toBeUndefined();
    expect(captured?.prompt).not.toContain("synthetic-private-settings-marker");
    expect(captured?.prompt).not.toContain(NATIVE_CONTEXT);
    expect(captured?.prompt).not.toContain(NATIVE_OFFER);
    expect(captured?.prompt).not.toContain(NATIVE_REVISION);
    expect(nativeSettings.begin).toHaveBeenCalledWith({
      section: "general",
      preferences: [{ key: "createPrsAsDraft", saved: false, draft: false }],
    });
    expect(nativeSettings.prepare).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
      section: "general",
      proposal: {
        key: "createPrsAsDraft",
        value: true,
        expectedRevision: NATIVE_REVISION,
      },
    });
    expect(nativeSettings.stage).not.toHaveBeenCalled();

    expect(
      Object.keys(JSON.parse(captured!.prompt).preferences).sort(),
    ).toEqual(["createPrsAsDraft"]);
    expect(JSON.parse(captured!.prompt).unsavedPreferences).toEqual({
      createPrsAsDraft: false,
    });
    expect(stored.createPrsAsDraft).toBe(false);
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
    await user.click(
      within(panel).getByRole("button", { name: "Stage change" }),
    );
    await screen.findByText("You have unsaved changes");
    expect(nativeSettings.stage).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
      section: "general",
      offerId: NATIVE_OFFER,
      fresh: {
        key: "createPrsAsDraft",
        value: true,
        expectedRevision: NATIVE_REVISION,
        expectedSaved: false,
        expectedDraft: false,
      },
    });

    expect(stored.createPrsAsDraft).toBe(false);
    expect(within(panel).getByText("Saved value: false")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(stored.createPrsAsDraft).toBe(true));
    expect(await within(panel).findByText("Saved value: true")).toBeVisible();
    expect(stored.globalInstructions).toBe("synthetic-private-settings-marker");
  });

  it("blocks model disclosure when the native Settings owner is unavailable", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    nativeSettings.begin.mockRejectedValue(
      new Error("native context unavailable"),
    );
    modelReply(async function* () {
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "No preference values were shared.",
    );
    expect(createAiClient).not.toHaveBeenCalled();
    expect(nativeSettings.prepare).not.toHaveBeenCalled();
  });

  it("revokes an obsolete native context returned after sharing was cancelled", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    const open = deferred<unknown>();
    nativeSettings.begin.mockReturnValue(open.promise);
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(nativeSettings.begin).toHaveBeenCalled());
    const args = nativeSettings.begin.mock.calls[0][0];
    await shareDraftPreference(user, panel);
    await act(async () =>
      open.resolve({
        contextId: NATIVE_CONTEXT,
        section: args.section,
        preferences: nativePreferenceReceipt(args.preferences),
      }),
    );
    await waitFor(() =>
      expect(nativeSettings.revoke).toHaveBeenCalledWith({
        contextId: NATIVE_CONTEXT,
      }),
    );
    expect(createAiClient).not.toHaveBeenCalled();
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
  });

  it("rejects an inconsistent native selected-value receipt before the model call", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    nativeSettings.begin.mockResolvedValue({
      contextId: NATIVE_CONTEXT,
      section: "general",
      preferences: [
        {
          key: "createPrsAsDraft",
          saved: true,
          draft: false,
          revision: NATIVE_REVISION,
        },
      ],
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "No preference values were shared.",
    );
    expect(nativeSettings.revoke).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
    });
    expect(createAiClient).not.toHaveBeenCalled();
  });

  it("rejects malformed or duplicate native preference revisions before model disclosure", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    nativeSettings.begin.mockImplementation(
      async (args: Record<string, unknown>) => ({
        contextId: NATIVE_CONTEXT,
        section: args.section,
        preferences: (args.preferences as Record<string, unknown>[]).map(
          (p) => ({ ...p, revision: NATIVE_REVISION }),
        ),
      }),
    );
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.click(
      within(panel).getByRole("checkbox", {
        name: "Keep running in the tray when the window is closed",
      }),
    );
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Check preferences",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "No preference values were shared.",
    );
    expect(createAiClient).not.toHaveBeenCalled();
    expect(nativeSettings.revoke).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
    });
    nativeSettings.begin.mockImplementation(
      async (args: Record<string, unknown>) => ({
        contextId: NATIVE_CONTEXT,
        section: args.section,
        preferences: (args.preferences as Record<string, unknown>[]).map(
          (p) => ({ ...p, revision: "not-a-native-revision" }),
        ),
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(nativeSettings.begin).toHaveBeenCalledTimes(2));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "No preference values were shared.",
    );
    expect(createAiClient).not.toHaveBeenCalled();
  });

  it("sends an exact selected per-key native revision for prepare and Stage but never to the model", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    let captured: AiStreamRequest | undefined;
    modelReply(async function* (request) {
      captured = request;
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await user.click(
      within(panel).getByRole("checkbox", {
        name: "Keep running in the tray when the window is closed",
      }),
    );
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    expect(nativeSettings.prepare).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
      section: "general",
      proposal: {
        key: "createPrsAsDraft",
        value: true,
        expectedRevision: nativeRevision(1),
      },
    });
    expect(captured?.prompt).not.toContain(nativeRevision(0));
    expect(captured?.prompt).not.toContain(nativeRevision(1));
    await user.click(
      within(panel).getByRole("button", { name: "Stage change" }),
    );
    await screen.findByText("You have unsaved changes");
    expect(nativeSettings.stage).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
      section: "general",
      offerId: NATIVE_OFFER,
      fresh: {
        key: "createPrsAsDraft",
        value: true,
        expectedRevision: nativeRevision(1),
        expectedSaved: false,
        expectedDraft: false,
      },
    });
  });

  it("closing Settings AI Chat revokes the exact native surface and reopens with no old grant", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    modelReply(async function* () {
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    await user.click(screen.getByRole("button", { name: "AI Chat" }));
    expect(nativeSettings.revoke).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
    });
    await user.click(screen.getByRole("button", { name: "AI Chat" }));
    const reopened = screen.getByRole("complementary", {
      name: "Settings AI Chat",
    });
    expect(
      within(reopened).getByRole("checkbox", {
        name: "Create pull requests as drafts",
      }),
    ).not.toBeChecked();
    expect(
      within(reopened).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(nativeSettings.stage).not.toHaveBeenCalled();
  });

  it("fails closed when the native offer is denied or malformed", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    modelReply(async function* () {
      yield answer;
    });
    nativeSettings.prepare.mockResolvedValue({ offerId: "unverified" });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "No preference was changed.",
    );
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(nativeSettings.revoke).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
    });
  });

  it("rejects native Stage acknowledgement after the local Settings draft changed", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    modelReply(async function* () {
      yield answer;
    });
    const approval = deferred<boolean>();
    nativeSettings.stage.mockReturnValue(approval.promise);
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await user.click(
      await within(panel).findByRole("button", { name: "Stage change" }),
    );
    await waitFor(() => expect(nativeSettings.stage).toHaveBeenCalled());
    await user.click(
      within(screen.getByRole("main")).getByText(
        "Create pull requests as drafts",
      ),
    );
    await act(async () => approval.resolve(true));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "draft changed",
    );
    expect(stored.createPrsAsDraft).toBe(false);
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("does not stage after a denied native Stage action even when the local grant is current", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    modelReply(async function* () {
      yield answer;
    });
    nativeSettings.stage.mockResolvedValue(false);
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await user.click(
      await within(panel).findByRole("button", { name: "Stage change" }),
    );
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "draft changed",
    );
    expect(screen.queryByText("You have unsaved changes")).toBeNull();
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("does not send any preference values or accept a proposal without an explicit per-key share", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    let captured: AiStreamRequest | undefined;
    modelReply(async function* (request) {
      captured = request;
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "invalid or unsupported proposal",
    );
    expect(JSON.parse(captured!.prompt).preferences).toEqual({});
    expect(JSON.parse(captured!.prompt).unsavedPreferences).toEqual({});
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("revoking a shared field cancels the active turn and rejects its late proposal", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    const pending = deferred<string>();
    let captured: AiStreamRequest | undefined;
    modelReply(async function* (request) {
      captured = request;
      yield await pending.promise;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(captured).toBeDefined());
    await shareDraftPreference(user, panel);
    expect(captured?.abortSignal?.aborted).toBe(true);
    await act(async () => pending.resolve(answer));
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("a completed proposal is retired when the user unshares its field", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    modelReply(async function* () {
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    await shareDraftPreference(user, panel);
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("rejects a stale Settings proposal if the target draft changed before consent", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    modelReply(async function* () {
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Start PRs as draft",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    await user.click(
      within(screen.getByRole("main")).getByText(
        "Create pull requests as drafts",
      ),
    );
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(nativeSettings.revoke).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
    });
    expect(nativeSettings.stage).not.toHaveBeenCalled();
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "draft changed",
    );
    expect(stored.createPrsAsDraft).toBe(false);
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("retires a selected draft revision on edit-and-undo and uses a fresh native revision on the next explicit turn", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    modelReply(async function* () {
      yield answer;
    });
    const secondRevision = "ab".repeat(32);
    const secondContext = "00000000-0000-4000-8000-000000000003";
    nativeSettings.begin
      .mockImplementationOnce(async (args: Record<string, unknown>) => ({
        contextId: NATIVE_CONTEXT,
        section: args.section,
        preferences: nativePreferenceReceipt(args.preferences),
      }))
      .mockImplementationOnce(async (args: Record<string, unknown>) => ({
        contextId: secondContext,
        section: args.section,
        preferences: (args.preferences as Record<string, unknown>[]).map(
          (p) => ({ ...p, revision: secondRevision }),
        ),
      }));
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    const toggle = within(screen.getByRole("main")).getByText(
      "Create pull requests as drafts",
    );
    await user.click(toggle);
    await user.click(toggle);
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(nativeSettings.stage).not.toHaveBeenCalled();
    expect(nativeSettings.revoke).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
    });
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    expect(nativeSettings.prepare).toHaveBeenLastCalledWith({
      contextId: secondContext,
      section: "general",
      proposal: {
        key: "createPrsAsDraft",
        value: true,
        expectedRevision: secondRevision,
      },
    });
  });

  it("retires a selected persisted revision even if query updates change it back in one React batch", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    modelReply(async function* () {
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    act(() => {
      // Two real query-cache notifications, with the final rendered value
      // equal to the original. The fixture never writes a real settings file.
      activeTestQueryClient.setQueryData(["settings"], {
        ...stored,
        createPrsAsDraft: true,
      });
      activeTestQueryClient.setQueryData(["settings"], {
        ...stored,
        createPrsAsDraft: false,
      });
    });
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(nativeSettings.revoke).toHaveBeenCalledWith({
      contextId: NATIVE_CONTEXT,
    });
    expect(nativeSettings.stage).not.toHaveBeenCalled();
  });

  it("preserves a selected-field revision through unrelated draft edits", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    stored.createPrsAsDraft = false;
    modelReply(async function* () {
      yield answer;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await within(panel).findByRole("button", { name: "Stage change" });
    await user.click(
      within(screen.getByRole("main")).getByText(
        "Keep running in the tray when the window is closed",
      ),
    );
    expect(nativeSettings.revoke).not.toHaveBeenCalled();
    await user.click(
      within(panel).getByRole("button", { name: "Stage change" }),
    );
    await waitFor(() => expect(nativeSettings.stage).toHaveBeenCalledTimes(1));
    expect(await within(panel).findByText("Saved value: false")).toBeVisible();
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("does not substitute a provider or launch a CLI Settings session", async () => {
    stored.ai = { ...stored.ai, provider: "codex-cli" };
    const { panel } = await openAssistant();
    expect(within(panel).getByRole("status")).toHaveTextContent(
      "selected CLI harness does not yet support Settings tools",
    );
    expect(within(panel).queryByRole("button", { name: "Send" })).toBeNull();
    expect(createAiClient).not.toHaveBeenCalled();
  });

  it("changing the active Settings section retires the previous request before its late reply", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    const pending = deferred<string>();
    let captured: AiStreamRequest | undefined;
    modelReply(async function* (request) {
      captured = request;
      yield await pending.promise;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(captured).toBeDefined());
    await user.click(
      within(
        screen.getByRole("navigation", { name: "Settings sections" }),
      ).getByRole("button", { name: "Appearance" }),
    );
    expect(captured?.abortSignal?.aborted).toBe(true);
    await act(async () => pending.resolve(answer));
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("rejects a model response targeting a credential or unsupported Settings field", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    modelReply(async function* () {
      yield JSON.stringify({
        answer: "Unsupported change",
        proposal: {
          capabilityId: "giteverything.settings-public-preferences",
          version: "1.0.0",
          key: "mcpServers",
          value: true,
        },
      });
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Inspect integrations",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "invalid or unsupported proposal",
    );
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });

  it("cancelled Settings generation cannot stage a late proposal", async () => {
    stored.ai = { ...stored.ai, provider: "openai", model: "synthetic-model" };
    const pending = deferred<string>();
    let captured: AiStreamRequest | undefined;
    modelReply(async function* (request) {
      captured = request;
      yield await pending.promise;
    });
    const { user, panel } = await openAssistant();
    await shareDraftPreference(user, panel);
    await user.type(
      within(panel).getByRole("textbox", { name: "Ask about Settings" }),
      "Enable draft PRs",
    );
    await user.click(within(panel).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(captured).toBeDefined());
    await user.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(captured?.abortSignal?.aborted).toBe(true);
    await act(async () => pending.resolve(answer));
    expect(
      within(panel).queryByRole("button", { name: "Stage change" }),
    ).toBeNull();
    expect(vi.mocked(saveSettingsMerged)).not.toHaveBeenCalled();
  });
});

describe("Settings leave guard", () => {
  it("remembers the Settings section across work tabs and retargets the same tab from a deep link", async () => {
    const user = await openSettings();
    const rail = screen.getByRole("navigation", { name: "Settings sections" });
    await user.click(within(rail).getByRole("button", { name: "Appearance" }));
    await user.click(screen.getByRole("tab", { name: "My works" }));
    await user.click(screen.getByRole("tab", { name: "Settings" }));
    expect(
      screen.getByRole("heading", { name: "Appearance", level: 1 }),
    ).toBeVisible();
    act(() => useUiStore.getState().openSettings("notifications"));
    expect(
      await screen.findByRole("heading", { name: "Notifications", level: 1 }),
    ).toBeVisible();
    expect(screen.getAllByRole("tab", { name: "Settings" })).toHaveLength(1);
  });

  it("leaves the tab open after switching with confirmed discard, and guards the tab close again", async () => {
    const user = await openSettings();
    await makeDirty(user);
    await user.click(screen.getByRole("tab", { name: "Repositories" }));
    await prompt();
    await user.click(screen.getByRole("button", { name: "Discard and close" }));
    await waitFor(() => expect(view()).toBe("welcome"));
    const settingsTab = screen.getByRole("tab", { name: "Settings" });
    await user.click(settingsTab);
    await makeDirty(user);
    await user.click(
      screen.getByRole("button", { name: "Close Settings tab" }),
    );
    await prompt();
    await user.click(screen.getByRole("button", { name: "Discard and close" }));
    await waitFor(() =>
      expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull(),
    );
    expect(view()).toBe("welcome");
  });

  it("keeps a GitLab MR notification unread until Settings allows it to land", async () => {
    const repoPath = "/repos/demo";
    const origin = {
      host: "git.example.test",
      authority: "git.example.test:8443",
      path: "team/demo",
      provider: "gitlab",
    };
    clearAllNotifications();
    installTransport({
      invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
        if (command === "repo_origin_path") return origin as T;
        if (command === "path_is_dir") return true as T;
        if (command === "git_repo_identity") return repoPath as T;
        if (command === "validate_repo")
          return { root: args?.path, name: "demo" } as T;
        unmockedCommands.push(command);
        throw new Error(`unmocked command: ${command}`);
      },
    });
    const user = await openSettings(true);
    await makeDirty(user);
    act(() =>
      emitNotification({
        source: "prActivity",
        row: {
          kind: "pr-opened",
          tone: "info",
          title: "New merge request !42",
          subtitle: "Example change",
          repoPath,
          repoName: "demo",
          target: { type: "pr", kind: "remote", ref: "42" },
        },
      }),
    );
    const trigger = () =>
      screen.getByRole("button", {
        name: /activity & notifications/i,
        hidden: true,
      });
    const notification = { name: /^new merge request !42/i };
    const clickNotification = async () => {
      if (!screen.queryByRole("button", notification)) {
        await user.click(trigger());
      }
      await user.click(await screen.findByRole("button", notification));
    };
    try {
      await screen.findByRole("button", {
        name: /activity & notifications.*1 unread/i,
      });
      await clickNotification();
      await prompt();
      expect(trigger()).toHaveAccessibleName(/1 unread/i);
      await user.click(screen.getByRole("button", { name: "Keep editing" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(view()).toBe("settings");
      expect(trigger()).toHaveAccessibleName(/1 unread/i);
      expect(useUiStore.getState().workDocuments.documents).toHaveLength(0);
      expect(screen.getByText("You have unsaved changes")).toBeVisible();

      await clickNotification();
      await prompt();
      expect(trigger()).toHaveAccessibleName(/1 unread/i);
      await user.click(
        screen.getByRole("button", { name: "Discard and close" }),
      );
      const id = documentId({
        host: origin.authority,
        repoFullName: origin.path,
        number: 42,
      });
      await waitFor(() =>
        expect(focusedWorkDocument(useUiStore.getState())).toBe(id),
      );
      expect(trigger()).not.toHaveAccessibleName(/unread/i);
      expect(saveSettingsMerged).not.toHaveBeenCalled();
      await user.click(screen.getByRole("tab", { name: "Settings" }));
      expect(
        await screen.findByRole("heading", { name: "General", level: 1 }),
      ).toBeVisible();
      expect(screen.queryByText("You have unsaved changes")).toBeNull();
    } finally {
      act(() => clearAllNotifications());
      installTransport({
        invoke: (command) => {
          unmockedCommands.push(command);
          return Promise.reject(new Error(`unmocked command: ${command}`));
        },
      });
    }
  });

  it("groups navigation and keeps the save bar hidden until a switch changes", async () => {
    const user = await openSettings();
    const rail = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(rail).getByText("AI & automation")).toBeVisible();
    const general = within(rail).getByRole("button", { name: "General" });
    expect(general).toHaveAttribute("aria-current", "page");
    expect(
      screen.getAllByRole("heading", { name: "General", level: 1 }),
    ).toHaveLength(1);
    expect(
      screen.queryByText("Control app behavior, Git defaults, and privacy."),
    ).toBeNull();
    expect(
      screen.getByRole("heading", { name: "App behavior", level: 2 }),
    ).toBeVisible();
    await user.click(within(rail).getByRole("button", { name: "Appearance" }));
    expect(
      screen.getByRole("heading", { name: "Appearance", level: 1 }),
    ).toBeVisible();
    expect(screen.getByText("Applies immediately")).toBeVisible();
    expect(
      screen.queryByText("You have unsaved changes"),
    ).not.toBeInTheDocument();
    await user.click(general);
    const toggle = screen.getByRole("switch", {
      name: "Create pull requests as drafts",
    });
    const wasChecked = toggle.getAttribute("aria-checked");
    await user.click(toggle);
    expect(toggle.getAttribute("aria-checked")).not.toBe(wasChecked);
    expect(screen.getByText("You have unsaved changes")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(
        screen.queryByText("You have unsaved changes"),
      ).not.toBeInTheDocument(),
    );
    expect(stored.createPrsAsDraft).toBe(wasChecked === "false");
  });

  // Scan header L8 (one requestLeave that Esc calls, which asks) and L12
  // (Keep editing cancels it); the prompt Dialog's onOpenChange (Esc keeps
  // editing).
  it("F1: Esc and the Settings tab close button ask while dirty, and Keep editing stays", async () => {
    const user = await openSettings();
    await makeDirty(user);

    await user.keyboard("{Escape}");
    await prompt();
    expect(view()).toBe("settings");
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(view()).toBe("settings");
    expect(screen.getByText("You have unsaved changes")).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Settings" })).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Close Settings tab" }),
    );
    await prompt();
    expect(view()).toBe("settings");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(view()).toBe("settings");
    expect(screen.getByText("You have unsaved changes")).toBeInTheDocument();
  });

  // Scan header L8-10 (the route asks, or goes).
  it("F2: Discard and close leaves without writing", async () => {
    const user = await openSettings();
    await makeDirty(user);

    await user.keyboard("{Escape}");
    await prompt();
    await user.click(screen.getByRole("button", { name: "Discard and close" }));

    await waitFor(() => expect(view()).toBe("mywork"));
    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
    expect(leaveGuard()).toBeNull();
    expect(saveSettingsMerged).not.toHaveBeenCalled();
  });

  // Scan header L10-13 (a Save continues only from its success arm).
  it("F3: Save and close leaves only once the write lands", async () => {
    const write = deferred<AppSettings>();
    vi.mocked(saveSettingsMerged).mockImplementation(() => write.promise);
    const user = await openSettings();
    await makeDirty(user);

    await user.keyboard("{Escape}");
    await prompt();
    await user.click(screen.getByRole("button", { name: "Save and close" }));

    await waitFor(() => expect(saveSettingsMerged).toHaveBeenCalledTimes(1));
    expect(
      vi.mocked(saveSettingsMerged).mock.calls[0][0].createPrsAsDraft,
    ).toBe(!DEFAULT_SETTINGS.createPrsAsDraft);
    expect(view()).toBe("settings");

    await act(async () => {
      const [written] = vi.mocked(saveSettingsMerged).mock.calls[0];
      stored = structuredClone(written);
      write.resolve(structuredClone(stored));
    });
    await waitFor(() => expect(view()).toBe("mywork"));
  });

  // Scan header L6-7 (guard registered only while unsaved or writing);
  // SettingsScreen's guardOn registration effect. The null guard, read after
  // the seeded form renders and right before the move, is the evidence: jsdom
  // runs no view transition, so the screen unmounts at once and an absent
  // dialog alone can't tell "never asked" from "asked and gone".
  it("F4: a clean screen is never intercepted", async () => {
    const user = await openSettings();
    expect(leaveGuard()).toBeNull();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(view()).toBe("mywork"));
  });

  it("F4: a clean screen lets another navigator go directly", async () => {
    await openSettings();
    expect(leaveGuard()).toBeNull();

    act(() => useUiStore.getState().openHelp());
    expect(view()).toBe("help");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // Scan header L1-4 (every navigator consults the guard before its bump);
  // ui.ts openHelp's interceptSettingsLeave.
  it("F5: a navigator from elsewhere asks, then resumes its own move", async () => {
    const user = await openSettings();
    await makeDirty(user);

    act(() => useUiStore.getState().openHelp());
    await prompt();
    expect(view()).toBe("settings");

    await user.click(screen.getByRole("button", { name: "Discard and close" }));
    await waitFor(() => expect(view()).toBe("help"));
  });

  // SettingsScreen's onSubmit catch and finally (a failed Save never leaves);
  // scan header L9-11. The write is held so the test sees it in flight, then
  // fails it inside act, so the post-state is read after the failure settled.
  it("F6: a failed Save stays on Settings with the draft", async () => {
    const write = deferred<AppSettings>();
    vi.mocked(saveSettingsMerged).mockImplementation(() => write.promise);
    const user = await openSettings();
    await makeDirty(user);

    await user.keyboard("{Escape}");
    await prompt();
    await user.click(screen.getByRole("button", { name: "Save and close" }));

    await waitFor(() => expect(saveSettingsMerged).toHaveBeenCalledTimes(1));
    // A regex: the in-flight Spinner's "Loading" label joins the button's name.
    const saveChanges = () =>
      screen.getByRole("button", { name: /Save changes/ });
    await waitFor(() =>
      expect(saveChanges()).toHaveAttribute("aria-disabled", "true"),
    );

    await act(async () => write.reject({ kind: "io", message: "disk full" }));
    await waitFor(() =>
      expect(saveChanges()).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(view()).toBe("settings");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("You have unsaved changes")).toBeInTheDocument();
  });
});
