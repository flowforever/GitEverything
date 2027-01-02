import { act, render, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PanelActivityBoundary } from "@/components/panel-portal";
import {
  rememberDiffBuildStart,
  useDiffRenderProbe,
} from "@/features/diff/diff-render-diagnostics";
import { recordDiffRenderDiagnostic } from "@/lib/diagnostics";

const { invoke } = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: unknown) => Promise<void>>(
    async () => undefined,
  ),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true }));

const dimensions = new DOMRect(20, 20, 800, 600);
const originalHit = Object.getOwnPropertyDescriptor(
  document,
  "elementFromPoint",
);
const hit = vi.fn<() => Element | null>();
beforeEach(() => {
  invoke.mockClear();
  hit.mockReset();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    dimensions,
  );
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([
    dimensions,
  ] as unknown as DOMRectList);
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: hit,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  if (originalHit)
    Object.defineProperty(document, "elementFromPoint", originalHit);
  else delete (document as Partial<Document>).elementFromPoint;
});

function Probe({ model }: { model: object }) {
  const host = useRef<HTMLDivElement>(null);
  useDiffRenderProbe(host, "split", { model, mode: "full_file", rows: 5000 });
  return (
    <div data-gd-diff-row-focus ref={host}>
      <table>
        <tbody>
          <tr data-line="1">
            <td data-testid="line">Synthetic</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

it("sends only allowlisted bounded render aggregate fields, never caller-supplied content", () => {
  const arbitrary = {
    layout: "split" as const,
    mode: "full_file" as const,
    outcome: "ready" as const,
    rows: 50_000,
    elapsedMs: 9_000_000,
    commitMs: 10_000_000,
    path: "private",
    code: "private",
  };
  recordDiffRenderDiagnostic(arbitrary);
  expect(invoke).toHaveBeenCalledExactlyOnceWith("record_diagnostic_event", {
    event: {
      diff_render: {
        layout: "split",
        mode: "full_file",
        outcome: "ready",
        size: "very_large",
        elapsed_ms: 3_600_000,
        commit_ms: 3_600_000,
      },
    },
  });
  recordDiffRenderDiagnostic({ ...arbitrary, elapsedMs: Number.NaN });
  recordDiffRenderDiagnostic({ ...arbitrary, layout: "private" as "split" });
  expect(invoke).toHaveBeenCalledOnce();
});

it("reports ready once only after an actual visible row, and never marks a hidden tab ready", async () => {
  const model = {};
  rememberDiffBuildStart(model, performance.now());
  const ui = render(
    <PanelActivityBoundary active={false}>
      <Probe model={model} />
    </PanelActivityBoundary>,
  );
  hit.mockImplementation(() => ui.getByTestId("line"));
  await act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  expect(invoke).not.toHaveBeenCalled();
  ui.rerender(
    <PanelActivityBoundary active>
      <Probe model={model} />
    </PanelActivityBoundary>,
  );
  await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  expect(invoke.mock.calls[0]?.[1]).toMatchObject({
    event: { diff_render: { outcome: "ready", size: "large" } },
  });
  ui.rerender(
    <PanelActivityBoundary active>
      <Probe model={model} />
    </PanelActivityBoundary>,
  );
  await act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  expect(invoke).toHaveBeenCalledOnce();
});

it("distinguishes an empty visible seat from paint-ready and cancels a retired model", async () => {
  hit.mockReturnValue(null);
  const model = {};
  rememberDiffBuildStart(model, performance.now());
  const ui = render(<Probe model={model} />);
  await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  expect(invoke.mock.calls[0]?.[1]).toMatchObject({
    event: { diff_render: { outcome: "not_painted" } },
  });
  invoke.mockClear();
  const retired = {};
  rememberDiffBuildStart(retired, performance.now());
  ui.rerender(<Probe model={retired} />);
  ui.unmount();
  await act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  expect(invoke).not.toHaveBeenCalled();
});
