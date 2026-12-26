import { describe, expect, it } from "vitest";
import { GUIDE_SECTIONS } from "@/features/help/content";
import { resolveBody } from "@/features/help/resolve-body";
import { ACTIONS } from "@/lib/hotkeys/registry";

function section(id: string) {
  const result = GUIDE_SECTIONS.find((entry) => entry.id === id);
  expect(result).toBeDefined();
  return result!;
}

describe("current user guide", () => {
  it("uses unique section IDs and current branding", () => {
    expect(new Set(GUIDE_SECTIONS.map(({ id }) => id)).size).toBe(
      GUIDE_SECTIONS.length,
    );
    expect(section("getting-started").body).toContain(
      "# Welcome to GitEverything",
    );
    expect(section("getting-started").body).not.toContain("GitDesktop");
  });

  it("makes current workflows independently discoverable", () => {
    expect(section("worktrees").body).toContain("Follow latest");
    expect(section("code-navigation").body).toContain("Find References");
    expect(section("code-navigation").body).toContain("Monorepos");
    expect(section("global-search").body).toContain("Include unchanged");
    expect(section("integrations").body).toContain("Browser Integration");
    expect(section("integrations").body).toContain("encrypted locally");
    expect(section("troubleshooting").body).toContain("Diagnostic logs");
    expect(section("changes").body).toContain("Raw / New / Old / Diff");
    expect(section("my-work").body).toContain("Reviewed by me");
  });

  it("resolves shortcut and inline AI tokens in every section", () => {
    const ids = new Set<string>(ACTIONS.map(({ id }) => id));
    for (const entry of GUIDE_SECTIONS) {
      for (const [, id] of entry.body.matchAll(/\{\{kbd:([^}]*)\}\}/g)) {
        expect(ids.has(id)).toBe(true);
      }
      expect(resolveBody(entry.body, true, new Map())).not.toMatch(
        /\{\{(?:kbd:|key:|\/?ai\}\})/,
      );
      expect(resolveBody(entry.body, false, new Map())).not.toMatch(
        /\{\{(?:kbd:|key:|\/?ai\}\})/,
      );
    }
  });

  it("keeps Worktree management available when local AI features are hidden", () => {
    const entry = section("worktrees");
    expect(entry.ai).toBeUndefined();
    expect(resolveBody(entry.body, true, new Map())).toContain("Follow latest");
    const hidden = resolveBody(entry.body, false, new Map());
    expect(hidden).toContain("Manage checkouts");
    expect(hidden).not.toContain("Follow latest");
    expect(hidden).not.toContain("Open Codex session");
  });
});
