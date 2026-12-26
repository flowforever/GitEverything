import { render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GlassSelection,
  selectionSeat,
  useGlassRouteFade,
} from "@/components/glass-motion";

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x,
    y,
    width,
    height,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({ x, y, width, height }),
  };
}

afterEach(() => vi.restoreAllMocks());
describe("glass material geometry", () => {
  it("clips a selected seat to the scrolling rail and preserves chrome zoom", () => {
    const host = document.createElement("div");
    const rail = document.createElement("div");
    const tab = document.createElement("button");
    rail.style.overflowX = "hidden";
    rail.style.overflowY = "visible";
    host.append(rail);
    rail.append(tab);
    document.body.append(host);
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue(
      rect(10, 20, 200, 100),
    );
    Object.defineProperty(host, "offsetWidth", { value: 100 });
    vi.spyOn(rail, "getBoundingClientRect").mockReturnValue(
      rect(30, 20, 160, 100),
    );
    vi.spyOn(tab, "getBoundingClientRect").mockReturnValue(
      rect(0, 40, 100, 40),
    );
    expect(selectionSeat(host, tab)).toEqual({
      x: 10,
      y: 10,
      width: 35,
      height: 20,
    });
    host.remove();
  });
  it("keeps a single decorative layer, real labels and focus; no duplicate controls", () => {
    const original = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return this.matches("[data-glass-group]")
          ? rect(0, 0, 180, 32)
          : this.matches("button")
            ? rect(this.textContent === "One" ? 0 : 55, 0, 50, 32)
            : original.call(this);
      },
    );
    function Group({ selected }: { selected: string }) {
      return (
        <div data-glass-group="test">
          <GlassSelection
            selector='[aria-selected="true"]'
            selection={selected}
          />
          {["One", "Two"].map((name) => (
            <button key={name} type="button" aria-selected={selected === name}>
              {name}
            </button>
          ))}
        </div>
      );
    }
    const { container, rerender, getByText } = render(<Group selected="One" />);
    const layer = container.querySelector<HTMLElement>(
      "[data-glass-selection]",
    );
    expect(layer?.hidden).toBe(false);
    expect(layer?.getAttribute("aria-hidden")).toBe("true");
    expect(layer?.style.getPropertyValue("--glass-x")).toBe("0px");
    const second = getByText("Two");
    second.focus();
    rerender(<Group selected="Two" />);
    expect(container.querySelector("[data-glass-selection]")).toBe(layer);
    expect(layer?.style.getPropertyValue("--glass-x")).toBe("55px");
    expect(container.querySelectorAll("button")).toHaveLength(2);
    expect(document.activeElement).toBe(second);
  });
  it("fades only the existing content node after navigation and cancels a superseded animation", () => {
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel }));
    function Route({ route }: { route: string }) {
      const ref = useRef<HTMLDivElement>(null);
      useGlassRouteFade(ref, route);
      return (
        <div ref={ref}>
          <input defaultValue="retained" />
        </div>
      );
    }
    const { container, rerender } = render(<Route route="one" />);
    const pane = container.firstElementChild!;
    Object.defineProperty(pane, "animate", { value: animate });
    const input = container.querySelector("input")!;
    input.value = "typed";
    rerender(<Route route="two" />);
    expect(animate).toHaveBeenCalledWith([{ opacity: 0.94 }, { opacity: 1 }], {
      duration: 100,
      easing: "ease-out",
    });
    expect(container.firstElementChild).toBe(pane);
    expect(container.querySelector("input")?.value).toBe("typed");
    rerender(<Route route="three" />);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
  it("does not animate routed content when reduced motion is requested", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: () => true,
    }));
    const animate = vi.fn();
    function Route({ route }: { route: string }) {
      const ref = useRef<HTMLDivElement>(null);
      useGlassRouteFade(ref, route);
      return <div ref={ref}>Content</div>;
    }
    const { container, rerender } = render(<Route route="one" />);
    Object.defineProperty(container.firstElementChild!, "animate", {
      value: animate,
    });
    rerender(<Route route="two" />);
    expect(animate).not.toHaveBeenCalled();
  });
});
