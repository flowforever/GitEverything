// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UserLocalHarnessPanel } from "@/features/extensions/UserLocalHarnessPanel";
import {
  decodeLocalHarnessEnvelope,
  decodeLocalHarnessSession,
  validLocalHarnessPrompt,
} from "@/lib/extensions/user-local-harness";

const { invoke, channels } = vi.hoisted(() => ({
  invoke: vi.fn(),
  channels: [] as { onmessage: (raw: unknown) => void }[],
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke }));
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage: (raw: unknown) => void = () => undefined;
    constructor() {
      channels.push(this);
    }
  },
}));
const sessionId = "10000000-0000-4000-8000-000000000001";
const runId = "20000000-0000-4000-8000-000000000001";
const foreignId = "30000000-0000-4000-8000-000000000001";
const prepared = {
  prepared: true,
  expiresInSeconds: 600,
  providerAccountVerified: false,
  connectionAuthorized: false,
  productionAuthority: false,
};
const emptyContext = { ...prepared, prepared: false, expiresInSeconds: 0 };
async function checkAvailable(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    screen.getByRole("button", { name: "Check native Harness availability" }),
  );
  await screen.findByText(
    "Local Harness checkout prepared - native rechecks at start.",
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Select and approve local session" }),
    ).toBeEnabled(),
  );
}
const session = {
  sessionId,
  provider: "pi",
  openCodeAuth: null,
  version: "1.12.0",
  executableSha256: "a".repeat(64),
  entrypointSha256: "b".repeat(64),
  modelProvider: "fixture-provider",
  modelId: "fixture-model",
  expiresInSeconds: 600,
  providerAccountVerified: false,
  signedExtension: false,
  codingTools: false,
  repoContext: false,
};
function frame(sequence: number, state: string, assistantText: string) {
  return { sessionId, sequence, runId, state, assistantText };
}
function emit(raw: unknown) {
  act(() => channels[0]!.onmessage(raw));
}
beforeEach(() => {
  invoke.mockReset();
  channels.length = 0;
});
afterEach(cleanup);

it("decodes strict native-bound receipts and the bounded prompt without authority inference", () => {
  expect(decodeLocalHarnessSession(session, "pi", false, null, false)).toEqual(
    session,
  );
  for (const raw of [
    { ...session, signedExtension: true },
    { ...session, providerAccountVerified: true },
    { ...session, codingTools: true },
    { ...session, entrypointSha256: null },
    { ...session, modelId: "secret token" },
    { ...session, account: "secret" },
  ])
    expect(decodeLocalHarnessSession(raw, "pi", false, null, false)).toBeNull();
  expect(
    decodeLocalHarnessEnvelope(frame(1, "running", "literal <b>text</b>")),
  ).not.toBeNull();
  for (const raw of [
    frame(0, "running", "x"),
    frame(4097, "running", "x"),
    frame(1, "completed", "é".repeat(32769)),
    { ...frame(1, "running", "x"), runId: null },
    { ...frame(1, "running", "x"), action: "launch" },
  ])
    expect(decodeLocalHarnessEnvelope(raw)).toBeNull();
  expect(validLocalHarnessPrompt("check\ncode")).toBe(true);
  for (const prompt of ["", "/shell", " \t/command", "x\0", "é".repeat(2049)])
    expect(validLocalHarnessPrompt(prompt)).toBe(false);
});

it("starts only with explicit native selection, correlates early events to the exact run, and acks after rendering", async () => {
  let release: ((value: unknown) => void) | undefined;
  invoke.mockImplementation((command: string) => {
    if (command === "user_local_harness_available")
      return Promise.resolve(true);
    if (command === "user_local_context_status")
      return Promise.resolve(prepared);
    if (
      command === "user_local_repo_context_available" ||
      command === "user_local_opencode_repo_context_available"
    )
      return Promise.resolve(false);
    if (command === "user_local_harness_start") return Promise.resolve(session);
    if (command === "user_local_harness_send")
      return new Promise((resolve) => {
        release = resolve;
      });
    if (command === "user_local_harness_ack") {
      expect(screen.getByText("literal <b>text</b>")).toBeVisible();
      return Promise.resolve();
    }
    if (command === "user_local_harness_disconnect") return Promise.resolve();
    throw new Error("unexpected");
  });
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  expect(invoke).not.toHaveBeenCalled();
  await checkAvailable(user);
  await user.click(
    screen.getByRole("button", { name: "Select and approve local session" }),
  );
  await screen.findByText("1.12.0");
  expect(invoke).toHaveBeenCalledWith("user_local_harness_start", {
    provider: "pi",
    codingTools: false,
    openCodeAuth: null,
    repoContext: false,
    channel: channels[0],
  });
  expect(screen.getByText("a".repeat(64))).toBeVisible();
  await user.type(
    screen.getByRole("textbox", { name: "Prompt" }),
    "Check this",
  );
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(invoke).toHaveBeenCalledWith("user_local_harness_send", {
    sessionId,
    prompt: "Check this",
  });
  emit(frame(1, "running", "literal <b>text</b>"));
  expect(screen.queryByText("literal <b>text</b>")).toBeNull();
  expect(
    invoke.mock.calls.some(([command]) => command === "user_local_harness_ack"),
  ).toBe(false);
  await act(async () => release?.(runId));
  expect(await screen.findByText("literal <b>text</b>")).toBeVisible();
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("user_local_harness_ack", {
      sessionId,
      sequence: 1,
    }),
  );
  expect(document.querySelector("b")).toBeNull();
});

it("never acks a foreign or gapped event; retires the exact owned session", async () => {
  invoke.mockImplementation((command: string) => {
    if (command === "user_local_harness_available")
      return Promise.resolve(true);
    if (command === "user_local_context_status")
      return Promise.resolve(prepared);
    if (
      command === "user_local_repo_context_available" ||
      command === "user_local_opencode_repo_context_available"
    )
      return Promise.resolve(false);
    if (command === "user_local_harness_start") return Promise.resolve(session);
    if (command === "user_local_harness_send") return Promise.resolve(runId);
    if (command === "user_local_harness_disconnect") return Promise.resolve();
    throw new Error("unexpected");
  });
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  await checkAvailable(user);
  await user.click(
    screen.getByRole("button", { name: "Select and approve local session" }),
  );
  await screen.findByText("1.12.0");
  await user.type(screen.getByRole("textbox", { name: "Prompt" }), "Check");
  await user.click(screen.getByRole("button", { name: "Send" }));
  emit({ ...frame(1, "running", "FOREIGN"), runId: foreignId });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /no further outcome inferred/i,
  );
  expect(screen.queryByText("FOREIGN")).toBeNull();
  expect(invoke).toHaveBeenCalledWith("user_local_harness_disconnect", {
    sessionId,
  });
  expect(
    invoke.mock.calls.some(([command]) => command === "user_local_harness_ack"),
  ).toBe(false);
});

it("cancellation acknowledgement is not terminal; terminal cancellation survives the native disconnect", async () => {
  invoke.mockImplementation((command: string) => {
    if (command === "user_local_harness_available")
      return Promise.resolve(true);
    if (command === "user_local_context_status")
      return Promise.resolve(prepared);
    if (
      command === "user_local_repo_context_available" ||
      command === "user_local_opencode_repo_context_available"
    )
      return Promise.resolve(false);
    if (command === "user_local_harness_start") return Promise.resolve(session);
    if (command === "user_local_harness_send") return Promise.resolve(runId);
    if (
      [
        "user_local_harness_ack",
        "user_local_harness_cancel",
        "user_local_harness_disconnect",
      ].includes(command)
    )
      return Promise.resolve();
    throw new Error("unexpected");
  });
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  await checkAvailable(user);
  await user.click(
    screen.getByRole("button", { name: "Select and approve local session" }),
  );
  await screen.findByText("1.12.0");
  await user.type(screen.getByRole("textbox", { name: "Prompt" }), "Check");
  await user.click(screen.getByRole("button", { name: "Send" }));
  emit(frame(1, "running", "partial"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("user_local_harness_ack", {
      sessionId,
      sequence: 1,
    }),
  );
  await user.click(screen.getByRole("button", { name: "Cancel run" }));
  expect(invoke).toHaveBeenCalledWith("user_local_harness_cancel", {
    sessionId,
    runId,
  });
  expect(
    await screen.findByText(
      "Cancellation requested. Waiting for a native terminal event.",
    ),
  ).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Prompt" })).toBeDisabled();
  emit(frame(2, "cancelled", "partial"));
  expect(await screen.findByText("Cancelled")).toBeVisible();
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("user_local_harness_ack", {
      sessionId,
      sequence: 2,
    }),
  );
  expect(screen.getByRole("textbox", { name: "Prompt" })).toBeDisabled();
  emit(frame(3, "disconnected", ""));
  await waitFor(() =>
    expect(screen.queryByRole("textbox", { name: "Prompt" })).toBeNull(),
  );
  expect(invoke).not.toHaveBeenCalledWith("user_local_harness_ack", {
    sessionId,
    sequence: 3,
  });
  expect(await screen.findByText("Cancelled")).toBeVisible();
  expect(screen.getByText("partial")).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "Prompt" })).toBeNull();
});

it("disconnects only the actual native session returned after unmount", async () => {
  let release: ((value: unknown) => void) | undefined;
  invoke.mockImplementation((command: string) => {
    if (command === "user_local_harness_available")
      return Promise.resolve(true);
    if (command === "user_local_context_status")
      return Promise.resolve(prepared);
    if (
      command === "user_local_repo_context_available" ||
      command === "user_local_opencode_repo_context_available"
    )
      return Promise.resolve(false);
    if (command === "user_local_harness_start")
      return new Promise((resolve) => {
        release = resolve;
      });
    if (command === "user_local_harness_disconnect") return Promise.resolve();
    throw new Error("unexpected");
  });
  const user = userEvent.setup();
  const mounted = render(<UserLocalHarnessPanel />);
  await checkAvailable(user);
  await user.click(
    screen.getByRole("button", { name: "Select and approve local session" }),
  );
  mounted.unmount();
  await act(async () => release?.(session));
  expect(invoke).toHaveBeenCalledWith("user_local_harness_disconnect", {
    sessionId,
  });
  expect(
    invoke.mock.calls.some(([command]) => command === "user_local_harness_ack"),
  ).toBe(false);
});

it("requires explicit native same-live resume after completed terminal acknowledgement", async () => {
  invoke.mockImplementation((command: string) => {
    if (command === "user_local_harness_available")
      return Promise.resolve(true);
    if (command === "user_local_context_status")
      return Promise.resolve(prepared);
    if (
      command === "user_local_repo_context_available" ||
      command === "user_local_opencode_repo_context_available"
    )
      return Promise.resolve(false);
    if (command === "user_local_harness_start") return Promise.resolve(session);
    if (command === "user_local_harness_send") return Promise.resolve(runId);
    if (
      [
        "user_local_harness_ack",
        "user_local_harness_resume",
        "user_local_harness_disconnect",
      ].includes(command)
    )
      return Promise.resolve();
    throw new Error("unexpected");
  });
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  await checkAvailable(user);
  await user.click(
    screen.getByRole("button", { name: "Select and approve local session" }),
  );
  await screen.findByText("1.12.0");
  await user.type(screen.getByRole("textbox", { name: "Prompt" }), "Check");
  await user.click(screen.getByRole("button", { name: "Send" }));
  emit(frame(1, "running", "partial"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("user_local_harness_ack", {
      sessionId,
      sequence: 1,
    }),
  );
  emit(frame(2, "completed", "partial done"));
  expect(await screen.findByText("Completed")).toBeVisible();
  const resume = await screen.findByRole("button", {
    name: "Resume same live session",
  });
  await waitFor(() => expect(resume).toBeEnabled());
  expect(screen.getByRole("textbox", { name: "Prompt" })).toBeDisabled();
  await user.click(resume);
  expect(invoke).toHaveBeenCalledWith("user_local_harness_resume", {
    sessionId,
  });
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Prompt" })).toBeEnabled(),
  );
  expect(screen.getByText("partial done")).toBeVisible();
});

it("fails closed on native unavailability, with no provider process action", async () => {
  invoke.mockResolvedValueOnce(false);
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  expect(
    screen.getByRole("button", { name: "Select and approve local session" }),
  ).toBeDisabled();
  await user.click(
    screen.getByRole("button", { name: "Check native Harness availability" }),
  );
  expect(
    await screen.findByText(
      "User-local Harness unavailable on this native host.",
    ),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Prepare local Harness checkout" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Select and approve local session" }),
  ).toBeDisabled();
  expect(invoke.mock.calls).toEqual([["user_local_harness_available"]]);
});
it("uses only explicit owner-scoped native context prepare/revoke, no renderer path or provider grant", async () => {
  invoke
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(emptyContext)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(prepared)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(emptyContext);
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  await user.click(
    screen.getByRole("button", { name: "Check native Harness availability" }),
  );
  await screen.findByText(
    "Native owner available; local adapter selection and approval are still required.",
  );
  expect(
    screen.getByRole("button", { name: "Select and approve local session" }),
  ).toBeDisabled();
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Prepare local Harness checkout" }),
    ).toBeEnabled(),
  );
  await user.click(
    screen.getByRole("button", { name: "Prepare local Harness checkout" }),
  );
  expect(invoke).toHaveBeenCalledWith("user_local_prepare_context");
  expect(
    await screen.findByText(
      "Local Harness checkout prepared - native rechecks at start.",
    ),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Select and approve local session" }),
  ).toBeEnabled();
  await user.click(
    screen.getByRole("button", { name: "Revoke local Harness checkout" }),
  );
  expect(invoke).toHaveBeenCalledWith("user_local_revoke_context");
  expect(
    screen.getByRole("button", { name: "Select and approve local session" }),
  ).toBeDisabled();
});

it("submits only the explicitly chosen OpenCode device sign-in method and displays native exact receipt", async () => {
  const openCode = {
    ...session,
    provider: "openCode",
    openCodeAuth: "openAiCodex",
    version: "2.3.2",
    entrypointSha256: null,
    modelProvider: "openai",
    modelId: "gpt-5.6-sol",
  };
  invoke
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(prepared)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(openCode)
    .mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  await checkAvailable(user);
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Harness provider" }),
    "openCode",
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "OpenCode sign-in method" }),
    "openAiCodex",
  );
  await user.click(
    screen.getByRole("button", { name: "Select and approve local session" }),
  );
  expect(invoke).toHaveBeenCalledWith("user_local_harness_start", {
    provider: "openCode",
    codingTools: false,
    openCodeAuth: "openAiCodex",
    repoContext: false,
    channel: channels[0],
  });
  expect(await screen.findByText("2.3.2")).toBeVisible();
  expect(screen.getByText("gpt-5.6-sol")).toBeVisible();
  expect(screen.getByText("Not independently verified")).toBeVisible();
  expect(
    decodeLocalHarnessSession(
      openCode,
      "openCode",
      false,
      "githubCopilot",
      false,
    ),
  ).toBeNull();
  expect(
    decodeLocalHarnessSession(
      openCode,
      "openCode",
      false,
      "openAiCodex",
      false,
    ),
  ).toEqual(openCode);
});

it("requests the separate read-only Pi bridge only by explicit opt-in without coding tools; exact native receipt required", async () => {
  const withBridge = { ...session, repoContext: true };
  invoke
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(prepared)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(withBridge)
    .mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  await checkAvailable(user);
  await screen.findByText(
    "Native bundled bridge eligible for separate approval.",
  );
  const bridge = screen.getByRole("checkbox", {
    name: "Request read-only Repo-context bridge",
  });
  const coding = screen.getByRole("checkbox", { name: "Request coding tools" });
  expect(bridge).not.toBeChecked();
  expect(coding).not.toBeChecked();
  await user.click(bridge);
  expect(bridge).toBeChecked();
  await user.click(coding);
  expect(bridge).not.toBeChecked();
  expect(bridge).toBeDisabled();
  await user.click(coding);
  await user.click(bridge);
  await user.click(
    screen.getByRole("button", { name: "Select and approve local session" }),
  );
  expect(invoke).toHaveBeenCalledWith("user_local_harness_start", {
    provider: "pi",
    codingTools: false,
    openCodeAuth: null,
    repoContext: true,
    channel: channels[0],
  });
  expect(await screen.findByText("Native confirmed read-only")).toBeVisible();
  expect(
    decodeLocalHarnessSession(session, "pi", false, null, true),
  ).toBeNull();
  expect(
    decodeLocalHarnessSession(withBridge, "pi", true, null, true),
  ).toBeNull();
});

it("uses provider-specific native bridge proof with fresh explicit opt-in after switching provider", async () => {
  const openCodeBridge = {
    ...session,
    provider: "openCode",
    openCodeAuth: "githubCopilot",
    version: "2.3.2",
    entrypointSha256: null,
    modelProvider: "github-copilot",
    modelId: "auto",
    repoContext: true,
  };
  invoke
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(prepared)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(openCodeBridge)
    .mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  await checkAvailable(user);
  const chooser = screen.getByRole("combobox", { name: "Harness provider" });
  const bridge = screen.getByRole("checkbox", {
    name: "Request read-only Repo-context bridge",
  });
  expect(bridge).toBeDisabled();
  await user.selectOptions(chooser, "openCode");
  expect(bridge).toBeEnabled();
  expect(bridge).not.toBeChecked();
  await user.click(bridge);
  await user.selectOptions(chooser, "pi");
  expect(bridge).toBeDisabled();
  expect(bridge).not.toBeChecked();
  await user.selectOptions(chooser, "openCode");
  expect(bridge).not.toBeChecked();
  await user.click(bridge);
  await user.click(
    screen.getByRole("button", { name: "Select and approve local session" }),
  );
  expect(invoke).toHaveBeenCalledWith(
    "user_local_opencode_repo_context_available",
  );
  expect(invoke).toHaveBeenCalledWith("user_local_harness_start", {
    provider: "openCode",
    codingTools: false,
    openCodeAuth: "githubCopilot",
    repoContext: true,
    channel: channels[0],
  });
  expect(await screen.findByText("Native confirmed read-only")).toBeVisible();
  expect(
    decodeLocalHarnessSession(
      openCodeBridge,
      "openCode",
      true,
      "githubCopilot",
      true,
    ),
  ).toBeNull();
});

it("exposes only the fixed Sidecar reference against the shared prepared native checkout and retires its result on revoke", async () => {
  let complete: (value: unknown) => void = () => undefined;
  invoke
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(prepared)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true)
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          complete = done;
        }),
    )
    .mockResolvedValueOnce(emptyContext);
  const user = userEvent.setup();
  render(<UserLocalHarnessPanel />);
  expect(
    screen.getByRole("button", { name: "Run read-only Worktree Sidecar" }),
  ).toBeDisabled();
  await checkAvailable(user);
  await user.click(
    screen.getByRole("button", { name: "Check native Sidecar availability" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Run read-only Worktree Sidecar" }),
  );
  expect(
    screen.getByText("Waiting for native Sidecar confirmation and result…"),
  ).toBeVisible();
  expect(invoke).toHaveBeenCalledWith("user_local_sidecar_available");
  expect(invoke).toHaveBeenCalledWith("user_local_sidecar_run");
  await user.click(
    screen.getByRole("button", { name: "Revoke local Harness checkout" }),
  );
  await screen.findByText("Local Harness checkout not prepared.");
  await act(async () =>
    complete({
      revision: "a".repeat(40),
      generation: "7",
      summary: "clean",
      osContainment: true,
      protectedMode: false,
    }),
  );
  expect(
    screen.queryByRole("region", { name: "Native Sidecar result" }),
  ).toBeNull();
  expect(
    screen.getByRole("button", { name: "Run read-only Worktree Sidecar" }),
  ).toBeDisabled();
  expect(invoke).toHaveBeenCalledWith("user_local_revoke_context");
});
