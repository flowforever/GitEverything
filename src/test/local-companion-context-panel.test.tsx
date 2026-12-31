// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExtensionsSection } from "@/features/extensions/ExtensionsSection";
import {
  LocalCompanionContextPanel,
  parseCoreRepoMetadata,
  parseLocalCompanionStatus,
} from "@/features/extensions/LocalCompanionContextPanel";

const { invoke, preview } = vi.hoisted(() => ({
  invoke: vi.fn(),
  preview: { enabled: false },
}));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke,
  errorMessage: () => "Unavailable",
}));
vi.mock("@/lib/app-display-name", () => ({
  get isRefactorPreview() {
    return preview.enabled;
  },
  appDisplayName: "Synthetic fixture",
}));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
const empty = {
  prepared: false,
  expiresInSeconds: 0,
  providerAccountVerified: false,
  connectionAuthorized: false,
  productionAuthority: false,
};
const prepared = { ...empty, prepared: true, expiresInSeconds: 599 };

beforeEach(() => {
  invoke.mockReset();
  preview.enabled = false;
});
afterEach(cleanup);
describe("Preview local companion context", () => {
  it("mounts only in actual Preview Extensions Settings, not stable", async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === "extension_list")
        return { developerMode: false, plugins: [], curatedHarnesses: [] };
      if (command === "preview_companion_context_status") return empty;
      throw new Error("unapproved command");
    });
    const settings = () => (
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: 0 } },
          })
        }
      >
        <ExtensionsSection />
      </QueryClientProvider>
    );
    const stable = render(settings());
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("extension_list"));
    expect(
      screen.queryByRole("region", { name: "Local companion context" }),
    ).toBeNull();
    expect(invoke).not.toHaveBeenCalledWith("preview_companion_context_status");
    stable.unmount();
    preview.enabled = true;
    render(settings());
    await screen.findByText("No local checkout prepared");
    expect(
      screen.getByRole("region", { name: "Local companion context" }),
    ).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("preview_companion_context_status");
  });

  it("rejects elevated, extra, missing, noncanonical and stale response claims", () => {
    expect(parseLocalCompanionStatus(prepared)).toEqual({
      prepared: true,
      expiresInSeconds: 599,
    });
    expect(parseLocalCompanionStatus(empty)).toEqual({
      prepared: false,
      expiresInSeconds: 0,
    });
    for (const bad of [
      { ...prepared, providerAccountVerified: true },
      { ...prepared, connectionAuthorized: true },
      { ...prepared, productionAuthority: true },
      { ...prepared, path: "/synthetic/private" },
      { ...prepared, expiresInSeconds: 0 },
      { ...prepared, expiresInSeconds: 601 },
      { ...prepared, expiresInSeconds: 1.5 },
      { ...empty, expiresInSeconds: 1 },
      { ...prepared, prepared: "true" },
      null,
      [],
      {},
    ])
      expect(parseLocalCompanionStatus(bad)).toBeNull();
  });
  it("asks only native no-input prepare/status/revoke and never offers connection", async () => {
    invoke
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(prepared)
      .mockResolvedValueOnce(empty);
    const user = userEvent.setup();
    render(<LocalCompanionContextPanel />);
    const prepare = screen.getByRole("button", {
      name: "Prepare local context",
    });
    const revoke = screen.getByRole("button", { name: "Revoke local context" });
    await screen.findByText("No local checkout prepared");
    await user.click(prepare);
    await screen.findByText("Local checkout prepared");
    expect(prepare).toBeDisabled();
    expect(
      screen.getByText(/Connection unavailable\. Provider account/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /connect|launch|send/i }),
    ).toBeNull();
    await user.click(revoke);
    await screen.findByText("No local checkout prepared");
    expect(invoke.mock.calls).toEqual([
      ["preview_companion_context_status"],
      ["preview_prepare_companion_context"],
      ["preview_revoke_companion_context"],
    ]);
  });
  it("clears old prepared status on failed refresh; allows explicit revoke", async () => {
    invoke
      .mockResolvedValueOnce(prepared)
      .mockRejectedValueOnce(new Error("stale"))
      .mockResolvedValueOnce(empty);
    const user = userEvent.setup();
    render(<LocalCompanionContextPanel />);
    await screen.findByText("Local checkout prepared");
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByText("Local context status unavailable");
    expect(
      screen.getByRole("button", { name: "Prepare local context" }),
    ).toBeDisabled();
    await user.click(
      screen.getByRole("button", { name: "Revoke local context" }),
    );
    await screen.findByText("No local checkout prepared");
  });
  it("does not apply an old in-flight response after the panel unmounts", async () => {
    let complete: (value: unknown) => void = () => {
      throw new Error("fixture request absent");
    };
    invoke
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
      )
      .mockResolvedValueOnce(empty);
    const first = render(<LocalCompanionContextPanel />);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    first.unmount();
    render(<LocalCompanionContextPanel />);
    await screen.findByText("No local checkout prepared");
    await act(async () => complete(prepared));
    expect(screen.queryByText("Local checkout prepared")).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it("uses a separate no-input native Core metadata confirmation, never a provider grant", async () => {
    const value = {
      capability: "giteverything.repo-context",
      revision: "a".repeat(40),
      generation: "2",
      fileContentAccess: false,
      connectionAuthorized: false,
      productionAuthority: false,
    };
    expect(parseCoreRepoMetadata(value)).toEqual({
      revision: value.revision,
      generation: "2",
    });
    for (const bad of [
      { ...value, fileContentAccess: true },
      { ...value, productionAuthority: true },
      { ...value, connectionAuthorized: true },
      { ...value, path: "/foreign" },
      { ...value, revision: value.revision + "\n" },
      { ...value, generation: "2\n" },
      { ...value, generation: "18446744073709551616" },
    ]) {
      expect(parseCoreRepoMetadata(bad)).toBeNull();
    }
    invoke.mockImplementation(async (command: string) => {
      if (command === "preview_companion_context_status") return prepared;
      if (command === "preview_read_core_repo_metadata") return value;
      if (command === "preview_revoke_companion_context") return empty;
      throw new Error("unexpected command");
    });
    render(<LocalCompanionContextPanel developerMode />);
    await screen.findByText("Local checkout prepared");
    expect(invoke.mock.calls).toEqual([["preview_companion_context_status"]]);
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Read prepared repository metadata" }),
    );
    await screen.findByText("Verified local repository metadata");
    expect(
      screen.getByText(value.revision, { exact: false }),
    ).toBeInTheDocument();
    expect(invoke.mock.calls).toEqual([
      ["preview_companion_context_status"],
      ["preview_read_core_repo_metadata"],
    ]);
    await user.click(
      screen.getByRole("button", { name: "Revoke local context" }),
    );
    await screen.findByText("No local checkout prepared");
    expect(screen.queryByText("Verified local repository metadata")).toBeNull();
  });

  it("does not publish a late metadata reply after Developer Mode is disabled", async () => {
    let release: ((value: unknown) => void) | undefined;
    invoke.mockImplementation(async (command: string) => {
      if (command === "preview_companion_context_status") return prepared;
      if (command === "preview_read_core_repo_metadata") {
        return new Promise((resolve) => {
          release = resolve;
        });
      }
      throw new Error("unexpected command");
    });
    const view = render(<LocalCompanionContextPanel developerMode />);
    await screen.findByText("Local checkout prepared");
    await userEvent
      .setup()
      .click(
        screen.getByRole("button", {
          name: "Read prepared repository metadata",
        }),
      );
    await waitFor(() => expect(release).toBeDefined());
    view.rerender(<LocalCompanionContextPanel developerMode={false} />);
    await act(async () =>
      release?.({
        capability: "giteverything.repo-context",
        revision: "a".repeat(40),
        generation: "2",
        fileContentAccess: false,
        connectionAuthorized: false,
        productionAuthority: false,
      }),
    );
    expect(screen.queryByText("Verified local repository metadata")).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "Read prepared repository metadata",
      }),
    ).toBeNull();
  });
});
