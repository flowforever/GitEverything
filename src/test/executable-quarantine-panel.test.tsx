// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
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

const nativeExact = {
  ...exact,
  incarnation: "10000000-0000-4000-8000-000000000001",
  epoch: "20000000-0000-4000-8000-000000000001",
};
const report = {
  exact: nativeExact,
  package: {
    identity: nativeExact.identity,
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
it("inspects actual exact disabled row metadata without requesting trust or execution", async () => {
  invoke.mockResolvedValueOnce([nativeExact]).mockResolvedValueOnce(report);
  render(<ExecutableQuarantinePanel />);
  await userEvent.click(
    screen.getByRole("button", { name: "Refresh installed packages" }),
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Inspect package" }),
  );
  expect(invoke).toHaveBeenLastCalledWith("executable_quarantine_inspect", {
    identity: nativeExact,
  });
  expect(
    await screen.findByRole("region", {
      name: "Verified disabled package details",
    }),
  ).toBeVisible();
  expect(
    screen.getByText(
      /Component header only; runtime types and publisher trust are not verified/,
    ),
  ).toBeVisible();
  expect(screen.getByText("e".repeat(64))).toBeVisible();
  expect(invoke.mock.calls.map(([command]) => command)).toEqual([
    "executable_quarantine_list",
    "executable_quarantine_inspect",
  ]);
});
it("rejects stale inspection for a replaced exact installation and clears old detail on refresh", async () => {
  const newer = {
    ...nativeExact,
    epoch: "20000000-0000-4000-8000-000000000002",
  };
  invoke
    .mockResolvedValueOnce([nativeExact])
    .mockResolvedValueOnce(report)
    .mockResolvedValueOnce([newer])
    .mockResolvedValueOnce(report);
  render(<ExecutableQuarantinePanel />);
  await userEvent.click(
    screen.getByRole("button", { name: "Refresh installed packages" }),
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Inspect package" }),
  );
  await screen.findByRole("region", {
    name: "Verified disabled package details",
  });
  await userEvent.click(
    screen.getByRole("button", { name: "Refresh installed packages" }),
  );
  expect(
    screen.queryByRole("region", { name: "Verified disabled package details" }),
  ).not.toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Inspect package" }),
    ).toBeEnabled(),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Inspect package" }),
  );
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "Verified disabled package details" }),
  ).not.toBeInTheDocument();
  expect(invoke).toHaveBeenLastCalledWith("executable_quarantine_inspect", {
    identity: newer,
  });
});
