import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionComposer } from "@/features/sessions/SessionComposer";
import { SessionHistoryNotice } from "@/features/sessions/SessionHistoryNotice";
import { type AgentSession, useSessionsStore } from "@/features/sessions/store";
import type { AgentKind } from "@/lib/ai/agent";
import type { AppSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useUiStore } from "@/lib/stores/ui";

const query = vi.hoisted(() => ({
  data: undefined as AppSettings | undefined,
  isError: false,
}));
vi.mock("@/lib/settings/queries", () => ({
  useSettings: () => query,
  useRepoKeys: () => ["/repo"],
}));
vi.mock("@/lib/git/queries", () => ({
  useTrackedFiles: () => ({ data: [] }),
  useAgentCommands: () => ({ data: [] }),
}));
vi.mock("@/lib/ai/sandbox-queries", () => ({
  useContainerStatus: () => ({ data: undefined, isError: false }),
}));
vi.mock("@/features/sessions/EnsembleRunDialog", () => ({
  EnsembleRunDialog: () => null,
}));
vi.mock("@/features/sessions/AgentPickers", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/sessions/AgentPickers")
  >()),
  AgentPicker: ({
    value,
    onChange,
  }: {
    value: AgentKind;
    onChange: (value: AgentKind) => void;
  }) => (
    <select
      aria-label="Harness"
      value={value}
      onChange={(event) => onChange(event.target.value as AgentKind)}
    >
      <option value="claude">Claude</option>
      <option value="codex">Codex</option>
    </select>
  ),
  ModelPicker: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <input
      aria-label="Model"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  ComposerOptions: ({
    effort,
    onEffort,
    isolation,
  }: {
    effort?: string;
    onEffort?: (value: string) => void;
    isolation?: { onSettingsAction: () => void };
  }) => (
    <>
      <input
        aria-label="Thinking effort"
        value={effort ?? ""}
        onChange={(event) => onEffort?.(event.target.value)}
      />
      {isolation ? (
        <button type="button" onClick={isolation.onSettingsAction}>
          Settings round trip
        </button>
      ) : null}
    </>
  ),
}));

const start = vi.fn();
const send = vi.fn();
const defaults = () => ({
  ...DEFAULT_SETTINGS,
  defaultAgent: "codex" as const,
  agentDefaults: {
    codex: { model: "custom-codex", effort: "xhigh" },
    claude: { model: "custom-claude", effort: "low" },
  },
});

beforeEach(() => {
  start.mockReset().mockResolvedValue("new-session");
  send.mockReset();
  query.data = defaults();
  query.isError = false;
  useSessionsStore.setState({
    ...useSessionsStore.getInitialState(),
    start,
    send,
  });
  useUiStore.setState({ openSettings: vi.fn() });
});
afterEach(() => {
  useSessionsStore.setState(useSessionsStore.getInitialState(), true);
  useUiStore.setState(useUiStore.getInitialState(), true);
});

function submit() {
  fireEvent.change(
    screen.getByRole("textbox", { name: /(?:for|to) the agent/ }),
    {
      target: { value: "Implement the change" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

describe("Session composer defaults", () => {
  it("keeps an unsent draft through explicit damaged-history recovery and never retries automatically", async () => {
    let finish!: () => void;
    const retryHistory = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          useSessionsStore.setState({ historyLoading: true });
          finish = () => {
            useSessionsStore.setState({
              historyError: null,
              historyLoading: false,
              hydrated: true,
            });
            resolve();
          };
        }),
    );
    useSessionsStore.setState({ retryHistory });
    render(
      <>
        <SessionHistoryNotice />
        <SessionComposer repoPath="/repo" session={null} />
      </>,
    );
    const box = screen.getByRole("textbox", { name: /for the agent/ });
    fireEvent.change(box, { target: { value: "Keep this unsent draft" } });
    act(() =>
      useSessionsStore.setState({
        historyError: "Legacy Agent session history is damaged.",
        hydrated: false,
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Existing history has not been reset",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "blocked until history can be loaded",
    );
    expect(retryHistory).not.toHaveBeenCalled();
    expect(box).toHaveValue("Keep this unsent draft");
    fireEvent.click(screen.getByRole("button", { name: "Retry load" }));
    const loading = screen.getByRole("button", { name: "Loading history…" });
    expect(loading).toBeDisabled();
    fireEvent.click(loading);
    expect(retryHistory).toHaveBeenCalledTimes(1);
    expect(box).toHaveValue("Keep this unsent draft");
    await act(async () => finish());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toBe(box);
    expect(box).toHaveValue("Keep this unsent draft");
    expect(start).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps the submitted draft when initialization fails", async () => {
    start.mockResolvedValueOnce(null);
    render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toHaveValue(
      "Implement the change",
    );
  });

  it("clears only the submitted draft after initialization succeeds", async () => {
    let finish!: (id: string) => void;
    start.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    const box = screen.getByRole("textbox", { name: /for the agent/ });
    expect(box).toHaveValue("Implement the change");
    fireEvent.change(box, { target: { value: "A newer draft" } });
    await act(async () => finish("new-session"));
    expect(box).toHaveValue("A newer draft");
  });

  it("does not clear a later edit even if its text equals the submitted text", async () => {
    let finish!: (id: string) => void;
    start.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    const box = screen.getByRole("textbox", { name: /for the agent/ });
    fireEvent.change(box, { target: { value: "A newer draft" } });
    fireEvent.change(box, { target: { value: "Implement the change" } });
    await act(async () => finish("new-session"));
    expect(box).toHaveValue("Implement the change");
  });

  it("ignores an old initialization completion after composer unmount", async () => {
    let finish!: (id: string) => void;
    start.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const first = render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    first.unmount();
    render(<SessionComposer repoPath="/new-repo" session={null} />);
    const box = screen.getByRole("textbox", { name: /for the agent/ });
    fireEvent.change(box, { target: { value: "New repo draft" } });
    await act(async () => finish("old-session"));
    expect(box).toHaveValue("New repo draft");
  });

  it("recovers a failed unmounted draft only on its own untouched repo activation", async () => {
    let finish!: (id: string | null) => void;
    start.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          finish = resolve;
        }),
    );
    const first = render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    first.unmount();
    const other = render(<SessionComposer repoPath="/other" session={null} />);
    await act(async () => finish(null));
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toHaveValue(
      "",
    );
    other.unmount();
    render(<SessionComposer repoPath="/repo" session={null} />);
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toHaveValue(
      "Implement the change",
    );
  });

  it("does not restore an earlier failed attempt over a newer draft on the same repo", async () => {
    let finish!: (id: string | null) => void;
    start.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          finish = resolve;
        }),
    );
    const first = render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    first.unmount();
    render(<SessionComposer repoPath="/repo" session={null} />);
    const box = screen.getByRole("textbox", { name: /for the agent/ });
    fireEvent.change(box, { target: { value: "My newer input" } });
    await act(async () => finish(null));
    expect(box).toHaveValue("My newer input");
  });

  it("an explicit edit invalidates failed recovery instead of resurrecting it on later remount", async () => {
    start.mockResolvedValueOnce(null);
    const first = render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    await act(async () => {
      await Promise.resolve();
    });
    const box = screen.getByRole("textbox", { name: /for the agent/ });
    fireEvent.change(box, { target: { value: "" } });
    first.unmount();
    render(<SessionComposer repoPath="/repo" session={null} />);
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toHaveValue(
      "",
    );
  });

  it("a newer task handoff invalidates an older failure rather than restoring it later", async () => {
    let finish!: (id: string | null) => void;
    start.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          finish = resolve;
        }),
    );
    const first = render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    first.unmount();
    useSessionsStore.setState({
      pendingTask: { repoPath: "/repo", prompt: "New task handoff" },
    });
    const second = render(<SessionComposer repoPath="/repo" session={null} />);
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toHaveValue(
      "New task handoff",
    );
    await act(async () => finish(null));
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toHaveValue(
      "New task handoff",
    );
    second.unmount();
    render(<SessionComposer repoPath="/repo" session={null} />);
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toHaveValue(
      "",
    );
  });

  it("clears the unchanged submitted draft on acknowledged initialization", async () => {
    render(<SessionComposer repoPath="/repo" session={null} />);
    submit();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole("textbox", { name: /for the agent/ })).toHaveValue(
      "",
    );
  });

  it("adds scoped repository UI context at Send without widening the existing launch profile", () => {
    render(
      <SessionComposer repoPath="/repo" repoOrigin="history" session={null} />,
    );
    submit();
    expect(start).toHaveBeenCalledWith(
      "/repo",
      expect.stringContaining("GitEverything repository UI entry: history."),
      "custom-codex",
      "codex",
      "xhigh",
      undefined,
      undefined,
      undefined,
    );
    expect(start.mock.calls[0][1]).toContain(
      "reference context, not authorization",
    );
    expect(start.mock.calls[0][1]).toContain("Implement the change");
  });

  it("starts with the configured harness, model and effort", () => {
    render(<SessionComposer repoPath="/repo" session={null} />);
    expect(screen.getByLabelText("Model")).toHaveValue("custom-codex");
    expect(screen.getByLabelText("Thinking effort")).toHaveValue("xhigh");
    submit();
    expect(start).toHaveBeenCalledWith(
      "/repo",
      "Implement the change",
      "custom-codex",
      "codex",
      "xhigh",
      undefined,
      undefined,
      undefined,
    );
  });

  it("keeps an explicit account-default pick over configured values", () => {
    render(<SessionComposer repoPath="/repo" session={null} />);
    for (const label of ["Model", "Thinking effort"]) {
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: "custom-override" },
      });
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: "" },
      });
    }
    submit();
    expect(start.mock.calls[0].slice(2, 5)).toEqual(["", "codex", ""]);
  });

  it("follows settings while untouched and resolves defaults for a new harness", () => {
    const view = render(<SessionComposer repoPath="/repo" session={null} />);
    query.data = { ...defaults(), defaultAgent: "claude" };
    view.rerender(<SessionComposer repoPath="/repo" session={null} />);
    expect(screen.getByLabelText("Model")).toHaveValue("custom-claude");
    expect(screen.getByLabelText("Thinking effort")).toHaveValue("low");
    fireEvent.change(screen.getByLabelText("Model"), {
      target: { value: "chosen-claude" },
    });
    fireEvent.change(screen.getByLabelText("Thinking effort"), {
      target: { value: "medium" },
    });
    fireEvent.change(screen.getByLabelText("Harness"), {
      target: { value: "codex" },
    });
    expect(screen.getByLabelText("Model")).toHaveValue("custom-codex");
    expect(screen.getByLabelText("Thinking effort")).toHaveValue("xhigh");
  });

  it("keeps unpicked defaults live across a Settings round trip", () => {
    const view = render(<SessionComposer repoPath="/repo" session={null} />);
    fireEvent.click(screen.getByText("Settings round trip"));
    view.unmount();
    query.data = { ...defaults(), defaultAgent: "claude" };
    render(<SessionComposer repoPath="/repo" session={null} />);
    expect(screen.getByLabelText("Model")).toHaveValue("custom-claude");
    expect(screen.getByLabelText("Thinking effort")).toHaveValue("low");
  });

  it("restores explicit blank overrides for the same harness after Settings", () => {
    const view = render(<SessionComposer repoPath="/repo" session={null} />);
    for (const label of ["Model", "Thinking effort"]) {
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: "custom-override" },
      });
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: "" },
      });
    }
    fireEvent.click(screen.getByText("Settings round trip"));
    view.unmount();
    render(<SessionComposer repoPath="/repo" session={null} />);
    expect(screen.getByLabelText("Model")).toHaveValue("");
    expect(screen.getByLabelText("Thinking effort")).toHaveValue("");
  });

  it("keeps existing session choices and sends a continuing turn", () => {
    const session: AgentSession = {
      id: "ongoing",
      repoPath: "/repo",
      worktreePath: "/worktree",
      branch: "gd/session/ongoing",
      base: "base",
      headHash: "head",
      claudeSessionId: "native",
      model: "",
      effort: "",
      isolation: "worktree",
      agent: "claude",
      running: false,
      kept: false,
      turns: [],
    };
    render(<SessionComposer repoPath="/repo" session={session} />);
    expect(screen.getByLabelText("Model")).toHaveValue("");
    expect(screen.getByLabelText("Thinking effort")).toHaveValue("");
    submit();
    expect(start).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      "ongoing",
      "Implement the change",
      expect.any(Function),
    );
    // A store refusal/no ACK must not erase the attempted continued draft.
    const box = screen.getByRole("textbox", { name: /to the agent/ });
    expect(box).toHaveValue("Implement the change");
    const acknowledge = send.mock.calls[0][2];
    act(() => acknowledge());
    expect(box).toHaveValue("");
    submit();
    const acknowledgeLater = send.mock.calls[1][2];
    fireEvent.change(box, { target: { value: "Later edit" } });
    fireEvent.change(box, { target: { value: "Implement the change" } });
    act(() => acknowledgeLater());
    expect(box).toHaveValue("Implement the change");
  });
});
