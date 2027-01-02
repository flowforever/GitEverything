import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceToolbar } from "@/components/workspace-toolbar";
import { DetachedWindowChrome } from "@/features/review-windows/DetachedWindowChrome";

describe("DetachedWindowChrome", () => {
  it("places the real document controls in the only toolbar and keeps the dock action accessible", () => {
    const dock = vi.fn();
    const tool = vi.fn();
    function TestWindow({ moving }: { moving: boolean }) {
      const [host, setHost] = useState<HTMLDivElement | null>(null);
      return (
        <>
          <DetachedWindowChrome
            onToolbarHost={setHost}
            disabled={moving}
            inert={moving}
            onDock={dock}
          />
          <main>
            <WorkspaceToolbar host={host}>
              <button type="button" onClick={tool}>
                Changes
              </button>
            </WorkspaceToolbar>
            <p>Remote code</p>
          </main>
        </>
      );
    }
    const view = render(<TestWindow moving={false} />);
    const header = screen.getByRole("banner");
    const dockButton = within(header).getByRole("button", {
      name: "Move to Main Window",
    });
    expect(dockButton.textContent).toBe("");
    expect(dockButton).toHaveAttribute("title", "Move to Main Window");
    const changes = within(header).getByRole("button", { name: "Changes" });
    expect(within(screen.getByRole("main")).queryByRole("button")).toBeNull();
    expect(dockButton.closest("[data-tauri-drag-region]")).toBeNull();
    expect(
      header.querySelector(".detached-window-drag-region"),
    ).toHaveAttribute("data-tauri-drag-region");
    fireEvent.click(changes);
    fireEvent.click(dockButton);
    expect(tool).toHaveBeenCalledTimes(1);
    expect(dock).toHaveBeenCalledTimes(1);
    view.rerender(<TestWindow moving />);
    expect(dockButton).toBeDisabled();
    expect(changes.closest("[inert]")).not.toBeNull();
    fireEvent.click(dockButton);
    expect(dock).toHaveBeenCalledTimes(1);
  });
});

it("places the detached MR chat after the dock action and gates it while moving, without adding a Repo seat", () => {
  function TestWindow({
    moving,
    review,
  }: {
    moving: boolean;
    review: boolean;
  }) {
    const [host, setHost] = useState<HTMLDivElement | null>(null);
    return (
      <>
        <DetachedWindowChrome
          onToolbarHost={() => undefined}
          onReviewChatHost={review ? setHost : undefined}
          disabled={moving}
          inert={moving}
          onDock={() => undefined}
        />
        {review && (
          <WorkspaceToolbar host={host}>
            <button type="button">Expand MR chat</button>
          </WorkspaceToolbar>
        )}
      </>
    );
  }
  const view = render(<TestWindow moving={false} review />);
  const header = screen.getByRole("banner");
  const chat = within(header).getByRole("button", { name: "Expand MR chat" });
  const dock = within(header).getByRole("button", {
    name: "Move to Main Window",
  });
  expect(
    dock.compareDocumentPosition(chat) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(header.lastElementChild).toContainElement(chat);
  view.rerender(<TestWindow moving review />);
  expect(chat.closest("[inert]")).not.toBeNull();
  view.rerender(<TestWindow moving={false} review={false} />);
  expect(header.querySelector(".detached-window-review-chat-host")).toBeNull();
});

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => true,
}));

it("delegates detached toolbar blank hit regions to native drag and protects the dock and menu controls", async () => {
  function Harness() {
    const [host, setHost] = useState<HTMLDivElement | null>(null);
    return (
      <>
        <DetachedWindowChrome
          onToolbarHost={setHost}
          disabled={false}
          onDock={() => undefined}
        />
        <WorkspaceToolbar host={host}>
          <header>
            <div data-testid="detached-gap" />
            <button type="button">MR changes</button>
          </header>
        </WorkspaceToolbar>
      </>
    );
  }
  render(<Harness />);
  function marker(target: Element) {
    let result: string | null | undefined;
    const observe = (event: MouseEvent) => {
      const html = event
        .composedPath()
        .find((node): node is HTMLElement => node instanceof HTMLElement);
      result = html?.getAttribute("data-tauri-drag-region");
    };
    document.addEventListener("mousedown", observe, { once: true });
    fireEvent.mouseDown(target, { button: 0, detail: 1 });
    document.removeEventListener("mousedown", observe);
    return result;
  }
  const gap = screen.getByTestId("detached-gap");
  expect(marker(gap)).toBe("");
  expect(marker(screen.getByRole("button", { name: "MR changes" }))).toBe(
    "false",
  );
  expect(
    marker(screen.getByRole("button", { name: "Move to Main Window" })),
  ).toBe("false");
  await act(async () => {
    /* expire event-scoped native marker */
  });
  expect(gap).not.toHaveAttribute("data-tauri-drag-region");
});
