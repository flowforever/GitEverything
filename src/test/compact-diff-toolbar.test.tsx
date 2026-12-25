import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DiffFilePath } from "@/features/diff/DiffFilePath";
import { DiffFileViewToggle } from "@/features/diff/DiffFileViewToggle";
import { copyText } from "@/lib/clipboard";

vi.mock("@/lib/clipboard", () => ({ copyText: vi.fn(async () => true) }));

describe("compact diff toolbar", () => {
  it("exposes named icon-only file modes and preserves disabled reasons", () => {
    const select = vi.fn();
    render(
      <DiffFileViewToggle
        full={false}
        disabled={false}
        fullDisabled
        fullReason="Not available yet"
        onChange={select}
      />,
    );
    const group = screen.getByRole("group", { name: "File view" });
    const diff = within(group).getByRole("button", { name: "Diff" });
    const full = within(group).getByRole("button", { name: "Full file" });
    expect(diff).toHaveAttribute("aria-pressed", "true");
    expect(diff.textContent).toBe("");
    expect(full.textContent).toBe("");
    expect(full).toHaveAttribute("aria-disabled", "true");
    expect(full).toHaveAccessibleDescription("Not available yet");
    fireEvent.click(full);
    expect(select).not.toHaveBeenCalled();
  });

  it("copies the complete relative path without activating the parent", async () => {
    const path = "packages/example/src/a very long file name.ts";
    const parent = vi.fn();
    render(
      <div onClick={parent}>
        <DiffFilePath path={path} />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy file path" }));
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(path, "Path copied"),
    );
    expect(parent).not.toHaveBeenCalled();
  });
});
