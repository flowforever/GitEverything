import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useCloseReviewTabAction } from "@/lib/hotkeys/close-review-tab";
import {
  dispatchAction,
  useHotkeyAction,
  useHotkeysListener,
} from "@/lib/hotkeys/hotkeys";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

function Host({
  close,
  modalOpen = false,
}: {
  close: (() => void) | null;
  modalOpen?: boolean;
}) {
  useHotkeysListener();
  useCloseReviewTabAction(close, !modalOpen);
  return <textarea aria-label="Review draft" />;
}

function setup(
  close: (() => void) | null,
  hotkeys: Record<string, string | null> = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(settingsKeys.settings, { ...DEFAULT_SETTINGS, hotkeys });
  const app = (onClose: (() => void) | null, modalOpen?: boolean) => (
    <QueryClientProvider client={client}>
      <Host close={onClose} modalOpen={modalOpen} />
    </QueryClientProvider>
  );
  const view = render(app(close));
  return {
    draft: view.getByLabelText("Review draft"),
    update: (onClose: (() => void) | null, modalOpen?: boolean) =>
      view.rerender(app(onClose, modalOpen)),
  };
}

function press(target: EventTarget, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    key: "w",
    code: "KeyW",
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => void target.dispatchEvent(event));
  return event;
}

describe("Close Review tab shortcut", () => {
  it.each([{ metaKey: true }, { ctrlKey: true }])(
    "closes the selected Review with %o, even from its draft editor",
    (modifier) => {
      const close = vi.fn();
      const { draft } = setup(close);
      draft.focus();
      expect(press(draft, modifier).defaultPrevented).toBe(true);
      expect(close).toHaveBeenCalledTimes(1);
    },
  );

  it("consumes the chord without closing My Works or Repositories", () => {
    setup(null);
    expect(press(window, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(dispatchAction("work-close-review")).toBe(false);
  });

  it("never closes a second Review on key repeat or while a dialog is open", () => {
    const close = vi.fn();
    const { update } = setup(close);
    press(window, { ctrlKey: true });
    const closeNext = vi.fn();
    update(closeNext);
    expect(
      press(window, { ctrlKey: true, repeat: true }).defaultPrevented,
    ).toBe(true);
    expect(closeNext).not.toHaveBeenCalled();
    update(closeNext, true);
    expect(press(window, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(closeNext).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("honors the configured replacement instead of the default chord", () => {
    const close = vi.fn();
    setup(close, { "work-close-review": "mod+shift+w" });
    expect(press(window, { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(
      press(window, { ctrlKey: true, shiftKey: true }).defaultPrevented,
    ).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("Close work tab while a shared modal owns focus", () => {
  it.each([
    ["Ctrl+W", { ctrlKey: true }, "work-close-review", {}],
    ["Cmd+W", { metaKey: true }, "work-close-review", {}],
    [
      "configured Close work tab",
      { ctrlKey: true, shiftKey: true },
      "work-close-document",
      { "work-close-document": "mod+shift+w" },
    ],
  ] as const)(
    "consumes %s in a modal and restores the underlying action after Escape",
    async (_label, modifier, action, hotkeys) => {
      const close = vi.fn();
      const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity } },
      });
      client.setQueryData(settingsKeys.settings, {
        ...DEFAULT_SETTINGS,
        hotkeys,
      });
      function DialogHost() {
        const [open, setOpen] = useState(false);
        useHotkeysListener();
        useHotkeyAction(action, close);
        return (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger>Open extension actions</DialogTrigger>
            <textarea
              aria-label="Private draft"
              defaultValue="unsaved synthetic draft"
            />
            <DialogContent>
              <DialogTitle>Extension actions</DialogTitle>
              <button>Refresh actions</button>
            </DialogContent>
          </Dialog>
        );
      }
      const user = userEvent.setup();
      render(
        <QueryClientProvider client={client}>
          <DialogHost />
        </QueryClientProvider>,
      );
      const trigger = screen.getByRole("button", {
        name: "Open extension actions",
      });
      await user.click(trigger);
      const button = await screen.findByRole("button", {
        name: "Refresh actions",
      });
      button.focus();
      expect(button).toHaveFocus();
      expect(press(button, modifier).defaultPrevented).toBe(true);
      expect(close).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Private draft")).toHaveValue(
        "unsaved synthetic draft",
      );
      await user.keyboard("{Escape}");
      await waitFor(() =>
        expect(
          screen.queryByRole("dialog", { name: "Extension actions" }),
        ).toBeNull(),
      );
      expect(trigger).toHaveFocus();
      expect(press(trigger, modifier).defaultPrevented).toBe(true);
      expect(close).toHaveBeenCalledTimes(1);
    },
  );
});
