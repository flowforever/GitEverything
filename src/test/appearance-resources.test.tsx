import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  ReviewFileIcon,
  ReviewFolderIcon,
} from "@/features/pulls/ReviewFileIcon";
import { AppearanceSection } from "@/features/settings/AppearanceSection";
import { hostFileIconResources } from "@/lib/extensions/appearance-icon-resources";
import { hostLocaleResources } from "@/lib/extensions/appearance-locale-resources";
import { hostThemeResources } from "@/lib/extensions/appearance-theme-resources";
import { applyLanguage } from "@/lib/i18n/runtime";
import {
  type AppSettings,
  loadSettings,
  saveSettingsPatch,
} from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { commitTheme, initTheme, THEME_ORDER } from "@/lib/theme";

const scheme = vi.hoisted(() => ({
  matches: false,
  listener: null as null | (() => void),
  addEventListener(_name: string, cb: () => void) {
    scheme.listener = cb;
  },
}));
vi.mock("@/lib/use-is-dark", () => ({
  darkQuery: scheme,
  useIsDark: () => scheme.matches,
}));
vi.mock("@/lib/settings/api", async (load) => ({
  ...(await load<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
  saveSettingsPatch: vi.fn(),
}));
vi.mock("@/lib/zoom/use-zoom", () => ({
  useZoom: () => ({ level: 1, max: 2, saved: 1 }),
}));
vi.mock("@/lib/zoom/zoom", () => ({ stepZoom: vi.fn(), resetZoom: vi.fn() }));
let stored: AppSettings;
beforeEach(() => {
  scheme.matches = false;
  localStorage.clear();
  stored = {
    ...structuredClone(DEFAULT_SETTINGS),
    theme: "system",
    lightTheme: "light",
    darkTheme: "dark",
    uiLanguage: "en",
  };
  applyLanguage("en");
  commitTheme(stored);
  initTheme();
  vi.mocked(loadSettings).mockImplementation(async () =>
    structuredClone(stored),
  );
  vi.mocked(saveSettingsPatch).mockImplementation(async (patch) => {
    stored = { ...stored, ...patch };
    return structuredClone(stored);
  });
});
afterEach(() => {
  cleanup();
  scheme.matches = false;
  commitTheme({ theme: "system", lightTheme: "light", darkTheme: "dark" });
  applyLanguage("en");
  localStorage.clear();
  vi.clearAllMocks();
});

it("consumes the fixed catalog in real Appearance Settings and commits remembered light/dark/system themes without new store keys", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <AppearanceSection />
    </QueryClientProvider>,
  );
  const select = await screen.findByRole("combobox", { name: "Theme" });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Light" })).toBeEnabled(),
  );
  await user.click(select);
  const choices = await screen.findAllByRole("option");
  expect(choices.map((option) => option.textContent)).toEqual(
    THEME_ORDER.map((key) => hostThemeResources.labels[key]),
  );
  expect(choices).toHaveLength(23);
  await user.click(screen.getByRole("option", { name: "Mist Blue" }));
  await waitFor(() => expect(stored.lightTheme).toBe("mist-blue"));
  const root = document.documentElement;
  expect(root.dataset.theme).toBe("mist-blue");
  expect(root.style.getPropertyValue("--primary")).toBe("#225D95");
  expect(root.style.getPropertyValue("--sidebar")).toBe("");
  expect(root.hasAttribute("data-white-workspace")).toBe(false);
  expect(screen.queryByText("Light themes with white workspace")).toBeNull();
  await user.click(select);
  await user.click(await screen.findByRole("option", { name: "Deep Ocean" }));
  await waitFor(() => expect(stored.darkTheme).toBe("deep-ocean"));
  expect(root.classList.contains("dark")).toBe(true);
  expect(root.style.getPropertyValue("--primary")).toBe("#9BC9F8");
  expect(root.hasAttribute("data-white-workspace")).toBe(false);
  await user.click(screen.getByRole("button", { name: "System" }));
  await waitFor(() => expect(stored.theme).toBe("system"));
  expect(root.dataset.theme).toBe("mist-blue");
  scheme.matches = true;
  scheme.listener?.();
  expect(root.dataset.theme).toBe("deep-ocean");
  expect(JSON.parse(localStorage.getItem("gd-theme") ?? "{}")).toEqual({
    theme: "system",
    lightTheme: "mist-blue",
    darkTheme: "deep-ocean",
  });
  expect(vi.mocked(saveSettingsPatch).mock.calls).toEqual([
    [
      {
        theme: "mist-blue",
        lightTheme: "mist-blue",
        darkTheme: "dark",
      },
    ],
    [
      {
        theme: "deep-ocean",
        lightTheme: "mist-blue",
        darkTheme: "deep-ocean",
      },
    ],
    [
      {
        theme: "system",
        lightTheme: "mist-blue",
        darkTheme: "deep-ocean",
      },
    ],
  ]);
  expect(Object.isFrozen(hostThemeResources.order)).toBe(true);
  expect(Object.isFrozen(hostThemeResources.labels)).toBe(true);
});

it("uses the real interface language chooser with unchanged UI preference and literal fallback", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <AppearanceSection />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(
      screen.getByRole("combobox", { name: "Interface language" }),
    ).toBeEnabled(),
  );
  await user.click(
    screen.getByRole("combobox", { name: "Interface language" }),
  );
  await user.click(await screen.findByRole("option", { name: "简体中文" }));
  await waitFor(() => expect(document.documentElement.lang).toBe("zh-CN"));
  expect(stored.uiLanguage).toBe("zh-CN");
  expect(localStorage.getItem("gd-ui-language")).toBe("zh-CN");
  expect(hostLocaleResources.translate("zh-CN", "Settings")).toBe("设置");
  expect(hostLocaleResources.translate("zh-CN", "constructor")).toBe(
    "constructor",
  );
  expect(hostLocaleResources.resolve("system", "zh-Hant-TW")).toBe("en");
  expect(hostLocaleResources.resolve("system", "zh-CN")).toBe("zh-CN");
  expect(vi.mocked(saveSettingsPatch).mock.calls).toEqual([
    [{ uiLanguage: "zh-CN" }],
  ]);
});

it("keeps fallback themes safe and actual file icons bundled with neutral folder expansion in both schemes", () => {
  localStorage.setItem(
    "gd-theme",
    '{"theme":"external-css","lightTheme":"invalid","darkTheme":"invalid"}',
  );
  initTheme();
  expect(document.documentElement.dataset.theme).toBe("apple-neutral-light");
  expect(document.documentElement.style.getPropertyValue("--primary")).toBe(
    "#41454A",
  );
  const { container, rerender } = render(
    <>
      <ReviewFileIcon path="docs/index.ts" />
      <ReviewFolderIcon expanded={false} />
    </>,
  );
  const file = container.querySelector("img");
  const closed = container.querySelector("svg path")?.getAttribute("d");
  expect(file?.getAttribute("src")).toBe(
    hostFileIconResources.file("docs/index.ts").src,
  );
  expect(file?.getAttribute("src")).toMatch(/^data:image\/svg\+xml;base64,/);
  commitTheme({ theme: "dark", lightTheme: "light", darkTheme: "dark" });
  rerender(
    <>
      <ReviewFileIcon path="https://unsafe.example.test/constructor" />
      <ReviewFolderIcon expanded />
    </>,
  );
  expect(container.querySelector("img")).toHaveAttribute(
    "data-review-file-icon",
    "file",
  );
  expect(container.querySelector("img")?.getAttribute("src")).toBe(
    hostFileIconResources.file("unknown").src,
  );
  expect(container.querySelector("svg")).toHaveClass("text-muted-foreground");
  expect(container.querySelector("svg path")?.getAttribute("d")).not.toBe(
    closed,
  );
  expect(document.documentElement.classList.contains("dark")).toBe(true);
});
