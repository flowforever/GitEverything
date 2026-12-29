// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExecutableQuarantinePanel } from "@/features/extensions/ExecutableQuarantinePanel";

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
  incarnation: "fixture-incarnation",
  epoch: "fixture-epoch",
};
beforeEach(() => invoke.mockReset());
afterEach(cleanup);

it("acquires local bytes through a native picker with no renderer path or grant", async () => {
  invoke.mockResolvedValue([exact]);
  render(<ExecutableQuarantinePanel />);
  await userEvent.click(
    screen.getByRole("button", { name: "Choose local directory" }),
  );
  expect(invoke).toHaveBeenCalledWith("executable_quarantine_install", {
    source: null,
    replace: null,
  });
  await screen.findByText("fixture.transform @ 1.0.0", { selector: "p" });
  expect(
    screen.getByText("Disabled · Worker authority unavailable"),
  ).toBeVisible();
});

it("requests activation only for exact disabled identity and supports exact removal", async () => {
  invoke
    .mockResolvedValueOnce([exact])
    .mockResolvedValueOnce({ enabled: false, kind: "unavailable" })
    .mockResolvedValueOnce([]);
  render(<ExecutableQuarantinePanel />);
  await userEvent.click(
    screen.getByRole("button", { name: "Refresh installed packages" }),
  );
  await screen.findByRole("button", { name: "Request enable" });
  await userEvent.click(screen.getByRole("button", { name: "Request enable" }));
  expect(invoke).toHaveBeenCalledWith("executable_quarantine_request_enable", {
    identity: exact,
  });
  await screen.findByText(/No permission was remembered/);
  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(invoke).toHaveBeenCalledWith("executable_quarantine_revoke", {
    identity: exact,
  });
});

it("sends exact old row for a public-source upgrade; no network or enable flag", async () => {
  invoke.mockResolvedValue([exact]);
  render(<ExecutableQuarantinePanel />);
  await userEvent.click(
    screen.getByRole("button", { name: "Refresh installed packages" }),
  );
  await userEvent.selectOptions(
    await screen.findByLabelText("Upgrade exact disabled package"),
    exact.incarnation,
  );
  await userEvent.type(
    screen.getByLabelText("Public executable package source"),
    "npm:fixture-transform@2.0.0",
  );
  await userEvent.click(screen.getByRole("button", { name: "Acquire" }));
  expect(invoke).toHaveBeenLastCalledWith("executable_quarantine_install", {
    source: "npm:fixture-transform@2.0.0",
    replace: exact,
  });
});
