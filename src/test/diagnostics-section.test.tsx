// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiagnosticsSection } from "@/features/settings/DiagnosticsSection";
import {
  type NavigationDiagnostic,
  recordDiagnostic,
  recordMarkdownImageDiagnostic,
  recordMarkdownPreviewDiagnostic,
  recordNavigationDiagnostic,
} from "@/lib/diagnostics";

const { invoke, isTauri, writeClipboard } = vi.hoisted(() => ({
  invoke: vi.fn(),
  isTauri: vi.fn(),
  writeClipboard: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri }));
vi.mock("@/lib/clipboard", () => ({ writeClipboard }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  invoke.mockReset();
  isTauri.mockReset();
  writeClipboard.mockReset();
});

describe("local diagnostic reports", () => {
  it("generates the last two hours locally and copies or saves exactly the preview", async () => {
    isTauri.mockReturnValue(true);
    const now = Date.parse("2026-12-10T16:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(now);
    const report =
      "GitEverything diagnostic report\n2026-12-10T15:58:00Z updater.check_failed";
    invoke.mockResolvedValueOnce(report).mockResolvedValueOnce(true);
    const user = userEvent.setup();
    render(<DiagnosticsSection />);
    expect(invoke).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Generate log report" }),
    );
    expect(invoke).toHaveBeenCalledWith("create_diagnostic_report", {
      startMs: now - 7_200_000,
      endMs: now,
    });
    expect(
      await screen.findByRole("textbox", { name: "Diagnostic report preview" }),
    ).toHaveValue(report);
    await user.click(screen.getByRole("button", { name: "Copy report" }));
    expect(writeClipboard).toHaveBeenCalledWith(report);
    await user.click(screen.getByRole("button", { name: "Save as .txt" }));
    expect(invoke).toHaveBeenLastCalledWith("save_diagnostic_report", {
      report,
    });
    expect(await screen.findByText("Report saved.")).toBeVisible();
    await user.click(screen.getByRole("radio", { name: "Last 24 hours" }));
    expect(
      screen.queryByRole("textbox", { name: "Diagnostic report preview" }),
    ).toBeNull();
  });

  it("uses the latest rolling day and validates a custom range before reading logs", async () => {
    isTauri.mockReturnValue(true);
    const now = new Date(2026, 11, 11, 12).getTime();
    vi.spyOn(Date, "now").mockReturnValue(now);
    invoke.mockResolvedValue("Local report");
    const user = userEvent.setup();
    render(<DiagnosticsSection />);
    const generate = screen.getByRole("button", {
      name: "Generate log report",
    });
    await user.click(screen.getByRole("radio", { name: "Last 24 hours" }));
    await user.click(generate);
    expect(invoke).toHaveBeenLastCalledWith("create_diagnostic_report", {
      startMs: now - 86_400_000,
      endMs: now,
    });
    await screen.findByRole("textbox", { name: "Diagnostic report preview" });
    await user.click(screen.getByRole("radio", { name: "Custom range" }));
    const from = screen.getByLabelText("From (local time)");
    const to = screen.getByLabelText("To (local time)");
    fireEvent.change(from, { target: { value: "2026-12-11T09:00" } });
    fireEvent.change(to, { target: { value: "2026-12-11T08:00" } });
    await user.click(generate);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Choose a valid range",
    );
    expect(invoke).toHaveBeenCalledTimes(1);
    fireEvent.change(to, { target: { value: "2026-12-11T10:00" } });
    await user.click(generate);
    expect(invoke).toHaveBeenLastCalledWith("create_diagnostic_report", {
      startMs: new Date(2026, 11, 11, 9).getTime(),
      endMs: new Date(2026, 11, 11, 10).getTime(),
    });
  });

  it("rejects expired and future diagnostic ranges without reading sharing or retaining a prior preview", async () => {
    isTauri.mockReturnValue(true);
    const now = new Date(2026, 11, 11, 12).getTime();
    vi.spyOn(Date, "now").mockReturnValue(now);
    invoke.mockResolvedValue("Local report");
    const user = userEvent.setup();
    render(<DiagnosticsSection />);
    const generate = screen.getByRole("button", {
      name: "Generate log report",
    });
    await user.click(generate);
    expect(
      await screen.findByRole("textbox", { name: "Diagnostic report preview" }),
    ).toHaveValue("Local report");
    await user.click(screen.getByRole("radio", { name: "Custom range" }));
    const from = screen.getByLabelText("From (local time)");
    const to = screen.getByLabelText("To (local time)");
    for (const [start, end] of [
      ["2026-10-01T00:00", "2026-10-02T00:00"],
      ["2026-12-11T11:00", "2026-12-11T13:00"],
    ]) {
      fireEvent.change(from, { target: { value: start } });
      fireEvent.change(to, { target: { value: end } });
      await user.click(generate);
      expect(screen.getByRole("status")).toHaveTextContent(
        "Choose a valid range",
      );
      expect(
        screen.queryByRole("textbox", { name: "Diagnostic report preview" }),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: "Copy report" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Save as .txt" })).toBeNull();
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(writeClipboard).not.toHaveBeenCalled();
    }
    fireEvent.change(from, { target: { value: "2026-12-11T09:00" } });
    fireEvent.change(to, { target: { value: "2026-12-11T10:00" } });
    await user.click(generate);
    expect(
      await screen.findByRole("textbox", { name: "Diagnostic report preview" }),
    ).toHaveValue("Local report");
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenLastCalledWith("create_diagnostic_report", {
      startMs: new Date(2026, 11, 11, 9).getTime(),
      endMs: new Date(2026, 11, 11, 10).getTime(),
    });
  });

  it("diagnostic backend failure stays private and retry shares only explicit exact preview with save cancellation", async () => {
    isTauri.mockReturnValue(true);
    const canary = "SYNTHETIC_PRIVATE_DIAGNOSTICS_TOKEN";
    const report = "GitEverything diagnostic report\nsynthetic event";
    invoke
      .mockResolvedValueOnce(report)
      .mockRejectedValueOnce(new Error(canary))
      .mockResolvedValueOnce(report)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const user = userEvent.setup();
    render(<DiagnosticsSection />);
    const generate = screen.getByRole("button", {
      name: "Generate log report",
    });
    expect(screen.getByText(/Nothing is uploaded automatically/)).toBeVisible();
    await user.click(generate);
    expect(
      await screen.findByRole("textbox", { name: "Diagnostic report preview" }),
    ).toHaveValue(report);
    expect(writeClipboard).not.toHaveBeenCalled();
    await user.click(generate);
    expect(
      await screen.findByText("Could not generate the local report."),
    ).toBeVisible();
    expect(document.body.textContent).not.toContain(canary);
    expect(
      screen.queryByRole("textbox", { name: "Diagnostic report preview" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy report" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save as .txt" })).toBeNull();
    expect(writeClipboard).not.toHaveBeenCalled();
    await user.click(generate);
    const preview = await screen.findByRole("textbox", {
      name: "Diagnostic report preview",
    });
    expect(preview).toHaveValue(report);
    expect(preview).toHaveAttribute("readonly");
    expect(writeClipboard).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save as .txt" }));
    expect(screen.queryByText("Report saved.")).toBeNull();
    expect(invoke).toHaveBeenLastCalledWith("save_diagnostic_report", {
      report,
    });
    await user.click(screen.getByRole("button", { name: "Save as .txt" }));
    expect(await screen.findByText("Report saved.")).toBeVisible();
    expect(invoke).toHaveBeenLastCalledWith("save_diagnostic_report", {
      report,
    });
    await user.click(screen.getByRole("button", { name: "Copy report" }));
    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith(report);
  });

  it("does not record in browser mode and exposes only a fixed event code on desktop", () => {
    isTauri.mockReturnValue(false);
    render(<DiagnosticsSection />);
    expect(screen.queryByText("Diagnostic logs")).toBeNull();
    recordDiagnostic("ui_error");
    expect(invoke).not.toHaveBeenCalled();
    isTauri.mockReturnValue(true);
    invoke.mockResolvedValue(undefined);
    recordDiagnostic("ui_error");
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenLastCalledWith("record_diagnostic_event", {
      event: "ui_error",
    });
  });
  it("records only allowlisted navigation stages and bounded counters", () => {
    const request = {
      mode: "definition",
      stage: "result",
      outcome: "failed",
      reason: "file_limit",
      elapsedMs: 950.9,
      reads: 49,
      manifests: 3,
      chars: 1_250_400,
      rounds: 10,
      targets: 0,
      path: "/private/repository/source.ts",
      error: "Private error details",
    } as const;
    isTauri.mockReturnValue(false);
    recordNavigationDiagnostic(request);
    expect(invoke).not.toHaveBeenCalled();
    isTauri.mockReturnValue(true);
    invoke.mockResolvedValue(undefined);
    recordNavigationDiagnostic(request);
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenLastCalledWith("record_diagnostic_event", {
      event: {
        navigation: {
          mode: "definition",
          stage: "result",
          outcome: "failed",
          reason: "file_limit",
          elapsed_ms: 950,
          reads: 49,
          manifests: 3,
          chars: 1_250_400,
          rounds: 10,
          targets: 0,
        },
      },
    });
    expect(JSON.stringify(invoke.mock.calls)).not.toContain("Private");
    expect(JSON.stringify(invoke.mock.calls)).not.toContain("/private/");
  });

  it("omits non-finite metrics, bounds numeric values, and refuses unrecognized codes", () => {
    isTauri.mockReturnValue(true);
    invoke.mockResolvedValue(undefined);
    recordNavigationDiagnostic({
      mode: "references",
      stage: "api_listing",
      outcome: "success",
      elapsedMs: 1_000_000_000,
      reads: -5,
      chars: Number.POSITIVE_INFINITY,
      targets: 100_000,
    });
    expect(JSON.parse(JSON.stringify(invoke.mock.calls[0][1]))).toEqual({
      event: {
        navigation: {
          mode: "references",
          stage: "api_listing",
          outcome: "success",
          elapsed_ms: 3_600_000,
          reads: 0,
          targets: 16_384,
        },
      },
    });
    recordNavigationDiagnostic({
      mode: "definition",
      stage: "result",
      outcome: "failed",
      reason: "arbitrary error text",
    } as unknown as NavigationDiagnostic);
    expect(invoke).toHaveBeenCalledOnce();
  });
});

it("records bounded aggregate image loading stages without attachment URLs", () => {
  isTauri.mockReturnValue(true);
  invoke.mockResolvedValue(undefined);
  recordMarkdownImageDiagnostic("result", 3_999_999, 40_000, 2);
  expect(invoke).toHaveBeenCalledWith("record_diagnostic_event", {
    event: {
      markdown_image: {
        stage: "result",
        elapsed_ms: 3_600_000,
        total: 16_384,
        loaded: 2,
      },
    },
  });
});

it("records only allowlisted Markdown preview outcomes", () => {
  isTauri.mockReturnValue(true);
  invoke.mockResolvedValue(undefined);
  recordMarkdownPreviewDiagnostic("read", "diff", "failed");
  expect(invoke).toHaveBeenCalledWith("record_diagnostic_event", {
    event: {
      markdown_preview: { stage: "read", mode: "diff", outcome: "failed" },
    },
  });
});
