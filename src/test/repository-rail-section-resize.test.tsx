// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenedFilesSection } from "@/components/opened-files";
import { useRailSectionPreferences } from "@/components/rail-section-resize";
import { CommitBox } from "@/features/commit/CommitBox";

vi.mock("@/features/commit/useCommitSubmit", async () => {
  const { useState } = await import("react");
  return {
    useCommitSubmit: () => {
      const [title, setCommitTitle] = useState("");
      const [body, setCommitBody] = useState("");
      return {
        title,
        body,
        coAuthors: [],
        setCommitTitle,
        setCommitBody,
        amending: false,
        stagedCount: 2,
        canCommit: true,
        commitLabel: "Commit (2) to main",
        doCommit: vi.fn(),
      };
    },
  };
});
vi.mock("@/features/commit/CoAuthorPicker", () => ({
  CoAuthorPicker: () => <span>Co-authors</span>,
}));
vi.mock("@/lib/hotkeys/hotkeys", () => ({
  useEffectiveBindings: () => new Map(),
}));
vi.mock("@/lib/hotkeys/useGenerateChord", () => ({
  useGenerateChordHint: () => "",
}));

const callbacks = new Set<() => void>();
let railHeight = 680;
let changesHeight = 520;
beforeEach(() => {
  callbacks.clear();
  useRailSectionPreferences.setState({ heights: {} });
  railHeight = 680;
  changesHeight = 520;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      notify: () => void;
      constructor(callback: () => void) {
        this.notify = callback;
        callbacks.add(callback);
      }
      observe() {
        /* Test fixture broadcasts size updates manually. */
      }
      disconnect() {
        callbacks.delete(this.notify);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      if (this.classList.contains("ge-rail-content")) return railHeight;
      if (this.hasAttribute("data-repository-changes-panel"))
        return changesHeight;
      const height = Number.parseFloat(this.style.height);
      const max = Number.parseFloat(this.style.maxHeight);
      return Math.min(
        Number.isFinite(height)
          ? height
          : this.querySelector("textarea")
            ? 260
            : 144,
        Number.isFinite(max) ? max : Infinity,
      );
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function mount(resizable = true, repoPath = "/synthetic/repo") {
  return render(
    <div className="ge-rail-content">
      <div data-repository-changes-panel="">
        <OpenedFilesSection
          resizable={resizable}
          resizeRepoPath={repoPath}
          model={{
            paths: Array.from({ length: 10 }, (_, i) => `src/f${i}.ts`),
            current: null,
            onSelect: vi.fn(),
            onClose: vi.fn(),
          }}
        />
      </div>
      <CommitBox repoPath={repoPath} resizable={resizable} />
    </div>,
  );
}
function bodyFor(handle: HTMLElement) {
  const el = document.getElementById(
    handle.getAttribute("aria-controls") ?? "",
  );
  if (!el) throw new Error("No controlled scroll region");
  return el;
}
function pointer(handle: HTMLElement, kind: string, y: number) {
  fireEvent(
    handle,
    Object.assign(
      new MouseEvent(kind, {
        bubbles: true,
        clientX: 15,
        clientY: y,
        button: 0,
      }),
      { pointerId: 1, isPrimary: true },
    ),
  );
}
const openedHandle = () =>
  screen.getByRole("separator", { name: "Resize Opened Files" });
const commitHandle = () =>
  screen.getByRole("separator", { name: "Resize Commit form" });
describe("repository collapsible rail resizing", () => {
  it("drags vertically in both directions and leaves the controls and other disclosure intact", () => {
    mount();
    const handle = openedHandle();
    expect(handle).toHaveAttribute("aria-orientation", "horizontal");
    const body = bodyFor(handle);
    expect(body).toHaveClass("overflow-y-auto");
    pointer(handle, "pointerdown", 400);
    pointer(handle, "pointermove", 320);
    pointer(handle, "pointerup", 320);
    expect(body.style.height).toBe("224px");
    pointer(handle, "pointerdown", 320);
    pointer(handle, "pointermove", 390);
    pointer(handle, "pointerup", 390);
    expect(body.style.height).toBe("154px");
    expect(screen.getByRole("button", { name: "Commit" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(document.body.style.userSelect).not.toBe("none");
  });
  it("restores the chosen size after collapse and clamps without discarding preference on narrow windows", () => {
    mount();
    fireEvent.keyDown(openedHandle(), { key: "ArrowUp", shiftKey: true });
    const preferred = bodyFor(openedHandle()).style.height;
    expect(preferred).toBe("176px");
    fireEvent.keyDown(openedHandle(), { key: "ArrowRight" });
    expect(bodyFor(openedHandle()).style.height).toBe(preferred);
    fireEvent.click(screen.getByRole("button", { name: /Opened Files/ }));
    expect(
      screen.queryByRole("separator", { name: "Resize Opened Files" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Opened Files/ }));
    expect(bodyFor(openedHandle()).style.height).toBe(preferred);
    changesHeight = 245;
    act(() => {
      for (const cb of callbacks) cb();
    });
    expect(bodyFor(openedHandle()).style.height).toBe("25px");
    changesHeight = 520;
    act(() => {
      for (const cb of callbacks) cb();
    });
    expect(bodyFor(openedHandle()).style.height).toBe(preferred);
  });
  it("resizes the actual commit form independently, retains drafts and normal collapse", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    const form = bodyFor(commitHandle());
    expect(form).toHaveClass("overflow-y-auto");
    fireEvent.change(screen.getByPlaceholderText("Commit title"), {
      target: { value: "Keep draft" },
    });
    fireEvent.keyDown(commitHandle(), { key: "ArrowUp" });
    expect(form.style.height).toBe("268px");
    expect(bodyFor(openedHandle()).style.height).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    expect(
      screen.queryByRole("separator", { name: "Resize Commit form" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    expect(bodyFor(commitHandle()).style.height).toBe("268px");
    expect(screen.getByPlaceholderText("Commit title")).toHaveValue(
      "Keep draft",
    );
  });
  it("keeps distinct heights over repository and review remounts, including narrow-window clamping", () => {
    const a = mount(true, "/synthetic/repo-a");
    fireEvent.keyDown(openedHandle(), { key: "ArrowUp", shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    fireEvent.keyDown(commitHandle(), { key: "ArrowUp" });
    expect(bodyFor(openedHandle()).style.height).toBe("176px");
    expect(bodyFor(commitHandle()).style.height).toBe("268px");
    a.unmount();
    const b = mount(true, "/synthetic/repo-b");
    expect(bodyFor(openedHandle()).style.height).toBe("");
    fireEvent.keyDown(openedHandle(), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    expect(bodyFor(commitHandle()).style.height).toBe("");
    fireEvent.keyDown(commitHandle(), { key: "ArrowDown" });
    expect(bodyFor(openedHandle()).style.height).toBe("136px");
    expect(bodyFor(commitHandle()).style.height).toBe("252px");
    b.unmount();
    changesHeight = 245;
    railHeight = 400;
    const aAgain = mount(true, "/synthetic/repo-a");
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    expect(bodyFor(openedHandle()).style.height).toBe("25px");
    expect(bodyFor(commitHandle()).style.height).toBe("80px");
    // Review temporarily unmounts the repository. Its size is not a resize.
    aAgain.unmount();
    changesHeight = 520;
    railHeight = 680;
    const restoredA = mount(true, "/synthetic/repo-a");
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    expect(bodyFor(openedHandle()).style.height).toBe("176px");
    expect(bodyFor(commitHandle()).style.height).toBe("268px");
    restoredA.unmount();
    mount(true, "/synthetic/repo-b");
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    expect(bodyFor(openedHandle()).style.height).toBe("136px");
    expect(bodyFor(commitHandle()).style.height).toBe("252px");
  });
  it("does not change other consumers of Opened Files or standalone CommitBox", () => {
    mount(false);
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    expect(screen.queryByRole("separator")).toBeNull();
    expect(
      screen.getByRole("list", { name: "Opened Files" }).parentElement,
    ).toHaveClass("max-h-[144px]");
  });
});
