// Build the three synthetic, production-component fixtures together. A shared
// Vite graph avoids repeatedly compiling the app for each browser geometry check.
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "vite";

const output = process.env.GE_VISUAL_FIXTURE_DIST;
assert.ok(
  output,
  "GE_VISUAL_FIXTURE_DIST must name the dedicated fixture build directory",
);

await build({
  base: "./",
  // Fixture-only observation of the existing actual gesture-handler clock.
  define: { "import.meta.env.GE_FIXTURE_WHEEL_CLOCK": JSON.stringify("1") },
  build: {
    outDir: path.resolve(output),
    emptyOutDir: true,
    copyPublicDir: false,
    rolldownOptions: {
      // Vite merges the production tray's named HTML entries with these
      // named entries. Mixing an array with the production object inserts
      // that object into the array, which Rolldown cannot accept.
      input: {
        desktopFixture: path.resolve(
          "test/desktop-layout-browser/fixture.html",
        ),
        workspaceHistoryFixture: path.resolve(
          "test/workspace-tab-history-browser/fixture.html",
        ),
        repoFixture: path.resolve("test/apple-repo-browser/fixture.html"),
        reviewFixture: path.resolve("test/apple-review-browser/fixture.html"),
        mrRefreshFixture: path.resolve(
          "test/apple-review-browser/mr-refresh/fixture.html",
        ),
        toolsIntegrationsFixture: path.resolve(
          "test/apple-repo-browser/tools-integrations-journey-fixture.html",
        ),
        trayActivitySemantic: path.resolve(
          "test/apple-repo-browser/tray-activity-semantic.html",
        ),
        agentObservationScope: path.resolve(
          "test/apple-repo-browser/agent-observation-scope-fixture.html",
        ),
        findingsProviderFixture: path.resolve(
          "test/apple-repo-browser/findings-provider-fixture.html",
        ),
        historyDetachedSemantic: path.resolve(
          "test/apple-repo-browser/history-detached-semantic.html",
        ),
        syncConflictSemantic: path.resolve(
          "test/apple-repo-browser/sync-conflict-semantic.html",
        ),
        stashSemantic: path.resolve(
          "test/apple-repo-browser/stash-semantic.html",
        ),
        worktreeCreateIdentity: path.resolve(
          "test/apple-repo-browser/worktree-create-identity.html",
        ),
        worktreeManagerSemantic: path.resolve(
          "test/apple-repo-browser/worktree-manager-semantic.html",
        ),
        agentRemainingSemantic: path.resolve(
          "test/apple-repo-browser/agent-remaining-semantic.html",
        ),
        agentHooksTraySemantic: path.resolve(
          "test/apple-repo-browser/agent-hooks-tray-semantic.html",
        ),
        aiContextSemantic: path.resolve(
          "test/apple-review-browser/ai-context-semantic.html",
        ),
      },
    },
  },
});
