// Real Repo Changes and historical Commit Detail entry points. The boundary
// uses distinct local index/worktree and older commit/parent bytes. No Git write.
import assert from "node:assert/strict";

export async function verifyRepoExactDiffJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const repo = "/synthetic/orbit-ui/.worktrees/nav";
  const head = "6d1ea77".padEnd(40, "1");
  const cases = [
    {
      path: "diff-added.txt",
      kind: "added",
      oldPath: null,
      staged: true,
      added: 2,
      deleted: 0,
      range: "@@ -0,0 +1,2 @@",
    },
    {
      path: "diff-deleted.txt",
      kind: "deleted",
      oldPath: "diff-deleted.txt",
      staged: true,
      added: 0,
      deleted: 1,
      range: "@@ -1 +0,0 @@",
    },
    {
      path: "diff-modified.txt",
      kind: "modified",
      oldPath: "diff-modified.txt",
      staged: false,
      added: 2,
      deleted: 2,
      range: "@@ -1,3 +1,3 @@",
    },
    {
      path: "diff-renamed.txt",
      kind: "renamed",
      oldPath: "diff-before.txt",
      staged: true,
      added: 2,
      deleted: 2,
      range: "@@ -1,3 +1,3 @@",
    },
  ];
  const trace = () =>
    evaluate(
      'JSON.parse(document.documentElement.dataset.fixtureExactDiffReads??"[]")',
    );
  const noViolation = async () =>
    assert.equal(
      await evaluate(
        'document.documentElement.dataset.fixtureExactDiffViolation??""',
      ),
      "",
    );
  const click = async (selector) => {
    const point = await until(
      () =>
        evaluate(
          `(() => {const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return null;e.scrollIntoView({block:"nearest",inline:"nearest"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return r.width&&r.height&&e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "visible " + selector,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...point,
    });
  };
  const exactRead = async (command, fields) =>
    assert.ok(
      (await trace()).some(
        (c) =>
          c.command === command &&
          c.payload.repoPath === repo &&
          Object.entries(fields).every(([k, v]) => c.payload[k] === v),
      ),
      JSON.stringify({ command, fields, trace: await trace() }),
    );
  const expected = (r, side, scope) => {
    if (r.kind === "added")
      return side === "old"
        ? []
        : [
            [1, scope + " created one"],
            [2, scope + " created two"],
          ];
    if (r.kind === "deleted")
      return side === "new" ? [] : [[1, scope + " removed one"]];
    return [1, 2, 3, 10, 11, 12].map((n) => [
      n,
      `${scope} ${n === 2 || n === 11 ? side : "shared"} ${r.kind} line-${n}`,
    ]);
  };
  const counts = async (selector, r) => {
    const label = `${r.added} ${r.added === 1 ? "line" : "lines"} added, ${r.deleted} ${r.deleted === 1 ? "line" : "lines"} deleted`;
    await until(
      () =>
        evaluate(
          `[...document.querySelector(${JSON.stringify(selector)})?.querySelectorAll(".sr-only")??[]].some(e=>e.textContent.trim().replace(/\\s+/g," ")===${JSON.stringify(label)})`,
        ),
      "exact rendered counts " + r.path,
    );
  };
  const painted = async (r, scope) => {
    const selector = `[data-diff-file-path="${r.path}"]`;
    const read = () =>
      evaluate(`(() => {
      const root=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&e.querySelector("tr[data-line]"));
      if(!root)return null;
      const rows=[...root.querySelectorAll("tr[data-line]")];
      const out={old:[],new:[],header:root.innerText,operators:{added:0,deleted:0},hunks:root.querySelectorAll("[data-hunk-primary]").length};
      for(const row of rows){
        for(const side of ["old","new"]){
          const split=row.querySelector('td.diff-line-'+side+'-num [data-line-num],td[data-side="'+side+'"] [data-line-num]');
          const unified=row.querySelector('td.diff-line-num [data-line-'+side+'-num]');
          const n=Number(split?.getAttribute("data-line-num")??unified?.getAttribute("data-line-"+side+"-num"));
          if(!Number.isFinite(n)||n<=0)continue;
          const cell=split?.closest("td")?.nextElementSibling??row.querySelector("td.diff-line-content")??unified?.closest("td")?.nextElementSibling;
          const text=cell?.querySelector("[data-template]")?.textContent;
          if(text==null)continue;
          out[side].push([n,text]);
          const op=cell.querySelector("[data-operator]")?.getAttribute("data-operator");
          if(side==="old"&&op==="-")out.operators.deleted++;
          if(side==="new"&&op==="+")out.operators.added++;
        }
      }
      const inner=root.querySelector('[data-diff-file-path="${r.path}"][data-diff-old-file-path]')??root;
      out.oldPath=inner.getAttribute("data-diff-old-file-path");
      out.head=inner.getAttribute("data-diff-head-sha");
      return out;
    })()`);
    const data = await until(
      async () => {
        const d = await read();
        return d &&
          JSON.stringify(d.old) === JSON.stringify(expected(r, "old", scope)) &&
          JSON.stringify(d.new) === JSON.stringify(expected(r, "new", scope))
          ? d
          : null;
      },
      "exact rendered " + scope + " " + r.path,
      30000,
    ).catch(async (e) => {
      throw Error(e.message + " " + JSON.stringify(await read()));
    });
    assert.deepEqual(data.operators, { added: r.added, deleted: r.deleted });
    // Repo explicitly decorates each hunk; read-only Commit omits a whole-file
    // add/delete range header. For separated changes prove both real change
    // targets instead of relying on a private MR-only head marker.
    if (scope === "working")
      assert.equal(data.hunks, r.added === 2 && r.deleted === 2 ? 2 : 1);
    if (r.kind === "renamed") assert.equal(data.oldPath, r.oldPath);
    if (scope === "commit" && r.added === 2 && r.deleted === 2) {
      const nextButton = 'button[aria-label="Next change"]',
        prevButton = 'button[aria-label="Previous change"]';
      const focusLine = () =>
        evaluate(
          `(() => {const e=document.querySelector('[data-diff-file-path="${r.path}"] [data-gd-focus-kind]');const row=e?.closest("tr");return [...row?.querySelectorAll("[data-line-num],[data-line-old-num],[data-line-new-num]")??[]].map(x=>Number(x.getAttribute("data-line-num")??x.getAttribute("data-line-old-num")??x.getAttribute("data-line-new-num"))).filter(n=>n>0)})()`,
        );
      await click(nextButton);
      let selected = await until(async () => {
        const lines = await focusLine();
        return lines.includes(2) || lines.includes(11) ? lines : null;
      }, "actual next change focus");
      if (selected.includes(2)) {
        await click(nextButton);
        selected = await until(async () => {
          const lines = await focusLine();
          return lines.includes(11) ? lines : null;
        }, "actual second hunk focus");
      }
      assert.ok(selected.includes(11));
      await click(prevButton);
      await until(
        async () => (await focusLine()).includes(2),
        "actual first hunk focus restored",
      );
    }
    console.log(
      "Exact Diff",
      scope,
      r.path,
      JSON.stringify({
        lines: { old: data.old, new: data.new },
        operators: data.operators,
        hunks: data.hunks,
        oldPath: data.oldPath,
        head: data.head,
      }),
    );
  };
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const base =
    fixture + "?docs=1&diff-exact-e2e=1&layout=vertical&palette=light";
  await send("Page.navigate", { url: base + "&mode=changes" });
  await until(
    () => evaluate('!!document.querySelector("[data-row]")'),
    "actual working changes list",
  );
  for (const r of cases) {
    const sel = `[data-row="${r.staged ? "staged" : "unstaged"}:${r.path}"]`;
    await counts(sel, r);
    const expectedLabel =
      r.kind[0].toUpperCase() +
      r.kind.slice(1) +
      " " +
      (r.kind === "renamed" ? r.oldPath + " → " + r.path : r.path);
    assert.ok(
      await evaluate(
        `[...document.querySelector(${JSON.stringify(sel)})?.querySelectorAll(".sr-only")??[]].some(e=>e.textContent.trim()===${JSON.stringify(expectedLabel)})`,
      ),
      "working status and rename identity",
    );
    await click(sel + " [data-file-tree-name]");
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(sel)})?.getAttribute("aria-selected")==="true"`,
        ),
      "actual selected Repo row " + r.path,
    );
    await painted(r, "working");
    await exactRead("git_diff_file", {
      filePath: r.path,
      staged: r.staged,
      untracked: false,
      ignoreWhitespace: false,
    });
    if (r.oldPath)
      await exactRead("git_file_base64", {
        filePath: r.oldPath,
        rev: r.staged ? "HEAD" : ":0",
      });
    if (r.kind !== "deleted")
      await exactRead("git_file_base64", {
        filePath: r.path,
        rev: r.staged ? ":0" : null,
      });
    await noViolation();
  }
  evidence(
    "GE-DIF-001",
    "repo-added-deleted-modified-renamed-exact-index-worktree-lines-counts-hunk",
    "vertical/light",
  );
  await send("Page.navigate", { url: base + "&mode=history" });
  await click(`[data-hash="${head}"]`);
  for (const r of cases) {
    const overview = `button.ge-history-file[title="${r.path}"]`;
    await counts(overview, r);
  }
  for (const r of cases) {
    await click(`button.ge-history-file[title="${r.path}"]`);
    await until(
      () =>
        evaluate(
          `document.querySelector("[data-docs-selected-commit]")?.dataset.docsSelectedCommit===${JSON.stringify(head)}`,
        ),
      "actual pinned older history commit",
    );
    await painted(r, "commit");
    await exactRead("git_commit_files", { hash: head });
    await exactRead("git_commit_file_diff", {
      hash: head,
      filePath: r.path,
      ignoreWhitespace: false,
    });
    if (r.oldPath)
      await exactRead("git_file_base64", {
        filePath: r.oldPath,
        rev: head + "~1",
      });
    if (r.kind !== "deleted")
      await exactRead("git_file_base64", { filePath: r.path, rev: head });
    await noViolation();
    const back = await until(
      () =>
        evaluate(
          `(() => {const e=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Back to commit details");if(!e)return null;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return r.width&&r.height&&e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "back to exact commit overview",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...back,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...back,
    });
  }
  await noViolation();
  evidence(
    "GE-DIF-001",
    "commit-added-deleted-modified-renamed-exact-parent-head-lines-counts-hunk",
    "vertical/light",
  );
}
