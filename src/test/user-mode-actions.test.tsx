import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PanelPortalBoundary } from "@/components/panel-portal";
import {
  UserModeActionForm,
  UserModeActionMenu,
  UserModeActionSlot,
  uniqueScopedAction,
  useUserModeActionCatalog,
} from "@/features/extensions/UserModeActions";
import {
  decodeUserModeAction,
  decodeUserModeActionCatalog,
  decodeUserModeActionResult,
  userModeActionValues,
} from "@/lib/extensions/user-mode-actions";

const invoke = vi.hoisted(() => vi.fn());
const nativeEvents = vi.hoisted(() => ({
  handler: null as null | ((event: { payload: unknown }) => void),
  unlisten: vi.fn(),
  fail: false,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    listen: async (
      name: string,
      handler: (event: { payload: unknown }) => void,
    ) => {
      if (nativeEvents.fail) throw Error("listener unavailable");
      if (name !== "user-mode-actions-invalidated")
        throw Error("unexpected native event");
      nativeEvents.handler = handler;
      return nativeEvents.unlisten;
    },
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true }));
const settings = vi.hoisted(() => ({
  bindings: new Map<string, string | null>(),
  ready: true,
  fetching: false,
}));
vi.mock("@/lib/settings/queries", () => ({
  useSettings: () => ({
    isSuccess: settings.ready,
    isFetching: settings.fetching,
    data: { hotkeys: Object.fromEntries(settings.bindings) },
  }),
}));

const exact = {
  identity: {
    id: "demo.action",
    publisher: "demo",
    version: "1.0.0",
    packageSha256: "a".repeat(64),
    sourceLockSha256: "b".repeat(64),
    originSha256: "c".repeat(64),
    appSourceVersion: "1.0.0",
    appBundleVersion: "1.0.0",
    enabled: false as const,
  },
  incarnation: "12345678-1234-4234-8234-123456789abc",
  epoch: "87654321-1234-4234-8234-123456789abc",
};
const declaration = {
  id: "inspect",
  title: "Inspect",
  surfaces: [
    "form",
    "palette",
    "repo",
    "mr",
    "myWork",
    "settings",
    "contextMenu",
  ],
  shortcut: "alt+1",
  fields: [
    { id: "note", label: "Note", kind: "textarea", maxBytes: 32 },
    { id: "count", label: "Count", kind: "integer", minimum: 1, maximum: 4 },
    { id: "flag", label: "Include", kind: "boolean" },
    {
      id: "choice",
      label: "Mode",
      kind: "choice",
      options: ["Brief", "Detailed"],
    },
  ],
};
const catalogRaw = {
  kind: "user-mode-actions",
  targetPrepared: true,
  workerAvailable: true,
  actions: [{ exact, action: declaration }],
};
const mrScope = { repoPath: "/synthetic/repo", headSha: "d".repeat(40) };
const mrCatalog = { ...catalogRaw, expiresInMs: 300000 };
function entry() {
  const catalog = decodeUserModeActionCatalog(catalogRaw);
  if (!catalog) throw Error("fixture catalog");
  return catalog.actions[0];
}
const requestId = "22345678-1234-4234-8234-123456789abc";
const result = {
  kind: "user-mode-action",
  exact,
  actionId: "inspect",
  requestId,
  revision: "d".repeat(40),
  generation: "1",
  title: "Actual result",
  summary: "<script>literal</script>",
  tone: "info",
  rows: [{ label: "Changed", value: "3" }],
  table: {
    columns: [{ id: "file", title: "File" }],
    rows: Array.from({ length: 12 }, (_, index) => ({
      id: "row-" + index,
      cells: ["file-" + index],
    })),
  },
  languageSandbox: true,
  osContainment: false,
  protectedMode: false,
};
function fill() {
  fireEvent.change(screen.getByLabelText("Note"), {
    target: { value: "line one\nline two" },
  });
  fireEvent.change(screen.getByLabelText("Count"), { target: { value: "2" } });
  fireEvent.click(screen.getByLabelText("Include"));
  fireEvent.change(screen.getByLabelText("Mode"), {
    target: { value: "Brief" },
  });
}
beforeEach(() => {
  invoke.mockReset();
  nativeEvents.handler = null;
  nativeEvents.fail = false;
  nativeEvents.unlisten.mockReset();
  settings.bindings.clear();
  settings.ready = true;
  settings.fetching = false;
});
describe("bounded native user-mode actions", () => {
  it("opens the actual MR Extension actions dialog in the window modal layer, not the isolated content panel", async () => {
    invoke.mockResolvedValue(mrCatalog);
    render(
      <div className="gd-desktop-content isolate" data-testid="isolated-review">
        <PanelPortalBoundary>
          <UserModeActionSlot
            surface="mr"
            contextKey="fixture"
            mrScope={mrScope}
          />
        </PanelPortalBoundary>
      </div>,
    );
    const trigger = await screen.findByRole("button", {
      name: "Extension actions",
    });
    trigger.focus();
    fireEvent.click(trigger);
    const popup = await screen.findByRole("dialog", {
      name: "Extension actions",
    });
    const portal = popup.closest('[data-slot="dialog-portal"]');
    expect(portal?.parentElement).toBe(document.body);
    expect(portal?.getAttribute("data-panel-modal-active")).toBe("true");
    expect(screen.getByTestId("isolated-review").contains(popup)).toBe(false);
    expect(
      portal?.querySelector('[data-slot="dialog-overlay"]'),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Extension actions" }),
      ).toBeNull(),
    );
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(invoke).toHaveBeenCalledWith("executable_user_mode_action_catalog", {
      mrScope,
    });
    expect(
      invoke.mock.calls.every(
        ([command]) => command === "executable_user_mode_action_catalog",
      ),
    ).toBe(true);
  });

  it.each([
    ["empty", { ...mrCatalog, actions: [] }],
    [
      "wrong surface",
      {
        ...mrCatalog,
        actions: [
          { exact, action: { ...declaration, surfaces: ["form", "settings"] } },
        ],
      },
    ],
    ["no matching checkout", { ...mrCatalog, targetPrepared: false }],
    ["unavailable Worker", { ...mrCatalog, workerAvailable: false }],
    ["unproven expiration", catalogRaw],
    ["malformed expiry", { ...mrCatalog, expiresInMs: -1 }],
  ])(
    "hides unavailable MR toolbar action slot: %s",
    async (_label, unavailableCatalog) => {
      invoke.mockResolvedValue(unavailableCatalog);
      render(
        <UserModeActionSlot
          surface="mr"
          contextKey="fixture"
          mrScope={mrScope}
        />,
      );
      await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
      await act(async () => {
        /* flush the settled native catalog */
      });
      expect(
        screen.queryByRole("button", { name: "Extension actions" }),
      ).toBeNull();
    },
  );
  it("keeps missing MR checkout hidden and Settings discovery independently accessible", async () => {
    invoke.mockResolvedValue({
      ...catalogRaw,
      actions: [],
      targetPrepared: false,
    });
    const view = render(
      <UserModeActionSlot surface="mr" contextKey="missing" />,
    );
    expect(invoke).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Extension actions" }),
    ).toBeNull();
    view.rerender(
      <UserModeActionSlot surface="settings" contextKey="settings" />,
    );
    const trigger = screen.getByRole("button", { name: "Extension actions" });
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    expect(
      await screen.findByRole("dialog", { name: "Extension actions" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "executable_user_mode_action_catalog",
        undefined,
      ),
    );
    expect(
      screen.getByRole("button", { name: "Refresh extension actions" }),
    ).toBeVisible();
  });
  it("shows a context-menu action, revokes it on native invalidation, and ignores stale MR responses", async () => {
    const pending: Array<(value: unknown) => void> = [];
    const contextOnly = {
      ...mrCatalog,
      actions: [
        {
          exact,
          action: { ...declaration, surfaces: ["form", "contextMenu"] },
        },
      ],
    };
    invoke.mockImplementation(() => new Promise((done) => pending.push(done)));
    const view = render(
      <UserModeActionSlot surface="mr" contextKey="first" mrScope={mrScope} />,
    );
    await waitFor(() => expect(pending).toHaveLength(1));
    const second = { ...mrScope, headSha: "e".repeat(40) };
    view.rerender(
      <UserModeActionSlot surface="mr" contextKey="second" mrScope={second} />,
    );
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[0](contextOnly));
    expect(
      screen.queryByRole("button", { name: "Extension actions" }),
    ).toBeNull();
    await act(async () => pending[1](contextOnly));
    const trigger = await screen.findByRole("button", {
      name: "Extension actions",
    });
    fireEvent.click(trigger);
    expect(
      await screen.findByRole("button", { name: /Inspect.*demo.action/ }),
    ).toBeVisible();
    await act(async () => nativeEvents.handler?.({ payload: null }));
    expect(
      screen.queryByRole("button", { name: "Extension actions" }),
    ).toBeNull();
    expect(
      screen.queryByRole("dialog", { name: "Extension actions" }),
    ).toBeNull();
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => pending[2]({ ...mrCatalog, actions: [] }));
    expect(
      screen.queryByRole("button", { name: "Extension actions" }),
    ).toBeNull();
    view.rerender(
      <UserModeActionSlot
        surface="mr"
        contextKey="second"
        mrScope={second}
        active={false}
      />,
    );
    expect(nativeEvents.unlisten).toHaveBeenCalledTimes(2);
  });
  it("keeps the MR slot hidden when native lifecycle observation is unavailable", async () => {
    nativeEvents.fail = true;
    invoke.mockResolvedValue(mrCatalog);
    render(
      <UserModeActionSlot
        surface="mr"
        contextKey="fixture"
        mrScope={mrScope}
      />,
    );
    await act(async () => {
      /* allow failed listener to settle */
    });
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(invoke).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Extension actions" }),
    ).toBeNull();
  });
  it("refreshes a closed MR toolbar when the window regains focus", async () => {
    invoke
      .mockResolvedValueOnce({ ...mrCatalog, actions: [] })
      .mockResolvedValue(mrCatalog);
    render(
      <UserModeActionSlot
        surface="mr"
        contextKey="fixture"
        mrScope={mrScope}
      />,
    );
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(
      await screen.findByRole("button", { name: "Extension actions" }),
    ).toBeVisible();
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it("retires a closed MR slot on native scope expiry", async () => {
    invoke
      .mockResolvedValueOnce({ ...mrCatalog, expiresInMs: 80 })
      .mockResolvedValue({ ...mrCatalog, targetPrepared: false });
    render(
      <UserModeActionSlot
        surface="mr"
        contextKey="fixture"
        mrScope={mrScope}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "Extension actions" }),
    ).toBeVisible();
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    expect(
      screen.queryByRole("button", { name: "Extension actions" }),
    ).toBeNull();
  });
  it("rechecks the matching scoped catalog and passes the same scope to native action submission", async () => {
    invoke
      .mockResolvedValueOnce(mrCatalog)
      .mockResolvedValueOnce(mrCatalog)
      .mockImplementationOnce(async (_cmd, args) => ({
        ...result,
        requestId: args.requestId,
      }));
    render(
      <UserModeActionSlot
        surface="mr"
        contextKey="fixture"
        mrScope={mrScope}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Extension actions" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /Inspect.*demo.action/ }),
    );
    fill();
    fireEvent.click(
      screen.getByRole("button", { name: "Submit for native confirmation" }),
    );
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
    expect(invoke.mock.calls[1]).toEqual([
      "executable_user_mode_action_catalog",
      { mrScope },
    ]);
    expect(invoke.mock.calls[2][0]).toBe("executable_user_mode_action_run");
    expect(invoke.mock.calls[2][1]).toMatchObject({ mrScope });
    expect(await screen.findByText("Actual result")).toBeVisible();
  });

  it("strictly rejects unknown fields, forged identity, shortcut alias and invalid table", () => {
    expect(decodeUserModeActionCatalog(catalogRaw)).not.toBeNull();
    expect(
      decodeUserModeAction({ ...declaration, shortcut: "alt+shift+1" }),
    ).toBeNull();
    expect(decodeUserModeAction({ ...declaration, command: "bad" })).toBeNull();
    expect(
      decodeUserModeAction({
        ...declaration,
        fields: [
          {
            id: "x",
            label: "X",
            kind: "integer",
            minimum: -1000001,
            maximum: 2,
          },
        ],
      }),
    ).toBeNull();
    expect(
      userModeActionValues(entry().action, {
        note: "line\r",
        count: "2",
        flag: true,
        choice: "Brief",
      }),
    ).toBeNull();
    expect(
      userModeActionValues(entry().action, {
        note: "line",
        count: "2.5",
        flag: true,
        choice: "Brief",
      }),
    ).toBeNull();
    expect(
      userModeActionValues(entry().action, {
        note: "line",
        count: "2",
        flag: true,
        choice: "Brief",
        path: "secret",
      }),
    ).toBeNull();
    expect(
      decodeUserModeActionResult(
        {
          ...result,
          exact: { ...exact, epoch: "12345678-1234-4234-8234-123456789abc" },
        },
        entry(),
        requestId,
      ),
    ).toBeNull();
    expect(
      decodeUserModeActionResult(
        {
          ...result,
          table: {
            columns: result.table.columns,
            rows: [{ id: "row", cells: ["a", "b"] }],
          },
        },
        entry(),
        requestId,
      ),
    ).toBeNull();
    expect(
      decodeUserModeActionResult(
        { ...result, summary: "\u202eunsafe" },
        entry(),
        requestId,
      ),
    ).toBeNull();
    expect(
      decodeUserModeActionResult(result, entry(), requestId),
    ).not.toBeNull();
    expect(
      decodeUserModeActionResult(result, entry(), exact.incarnation),
    ).toBeNull();
  });
  it("suppresses default/user and duplicate shortcut collisions", () => {
    const a = entry();
    expect(uniqueScopedAction([a], "alt+1", new Set())).toBe(a);
    expect(uniqueScopedAction([a], "alt+1", new Set(["alt+1"]))).toBeNull();
    expect(uniqueScopedAction([a, a], "alt+1", new Set())).toBeNull();
  });
  it("submits exact typed form only after fresh catalog, renders literal native result and local pagination", async () => {
    invoke.mockImplementation(async (command, args) =>
      command === "executable_user_mode_action_catalog"
        ? catalogRaw
        : { ...result, requestId: args.requestId },
    );
    render(<UserModeActionForm entry={entry()} onBack={() => undefined} />);
    expect(
      screen.getByRole("button", { name: "Submit for native confirmation" }),
    ).toBeDisabled();
    fill();
    fireEvent.click(
      screen.getByRole("button", { name: "Submit for native confirmation" }),
    );
    await screen.findByText("Actual result");
    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      "executable_user_mode_action_catalog",
      "executable_user_mode_action_run",
    ]);
    const actualRequest = invoke.mock.calls[1][1].requestId;
    expect(actualRequest).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(invoke.mock.calls[1][1]).toEqual({
      requestId: actualRequest,
      identity: exact,
      actionId: "inspect",
      values: [
        { fieldId: "note", value: "line one\nline two" },
        { fieldId: "count", value: 2 },
        { fieldId: "flag", value: true },
        { fieldId: "choice", value: "Brief" },
      ],
    });
    expect(screen.getByText("<script>literal</script>")).toBeVisible();
    expect(document.querySelector("script")).toBeNull();
    expect(screen.queryByText("file-11")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("file-11")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Filter result"), {
      target: { value: "file-0" },
    });
    expect(screen.getByText("file-0")).toBeVisible();
    expect(screen.queryByText("file-11")).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it("never invokes stale or revoked catalog item", async () => {
    invoke.mockResolvedValue({ ...catalogRaw, actions: [] });
    render(<UserModeActionForm entry={entry()} onBack={() => undefined} />);
    fill();
    fireEvent.click(
      screen.getByRole("button", { name: "Submit for native confirmation" }),
    );
    await screen.findByText(
      "Action could not complete. Refresh the catalog and check the native confirmation.",
    );
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("on owner close requests exact cancellation and ignores late result", async () => {
    let resolve: (value: unknown) => void = () => undefined;
    invoke.mockImplementation((command) =>
      command === "executable_user_mode_action_catalog"
        ? Promise.resolve(catalogRaw)
        : command === "executable_user_mode_action_run"
          ? new Promise((done) => {
              resolve = done;
            })
          : Promise.resolve({ kind: "cancel-requested", requested: true }),
    );
    const view = render(
      <UserModeActionForm entry={entry()} onBack={() => undefined} />,
    );
    fill();
    fireEvent.click(
      screen.getByRole("button", { name: "Submit for native confirmation" }),
    );
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    const oldRequest = invoke.mock.calls[1][1].requestId;
    view.unmount();
    expect(invoke).toHaveBeenLastCalledWith(
      "executable_user_mode_action_cancel",
      {
        identity: exact,
        actionId: "inspect",
        requestId: oldRequest,
      },
    );
    resolve({ ...result, requestId: oldRequest });
    expect(screen.queryByText("Actual result")).toBeNull();
  });
  it("does not invoke or consume a conflicting key in the actual focused menu", () => {
    const catalog = decodeUserModeActionCatalog(catalogRaw);
    if (!catalog) throw Error("fixture catalog");
    settings.bindings.set("command-palette", "alt+1");
    render(
      <UserModeActionMenu
        catalog={catalog}
        surface="settings"
        onRefresh={() => undefined}
      />,
    );
    const button = screen.getByRole("button", { name: /Inspect.*demo.action/ });
    button.focus();
    expect(
      fireEvent.keyDown(button, { altKey: true, key: "1", code: "Digit1" }),
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Submit for native confirmation" }),
    ).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does not consume the reserved Repositories Alt+9 chord for a scoped action", () => {
    const catalog = decodeUserModeActionCatalog({
      ...catalogRaw,
      actions: [{ exact, action: { ...declaration, shortcut: "alt+9" } }],
    });
    if (!catalog) throw Error("fixture catalog");
    render(
      <UserModeActionMenu
        catalog={catalog}
        surface="settings"
        onRefresh={() => undefined}
      />,
    );
    const button = screen.getByRole("button", { name: /Inspect.*demo.action/ });
    button.focus();
    expect(
      fireEvent.keyDown(button, { altKey: true, key: "9", code: "Digit9" }),
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Submit for native confirmation" }),
    ).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("keeps a free scoped Alt+9 chord out of focused typeahead and editable targets, but opens the form from the ordinary button", () => {
    settings.bindings.set("open-repositories", null);
    const catalog = decodeUserModeActionCatalog({
      ...catalogRaw,
      actions: [{ exact, action: { ...declaration, shortcut: "alt+9" } }],
    });
    if (!catalog) throw Error("fixture catalog");
    const options = { altKey: true, key: "9", code: "Digit9" };
    const view = render(
      <div role="menu">
        <UserModeActionMenu
          catalog={catalog}
          surface="settings"
          onRefresh={() => undefined}
        />
      </div>,
    );
    let button = screen.getByRole("button", { name: /Inspect.*demo.action/ });
    button.focus();
    expect(fireEvent.keyDown(button, options)).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Submit for native confirmation" }),
    ).toBeNull();
    view.rerender(
      <UserModeActionMenu
        catalog={catalog}
        surface="settings"
        onRefresh={() => undefined}
      />,
    );
    // A future host-owned filter/input under this scoped menu must keep its
    // editable input semantics. Dispatch through the actual ancestor handler.
    const region = screen.getByRole("region", { name: "Extension actions" });
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Test editable target");
    region.append(input);
    input.focus();
    expect(fireEvent.keyDown(input, options)).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Submit for native confirmation" }),
    ).toBeNull();
    input.remove();
    button = screen.getByRole("button", { name: /Inspect.*demo.action/ });
    button.focus();
    expect(fireEvent.keyDown(button, options)).toBe(false);
    expect(
      screen.getByRole("button", { name: "Submit for native confirmation" }),
    ).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
  });
  it.each([
    ["reassigned", "alt+o", true, false, false],
    ["custom claimant", null, true, false, true],
    ["settings pending", null, false, false, false],
    ["settings refreshing", null, true, true, false],
  ] as const)(
    "uses only trusted effective Core ownership for scoped Alt+9: %s",
    (_name, repositoryBinding, ready, fetching, claimed) => {
      const catalog = decodeUserModeActionCatalog({
        ...catalogRaw,
        actions: [{ exact, action: { ...declaration, shortcut: "alt+9" } }],
      });
      if (!catalog) throw Error("fixture catalog");
      settings.bindings.set("open-repositories", repositoryBinding);
      if (claimed) settings.bindings.set("command-palette", "alt+9");
      settings.ready = ready;
      settings.fetching = fetching;
      render(
        <UserModeActionMenu
          catalog={catalog}
          surface="settings"
          onRefresh={() => undefined}
        />,
      );
      const button = screen.getByRole("button", {
        name: /Inspect.*demo.action/,
      });
      button.focus();
      const free = ready && !fetching && !claimed;
      expect(button.querySelector("kbd") !== null).toBe(free);
      expect(
        fireEvent.keyDown(button, { altKey: true, key: "9", code: "Digit9" }),
      ).toBe(!free);
      expect(
        screen.queryByRole("button", {
          name: "Submit for native confirmation",
        }) !== null,
      ).toBe(free);
      expect(invoke).not.toHaveBeenCalled();
    },
  );
  it("invalidates the current catalog and coalesces scoped events without admitting stale read or running a guest", async () => {
    const pending: Array<(value: unknown) => void> = [];
    invoke.mockImplementation(() => new Promise((done) => pending.push(done)));
    function Probe() {
      const { catalog, generation } = useUserModeActionCatalog(true);
      return (
        <div>
          {generation}:{catalog?.actions.length ?? "pending"}
        </div>
      );
    }
    const view = render(<Probe />);
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => {
      nativeEvents.handler?.({ payload: null });
      nativeEvents.handler?.({ payload: null });
    });
    expect(pending).toHaveLength(1);
    await act(async () => pending[0](catalogRaw));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(screen.queryByText(/:1$/)).toBeNull();
    await act(async () => pending[1]({ ...catalogRaw, actions: [] }));
    expect(screen.getByText(/:0$/)).toBeVisible();
    await act(async () =>
      nativeEvents.handler?.({ payload: { foreign: true } }),
    );
    expect(pending).toHaveLength(2);
    view.unmount();
    expect(nativeEvents.unlisten).toHaveBeenCalledTimes(1);
    await act(async () => nativeEvents.handler?.({ payload: null }));
    expect(pending).toHaveLength(2);
    expect(
      invoke.mock.calls.every(
        ([name]) => name === "executable_user_mode_action_catalog",
      ),
    ).toBe(true);
  });
  it("cancel before native dispatch retires local in-flight catalog without invoking any guest", async () => {
    let settle: (value: unknown) => void = () => undefined;
    invoke.mockImplementation(
      () =>
        new Promise((done) => {
          settle = done;
        }),
    );
    render(<UserModeActionForm entry={entry()} onBack={() => undefined} />);
    fill();
    fireEvent.click(
      screen.getByRole("button", { name: "Submit for native confirmation" }),
    );
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    expect(
      screen.getByText("Action stopped before native invocation."),
    ).toBeVisible();
    await act(async () => settle(catalogRaw));
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
