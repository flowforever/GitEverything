// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import {
  decodeUserLocalSidecarResult,
  UserLocalSidecarPanel,
} from "@/features/extensions/UserLocalSidecarPanel";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({ invoke }));
const receipt = {
  revision: "a".repeat(40),
  generation: "7",
  summary: "dirty",
  osContainment: true,
  protectedMode: false,
};
beforeEach(() => {
  invoke.mockReset();
});
it("strict fixed receipt rejects malformed scope, unknown summary, flags or extra data", () => {
  expect(decodeUserLocalSidecarResult(receipt)).toEqual(receipt);
  const sha256 = { ...receipt, revision: "b".repeat(64) };
  expect(decodeUserLocalSidecarResult(sha256)).toEqual(sha256);
  for (const valid of [receipt, sha256]) {
    expect(
      decodeUserLocalSidecarResult({
        ...valid,
        revision: "0".repeat(valid.revision.length),
      }),
    ).toBeNull();
    expect(
      decodeUserLocalSidecarResult({
        ...valid,
        revision: valid.revision.toUpperCase(),
      }),
    ).toBeNull();
  }
  for (const value of [
    { ...receipt, generation: "0" },
    { ...receipt, generation: "01" },
    { ...receipt, generation: "18446744073709551616" },
    { ...receipt, summary: "arbitrary output" },
    { ...receipt, osContainment: false },
    { ...receipt, protectedMode: true },
    { ...receipt, output: "secret" },
  ])
    expect(decodeUserLocalSidecarResult(value)).toBeNull();
});
it("requires actual native availability and prepared checkout, invokes fixed read-only result only by explicit click with no input", async () => {
  invoke.mockResolvedValueOnce(true).mockResolvedValueOnce(receipt);
  const user = userEvent.setup();
  const view = render(
    <UserLocalSidecarPanel prepared={false} blocked={false} />,
  );
  const run = screen.getByRole("button", {
    name: "Run read-only Worktree Sidecar",
  });
  expect(run).toBeDisabled();
  expect(invoke).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole("button", { name: "Check native Sidecar availability" }),
  );
  expect(invoke.mock.calls).toEqual([["user_local_sidecar_available"]]);
  expect(run).toBeDisabled();
  expect(
    screen.queryByRole("region", { name: "Native Sidecar result" }),
  ).toBeNull();
  view.rerender(<UserLocalSidecarPanel prepared blocked={false} />);
  expect(run).toBeEnabled();
  await user.click(run);
  expect(invoke.mock.calls).toEqual([
    ["user_local_sidecar_available"],
    ["user_local_sidecar_run"],
  ]);
  expect(
    await screen.findByRole("region", { name: "Native Sidecar result" }),
  ).toBeVisible();
  expect(screen.getByText(receipt.revision)).toBeVisible();
});
it("fails closed when native package unavailable or malformed; no execution from availability", async () => {
  invoke
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce({ available: true });
  const user = userEvent.setup();
  render(<UserLocalSidecarPanel prepared blocked={false} />);
  const check = screen.getByRole("button", {
    name: "Check native Sidecar availability",
  });
  const run = screen.getByRole("button", {
    name: "Run read-only Worktree Sidecar",
  });
  await user.click(check);
  expect(
    await screen.findByText(
      "Fixed native Sidecar unavailable on this host. Use Rust WASM instead.",
    ),
  ).toBeVisible();
  expect(run).toBeDisabled();
  await user.click(check);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(run).toBeDisabled();
  expect(invoke.mock.calls).toEqual([
    ["user_local_sidecar_available"],
    ["user_local_sidecar_available"],
  ]);
});
it("native operation error or malformed result is unconfirmed and never rendered as a run result", async () => {
  invoke
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce({ ...receipt, protectedMode: true });
  const user = userEvent.setup();
  render(<UserLocalSidecarPanel prepared blocked={false} />);
  await user.click(
    screen.getByRole("button", { name: "Check native Sidecar availability" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Run read-only Worktree Sidecar" }),
  );
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "Native Sidecar result" }),
  ).toBeNull();
  expect(
    screen.getByRole("button", { name: "Run read-only Worktree Sidecar" }),
  ).toBeDisabled();
});
it("a retired checkout owner view ignores late native result and does not claim cancellation", async () => {
  let settle: (value: unknown) => void = () => undefined;
  invoke.mockResolvedValueOnce(true).mockImplementationOnce(
    () =>
      new Promise((done) => {
        settle = done;
      }),
  );
  const user = userEvent.setup();
  const view = render(
    <UserLocalSidecarPanel key="old" prepared blocked={false} />,
  );
  await user.click(
    screen.getByRole("button", { name: "Check native Sidecar availability" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Run read-only Worktree Sidecar" }),
  );
  expect(
    screen.getByText("Waiting for native Sidecar confirmation and result…"),
  ).toBeVisible();
  view.rerender(
    <UserLocalSidecarPanel key="new" prepared={false} blocked={false} />,
  );
  await act(async () => settle(receipt));
  expect(
    screen.queryByRole("region", { name: "Native Sidecar result" }),
  ).toBeNull();
  expect(
    screen.getByRole("button", { name: "Run read-only Worktree Sidecar" }),
  ).toBeDisabled();
  expect(invoke.mock.calls).toEqual([
    ["user_local_sidecar_available"],
    ["user_local_sidecar_run"],
  ]);
});
