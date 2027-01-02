// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COLOR_LIGHT_THEMES,
  commitTheme,
  DARK_THEMES,
  initTheme,
  LIGHT_THEMES,
  nextTheme,
  selectTheme,
  THEME_ORDER,
  type ThemePreferences,
  type ThemeSetting,
} from "@/lib/theme";

const scheme = vi.hoisted(() => ({
  matches: false,
  listener: null as null | (() => void),
  addEventListener(_event: string, listener: () => void) {
    scheme.listener = listener;
  },
}));
vi.mock("@/lib/use-is-dark", () => ({ darkQuery: scheme }));

const defaults: ThemePreferences = {
  theme: "system",
  lightTheme: "apple-neutral-light",
  darkTheme: "apple-neutral-dark",
};

function osDark(value: boolean) {
  scheme.matches = value;
  scheme.listener?.();
}

describe("GitEverything themes", () => {
  beforeEach(() => {
    scheme.matches = false;
    scheme.listener = null;
    localStorage.clear();
  });
  afterEach(() => {
    commitTheme(defaults);
    localStorage.clear();
    vi.unstubAllEnvs();
  });

  it("lists eleven light and eleven dark presets without retired white workspace choices", () => {
    expect(COLOR_LIGHT_THEMES).toHaveLength(11);
    expect(LIGHT_THEMES).toHaveLength(11);
    expect(DARK_THEMES).toHaveLength(11);
    expect(new Set(THEME_ORDER).size).toBe(23);
    expect(nextTheme("ink-gray-dark")).toBe("system");
  });

  it("does not propagate a tinted theme into repository rails or toolbars", () => {
    const appCss = readFileSync("src/App.css", "utf8");
    const repoView = readFileSync(
      "src/features/repository/RepositoryView.tsx",
      "utf8",
    );
    expect(appCss).not.toContain("--background: var(--sidebar)");
    expect(appCss).not.toContain("background-color: var(--sidebar)");
    expect(appCss).toContain("--ge-rail-base: color-mix");
    expect(appCss).not.toContain(".repo-workbench-split > aside");
    expect(repoView).toContain(
      "const canResize = !detailOnly && !fullPanel && !listOnly && !sidebarCollapsed;",
    );
    expect(repoView).toContain(
      'data-repository-split-rail={canResize ? "" : undefined}',
    );
  });

  it("changes only the chosen family and does not overwrite either on Follow system", () => {
    const light = selectTheme(defaults, "warm-paper");
    const dark = selectTheme(light, "deep-ocean");
    const follow = selectTheme(dark, "system");
    expect(follow).toEqual({
      theme: "system",
      lightTheme: "warm-paper",
      darkTheme: "deep-ocean",
    });
    expect(selectTheme(follow, "sage")).toEqual({
      theme: "sage",
      lightTheme: "sage",
      darkTheme: "deep-ocean",
    });
  });

  it("follows the OS using each remembered palette on startup and on changes", () => {
    initTheme();
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("apple-neutral-light");
    expect(root.style.getPropertyValue("--primary")).toBe("#41454A");
    expect(root.hasAttribute("data-ge-bundled-glass")).toBe(true);
    osDark(true);
    expect(root.dataset.theme).toBe("apple-neutral-dark");
    expect(root.style.getPropertyValue("--primary")).toBe("#D4D7DA");
    expect(root.classList.contains("dark")).toBe(true);
    commitTheme({
      theme: "system",
      lightTheme: "warm-paper",
      darkTheme: "deep-ocean",
    });
    expect(root.dataset.theme).toBe("deep-ocean");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.style.getPropertyValue("--background")).toBe("");
    expect(root.style.getPropertyValue("--border")).toBe("");
    expect(root.style.getPropertyValue("--primary")).toBe("#9BC9F8");
    osDark(false);
    expect(root.dataset.theme).toBe("warm-paper");
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.style.getPropertyValue("--background")).toBe("");
    expect(root.style.getPropertyValue("--primary")).toBe("#86501E");
    initTheme();
    osDark(true);
    expect(root.dataset.theme).toBe("deep-ocean");
  });

  it("preserves legacy Slate and removes custom tokens when returning to a built-in", () => {
    localStorage.setItem("gd-theme", "slate");
    initTheme();
    const root = document.documentElement;
    expect(root.classList.contains("slate")).toBe(true);
    expect(root.classList.contains("dark")).toBe(true);
    commitTheme(selectTheme(defaults, "sage"));
    expect(root.classList.contains("slate")).toBe(false);
    expect(root.style.getPropertyValue("--background")).toBe("");
    expect(root.style.getPropertyValue("--primary")).toBe("#35634A");
    commitTheme(selectTheme(defaults, "light"));
    expect(root.style.getPropertyValue("--background")).toBe("");
  });

  it("shares Classic White surfaces and changes only first-group accent tokens", () => {
    const root = document.documentElement;
    const accents = [
      "#41454A",
      "",
      "#86501E",
      "#225D95",
      "#35634A",
      "#6D4691",
      "#087367",
      "#4846B3",
      "#855700",
      "#9A315D",
      "#45515E",
    ];
    for (const [i, theme] of COLOR_LIGHT_THEMES.entries()) {
      commitTheme(selectTheme(defaults, theme));
      for (const token of [
        "--workbench-base",
        "--background",
        "--sidebar",
        "--border",
        "--destructive",
        "--success",
      ]) {
        expect(root.style.getPropertyValue(token), `${theme} ${token}`).toBe(
          "",
        );
      }
      expect(root.style.getPropertyValue("--primary")).toBe(accents[i]);
      expect(root.style.getPropertyValue("--sidebar-primary")).toBe(accents[i]);
      expect(root.hasAttribute("data-white-workspace")).toBe(false);
    }
  });

  it("migrates every retired white workspace ID before paint and preserves remembered dark choices", () => {
    const root = document.documentElement;
    for (const current of COLOR_LIGHT_THEMES.filter(
      (t) => t !== "apple-neutral-light",
    )) {
      const old = current + "-white";
      localStorage.setItem("gd-theme", old);
      initTheme();
      expect(root.dataset.theme).toBe(current);
      expect(root.hasAttribute("data-white-workspace")).toBe(false);
      expect(JSON.parse(localStorage.getItem("gd-theme") ?? "{}")).toEqual({
        theme: current,
        lightTheme: current,
        darkTheme: "apple-neutral-dark",
      });
      localStorage.setItem(
        "gd-theme",
        JSON.stringify({
          theme: old,
          lightTheme: "light",
          darkTheme: "deep-ocean",
        }),
      );
      initTheme();
      expect(root.dataset.theme).toBe(current);
      expect(JSON.parse(localStorage.getItem("gd-theme") ?? "{}")).toEqual({
        theme: current,
        lightTheme: current,
        darkTheme: "deep-ocean",
      });
      commitTheme({
        theme: "system",
        lightTheme: old as ThemePreferences["lightTheme"],
        darkTheme: "deep-ocean",
      });
      expect(root.dataset.theme).toBe(current);
      osDark(true);
      expect(root.dataset.theme).toBe("deep-ocean");
      osDark(false);
      expect(root.dataset.theme).toBe(current);
      expect(root.style.getPropertyValue("--sidebar")).toBe("");
      expect(THEME_ORDER).not.toContain(old);
    }
    // Similar strings are not migration aliases; existing invalid fallback holds.
    commitTheme({
      theme: "unknown-white" as ThemeSetting,
      lightTheme: "sage",
      darkTheme: "deep-ocean",
    });
    expect(root.dataset.theme).toBe("sage");
  });

  it("shares neutral dark workspace surfaces and retains every accent identity", () => {
    const root = document.documentElement;
    const expected = [
      ["#302724", "#E8C29A"],
      ["#172E43", "#9BC9F8"],
      ["#30243C", "#C4ABF4"],
      ["#1C3430", "#6CD7C0"],
      ["#2B2E4E", "#B2AEFF"],
      ["#3B2E1C", "#FFC971"],
      ["#3B2936", "#FF9AC8"],
      ["#2B3137", "#C0CEDD"],
    ];
    for (const [i, theme] of DARK_THEMES.slice(3).entries()) {
      commitTheme(selectTheme(defaults, theme));
      expect(root.classList.contains("dark")).toBe(true);
      expect(root.hasAttribute("data-dark-accent-workspace")).toBe(true);
      expect(root.style.getPropertyValue("--sidebar")).toBe(expected[i][0]);
      expect(root.style.getPropertyValue("--primary")).toBe(expected[i][1]);
      expect(root.style.getPropertyValue("--primary-foreground")).toBe(
        "#13181D",
      );
      for (const token of [
        "--background",
        "--foreground",
        "--card",
        "--popover",
        "--workbench-base",
        "--workbench-rail",
        "--secondary",
        "--muted",
        "--border",
        "--input",
        "--destructive",
        "--success",
      ]) {
        expect(root.style.getPropertyValue(token), `${theme} ${token}`).toBe(
          "",
        );
      }
    }
    commitTheme(selectTheme(defaults, "slate"));
    expect(root.hasAttribute("data-dark-accent-workspace")).toBe(false);
    expect(root.classList.contains("slate")).toBe(true);
    expect(root.style.getPropertyValue("--sidebar")).toBe("");
    commitTheme(selectTheme(defaults, "light"));
    expect(root.hasAttribute("data-dark-accent-workspace")).toBe(false);
  });

  it("preserves explicitly saved Classic themes and system memories without changing semantic tokens", () => {
    localStorage.setItem(
      "gd-theme",
      JSON.stringify({
        theme: "system",
        lightTheme: "light",
        darkTheme: "dark",
      }),
    );
    initTheme();
    expect(document.documentElement.dataset.theme).toBe("light");
    osDark(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(JSON.parse(localStorage.getItem("gd-theme") ?? "{}")).toEqual({
      theme: "system",
      lightTheme: "light",
      darkTheme: "dark",
    });
    commitTheme({ theme: "light", lightTheme: "light", darkTheme: "dark" });
    expect(document.documentElement.dataset.theme).toBe("light");
    commitTheme(defaults);
    expect(document.documentElement.dataset.theme).toBe("apple-neutral-dark");
    expect(
      document.documentElement.hasAttribute("data-dark-accent-workspace"),
    ).toBe(false);
    for (const token of [
      "--success",
      "--destructive",
      "--card",
      "--background",
    ])
      expect(document.documentElement.style.getPropertyValue(token)).toBe("");
    expect(JSON.parse(localStorage.getItem("gd-theme") ?? "{}")).toEqual(
      defaults,
    );
  });

  it("restores a light and dark pair after restarting", () => {
    commitTheme({
      theme: "system",
      lightTheme: "teal",
      darkTheme: "amber-dark",
    });
    initTheme();
    expect(document.documentElement.dataset.theme).toBe("teal");
    osDark(true);
    expect(document.documentElement.dataset.theme).toBe("amber-dark");
    osDark(false);
    expect(document.documentElement.dataset.theme).toBe("teal");
  });

  it("keeps explicit themes pinned and heals an invalid cached family", () => {
    localStorage.setItem(
      "gd-theme",
      JSON.stringify({
        theme: "system",
        lightTheme: "deep-ocean",
        darkTheme: "warm-paper",
      }),
    );
    initTheme();
    osDark(true);
    expect(document.documentElement.dataset.theme).toBe("apple-neutral-dark");
    commitTheme(selectTheme(defaults, "mist-blue"));
    osDark(false);
    osDark(true);
    expect(document.documentElement.dataset.theme).toBe("mist-blue");
  });
});
