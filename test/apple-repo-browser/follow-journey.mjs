// Real Chromium journey using the repository's production ChangesPanel,
// DiffViewer and activity/follow hooks. Only the synthetic IPC data changes.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyFollowJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const original = "src/navigation/source-map.ts";
  const expectedPaths = [
    "src/navigation/follow-extra.ts",
    "src/navigation/resolve.ts",
  ];
  const summary = "summary[data-agent-follow-control]";
  const followSwitch = '[role="switch"][data-agent-follow-control]';
  const highlight = "[data-agent-follow-highlight]";
  const row = (name) => '[data-row="unstaged:' + name + '"]';
  const functionName = (name) =>
    name === original
      ? "mapPackageSource"
      : name === expectedPaths[0]
        ? "followExtraPackage"
        : "resolvePackage";
  const selDiff = (name) => '[data-diff-file-path="' + name + '"]';
  const selected = (name) =>
    `document.querySelector("[data-docs-selected-file]")?.dataset.docsSelectedFile===${JSON.stringify(name)} && document.querySelector(${JSON.stringify(selDiff(name))})?.innerText.includes(${JSON.stringify(functionName(name))}) && document.querySelector(${JSON.stringify(row(name))})?.getAttribute("aria-selected")==="true"`;
  const read = (phase) =>
    `document.documentElement?.dataset.followAgentRead===${JSON.stringify(phase)}`;
  const gitRead = (phase, state = "git-changed") =>
    `JSON.parse(document.documentElement?.dataset.followGitRead??"{}").observation===${JSON.stringify(phase)} && JSON.parse(document.documentElement?.dataset.followGitRead??"{}").state===${JSON.stringify(state)}`;
  const backendEvent = (action) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("e2e-follow-backend",{detail:${JSON.stringify(action)}}))`,
    );
  const actualClick = async (css) => {
    const point = await until(
      () =>
        evaluate(`(() => {
          const el=document.querySelector(${JSON.stringify(css)});
          if(!el || el.disabled || el.getAttribute("aria-disabled")==="true") return null;
          el.scrollIntoView({block:"nearest",inline:"nearest"});
          const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          const hit=document.elementFromPoint(x,y);
          return r.width>0&&r.height>0&&hit&&el.contains(hit)?{x,y}:null;
        })()`),
      "visible actionable " + css,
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
  const remainsSelected = async (name, ms) => {
    const end = Date.now() + ms;
    do {
      assert.equal(
        await evaluate(selected(name)),
        true,
        "selection/diff changed",
      );
      assert.equal(
        await evaluate(
          `!!document.querySelector(${JSON.stringify(highlight)})`,
        ),
        false,
        "a non-followable edit was highlighted",
      );
      await delay(60);
    } while (Date.now() < end);
  };
  const waitForFile = (name) =>
    until(
      () =>
        evaluate(
          `${selected(name)} && document.querySelector(${JSON.stringify(highlight)})?.textContent.includes(${JSON.stringify(name.split("/").at(-1))}) && !!document.querySelector("[data-agent-follow-lines]") && document.querySelector(${JSON.stringify(row(name))})?.hasAttribute("data-agent-followed")`,
        ),
      "actual selected file and highlighted diff " + name,
      15000,
    );

  for (const [layout, palette, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
  ]) {
    const variant = layout + "/" + palette;
    const url =
      fixture +
      `?mode=changes&docs=1&follow-e2e=1&layout=${layout}&palette=${palette}`;
    try {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await until(
        () =>
          evaluate(
            `location.href===${JSON.stringify(url)} && !!document.querySelector(${JSON.stringify(row(original))}) && !!document.querySelector(${JSON.stringify(selDiff(original))}) && !!document.querySelector(${JSON.stringify(summary)})`,
          ),
        "settled starting checkout",
        30000,
      );
      await actualClick(summary);
      await until(
        () =>
          evaluate(
            `document.querySelector(${JSON.stringify(followSwitch)})?.getAttribute("aria-checked")==="true"`,
          ),
        "real Follow Latest control defaults on",
      );
      // Focus an ordinary working file by actual mouse input. Following may
      // select another diff, but it must not steal browser focus.
      await actualClick(row(original));
      await until(
        () => evaluate(selected(original)),
        "actual user-selected starting file",
      );
      const focus = () =>
        evaluate(
          'document.activeElement?.closest("[data-row]")?.getAttribute("data-row")',
        );
      const initialFocus = await focus();
      assert.equal(initialFocus, "unstaged:" + original);
      for (const name of expectedPaths)
        assert.equal(
          await evaluate(
            `!!document.querySelector(${JSON.stringify(row(name))})`,
          ),
          false,
        );
      await backendEvent("pending");
      await until(
        () =>
          evaluate(
            `${read("pending")} && document.querySelector(${JSON.stringify(summary)})?.innerText.includes("Editing in this worktree") && !!document.querySelector(${JSON.stringify(summary + " [data-agent-edit-pulse]")}) && document.querySelector(${JSON.stringify(summary)})?.closest("details")?.innerText.includes("Waiting for a Git change")`,
          ),
        "actual pending activity and pulse",
      );
      await remainsSelected(original, 300);
      await backendEvent("reported");
      await until(
        () =>
          evaluate(
            `${read("reported")} && ${gitRead("reported", "initial")} && document.querySelector(${JSON.stringify(summary)})?.innerText.includes("Recent agent activity") && !document.querySelector(${JSON.stringify(summary + " [data-agent-edit-pulse]")}) && document.querySelector(${JSON.stringify(summary)})?.closest("details")?.innerText.includes("Waiting for a Git change")`,
          ),
        "actual reported event without Git evidence, no pulse/follow",
      );
      await remainsSelected(original, 300);
      evidence(
        "GE-WT-004",
        "real-edit-pulse-clears-without-inventing-git-change",
        variant,
      );
      await backendEvent("git-changed");
      await until(
        () =>
          evaluate(
            `${gitRead("reported")} && ${expectedPaths.map((name) => `!!document.querySelector(${JSON.stringify(row(name))})`).join(" && ")}`,
          ),
        "actual later Git status poll confirms both files",
        15000,
      );
      for (const name of expectedPaths) {
        await waitForFile(name);
        assert.equal(await focus(), initialFocus, "follow stole browser focus");
      }
      evidence(
        "GE-WT-003",
        "real-two-file-follow-requires-git-evidence-keeps-focus",
        variant,
      );
      await actualClick(followSwitch);
      await until(
        () =>
          evaluate(
            `document.querySelector(${JSON.stringify(followSwitch)})?.getAttribute("aria-checked")==="false" && !document.querySelector(${JSON.stringify(highlight)})`,
          ),
        "actual disabled Follow Latest",
      );
      await actualClick(row(original));
      await backendEvent("disabled-event");
      await until(
        () =>
          evaluate(
            `${read("disabled-event")} && ${gitRead("disabled-event")} && document.querySelector(${JSON.stringify(summary)})?.closest("details")?.innerText.includes("follow-extra.ts")`,
          ),
        "fresh observed edit read by real UI while disabled",
      );
      await remainsSelected(original, 3000);
      await actualClick(followSwitch);
      await until(
        () =>
          evaluate(
            `document.querySelector(${JSON.stringify(followSwitch)})?.getAttribute("aria-checked")==="true"`,
          ),
        "actual re-enabled Follow Latest",
      );
      await remainsSelected(original, 500);
      await backendEvent("new-event");
      await until(
        () => evaluate(`${read("new-event")} && ${gitRead("new-event")}`),
        "fresh new event and corresponding Git read",
      );
      await waitForFile(expectedPaths[1]);
      evidence(
        "GE-WT-003",
        "real-disable-retains-selection-reenable-only-new-events",
        variant,
      );
    } catch (error) {
      const state = await evaluate(`(() => {
        const html=document.documentElement, main=document.querySelector("[data-docs-selected-file]");
        return {location:location.href, selected:main?.dataset.docsSelectedFile, agentRead:html?.dataset.followAgentRead,
        gitRead:html?.dataset.followGitRead, focus:document.activeElement?.outerHTML.slice(0,300),
        body:document.body?.innerText.slice(0,2400)};
      })()`).catch(() => null);
      console.error("Follow Latest journey failed:", JSON.stringify(state));
      throw error;
    }
  }
}
