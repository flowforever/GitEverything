// Exact History search/pagination/commit/clipboard and Tags filter against
// production repository panels. IPC supplies only a deterministic local Git
// history fixture; real UI controls drive every search and navigation.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyGitHistoryJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const repoPath = "/synthetic/orbit-ui/.worktrees/nav";
  const deep = "deadbeef".padEnd(40, "4");
  const deepSubject = "E2E deep unique commit";
  const deepRow = '[data-hash="' + deep + '"]';
  const filter =
    'input[placeholder="Filter loaded commits, or search all history"]';
  const reads = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureHistoryReads ?? "[]")',
    );
  const hasRead = async (command, fields) =>
    (await reads()).some(
      (entry) =>
        entry.command === command &&
        entry.payload.repoPath === repoPath &&
        Object.entries(fields).every(([k, v]) => entry.payload[k] === v),
    );
  const actualClick = async (css, text, pointerButton = "left") => {
    const point = await until(
      () =>
        evaluate(`(() => {
          const nodes=[...document.querySelectorAll(${JSON.stringify(css)})];
          const el=nodes.find(e=>${text ? "e.innerText.trim()===" + JSON.stringify(text) : "true"} && !e.disabled && e.getAttribute("aria-disabled")!=="true");
          if(!el) return null;
          el.scrollIntoView({block:"nearest",inline:"nearest"});
          const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          const hit=document.elementFromPoint(x,y);
          return r.width>0&&r.height>0&&hit&&el.contains(hit)?{x,y}:null;
        })()`),
      "visible exact history control " + (text || css),
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: pointerButton,
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: pointerButton,
      clickCount: 1,
      ...point,
    });
  };
  const replaceInput = async (css, value) => {
    await actualClick(css);
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      modifiers: 2,
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      modifiers: 2,
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
    });
    if (value) {
      await send("Input.insertText", { text: value });
    } else {
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
      });
    }
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(css)})?.value===${JSON.stringify(value)}`,
        ),
      "actual input " + value,
    );
  };
  // Actual clipboard inside isolated Chromium profile, never user's system
  // clipboard or a fake clipboard implementation.
  await send("Browser.grantPermissions", {
    origin: new URL(fixture).origin,
    permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
  });
  for (const [layout, palette, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
  ]) {
    const variant = layout + "/" + palette;
    const root =
      fixture + `?docs=1&history-e2e=1&layout=${layout}&palette=${palette}`;
    try {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const historyUrl = root + "&mode=history";
      await send("Page.navigate", { url: historyUrl });
      const loaded = { limit: 200, skip: 0, search: null };
      await until(
        async () =>
          (await hasRead("git_log", loaded)) &&
          (await evaluate(
            `location.href===${JSON.stringify(historyUrl)} && !!document.querySelector(".ge-history-row") && !!document.querySelector(${JSON.stringify(filter)})`,
          )),
        "actual first 200-record History page",
        30000,
      );
      assert.equal(
        await hasRead("git_log", { skip: 200, search: null }),
        false,
        "fixture target should not have been loaded from a second page",
      );
      assert.equal(
        await evaluate(`!!document.querySelector(${JSON.stringify(deepRow)})`),
        false,
      );
      await replaceInput(filter, "  DEADBEEF  ");
      await actualClick("button", 'Search all history for "DEADBEEF"');
      await until(
        async () =>
          (await hasRead("git_find_commits_by_prefix", {
            prefix: "deadbeef",
          })) &&
          (await hasRead("git_log", {
            limit: 200,
            skip: 0,
            search: "DEADBEEF",
          })) &&
          (await evaluate(
            `document.querySelector(${JSON.stringify(deepRow)})?.innerText.includes(${JSON.stringify(deepSubject)})`,
          )),
        "actual normalized SHA search finds commit outside loaded history",
      );
      assert.equal(
        await hasRead("git_log", { skip: 200, search: null }),
        false,
      );
      await actualClick(deepRow);
      await until(
        async () =>
          (await hasRead("git_commit_details", { hash: deep })) &&
          (await hasRead("git_commit_files", { hash: deep })) &&
          (await evaluate(
            `document.querySelector("[data-docs-selected-commit]")?.dataset.docsSelectedCommit===${JSON.stringify(deep)} && document.querySelector('[aria-label="Commit details"]')?.innerText.includes(${JSON.stringify(deepSubject)}) && document.querySelector('[aria-label="Commit details"]')?.innerText.includes("E2E exact historical revision body.")`,
          )),
        "exact deep selected Commit overview",
      );
      await actualClick('button[aria-label="Copy commit SHA"]');
      await until(
        async () => (await evaluate("navigator.clipboard.readText()")) === deep,
        "actual Clipboard full selected hash",
      );
      await actualClick(
        'button.ge-history-file[title="src/navigation/resolve.ts"]',
      );
      await until(
        async () =>
          (await hasRead("git_commit_file_diff", {
            hash: deep,
            filePath: "src/navigation/resolve.ts",
          })) &&
          (await evaluate(
            'document.querySelector("[data-mr-review-scroller]")?.innerText.includes("deepRevisionOnly")',
          )),
        "real commit file Diff uses exact historical revision",
      );
      evidence(
        "GE-GIT-005",
        "real-history-prefix-search-select-copy-and-exact-diff",
        variant,
      );

      // Use the historical file's actual context menu, never a working-tree
      // blame shortcut. Distinct fixture authors/content require the exact rev.
      await actualClick(
        'button[data-path="src/navigation/resolve.ts"]',
        undefined,
        "right",
      );
      await actualClick('[role="menuitem"]', "Blame…");
      await until(
        async () =>
          (await hasRead("git_blame", {
            path: "src/navigation/resolve.ts",
            rev: deep,
          })) &&
          (await evaluate(`(() => {
            const dialog = [...document.querySelectorAll('[role="dialog"]')].find(el =>
              el.innerText.includes("Blame: resolve.ts @ deadbee"));
            const list = dialog?.querySelector('[role="list"][aria-label="Blame for resolve.ts"]');
            return !!list && list.innerText.includes("e2ePinnedHistoricalLine") &&
              list.innerText.includes("e2eOlderLine") && list.innerText.includes("E2E Historical Author") &&
              list.innerText.includes("E2E Prior Author");
          })()`)),
        "actual historical Blame dialog pinned to selected commit",
      );
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await until(
        () =>
          evaluate(
            `document.querySelector("[data-docs-selected-commit]")?.dataset.docsSelectedCommit===${JSON.stringify(deep)} && ![...document.querySelectorAll('[role="dialog"]')].some(el=>el.innerText.includes("Blame: resolve.ts")) && document.querySelector("[data-mr-review-scroller]")?.innerText.includes("deepRevisionOnly")`,
          ),
        "closing Blame keeps exact selected commit and Diff",
      );
      evidence(
        "GE-GIT-005",
        "real-historical-file-blame-exact-revision-and-return",
        variant,
      );

      // Clearing the search returns to the loaded-history mode, then the real
      // Load more appends a second page. A local filter now finds the target
      // without re-running the whole-history search.
      await replaceInput(filter, "");
      await actualClick("button", "Load more (200 loaded)");
      await until(
        () => hasRead("git_log", { limit: 200, skip: 200, search: null }),
        "actual next history page request",
      );
      await until(
        () =>
          evaluate(
            '![...document.querySelectorAll("button")].some(e => e.innerText.trim()==="Load more (200 loaded)")',
          ),
        "last history page completes",
      );
      await replaceInput(filter, deepSubject);
      await until(
        () =>
          evaluate(
            `document.querySelector(${JSON.stringify(deepRow)})?.innerText.includes(${JSON.stringify(deepSubject)})`,
          ),
        "local loaded-row filter finds appended exact commit",
      );
      assert.equal(
        await hasRead("git_log", { search: deepSubject }),
        false,
        "local filter must not silently re-run whole history search",
      );
      evidence(
        "GE-GIT-005",
        "real-history-load-more-then-local-filter",
        variant,
      );

      const tagsUrl = root + "&mode=tags";
      await send("Page.navigate", { url: tagsUrl });
      const tag = "v1.8.2";
      const tagRow = '[data-row="' + tag + '"]';
      const tagHash = "2d9c81e".padEnd(40, "1");
      const tagsFilter = 'input[aria-label="Filter tags"]';
      await until(
        async () =>
          (await hasRead("git_list_tags", {})) &&
          (await evaluate(
            `location.href===${JSON.stringify(tagsUrl)} && document.querySelectorAll(".ge-tag-grid").length===8 && !!document.querySelector(${JSON.stringify(tagRow)})`,
          )),
        "real Tags tab list",
      );
      await replaceInput(tagsFilter, tag);
      await until(
        () =>
          evaluate(
            `document.querySelectorAll(".ge-tag-grid").length===1 && document.querySelector(${JSON.stringify(tagRow)})?.innerText.includes("Refine Markdown preview toolbar") && !!document.querySelector(${JSON.stringify(tagRow + ' [title="' + tagHash + '"]')})`,
          ),
        "filtered tag exact target and subject",
      );
      await actualClick(tagRow);
      await until(
        () =>
          evaluate(
            `document.querySelector(${JSON.stringify(tagRow)})?.classList.contains("bg-accent")`,
          ),
        "actual selected filtered tag",
      );
      await replaceInput(tagsFilter, "");
      await until(
        () =>
          evaluate(
            `document.querySelectorAll(".ge-tag-grid").length===8 && document.querySelector(${JSON.stringify(tagRow)})?.classList.contains("bg-accent")`,
          ),
        "clearing filter retains selected exact tag",
      );
      evidence(
        "GE-GIT-005",
        "real-tags-filter-exact-commit-target-retains-selection",
        variant,
      );
      // Keep the browser's clipboard permission for the next variant but
      // allow the app's post-navigation render to settle.
      await delay(100);
    } catch (error) {
      const state = await evaluate(`(() => ({
        url:location.href, selected:document.querySelector("[data-docs-selected-commit]")?.dataset.docsSelectedCommit,
        reads:JSON.parse(document.documentElement?.dataset.fixtureHistoryReads??"[]"),
        body:document.body?.innerText.slice(0,2400)
      }))()`).catch(() => null);
      console.error("History journey failed:", JSON.stringify(state));
      throw error;
    }
  }
}
