// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CuratedHarnessPanel } from "@/features/extensions/CuratedHarnessPanel";
import { ExtensionsSection } from "@/features/extensions/ExtensionsSection";
import {
  PiObservationPanel,
  parsePiObservationStatus,
} from "@/features/extensions/PiObservationPanel";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke,
  errorMessage: (error: unknown) => String(error),
}));
// A real build has an immutable Preview identity. Mock the module once,
// rather than mutating an imported constant after mounting.
vi.mock("@/lib/app-display-name", () => ({
  isRefactorPreview: true,
  appDisplayName: "GitEverything Refactor Preview",
}));
const empty = {
  contextPrepared: true,
  observed: false,
  expiresInSeconds: 0,
  signedProfileVerified: false,
  providerAccountVerified: false,
  connectionAuthorized: false,
  executionAuthorized: false,
  productionAuthority: false,
};
const observed = { ...empty, observed: true, expiresInSeconds: 599 };

beforeEach(() => {
  invoke.mockReset();
});
afterEach(cleanup);

describe("Native Pi executable observation", () => {
  it("shows the Pi control only in Preview with a complete closed host catalog", async () => {
    const roster = ["opencode", "pi"].map((provider) => ({
      id: `giteverything.${provider}`,
      provider,
      source: "host-catalog",
      existingIntegration: provider === "pi" ? "not-integrated" : "unchanged",
      readiness: "native-selection-unavailable",
      grant: "unavailable",
      executionAuthorized: false,
    }));
    invoke.mockResolvedValue(empty);
    const view = render(<CuratedHarnessPanel status={roster} />);
    expect(
      screen.queryByRole("button", { name: "Select executable" }),
    ).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    view.unmount();
    const previewView = render(
      <CuratedHarnessPanel status={roster} previewObservation />,
    );
    await screen.findByText("No candidate executable observed");
    expect(
      screen.getByRole("button", { name: "Select executable" }),
    ).toBeEnabled();
    expect(
      screen.getByText("Pi Agent activation unavailable"),
    ).toBeInTheDocument();
    previewView.rerender(
      <CuratedHarnessPanel status={[roster[1]]} previewObservation />,
    );
    expect(
      screen.queryByRole("button", { name: "Select executable" }),
    ).toBeNull();
    previewView.unmount();

    // Exercise the actual Extensions route and its immutable build identity.
    invoke.mockClear();
    invoke.mockImplementation(async (command: string) => {
      switch (command) {
        case "extension_list":
          return {
            developerMode: false,
            plugins: [],
            curatedHarnesses: roster,
          };
        case "preview_companion_context_status":
          return {
            prepared: true,
            expiresInSeconds: 599,
            providerAccountVerified: false,
            connectionAuthorized: false,
            productionAuthority: false,
          };
        case "preview_pi_executable_status":
        case "preview_opencode_executable_status":
          return empty;
        default:
          throw new Error("unexpected native command");
      }
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    render(
      <QueryClientProvider client={client}>
        <ExtensionsSection />
      </QueryClientProvider>,
    );
    await screen.findByText("No candidate executable observed");
    expect(
      screen.getByRole("button", { name: "Select executable" }),
    ).toBeEnabled();
    expect(screen.getByText("Pi Agent activation unavailable")).toBeVisible();
    expect(invoke.mock.calls).toContainEqual(["extension_list"]);
    expect(invoke.mock.calls).toContainEqual(["preview_pi_executable_status"]);
  });
  it("accepts only closed metadata and rejects malformed or elevated claims", () => {
    expect(parsePiObservationStatus(observed)).toEqual({
      contextPrepared: true,
      observed: true,
      expiresInSeconds: 599,
    });
    for (const bad of [
      null,
      {},
      [],
      { ...observed, contextPrepared: false },
      { ...observed, expiresInSeconds: 0 },
      { ...observed, expiresInSeconds: 601 },
      { ...empty, expiresInSeconds: 1 },
      { ...observed, signedProfileVerified: true },
      { ...observed, providerAccountVerified: true },
      { ...observed, connectionAuthorized: true },
      { ...observed, executionAuthorized: true },
      { ...observed, productionAuthority: true },
      { ...observed, path: "/synthetic/private" },
    ])
      expect(parsePiObservationStatus(bad)).toBeNull();
  });
  it("invokes only no-input native routes and never offers execution", async () => {
    invoke
      .mockResolvedValueOnce({ ...empty, contextPrepared: false })
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(observed)
      .mockResolvedValueOnce({ ...observed, executionAuthorized: true })
      .mockResolvedValueOnce({ ...empty, contextPrepared: false });
    const user = userEvent.setup();
    render(<PiObservationPanel />);
    const select = screen.getByRole("button", { name: "Select executable" });
    const refresh = screen.getByRole("button", {
      name: "Refresh Pi observation",
    });
    const revoke = screen.getByRole("button", {
      name: "Revoke Pi observation",
    });
    await screen.findByText(
      "Prepare local context, then refresh Pi observation",
    );
    expect(select).toBeDisabled();
    await user.click(refresh);
    await screen.findByText("No candidate executable observed");
    await user.click(select);
    await screen.findByText("Candidate executable observed");
    expect(select).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /connect|launch|send/i }),
    ).toBeNull();
    await user.click(refresh);
    await screen.findByText("Pi observation unavailable");
    expect(select).toBeDisabled();
    await user.click(revoke);
    await screen.findByText(
      "Prepare local context, then refresh Pi observation",
    );
    expect(invoke.mock.calls).toEqual([
      ["preview_pi_executable_status"],
      ["preview_pi_executable_status"],
      ["preview_observe_pi_executable"],
      ["preview_pi_executable_status"],
      ["preview_revoke_pi_executable"],
    ]);
  });
});

describe("Native OpenCode executable observation", () => {
  it("keeps separate closed Preview controls and Core OpenCode settings unchanged", async () => {
    const roster = ["opencode", "pi"].map((provider) => ({
      id: `giteverything.${provider}`,
      provider,
      source: "host-catalog",
      existingIntegration: provider === "pi" ? "not-integrated" : "unchanged",
      readiness: "native-selection-unavailable",
      grant: "unavailable",
      executionAuthorized: false,
    }));
    const openAi = vi.fn();
    let open = false;
    invoke.mockImplementation(async (command: string) => {
      switch (command) {
        case "extension_list":
          return {
            developerMode: false,
            plugins: [],
            curatedHarnesses: roster,
          };
        case "preview_companion_context_status":
          return {
            prepared: true,
            expiresInSeconds: 599,
            providerAccountVerified: false,
            connectionAuthorized: false,
            productionAuthority: false,
          };
        case "preview_pi_executable_status":
          return empty;
        case "preview_opencode_executable_status":
          return open ? observed : empty;
        case "preview_observe_opencode_executable":
          open = true;
          return observed;
        case "preview_revoke_opencode_executable":
          open = false;
          return empty;
        default:
          throw new Error("unexpected command");
      }
    });
    const stable = render(
      <CuratedHarnessPanel status={roster} onOpenAiSettings={openAi} />,
    );
    expect(
      screen.queryByRole("button", { name: "Select OpenCode executable" }),
    ).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    stable.unmount();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    render(
      <QueryClientProvider client={client}>
        <ExtensionsSection onOpenAiSettings={openAi} />
      </QueryClientProvider>,
    );
    await screen.findByText("No OpenCode candidate executable observed");
    await screen.findByText("No candidate executable observed");
    const user = userEvent.setup();
    const openSelect = screen.getByRole("button", {
      name: "Select OpenCode executable",
    });
    const piSelect = screen.getByRole("button", { name: "Select executable" });
    expect(openSelect).toBeEnabled();
    expect(piSelect).toBeEnabled();
    await user.click(openSelect);
    await screen.findByText("OpenCode candidate executable observed");
    expect(openSelect).toBeDisabled();
    expect(piSelect).toBeEnabled();
    await user.click(
      screen.getByRole("button", { name: "Revoke OpenCode observation" }),
    );
    await screen.findByText("No OpenCode candidate executable observed");
    expect(piSelect).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Open AI settings" }));
    expect(openAi).toHaveBeenCalledOnce();
    expect(
      invoke.mock.calls.filter(([name]) => name.includes("opencode")),
    ).toEqual([
      ["preview_opencode_executable_status"],
      ["preview_observe_opencode_executable"],
      ["preview_revoke_opencode_executable"],
    ]);
    expect(
      invoke.mock.calls.filter(([name]) => name.includes("pi_executable")),
    ).toEqual([["preview_pi_executable_status"]]);
  });
});
