import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { eventToBinding, isMac } from "@/lib/hotkeys/binding";
import {
  bindingCandidates,
  defaultBindingOf,
  effectiveAliases,
  effectiveBindings,
} from "@/lib/hotkeys/default-binding";
import { useHotkeyAction, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import {
  ACTIONS,
  type ActionId,
  resolveDefaultBinding,
  sharedDefaultContext,
} from "@/lib/hotkeys/registry";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

const NAV_IDS = new Set<string>([
  "go-back",
  "go-forward",
  "pr-file-back",
  "pr-file-forward",
  "work-mru-next",
  "work-mru-previous",
  "diff-go-to-line",
  "workspace-history-back",
  "workspace-history-forward",
]);

function action(id: ActionId) {
  const found = ACTIONS.find((a) => a.id === id);
  if (!found) throw new Error(`no action ${id}`);
  return found;
}

describe("resolveDefaultBinding", () => {
  it("gives Back and Forward their per-platform chords", () => {
    expect(resolveDefaultBinding(action("go-back"), true)).toBe("mod+[");
    expect(resolveDefaultBinding(action("go-forward"), true)).toBe("mod+]");
    expect(resolveDefaultBinding(action("go-back"), false)).toBe("alt+left");
    expect(resolveDefaultBinding(action("go-forward"), false)).toBe(
      "alt+right",
    );
  });

  it("resolves distinct workspace history keys and honors user reassignment", () => {
    expect(resolveDefaultBinding(action("workspace-history-back"), true)).toBe(
      "mod+alt+left",
    );
    expect(
      resolveDefaultBinding(action("workspace-history-forward"), true),
    ).toBe("mod+alt+right");
    expect(resolveDefaultBinding(action("workspace-history-back"), false)).toBe(
      "mod+alt+[",
    );
    expect(
      resolveDefaultBinding(action("workspace-history-forward"), false),
    ).toBe("mod+alt+]");
    expect(
      effectiveBindings({ "workspace-history-back": null }).get(
        "workspace-history-back",
      ),
    ).toBeNull();
    expect(
      effectiveBindings({ "workspace-history-back": "f10" }).get(
        "workspace-history-back",
      ),
    ).toBe("f10");
    expect(effectiveBindings(undefined).get("go-back")).toBe("alt+left");
    expect(effectiveBindings(undefined).get("work-previous-document")).toBe(
      "mod+shift+[",
    );
    expect(
      eventToBinding(
        new KeyboardEvent("keydown", {
          key: "ArrowLeft",
          metaKey: true,
          altKey: true,
        }),
        true,
      ),
    ).toBe("mod+alt+left");
    expect(
      eventToBinding(
        new KeyboardEvent("keydown", { key: "[", ctrlKey: true, altKey: true }),
        false,
      ),
    ).toBe("mod+alt+[");
  });

  it("gives every other action the same default on both platforms", () => {
    for (const a of ACTIONS) {
      if (NAV_IDS.has(a.id)) continue;
      expect(resolveDefaultBinding(a, true), a.id).toBe(
        resolveDefaultBinding(a, false),
      );
    }
  });

  it("returns the row's own value off macOS and for ids the table lacks", () => {
    expect(
      resolveDefaultBinding({ id: "go-back", defaultBinding: "z" }, false),
    ).toBe("z");
    expect(
      resolveDefaultBinding({ id: "open-settings", defaultBinding: "q" }, true),
    ).toBe("q");
    // Own keys only: a prototype member's name is no table entry.
    for (const id of ["constructor", "toString", "__proto__"]) {
      expect(resolveDefaultBinding({ id, defaultBinding: "x" }, true), id).toBe(
        "x",
      );
      expect(
        resolveDefaultBinding({ id, defaultBinding: null }, true),
        id,
      ).toBeNull();
    }
  });

  it("resolves only intentional context pairs to the same default on either platform", () => {
    for (const mac of [true, false]) {
      const seen = new Map<string, string>();
      for (const a of ACTIONS) {
        const def = resolveDefaultBinding(a, mac);
        if (def === null) continue;
        const previous = seen.get(def);
        if (previous)
          expect(
            sharedDefaultContext(a.id, previous as ActionId),
            `${a.id} collides with ${previous} on mac=${mac}`,
          ).toBe(true);
        seen.set(def, a.id);
      }
    }
  });

  // The macOS defaults only fire while the key-event converter spells Cmd+[ and
  // Cmd+] the way the table does; jsdom never takes the mac path, so this pins it.
  it("matches what the key-event converter makes of Cmd+[ and Cmd+]", async () => {
    const user = userEvent.setup();
    const seen: (string | null)[] = [];
    const record = (e: KeyboardEvent) => {
      if (e.key === "[" || e.key === "]") seen.push(eventToBinding(e));
    };
    document.addEventListener("keydown", record);
    try {
      await user.keyboard("{Meta>}[[{/Meta}{Meta>}]{/Meta}");
    } finally {
      document.removeEventListener("keydown", record);
    }
    expect(seen).toEqual([
      resolveDefaultBinding(action("go-back"), true),
      resolveDefaultBinding(action("go-forward"), true),
    ]);
  });

  it("defaultBindingOf reads this platform's default", () => {
    // jsdom is not macOS, so Back and Forward read their Alt arrows.
    expect(isMac).toBe(false);
    expect(defaultBindingOf(action("go-back"))).toBe("alt+left");
    expect(defaultBindingOf(action("go-forward"))).toBe("alt+right");
    // An action with no macOS row reads its registry row.
    expect(defaultBindingOf(action("open-settings"))).toBe("mod+,");
  });
});

describe("restored VS Code-style map", () => {
  it("prioritizes MR and repo actions before the global fallback while leaving writes unbound", () => {
    const entries = bindingCandidates({});
    expect(entries.get("mod+p")).toEqual([
      "review-quick-open",
      "workspace-quick-open",
    ]);
    expect(entries.get("mod+shift+f")).toEqual([
      "search-pr-changes",
      "repo-search",
      "global-search",
    ]);
    expect(entries.get("mod+shift+p")).toEqual(["command-palette"]);
    expect(entries.get("mod+k")).toEqual(["command-palette"]);
    expect(entries.get("alt+1")).toEqual([
      "review-section-conversation",
      "tab-changes",
    ]);
    expect(entries.get("alt+5")).toEqual([
      "pr-copy-source-branch",
      "tab-actions",
    ]);
    const bindings = effectiveBindings({});
    expect(bindings.get("push")).toBeNull();
    expect(bindings.get("pull")).toBeNull();
    expect(bindings.get("submit-review")).toBeNull();
  });
  it("suppresses all default aliases on explicit unbind or override and honors legacy custom assignments", () => {
    expect(
      effectiveAliases({ "command-palette": null }, "command-palette"),
    ).toEqual([]);
    expect(
      bindingCandidates({ "command-palette": null }).get("mod+k"),
    ).toBeUndefined();
    expect(bindingCandidates({ push: "mod+p" }).get("mod+p")).toEqual(["push"]);
    expect(bindingCandidates({ push: "mod+k" }).get("mod+k")).toEqual(["push"]);
    expect(
      bindingCandidates({ "review-quick-open": null }).get("mod+p"),
    ).toEqual(["workspace-quick-open"]);
    expect(bindingCandidates({ "tab-changes": "alt+1" }).get("alt+1")).toEqual([
      "tab-changes",
    ]);
  });
  it("distinguishes physical mac Control and Command without disturbing earlier shortcuts", () => {
    const key = (key: string, opts: KeyboardEventInit) =>
      new KeyboardEvent("keydown", { key, ...opts });
    expect(eventToBinding(key("-", { ctrlKey: true }), true)).toBe("ctrl+-");
    expect(eventToBinding(key("-", { metaKey: true }), true)).toBe("mod+-");
    expect(
      eventToBinding(
        key("_", { ctrlKey: true, shiftKey: true, code: "Minus" }),
        true,
      ),
    ).toBe("ctrl+shift+-");
    expect(eventToBinding(key("Tab", { ctrlKey: true }), true)).toBe(
      "ctrl+tab",
    );
    expect(eventToBinding(key("Tab", { ctrlKey: true }), false)).toBe(
      "mod+tab",
    );
    expect(eventToBinding(key("p", { ctrlKey: true }), true)).toBe("mod+p");
  });
});

describe("effectiveBindings", () => {
  const backDefault = defaultBindingOf(action("go-back"));

  it("gives every action its default with no overrides", () => {
    for (const overrides of [undefined, {}]) {
      const map = effectiveBindings(overrides);
      expect(map.size).toBe(ACTIONS.length);
      for (const a of ACTIONS) expect(map.get(a.id)).toBe(defaultBindingOf(a));
      expect(map.get("go-back")).toBe("alt+left");
    }
  });

  it("lets another action's override take the chord; the default yields", () => {
    expect(backDefault).not.toBeNull();
    const map = effectiveBindings({ "show-branches": backDefault });
    expect(map.get("show-branches")).toBe(backDefault);
    expect(map.get("go-back")).toBeNull();
    expect(map.get("go-forward")).toBe(defaultBindingOf(action("go-forward")));
  });

  it("leaves an action Unbound when it is reset while another override holds its default", () => {
    // go-back had its own override; resetting it deletes that override, and
    // the default it falls back to is the chord show-branches now holds.
    const before = effectiveBindings({
      "show-branches": backDefault,
      "go-back": "mod+shift+left",
    });
    expect(before.get("go-back")).toBe("mod+shift+left");
    const reset = effectiveBindings({ "show-branches": backDefault });
    expect(reset.get("go-back")).toBeNull();
    expect(reset.get("show-branches")).toBe(backDefault);
  });

  it("returns an action's own override as stored, null included", () => {
    expect(effectiveBindings({ "go-back": "x" }).get("go-back")).toBe("x");
    expect(effectiveBindings({ "go-back": null }).get("go-back")).toBeNull();
  });

  it("lets a null override shadow nothing", () => {
    const map = effectiveBindings({ "show-branches": null });
    expect(map.get("show-branches")).toBeNull();
    expect(map.get("go-back")).toBe(backDefault);
  });

  it("lets an override under an id that is no action shadow nothing", () => {
    const map = effectiveBindings({ "no-such-action": backDefault });
    expect(map.get("go-back")).toBe(backDefault);
    expect(map.has("no-such-action" as ActionId)).toBe(false);
    // Only own keys are overrides: an inherited one is not.
    const inherited = Object.create({ "go-back": "x", "show-branches": "y" });
    expect(effectiveBindings(inherited).get("go-back")).toBe(backDefault);
  });
});

it("routes actual key events by live context and leaves user override/typing intact", () => {
  const mr = vi.fn(),
    repo = vi.fn(),
    global = vi.fn(),
    push = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
  function Host({
    mrEnabled,
    repoEnabled,
  }: {
    mrEnabled: boolean;
    repoEnabled: boolean;
  }) {
    useHotkeysListener();
    useHotkeyAction("search-pr-changes", mr, mrEnabled);
    useHotkeyAction("repo-search", repo, repoEnabled);
    useHotkeyAction("global-search", global);
    useHotkeyAction("push", push);
    return createElement("input", { "aria-label": "Editing" });
  }
  const view = (m: boolean, r: boolean) =>
    createElement(QueryClientProvider, {
      client,
      children: createElement(Host, { mrEnabled: m, repoEnabled: r }),
    });
  const rendered = render(view(true, true));
  const search = () =>
    fireEvent.keyDown(document.body, {
      key: "F",
      shiftKey: true,
      ctrlKey: true,
    });
  search();
  expect(mr).toHaveBeenCalledTimes(1);
  expect(repo).not.toHaveBeenCalled();
  rendered.rerender(view(false, true));
  search();
  expect(repo).toHaveBeenCalledTimes(1);
  rendered.rerender(view(false, false));
  search();
  expect(global).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Editing" }), {
    key: " ",
    shiftKey: true,
  });
  expect(push).not.toHaveBeenCalled();
  rendered.unmount();
});
