// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ConfirmDialog } from "@/components/confirm-dialog";

it("GE-CONTRACT-NAT008 native-independent dialog names, described reason, keyboard containment and cancel never act", async () => {
  const confirm = vi.fn();
  const cancel = vi.fn();
  const user = userEvent.setup();
  const dialogProps = {
    open: true,
    title: "Discard fixture change",
    body: "Only the selected fixture file will be discarded.",
    confirmLabel: "Discard",
    heldReason: "Unavailable while the target is stale",
    onConfirm: confirm,
    onCancel: cancel,
  };
  const view = render(<ConfirmDialog {...dialogProps} />);
  const dialog = screen.getByRole("dialog", { name: dialogProps.title });
  expect(dialog).toHaveAccessibleDescription(dialogProps.body);
  const action = within(dialog).getByRole("button", { name: "Discard" });
  expect(action).toHaveAttribute("aria-disabled", "true");
  await waitFor(() =>
    expect(dialog).toContainElement(document.activeElement as HTMLElement),
  );
  for (let i = 0; i < 6; i++) {
    await user.tab();
    await waitFor(() =>
      expect(dialog).toContainElement(document.activeElement as HTMLElement),
    );
  }
  await user.click(action);
  expect(confirm).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(confirm).not.toHaveBeenCalled();
  view.unmount();
});
