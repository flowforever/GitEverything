import { afterEach, describe, expect, it, vi } from "vitest";
import {
  prepareFileScrollTransition,
  takeFileScrollTransition,
} from "@/features/pulls/file-scroll-transition";
import { DEFAULT_DIFF_NAVIGATION } from "@/lib/settings/diff-navigation-profile";

function fixture() {
  const frame = document.createElement("div");
  frame.dataset.reviewPagedFrame = "";
  frame.innerHTML =
    '<div class="review-paged-sheet"><header class="review-continuous-file-header"><span id="file-id">old.ts</span></header><div class="review-paged-scroll"><p>old contents</p></div></div>';
  Object.defineProperties(frame, {
    clientHeight: { value: 468 },
    clientWidth: { value: 800 },
  });
  document.body.append(frame);
  const host = frame.querySelector<HTMLElement>(".review-paged-scroll")!;
  host.scrollTop = 200;
  host.scrollLeft = 12;
  return { frame, host };
}
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
describe("file scroll transitions", () => {
  it.each([1, -1] as const)(
    "moves opaque complete headers and bodies in direction %s, preserves scrolling and cleanup",
    (direction) => {
      const animations: {
        frames: Keyframe[];
        animation: {
          cancel: ReturnType<typeof vi.fn>;
          onfinish: (() => void) | null;
          startTime?: number;
        };
      }[] = [];
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      Object.defineProperty(HTMLElement.prototype, "animate", {
        configurable: true,
        value: vi.fn((frames: Keyframe[]) => {
          const animation = { cancel: vi.fn(), onfinish: null };
          animations.push({ frames, animation });
          return animation;
        }),
      });
      const { frame, host } = fixture();
      prepareFileScrollTransition(host, "new.ts", DEFAULT_DIFF_NAVIGATION);
      frame.querySelector("#file-id")!.textContent = "new.ts";
      host.firstElementChild!.textContent = "new contents";
      host.scrollTop = 0;
      const stop = takeFileScrollTransition(
        host,
        "new.ts",
        direction,
        DEFAULT_DIFF_NAVIGATION,
      );
      expect(stop).toBeTypeOf("function");
      const layer = frame.querySelector<HTMLElement>(
        ".review-file-transition-layer",
      )!;
      expect(layer.inert).toBe(true);
      expect(
        Array.from(layer.children).map(
          (e) => e.querySelector("header")?.textContent,
        ),
      ).toEqual(["old.ts", "new.ts"]);
      expect(animations.map((a) => a.frames)).toEqual([
        [
          { transform: `translateY(${direction * 468}px)` },
          { transform: "translateY(0px)" },
        ],
        [
          { transform: "translateY(0px)" },
          { transform: `translateY(${-direction * 468}px)` },
        ],
      ]);
      expect(frame.querySelectorAll("#file-id")).toHaveLength(1);
      expect(
        layer.children[0].querySelector<HTMLElement>(".review-paged-scroll")
          ?.scrollTop,
      ).toBe(200);
      host.scrollTop = 100;
      host.dispatchEvent(new Event("scroll"));
      expect(
        layer.children[1].querySelector<HTMLElement>(".review-paged-scroll")
          ?.scrollTop,
      ).toBe(100);
      stop?.();
      expect(frame.querySelector(".review-file-transition-layer")).toBeNull();
      expect(host.scrollTop).toBe(100);
      delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
      vi.unstubAllGlobals();
    },
  );
  it("skips animation if reduced motion, disabled or unrelated target", () => {
    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      value: vi.fn(),
    });
    const { frame, host } = fixture();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    prepareFileScrollTransition(host, "new.ts", DEFAULT_DIFF_NAVIGATION);
    expect(
      takeFileScrollTransition(host, "new.ts", 1, DEFAULT_DIFF_NAVIGATION),
    ).toBeUndefined();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    prepareFileScrollTransition(host, "new.ts", DEFAULT_DIFF_NAVIGATION);
    expect(
      takeFileScrollTransition(host, "other.ts", 1, DEFAULT_DIFF_NAVIGATION),
    ).toBeUndefined();
    expect(frame.querySelector(".review-file-transition-layer")).toBeNull();
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    vi.unstubAllGlobals();
  });
});

it("strips actual identity markers from visual snapshots without touching the live diff or unrelated token attributes", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    value: vi.fn(() => ({ cancel: vi.fn(), onfinish: null })),
  });
  const { frame, host } = fixture();
  const tokens = Array.from(
    { length: 80 },
    (_, i) => `<span data-token="${i}" class="syntax-token">token</span>`,
  ).join("");
  host.innerHTML = `<div data-review-flow-path="old.ts" data-flow-current="true" role="region" aria-label="Old code">${tokens}</div>`;
  const spy = vi.spyOn(Element.prototype, "removeAttribute");
  try {
    prepareFileScrollTransition(host, "new.ts", DEFAULT_DIFF_NAVIGATION);
    const stop = takeFileScrollTransition(
      host,
      "new.ts",
      1,
      DEFAULT_DIFF_NAVIGATION,
    );
    const layer = frame.querySelector<HTMLElement>(
      ".review-file-transition-layer",
    )!;
    expect(layer.inert).toBe(true);
    expect(layer.querySelectorAll("[data-token]")).toHaveLength(160);
    expect(
      layer.querySelector(
        "[data-review-flow-path],[data-flow-current],[role],[aria-label],#file-id",
      ),
    ).toBeNull();
    expect(host.querySelector("[data-review-flow-path]")).toHaveAttribute(
      "data-review-flow-path",
      "old.ts",
    );
    // 160 plain syntax spans retain their attributes without 15 attempted
    // removeAttribute calls each. Only markers present on actual clone nodes
    // are removed (plus fixed sheet setup).
    expect(spy.mock.calls.length).toBeLessThan(30);
    stop?.();
  } finally {
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    vi.unstubAllGlobals();
  }
});
