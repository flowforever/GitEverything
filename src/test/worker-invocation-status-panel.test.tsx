// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExtensionsSection } from "@/features/extensions/ExtensionsSection";
import { WorkerInvocationStatusPanel } from "@/features/extensions/WorkerInvocationStatusPanel";
import { workerInvocationContract } from "../../packages/plugin-sdk/worker-invocation.mjs";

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
  appDisplayName: "Synthetic preview fixture",
}));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
const exact = {
  ...workerInvocationContract,
  kind: "unavailable",
  blockers: [
    "signed-deployment-unavailable",
    "native-owner-issuer-unavailable",
    "installed-executable-unavailable",
    "os-enforcement-unavailable",
    "hard-resource-limits-unavailable",
    "output-publication-unavailable",
  ],
};
beforeEach(() => {
  invoke.mockReset();
  preview.enabled = false;
});
afterEach(cleanup);
it("Preview-only status is explicit, input-free, never a grant or launch", async () => {
  invoke.mockImplementation(async (command: string) => {
    if (command === "extension_list")
      return { developerMode: false, plugins: [], curatedHarnesses: [] };
    if (command === "preview_companion_context_status")
      return {
        prepared: false,
        expiresInSeconds: 0,
        providerAccountVerified: false,
        connectionAuthorized: false,
        productionAuthority: false,
      };
    if (command === "preview_worker_invocation_availability") return exact;
    throw new Error("unexpected command");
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
    screen.queryByRole("region", { name: "Isolated Worker runtime" }),
  ).toBeNull();
  stable.unmount();
  preview.enabled = true;
  render(settings());
  await screen.findByText("Worker runtime not checked");
  expect(invoke).not.toHaveBeenCalledWith(
    "preview_worker_invocation_availability",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Check Worker runtime" }),
  );
  await screen.findByText("Worker execution unavailable");
  expect(
    screen.getByText("Signed installed deployment unavailable"),
  ).toBeInTheDocument();
  expect(
    invoke.mock.calls.filter(([name]) => name.startsWith("preview_worker_")),
  ).toEqual([["preview_worker_invocation_availability"]]);
  expect(
    screen.queryByRole("button", { name: /launch|execute|approve once/i }),
  ).toBeNull();
});
it("malformed elevated status and failed refresh never preserve a prior report", async () => {
  invoke
    .mockResolvedValueOnce(exact)
    .mockResolvedValueOnce({ ...exact, kind: "ready", token: "fake" })
    .mockRejectedValueOnce(new Error("failed"));
  render(<WorkerInvocationStatusPanel />);
  const button = screen.getByRole("button", { name: "Check Worker runtime" });
  await userEvent.click(button);
  await screen.findByText("Worker execution unavailable");
  await userEvent.click(button);
  await screen.findByText("Worker runtime status unavailable");
  expect(screen.queryByText("OS confinement unavailable")).toBeNull();
  await userEvent.click(button);
  await screen.findByText("Worker runtime status unavailable");
});
it("late response from retired panel never updates a remounted successor", async () => {
  let complete: (value: unknown) => void = () => {
    throw new Error("fixture not started");
  };
  invoke.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const first = render(<WorkerInvocationStatusPanel />);
  await userEvent.click(
    screen.getByRole("button", { name: "Check Worker runtime" }),
  );
  first.unmount();
  render(<WorkerInvocationStatusPanel />);
  await act(async () => {
    complete(exact);
  });
  expect(screen.getByText("Worker runtime not checked")).toBeInTheDocument();
  expect(screen.queryByText("Worker execution unavailable")).toBeNull();
});
