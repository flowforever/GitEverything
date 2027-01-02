import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ConnectWorkRepoDialog } from "@/features/mywork/ConnectWorkRepoDialog";
import {
  closeableWorkTab,
  useWorkspaceTabCloseActions,
  WorkDocumentBar,
} from "@/features/mywork/WorkDocumentBar";
import { attachmentDiscard, attachmentStage } from "@/lib/attachments/api";
import {
  draftEntry,
  draftKeyFor,
  endDraftAttachments,
  stageAttachment,
} from "@/lib/attachments/store";
import { repoOriginPath, validateRepo } from "@/lib/git/api/repo";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { useModalGateOpen } from "@/lib/hotkeys/modal-gate";
import { exportMrDrafts, importMrDrafts } from "@/lib/pulls/mr-document-drafts";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useConfirm } from "@/lib/stores/confirm";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, workItemFromDocument } from "@/lib/stores/work-documents";

const native = vi.hoisted(() => ({
  chooseDirectory: vi.fn(),
  diagnostics: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", async (original) => ({
  ...(await original<typeof import("@tauri-apps/plugin-dialog")>()),
  open: native.chooseDirectory,
}));
vi.mock("@/lib/attachments/api", async (original) => ({
  ...(await original<typeof import("@/lib/attachments/api")>()),
  attachmentStage: vi.fn(),
  attachmentDiscard: vi.fn(async () => undefined),
}));
vi.mock("@/lib/diagnostics", async (original) => ({
  ...(await original<typeof import("@/lib/diagnostics")>()),
  recordDiagnostic: native.diagnostics,
}));
vi.mock("@/lib/git/api/repo", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/repo")>()),
  validateRepo: vi.fn(),
  repoOriginPath: vi.fn(),
}));
// The test drives the real connection dialog, not a native repo warm-up
// against an actual checkout. Use its current-open claim seam without
// installing asynchronous repository prefetch in this tab-only fixture.
vi.mock("@/features/repository/useOpenRepoByPath", () => ({
  claimRepoOpen: () => () => true,
  useOpenRecordedRepo: vi.fn(),
}));

const store = () => useUiStore.getState();
const FIRST = {
  host: "git.test",
  repoFullName: "team/repo",
  number: 7,
  title: "First merge request",
  repoPath: "/repos/repo",
  repoName: "repo",
};
const SECOND = { ...FIRST, number: 8, title: "Second merge request" };

function openDocuments() {
  for (const document of [FIRST, SECOND]) {
    store().openPr({
      kind: "remote",
      ref: String(document.number),
      repoPath: document.repoPath,
      repoName: document.repoName,
      section: "conversation",
      document,
    });
  }
}

beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.mocked(validateRepo).mockResolvedValue({
    root: FIRST.repoPath,
    name: FIRST.repoName,
  });
  vi.mocked(repoOriginPath).mockResolvedValue({
    provider: "gitlab",
    host: FIRST.host,
    authority: FIRST.host,
    path: FIRST.repoFullName,
  });
});

const tab = (name: string | RegExp) => screen.getByRole("tab", { name });

const UNCLONED = {
  ...FIRST,
  repoFullName: "team/uncloned",
  number: 91,
  title: "Uncloned merge request",
  repoPath: "",
  repoName: "uncloned",
};
const unclonedId = documentId(UNCLONED);
const layoutModes = [
  { vertical: false, collapsed: false },
  { vertical: true, collapsed: false },
  { vertical: true, collapsed: true },
];

function CloseWorkspaceHost({
  vertical = false,
  collapsed = false,
  cover = false,
}: {
  vertical?: boolean;
  collapsed?: boolean;
  cover?: boolean;
}) {
  const closeable = useUiStore(closeableWorkTab);
  const pending = useUiStore((state) => state.workDocumentConnection);
  const connectionItem = pending
    ? workItemFromDocument(pending.document)
    : null;
  const modal = useModalGateOpen();
  useHotkeysListener();
  useWorkspaceTabCloseActions(closeable, !modal);
  return (
    <>
      <WorkDocumentBar vertical={vertical} collapsed={collapsed} />
      <textarea aria-label="Review editor" />
      <ConfirmDialogHost />
      {pending && connectionItem && (
        <ConnectWorkRepoDialog
          item={connectionItem}
          closeWorkTabId={closeable}
          onClose={() => store().clearWorkDocumentConnection()}
          onConnected={async () => {
            throw new Error("Unexpected checkout connection");
          }}
        />
      )}
      {cover && pending && (
        <Dialog defaultOpen>
          <DialogContent>
            <DialogTitle>Unrelated modal</DialogTitle>
            <button>Modal action</button>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function renderCloseWorkspace(
  layout = layoutModes[0],
  hotkeys: Record<string, string | null> = {},
  cover = false,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(settingsKeys.settings, { ...DEFAULT_SETTINGS, hotkeys });
  return render(
    <QueryClientProvider client={client}>
      <CloseWorkspaceHost {...layout} cover={cover} />
    </QueryClientProvider>,
  );
}

async function chooseUnclonedTab(user = userEvent.setup()) {
  await user.click(tab(/Uncloned merge request/));
  return screen.findByRole("dialog", { name: "Connect a local repository" });
}

function pressClose(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", {
    key: "w",
    code: "KeyW",
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => void target.dispatchEvent(event));
  return event;
}

describe("Close work tab with an unconnected MR", () => {
  beforeEach(() => {
    importMrDrafts(unclonedId, {});
    useConfirm.getState().answer(false);
    native.chooseDirectory.mockReset();
  });

  it.each(
    layoutModes.flatMap((layout) =>
      [{ metaKey: true }, { ctrlKey: true }].map((modifier) => ({
        layout,
        modifier,
      })),
    ),
  )(
    "closes only the unconnected MR tab via $modifier in $layout",
    async ({ layout, modifier }) => {
      openDocuments();
      store().openMyWork();
      store().addBackgroundWorkDocument(UNCLONED);
      renderCloseWorkspace(layout);
      await chooseUnclonedTab();
      const choose = screen.getByRole("button", {
        name: "Choose local repository",
      });
      choose.focus();
      expect(store().workDocumentConnection?.document).toEqual(UNCLONED);
      expect(pressClose(choose, modifier).defaultPrevented).toBe(true);
      await waitFor(() => {
        expect(store().workDocumentConnection).toBeNull();
        expect(
          screen.queryByRole("tab", { name: /Uncloned merge request/ }),
        ).toBeNull();
        expect(tab("My works")).toHaveAttribute("aria-selected", "true");
        expect(tab("My works")).toHaveFocus();
      });
      expect(store().workDocuments.documents).toEqual([FIRST, SECOND]);
      expect(validateRepo).not.toHaveBeenCalled();
      expect(repoOriginPath).not.toHaveBeenCalled();
      expect(native.chooseDirectory).not.toHaveBeenCalled();
      expect(native.diagnostics).toHaveBeenCalledWith(
        "mr_connection_tab_close_started",
      );
      expect(native.diagnostics).toHaveBeenCalledWith(
        "mr_connection_tab_closed",
      );
      expect(
        pressClose(window, { ...modifier, repeat: true }).defaultPrevented,
      ).toBe(true);
      expect(store().workDocuments.documents).toHaveLength(2);
      act(() => store().addBackgroundWorkDocument(UNCLONED));
      await chooseUnclonedTab();
      expect(store().workDocumentConnection?.document).toEqual(UNCLONED);
      expect(
        screen.getAllByRole("tab", {
          name: /Uncloned merge request/,
          hidden: true,
        }),
      ).toHaveLength(1);
    },
  );

  it("supports the configured Close work tab action and consumes a held chord", async () => {
    store().addBackgroundWorkDocument(UNCLONED);
    renderCloseWorkspace(layoutModes[2], {
      "work-close-document": "mod+shift+w",
    });
    await chooseUnclonedTab();
    expect(
      pressClose(window, { ctrlKey: true, shiftKey: true }).defaultPrevented,
    ).toBe(true);
    await waitFor(() =>
      expect(store().workDocuments.documents).toHaveLength(0),
    );
    expect(
      pressClose(window, { ctrlKey: true, shiftKey: true, repeat: true })
        .defaultPrevented,
    ).toBe(true);
    expect(store().view).toBe("mywork");
  });

  it("keeps the existing draft confirmation, cancel, confirm and retained draft lifecycle", async () => {
    importMrDrafts(unclonedId, { [`${unclonedId}|comment`]: "unfinished" });
    store().addBackgroundWorkDocument(UNCLONED);
    renderCloseWorkspace();
    await chooseUnclonedTab();
    pressClose(window, { ctrlKey: true });
    await screen.findByText("Close MR tab?");
    const request = useConfirm.getState().request;
    expect(request).not.toBeNull();
    expect(pressClose(window, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(useConfirm.getState().request).toBe(request);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(useConfirm.getState().request).toBeNull());
    expect(store().workDocuments.documents).toHaveLength(1);
    expect(store().workDocumentConnection?.document).toEqual(UNCLONED);
    expect(native.diagnostics).toHaveBeenCalledWith(
      "mr_connection_tab_close_cancelled",
    );
    pressClose(window, { metaKey: true });
    await userEvent.click(
      await screen.findByRole("button", { name: "Close tab" }),
    );
    await waitFor(() =>
      expect(store().workDocuments.documents).toHaveLength(0),
    );
    expect(exportMrDrafts(unclonedId)).toEqual({
      [`${unclonedId}|comment`]: "unfinished",
    });
  });

  it("does not close a different tab for a connection prompt without a tab", async () => {
    openDocuments();
    store().openMyWork();
    await store().activateWorkDocument(UNCLONED);
    renderCloseWorkspace();
    await screen.findByRole("dialog", { name: "Connect a local repository" });
    expect(pressClose(window, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(store().workDocuments.documents).toEqual([FIRST, SECOND]);
    expect(store().workDocumentConnection?.document).toEqual(UNCLONED);
  });

  it("blocks close during an explicit native checkout picker", async () => {
    let finishPicker: (path: string | null) => void = () => {
      throw new Error("Picker not opened");
    };
    native.chooseDirectory.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishPicker = resolve;
        }),
    );
    store().addBackgroundWorkDocument(UNCLONED);
    renderCloseWorkspace();
    await chooseUnclonedTab();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose local repository" }),
    );
    await screen.findByRole("button", { name: "Opening…" });
    expect(pressClose(window, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(store().workDocuments.documents).toHaveLength(1);
    await act(async () => finishPicker(null));
    await screen.findByRole("button", { name: "Choose local repository" });
    pressClose(window, { ctrlKey: true });
    await waitFor(() =>
      expect(store().workDocuments.documents).toHaveLength(0),
    );
  });

  it("does not give an unrelated modal the idle connection tab's close exemption", async () => {
    importMrDrafts(unclonedId, { [`${unclonedId}|comment`]: "unfinished" });
    store().addBackgroundWorkDocument(UNCLONED);
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
    const app = (cover: boolean) => (
      <QueryClientProvider client={client}>
        <CloseWorkspaceHost {...layoutModes[2]} cover={cover} />
      </QueryClientProvider>
    );
    const view = render(app(false));
    await chooseUnclonedTab();
    view.rerender(app(true));
    const button = await screen.findByRole("button", { name: "Modal action" });
    button.focus();
    expect(button).toHaveFocus();
    expect(pressClose(button, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(useConfirm.getState().request).toBeNull();
    expect(store().workDocumentConnection?.document).toEqual(UNCLONED);
    expect(exportMrDrafts(unclonedId)).toEqual({
      [`${unclonedId}|comment`]: "unfinished",
    });
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Unrelated modal" }),
      ).toBeNull(),
    );
    const chooser = await screen.findByRole("button", {
      name: "Choose local repository",
    });
    chooser.focus();
    expect(pressClose(chooser, { ctrlKey: true }).defaultPrevented).toBe(true);
    await screen.findByText("Close MR tab?");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(store().workDocuments.documents).toHaveLength(1);
  });

  it("keeps the actual MR tab open on close while staged review images exist and logs the block", async () => {
    openDocuments();
    renderCloseWorkspace();
    const editor = screen.getByRole("textbox", { name: "Review editor" });
    const key = draftKeyFor(
      "pr-comment",
      `${SECOND.repoPath}#upstream#${SECOND.number}`,
    );
    const oldCreate = URL.createObjectURL;
    const oldRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:review-close");
    URL.revokeObjectURL = vi.fn();
    vi.mocked(attachmentStage).mockResolvedValueOnce({
      session: "a".repeat(32),
      name: "image.png",
      mime: "image/png",
      size: 2,
      width: 1,
      height: 1,
    });
    vi.mocked(attachmentDiscard).mockClear();
    native.diagnostics.mockClear();
    try {
      await stageAttachment({
        draftKey: key,
        owner: {},
        file: new File([new Uint8Array([1, 2])], "x.png", {
          type: "image/png",
        }),
        source: "paste",
        blockedReason: null,
      });
      expect(draftEntry(key)?.images).toHaveLength(1);
      editor.focus();
      expect(pressClose(editor, { ctrlKey: true }).defaultPrevented).toBe(true);
      await waitFor(() =>
        expect(native.diagnostics).toHaveBeenCalledWith(
          "mr_tab_attachment_close_blocked",
        ),
      );
      expect(store().workDocuments.documents).toEqual([FIRST, SECOND]);
      expect(draftEntry(key)?.images).toHaveLength(1);
      expect(attachmentDiscard).not.toHaveBeenCalled();
      endDraftAttachments(key);
      editor.focus();
      expect(pressClose(editor, { ctrlKey: true }).defaultPrevented).toBe(true);
      await waitFor(() =>
        expect(store().workDocuments.documents).toEqual([FIRST]),
      );
    } finally {
      endDraftAttachments(key);
      URL.createObjectURL = oldCreate;
      URL.revokeObjectURL = oldRevoke;
    }
  });

  it("still closes a cloned MR from its focused draft editor", async () => {
    openDocuments();
    renderCloseWorkspace();
    const editor = screen.getByRole("textbox", { name: "Review editor" });
    editor.focus();
    expect(pressClose(editor, { ctrlKey: true }).defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(store().workDocuments.documents).toHaveLength(1),
    );
    expect(tab(/First merge request/)).toHaveAttribute("aria-selected", "true");
    expect(store().workDocumentConnection).toBeNull();
  });
});
