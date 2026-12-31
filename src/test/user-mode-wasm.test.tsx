// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UserModeExecutablePanel } from "@/features/extensions/UserModeExecutablePanel";
import {
  decodeExecutablePackageInspection,
  USER_MODE_HOST_PERMISSION_LABELS,
} from "@/lib/extensions/executable-quarantine-inspection";
import {
  decodeUserModeProviderChoices,
  decodeUserModeReviewNoteCreated,
  decodeUserModeWasmResult,
  decodeUserModeWasmStatus,
} from "@/lib/extensions/user-mode-wasm";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({ invoke }));
const exact = {
  identity: {
    id: "fixture.transform",
    publisher: "fixture",
    version: "1.0.0",
    packageSha256: "a".repeat(64),
    sourceLockSha256: "b".repeat(64),
    originSha256: "c".repeat(64),
    appSourceVersion: "0.14.0",
    appBundleVersion: "3.44.1",
    enabled: false,
  },
  incarnation: "10000000-0000-4000-8000-000000000001",
  epoch: "20000000-0000-4000-8000-000000000001",
} as const;
const enabledExact = {
  ...exact,
  epoch: "20000000-0000-4000-8000-000000000002",
};
const revokedExact = {
  ...exact,
  epoch: "20000000-0000-4000-8000-000000000003",
};
const flags = {
  kind: "user-mode",
  languageSandbox: true,
  osContainment: false,
  protectedMode: false,
} as const;
const status = (
  identity: typeof exact | typeof enabledExact,
  enabled: boolean,
) => ({
  ...flags,
  exact: identity,
  enabled,
  workerAvailable: true,
  role: "pure-transform",
  targetPrepared: true,
  reason: enabled ? "ready" : "disabled",
});
function inspected(identity: typeof exact | typeof enabledExact) {
  return {
    exact: identity,
    package: {
      identity: identity.identity,
      sourceKind: "npm",
      schemaVersion: 2,
      pluginApiVersion: "1.0.0",
      runtimeKind: "wasm-component",
      abi: "1.0.0",
      world: "giteverything:plugin-transform/isolated-transform@1.0.0",
      componentEntry: "component.wasm",
      manifestBytes: 123,
      componentBytes: 8,
      manifestSha256: "d".repeat(64),
      componentSha256: "e".repeat(64),
      declaredImports: [],
      declaredExports: ["abi-version", "run"],
      declaredPermissions: [],
      declaredActivationEvents: [],
      appVersionMatches: true,
      materialVerified: true,
      componentValidation: "header-only",
      publisherVerified: false,
      executionEnabled: false,
    },
  };
}
const requestId = "12345678-1234-4234-8234-123456789abc";
const result = {
  ...flags,
  capability: "giteverything.worktree-status",
  requestId,
  revision: "a".repeat(40),
  generation: "7",
  summary: "literal <b>status</b>",
};
beforeEach(() => {
  // Vitest treats a returned function as a hook cleanup. Do not return the
  // native mock itself: the cleanup would invoke it without a command.
  invoke.mockReset();
});
afterEach(cleanup);

it("strictly decodes only language-sandbox status and typed untrusted Worker result", () => {
  expect(decodeUserModeWasmStatus(status(exact, false))).not.toBeNull();
  expect(decodeUserModeWasmResult(result, requestId)).toEqual(result);
  const proposal = { token: "32345678-1234-4234-8234-123456789abc" };
  expect(
    decodeUserModeWasmResult(
      { ...result, reviewNoteProposal: proposal },
      requestId,
    )?.reviewNoteProposal,
  ).toEqual(proposal);
  expect(
    decodeUserModeWasmResult(
      { ...result, reviewNoteProposal: { ...proposal, body: "private" } },
      requestId,
    ),
  ).toBeNull();
  expect(
    decodeUserModeWasmResult(
      { ...result, reviewNoteProposal: null },
      requestId,
    ),
  ).toBeNull();
  expect(
    decodeUserModeReviewNoteCreated({
      kind: "review-note-created",
      created: true,
    }),
  ).toBe(true);
  expect(
    decodeUserModeReviewNoteCreated({
      kind: "review-note-created",
      created: true,
      remote: true,
    }),
  ).toBe(false);
  expect(
    decodeUserModeWasmResult(result, "22345678-1234-4234-8234-123456789abc"),
  ).toBeNull();
  for (const raw of [
    { ...status(exact, true), protectedMode: true },
    { ...status(exact, true), osContainment: true },
    { ...status(exact, true), reason: "disabled" },
    { ...status(exact, true), exact: { ...exact, epoch: "forged" } },
    { ...status(exact, true), credentials: "secret" },
  ])
    expect(decodeUserModeWasmStatus(raw)).toBeNull();
  for (const raw of [
    { ...result, revision: "/repo/path" },
    { ...result, generation: "1.2" },
    { ...result, summary: "x".repeat(257) },
    { ...result, rawOutput: "secret" },
    { ...result, osContainment: true },
  ])
    expect(decodeUserModeWasmResult(raw, requestId)).toBeNull();
});

it("refreshes the exact row after enable/revoke and sends no renderer snapshot or authority grant", async () => {
  invoke
    .mockResolvedValueOnce([exact])
    .mockResolvedValueOnce(inspected(exact))
    .mockResolvedValueOnce(status(exact, false))
    .mockResolvedValueOnce(status(enabledExact, true))
    .mockResolvedValueOnce([enabledExact])
    .mockResolvedValueOnce(inspected(enabledExact))
    .mockImplementationOnce((_command: string, args: { requestId: string }) =>
      Promise.resolve({ ...result, requestId: args.requestId }),
    )
    .mockResolvedValueOnce(status(revokedExact, false))
    .mockResolvedValueOnce([revokedExact]);
  const user = userEvent.setup();
  render(<UserModeExecutablePanel />);
  expect(invoke).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole("button", {
      name: "Refresh installed user-mode packages",
    }),
  );
  await screen.findByRole("button", { name: "Refresh user-mode status" });
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Inspect package" }));
  await screen.findByRole("region", {
    name: "Verified user-mode package details",
  });
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Enable user-mode" }),
  );
  expect(invoke).toHaveBeenCalledWith("executable_user_mode_enable", {
    identity: exact,
  });
  expect(
    await screen.findByText(/Each run requires native approval/),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Inspect package" }));
  await screen.findByRole("region", {
    name: "Verified user-mode package details",
  });
  await user.click(screen.getByRole("button", { name: "Run worktree status" }));
  const runCall = invoke.mock.calls.find(
    ([c]) => c === "executable_user_mode_run",
  )?.[1];
  expect(runCall).toEqual({
    identity: enabledExact,
    requestId: expect.stringMatching(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    ),
  });
  expect(await screen.findByText("literal <b>status</b>")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Revoke user-mode" }));
  expect(invoke).toHaveBeenCalledWith("executable_user_mode_disable", {
    identity: enabledExact,
  });
  expect(
    await screen.findByText("User-mode execution disabled."),
  ).toBeVisible();
  expect(screen.queryByText("literal <b>status</b>")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  expect(
    invoke.mock.calls.some(
      ([command]) => command === "executable_quarantine_request_enable",
    ),
  ).toBe(false);
});

it("denies stale/native mismatched receipt and Developer Mode loss", async () => {
  let release: ((value: unknown) => void) | undefined;
  invoke
    .mockResolvedValueOnce([exact])
    .mockResolvedValueOnce(status(enabledExact, true))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
  const user = userEvent.setup();
  const view = render(<UserModeExecutablePanel developerMode />);
  await user.click(
    screen.getByRole("button", {
      name: "Refresh installed user-mode packages",
    }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Refresh user-mode status" }),
  );
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  view.rerender(<UserModeExecutablePanel developerMode={false} />);
  await act(async () => release?.(status(exact, true)));
  view.rerender(<UserModeExecutablePanel developerMode />);
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  expect(screen.queryByText(/Each run requires native approval/)).toBeNull();
});

it("uses the separate public user-mode acquisition without Developer Mode; local acquisition stays disabled", async () => {
  invoke.mockResolvedValueOnce([exact]);
  const user = userEvent.setup();
  render(<UserModeExecutablePanel developerMode={false} />);
  expect(
    screen.getByRole("button", { name: "Choose local user-mode directory" }),
  ).toBeDisabled();
  await user.type(
    screen.getByLabelText("Public user-mode package source"),
    "npm:fixture-transform@1.0.0",
  );
  await user.click(
    screen.getByRole("button", { name: "Acquire user-mode package" }),
  );
  expect(invoke).toHaveBeenCalledWith("executable_user_mode_install_remote", {
    source: "npm:fixture-transform@1.0.0",
    replace: null,
  });
});

it("requests native cancellation only for the current pending run; does not claim a stopped run", async () => {
  let rejectRun: ((error: Error) => void) | undefined;
  invoke.mockImplementation((command: string) => {
    if (command === "executable_user_mode_list")
      return Promise.resolve([exact]);
    if (command === "executable_user_mode_inspect")
      return Promise.resolve(inspected(exact));
    if (command === "executable_user_mode_status")
      return Promise.resolve(status(exact, true));
    if (command === "executable_user_mode_run")
      return new Promise((_, reject) => {
        rejectRun = reject;
      });
    if (command === "executable_user_mode_cancel")
      return Promise.resolve({ kind: "cancel-requested", requested: true });
    throw new Error("unexpected");
  });
  const user = userEvent.setup();
  render(<UserModeExecutablePanel />);
  await user.click(
    screen.getByRole("button", {
      name: "Refresh installed user-mode packages",
    }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Inspect package" }),
  );
  await screen.findByRole("region", {
    name: "Verified user-mode package details",
  });
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  await screen.findByText(/Each run requires native approval/);
  await user.click(screen.getByRole("button", { name: "Run worktree status" }));
  await user.click(await screen.findByRole("button", { name: "Cancel run" }));
  const runCall = invoke.mock.calls.find(
    ([c]) => c === "executable_user_mode_run",
  )?.[1];
  expect(runCall).toEqual({
    identity: exact,
    requestId: expect.stringMatching(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    ),
  });
  expect(invoke).toHaveBeenCalledWith("executable_user_mode_cancel", runCall);
  expect(
    await screen.findByText(
      "User-mode cancellation requested; waiting for native run settlement.",
    ),
  ).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "User-mode worktree status result" }),
  ).toBeNull();
  await act(async () => rejectRun?.(new Error("native terminal cancellation")));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Cancel run" })).toBeNull();
});

it("accepts only the exact schema5 user-mode Host inspection profile and unique permission labels", () => {
  const legacy = inspected(exact);
  const typed = {
    ...legacy,
    package: {
      ...legacy.package,
      schemaVersion: 5,
      runtimeKind: "user-mode-wasm",
      abi: "user-mode-host-v1",
      world: "giteverything:extension/user-mode-host@1.0.0",
      declaredImports: ["giteverything:extension/host-operations@1.0.0"],
      declaredPermissions: USER_MODE_HOST_PERMISSION_LABELS.slice(0, 2),
    },
  };
  expect(
    decodeExecutablePackageInspection(typed, exact)?.package.schemaVersion,
  ).toBe(5);
  // Action-only schema5 packages may declare zero host permissions. The
  // metadata receipt remains explicitly disabled and grants no direct run.
  const actionOnly = decodeExecutablePackageInspection(
    { ...typed, package: { ...typed.package, declaredPermissions: [] } },
    exact,
  );
  expect(actionOnly?.package.declaredPermissions).toEqual([]);
  expect(actionOnly?.package.executionEnabled).toBe(false);
  for (const patch of [
    { declaredPermissions: ["ambient filesystem"] },
    {
      declaredPermissions: [
        USER_MODE_HOST_PERMISSION_LABELS[0],
        USER_MODE_HOST_PERMISSION_LABELS[0],
      ],
    },
    {
      declaredPermissions: [
        USER_MODE_HOST_PERMISSION_LABELS[1],
        USER_MODE_HOST_PERMISSION_LABELS[0],
      ],
    },
    { declaredImports: ["wasi:filesystem/types"] },
    { executionEnabled: true },
    { schemaVersion: 2 },
  ])
    expect(
      decodeExecutablePackageInspection(
        { ...typed, package: { ...typed.package, ...patch } },
        exact,
      ),
    ).toBeNull();
  expect(
    decodeExecutablePackageInspection(legacy, exact)?.package.schemaVersion,
  ).toBe(2);
});

const providerExact = {
  ...exact,
  identity: {
    ...exact.identity,
    id: "fixture.provider",
    packageSha256: "f".repeat(64),
  },
  incarnation: "10000000-0000-4000-8000-000000000002",
};
const choice = {
  provider: providerExact,
  capabilityId: "fixture.summary",
  version: "1.0.0",
  operation: "read-summary",
  schemaDigest: "a".repeat(64),
  selected: false,
};
function typedInspection(identity: typeof exact | typeof enabledExact) {
  const legacy = inspected(identity);
  return {
    ...legacy,
    package: {
      ...legacy.package,
      schemaVersion: 5,
      runtimeKind: "user-mode-wasm",
      abi: "user-mode-host-v1",
      world: "giteverything:extension/user-mode-host@1.0.0",
      declaredImports: ["giteverything:extension/host-operations@1.0.0"],
      declaredPermissions: [USER_MODE_HOST_PERMISSION_LABELS[3]],
    },
  };
}
it("validates exact native provider alternatives, denies foreign malformed/duplicate selections and no implicit fallback", () => {
  expect(decodeUserModeProviderChoices([choice], exact)).toEqual([choice]);
  expect(decodeUserModeProviderChoices([choice, choice], exact)).toBeNull();
  expect(
    decodeUserModeProviderChoices([{ ...choice, provider: exact }], exact),
  ).toBeNull();
  expect(
    decodeUserModeProviderChoices(
      [{ ...choice, schemaDigest: "unknown" }],
      exact,
    ),
  ).toBeNull();
  expect(
    decodeUserModeProviderChoices(
      [
        { ...choice, selected: true },
        { ...choice, selected: true, version: "1.1.0" },
      ],
      exact,
    ),
  ).toBeNull();
});
it("lists and explicitly binds/revokes only an exact native compatible capability choice", async () => {
  let selected = false;
  invoke.mockImplementation((command: string, args: unknown) => {
    if (command === "executable_user_mode_list")
      return Promise.resolve([exact]);
    if (command === "executable_user_mode_inspect")
      return Promise.resolve(typedInspection(exact));
    if (command === "executable_user_mode_status")
      return Promise.resolve({
        ...status(exact, true),
        role: "typed-consumer",
      });
    if (command === "executable_user_mode_capability_choices") {
      expect(args).toEqual({ consumer: exact });
      return Promise.resolve([{ ...choice, selected }]);
    }
    if (
      command === "executable_user_mode_bind_capability" ||
      command === "executable_user_mode_unbind_capability"
    ) {
      const { selected: _selected, ...selection } = choice;
      expect(args).toEqual({ consumer: exact, selection });
      selected = command === "executable_user_mode_bind_capability";
      return Promise.resolve(selected ? null : true);
    }
    throw new Error("unexpected");
  });
  const user = userEvent.setup();
  render(<UserModeExecutablePanel />);
  await user.click(
    screen.getByRole("button", {
      name: "Refresh installed user-mode packages",
    }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Inspect package" }),
  );
  await screen.findByRole("region", {
    name: "Verified user-mode package details",
  });
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Refresh compatible providers" }),
  );
  expect(await screen.findByText("fixture.provider @ 1.0.0")).toBeVisible();
  expect(screen.getByText("Not selected")).toBeVisible();
  expect(
    invoke.mock.calls.some(
      ([cmd]) => cmd === "executable_user_mode_bind_capability",
    ),
  ).toBe(false);
  await user.click(
    screen.getByRole("button", { name: "Select and approve provider" }),
  );
  expect(
    await screen.findByText("Selected for this app session"),
  ).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: "Revoke provider binding" }),
  );
  expect(await screen.findByText("Not selected")).toBeVisible();
});
it("never directly runs provider-only, unprepared or action-only native status", async () => {
  invoke
    .mockResolvedValueOnce([exact])
    .mockResolvedValueOnce(typedInspection(exact))
    .mockResolvedValueOnce({ ...status(exact, true), role: "provider-only" })
    .mockResolvedValueOnce({
      ...status(exact, true),
      role: "typed-consumer",
      targetPrepared: false,
    })
    .mockResolvedValueOnce({
      ...typedInspection(exact),
      package: { ...typedInspection(exact).package, declaredPermissions: [] },
    })
    .mockResolvedValueOnce({ ...status(exact, true), role: "action-only" });
  const user = userEvent.setup();
  render(<UserModeExecutablePanel />);
  await user.click(
    screen.getByRole("button", {
      name: "Refresh installed user-mode packages",
    }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Inspect package" }),
  );
  await screen.findByRole("region", {
    name: "Verified user-mode package details",
  });
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  expect(
    await screen.findByText(/Provider-only packages run only/),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  expect(await screen.findByText("Not prepared")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Inspect package" }));
  await screen.findByRole("region", {
    name: "Verified user-mode package details",
  });
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  expect(
    await screen.findByText(
      "Use Extension actions to submit a typed form with native confirmation.",
    ),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  expect(
    invoke.mock.calls.some(([cmd]) => cmd === "executable_user_mode_run"),
  ).toBe(false);
});

it("prepares an exact native checkout with no renderer inputs, then refreshes authoritative target status", async () => {
  invoke
    .mockResolvedValueOnce([exact])
    .mockResolvedValueOnce(typedInspection(exact))
    .mockResolvedValueOnce({
      ...status(exact, true),
      role: "typed-consumer",
      targetPrepared: false,
    })
    .mockResolvedValueOnce({
      prepared: true,
      expiresInSeconds: 600,
      providerAccountVerified: false,
      connectionAuthorized: false,
      productionAuthority: false,
    })
    .mockResolvedValueOnce({
      ...status(exact, true),
      role: "typed-consumer",
      targetPrepared: true,
    });
  const user = userEvent.setup();
  render(<UserModeExecutablePanel developerMode={false} />);
  await user.click(
    screen.getByRole("button", {
      name: "Refresh installed user-mode packages",
    }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Inspect package" }),
  );
  await screen.findByRole("region", {
    name: "Verified user-mode package details",
  });
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  expect(await screen.findByText("Not prepared")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeDisabled();
  await user.click(
    screen.getByRole("button", { name: "Prepare exact checkout" }),
  );
  expect(invoke).toHaveBeenCalledWith("executable_user_mode_prepare_context");
  expect(await screen.findByText("Observed - rechecked at run")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Run worktree status" }),
  ).toBeEnabled();
});

it("requests cancellation for the exact native run if its owning settings panel unmounts", async () => {
  let release: ((raw: unknown) => void) | undefined;
  invoke.mockImplementation((command: string) => {
    if (command === "executable_user_mode_list")
      return Promise.resolve([exact]);
    if (command === "executable_user_mode_inspect")
      return Promise.resolve(inspected(exact));
    if (command === "executable_user_mode_status")
      return Promise.resolve(status(exact, true));
    if (command === "executable_user_mode_run")
      return new Promise((resolve) => {
        release = resolve;
      });
    if (command === "executable_user_mode_cancel")
      return Promise.resolve({ kind: "cancel-requested", requested: true });
    throw new Error("unexpected");
  });
  const user = userEvent.setup();
  const panel = render(<UserModeExecutablePanel />);
  await user.click(
    screen.getByRole("button", {
      name: "Refresh installed user-mode packages",
    }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Inspect package" }),
  );
  await screen.findByRole("region", {
    name: "Verified user-mode package details",
  });
  await user.click(
    screen.getByRole("button", { name: "Refresh user-mode status" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Run worktree status" }),
  );
  panel.unmount();
  const runCall = invoke.mock.calls.find(
    ([c]) => c === "executable_user_mode_run",
  )?.[1];
  expect(runCall).toEqual({
    identity: exact,
    requestId: expect.stringMatching(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    ),
  });
  expect(invoke).toHaveBeenCalledWith("executable_user_mode_cancel", runCall);
  await act(async () => release?.({ ...result, requestId: runCall.requestId }));
  expect(
    screen.queryByRole("region", { name: "User-mode worktree status result" }),
  ).toBeNull();
});

it.each(["create", "dismiss", "unconfirmed"] as const)(
  "natural review-note proposal is affine and explicitly %s",
  async (action) => {
    const token = "32345678-1234-4234-8234-123456789abc";
    invoke.mockImplementation(
      (command: string, args: { requestId?: string }) => {
        if (command === "executable_user_mode_list")
          return Promise.resolve([exact]);
        if (command === "executable_user_mode_inspect")
          return Promise.resolve(inspected(exact));
        if (command === "executable_user_mode_status")
          return Promise.resolve(status(exact, true));
        if (command === "executable_user_mode_run")
          return Promise.resolve({
            ...result,
            requestId: args.requestId,
            reviewNoteProposal: { token },
          });
        if (command === "executable_user_mode_review_note_create")
          return Promise.resolve(
            action === "unconfirmed"
              ? { kind: "review-note-created", created: false }
              : { kind: "review-note-created", created: true },
          );
        if (command === "executable_user_mode_review_note_dismiss")
          return Promise.resolve(true);
        throw Error("unexpected");
      },
    );
    const user = userEvent.setup();
    render(<UserModeExecutablePanel />);
    await user.click(
      screen.getByRole("button", {
        name: "Refresh installed user-mode packages",
      }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Inspect package" }),
    );
    await screen.findByRole("region", {
      name: "Verified user-mode package details",
    });
    await user.click(
      screen.getByRole("button", { name: "Refresh user-mode status" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Run worktree status" }),
    );
    const create = await screen.findByRole("button", {
      name: "Create proposed review note",
    });
    expect(screen.queryByText(token)).toBeNull();
    expect(
      invoke.mock.calls.some(
        ([command]) => command === "executable_user_mode_review_note_create",
      ),
    ).toBe(false);
    const button =
      action === "dismiss"
        ? screen.getByRole("button", { name: "Dismiss review note proposal" })
        : create;
    await user.click(button);
    expect(invoke).toHaveBeenCalledWith(
      action === "dismiss"
        ? "executable_user_mode_review_note_dismiss"
        : "executable_user_mode_review_note_create",
      { identity: exact, token },
    );
    const text =
      action === "create"
        ? "Local branch review note created. Nothing submitted remotely."
        : action === "dismiss"
          ? "Review note proposal dismissed."
          : "Review note outcome not confirmed. Check the current local note before trying again.";
    expect(await screen.findByText(text)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Create proposed review note" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Dismiss review note proposal" }),
    ).toBeNull();
  },
);
