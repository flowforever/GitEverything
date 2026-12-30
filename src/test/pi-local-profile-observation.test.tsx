// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CuratedHarnessPanel } from "@/features/extensions/CuratedHarnessPanel";
import {
  PiLocalProfileObservationPanel,
  parsePiLocalProfileStatus,
} from "@/features/extensions/PiLocalProfileObservationPanel";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({ invoke }));
const ready = {
  platformSupported: true,
  contextPrepared: true,
  observed: false,
  expiresInSeconds: 0,
  declaredProviderVersion: null,
  executionAuthorized: false,
  providerVerified: false,
  sandboxVerified: false,
};
const observed = {
  ...ready,
  observed: true,
  expiresInSeconds: 60,
  declaredProviderVersion: "1.12.0",
};
beforeEach(() => {
  invoke.mockReset();
});
afterEach(() => cleanup());
describe("Native local Pi metadata-only profile", () => {
  it("strictly accepts only unavailable/ready/metadata-observed native receipts", () => {
    expect(parsePiLocalProfileStatus(ready)).toEqual(ready);
    expect(parsePiLocalProfileStatus(observed)).toEqual(observed);
    expect(
      parsePiLocalProfileStatus({ ...observed, executionAuthorized: true }),
    ).toBeNull();
    expect(
      parsePiLocalProfileStatus({ ...observed, providerVerified: true }),
    ).toBeNull();
    expect(
      parsePiLocalProfileStatus({ ...observed, sandboxVerified: true }),
    ).toBeNull();
    expect(
      parsePiLocalProfileStatus({ ...observed, path: "/foreign" }),
    ).toBeNull();
    expect(
      parsePiLocalProfileStatus({
        ...observed,
        declaredProviderVersion: "2.0.0",
      }),
    ).toBeNull();
    expect(
      parsePiLocalProfileStatus({ ...observed, contextPrepared: false }),
    ).toBeNull();
    expect(
      parsePiLocalProfileStatus({ ...observed, platformSupported: false }),
    ).toBeNull();
    expect(
      parsePiLocalProfileStatus({ ...observed, expiresInSeconds: 601 }),
    ).toBeNull();
  });
  it("only calls native owned picker then explicitly revokes metadata without launch", async () => {
    invoke
      .mockResolvedValueOnce(ready)
      .mockResolvedValueOnce(observed)
      .mockResolvedValueOnce(ready);
    const user = userEvent.setup();
    render(<PiLocalProfileObservationPanel />);
    await screen.findByText("No local profile observed");
    await user.click(
      screen.getByRole("button", { name: "Select local profile" }),
    );
    await screen.findByText("Pinned local profile observed (metadata only)");
    expect(
      screen.getByRole("button", { name: "Select local profile" }),
    ).toBeDisabled();
    await user.click(
      screen.getByRole("button", { name: "Revoke local profile observation" }),
    );
    await screen.findByText("No local profile observed");
    expect(invoke.mock.calls).toEqual([
      ["preview_pi_local_profile_status"],
      ["preview_observe_pi_local_profile"],
      ["preview_revoke_pi_local_profile"],
    ]);
  });
  it("explicit unsupported/foreign native receipt keeps selection disabled", async () => {
    invoke.mockResolvedValueOnce({
      ...ready,
      platformSupported: false,
      contextPrepared: false,
    });
    const user = userEvent.setup();
    render(<PiLocalProfileObservationPanel />);
    await screen.findByText(
      "Private local profile observation is unavailable on this platform.",
    );
    expect(
      screen.getByRole("button", { name: "Select local profile" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Revoke local profile observation" }),
    ).toBeDisabled();
    invoke.mockResolvedValueOnce({ ...observed, executionAuthorized: true });
    await user.click(
      screen.getByRole("button", { name: "Refresh local profile" }),
    );
    await screen.findByText("Local profile observation unavailable");
    expect(
      screen.getByRole("button", { name: "Select local profile" }),
    ).toBeDisabled();
  });
  it("only mounts actual profile controls when Preview and Developer Mode are both true, discards stale reply on removal", async () => {
    const opencode = {
      id: "giteverything.opencode",
      provider: "opencode",
      source: "host-catalog",
      existingIntegration: "unchanged",
      readiness: "native-selection-unavailable",
      grant: "unavailable",
      executionAuthorized: false,
    };
    const pi = {
      ...opencode,
      id: "giteverything.pi",
      provider: "pi",
      existingIntegration: "not-integrated",
    };
    let release: ((value: unknown) => void) | undefined;
    invoke.mockImplementation((command: string) => {
      if (command === "preview_pi_local_profile_status")
        return new Promise((resolve) => {
          release = resolve;
        });
      return Promise.resolve(null);
    });
    const view = render(
      <CuratedHarnessPanel
        status={[opencode, pi]}
        previewObservation={false}
        localDeveloperProfile={true}
      />,
    );
    expect(
      screen.queryByText("Local Pi developer profile"),
    ).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
    view.rerender(
      <CuratedHarnessPanel
        status={[opencode, pi]}
        previewObservation={true}
        localDeveloperProfile={false}
      />,
    );
    expect(
      screen.queryByText("Local Pi developer profile"),
    ).not.toBeInTheDocument();
    expect(
      invoke.mock.calls.some(
        (call) => call[0] === "preview_pi_local_profile_status",
      ),
    ).toBe(false);
    view.rerender(
      <CuratedHarnessPanel
        status={[opencode, pi]}
        previewObservation={true}
        localDeveloperProfile={true}
      />,
    );
    await screen.findByText("Local Pi developer profile");
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("preview_pi_local_profile_status"),
    );
    view.rerender(
      <CuratedHarnessPanel
        status={[opencode, pi]}
        previewObservation={true}
        localDeveloperProfile={false}
      />,
    );
    await act(async () => release?.(observed));
    expect(
      screen.queryByText("Pinned local profile observed (metadata only)"),
    ).not.toBeInTheDocument();
    expect(
      invoke.mock.calls.filter(
        (call) => call[0] === "preview_pi_local_profile_status",
      ),
    ).toEqual([["preview_pi_local_profile_status"]]);
  });
});
