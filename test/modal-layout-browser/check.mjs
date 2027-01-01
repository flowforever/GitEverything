// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-modal-layout-"));
const dist = path.join(scratch, "dist");
let server;
let chrome;
let socket;

async function until(fn, what, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

// Only localhost test fixtures are served; refuse any path outside the build.
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
};
try {
  await build({
    base: "./",
    build: {
      outDir: dist,
      emptyOutDir: true,
      copyPublicDir: false,
      rolldownOptions: {
        input: path.resolve("test/modal-layout-browser/fixture.html"),
      },
    },
  });

  server = createServer(async (req, res) => {
    try {
      const requested = new URL(req.url, "http://127.0.0.1").pathname;
      const file = path.resolve(dist, "." + decodeURIComponent(requested));
      if (!file.startsWith(dist + path.sep)) throw new Error("outside build");
      const bytes = await readFile(file);
      res.writeHead(200, {
        "content-type": mime[path.extname(file)] ?? "application/octet-stream",
      });
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const fixture = `http://127.0.0.1:${server.address().port}/test/modal-layout-browser/fixture.html`;

  // The Ubuntu frontend runner has Google Chrome; CHROME_BIN also supports a
  // locally installed Chromium/headless-shell binary.
  chrome = spawn(
    process.env.CHROME_BIN || "google-chrome",
    [
      "--headless",
      "--no-sandbox",
      "--no-zygote",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-proxy-server",
      "--remote-debugging-port=0",
      `--user-data-dir=${path.join(scratch, "profile")}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let browserError;
  let stderr = "";
  chrome.on("error", (error) => {
    browserError = error;
  });
  chrome.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-16384);
  });
  const debuggerUrl = await until(() => {
    if (browserError) throw browserError;
    if (chrome.exitCode !== null) throw new Error(`Chrome exited: ${stderr}`);
    return stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
  }, "Chrome DevTools");
  const targets = await (
    await fetch(`http://${new URL(debuggerUrl).host}/json/list`)
  ).json();
  const page = targets.find((target) => target.type === "page");
  assert.ok(page, "Chrome did not start a test page");
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const requests = new Map();
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
    const request = requests.get(reply.id);
    if (!request) return;
    requests.delete(reply.id);
    if (reply.error) request.reject(new Error(JSON.stringify(reply.error)));
    else request.resolve(reply.result);
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const next = ++id;
      const timeout = setTimeout(() => {
        requests.delete(next);
        reject(new Error(`CDP timed out: ${method}`));
      }, 15000);
      requests.set(next, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id: next, method, params }));
    });
  }
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
    return result.value;
  }
  const slot = '[data-slot="dialog-content"][data-open]';
  const boundsExpr = `Array.from(document.querySelectorAll(${JSON.stringify(slot)}), el => {
    const rect = e => {
      const { x, y, width, height, bottom } = e.getBoundingClientRect();
      return { x, y, width, height, bottom };
    };
    const style = getComputedStyle(el);
    return {
      ...rect(el),
      header: rect(el.querySelector('[data-slot="dialog-header"]')),
      footer: rect(el.querySelector('[data-slot="dialog-footer"]')),
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      transform: style.transform,
      translate: style.translate,
      scale: style.scale,
      animation: style.animationName,
      hit: el.contains(document.elementFromPoint(el.getBoundingClientRect().x + 10, el.getBoundingClientRect().y + 10)),
    };
  })`;
  const bounds = async () => (await evaluate(boundsExpr)).at(-1);
  const near = (actual, expected) =>
    assert.ok(
      Math.abs(actual - expected) <= 2,
      `Expected ${expected}, measured ${actual}`,
    );
  async function render(mode, width, height, extra = "", selector = slot) {
    const url = fixture + "?mode=" + mode + extra;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const result = await send("Page.navigate", { url });
    assert.ok(!result.errorText, result.errorText);
    await until(
      () =>
        evaluate(
          `location.href === ${JSON.stringify(url)} && document.fonts.status === "loaded" && !!document.querySelector(${JSON.stringify(selector)})`,
        ),
      mode,
    );
    return bounds();
  }
  function assertLayout(box, width, height, pinned = false) {
    assert.ok(
      box &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= width + 1 &&
        box.bottom <= height + 1,
      JSON.stringify(box),
    );
    near(box.x + box.width / 2, width / 2);
    near(
      pinned ? box.y : box.y + box.height / 2,
      pinned ? height * 0.12 : height / 2,
    );
    for (const property of ["transform", "translate", "scale", "animation"])
      assert.equal(box[property], "none");
    assert.ok(box.hit, "popup must be pointer reachable");
  }
  async function click(label) {
    // A popup can be data-open before its enter animation/positioning settles.
    // Dispatch a real pointer event only after hit testing succeeds; a closed
    // overlay that permanently intercepts the pointer still fails the gate.
    let observed;
    const pos = await until(async () => {
      observed = await evaluate(`(() => {
        const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === ${JSON.stringify(label)});
        if (!button) return null;
        const r = button.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        const target = document.elementFromPoint(x, y);
        return {
          x, y, hit: button.contains(target),
          blocker: target?.closest('[data-slot]')?.getAttribute('data-slot'),
          dialogs: [...document.querySelectorAll('[data-slot="dialog-content"], [data-slot="dialog-overlay"]')].map(el => ({
            slot: el.getAttribute('data-slot'),
            open: el.hasAttribute('data-open'),
            closed: el.hasAttribute('data-closed'),
            pointerEvents: getComputedStyle(el).pointerEvents,
            animation: getComputedStyle(el).animationName,
          })),
        };
      })()`);
      return observed?.hit && observed;
    }, `pointer-reachable button ${label}`).catch((error) => {
      throw new Error(`${error.message}: ${JSON.stringify(observed)}`, {
        cause: error,
      });
    });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: pos.x,
      y: pos.y,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: pos.x,
      y: pos.y,
      button: "left",
      clickCount: 1,
    });
  }

  // True pointer hit-testing in the isolated production content stacking
  // context. A viewport-sized backdrop is not sufficient if it paints behind
  // the sidebar or titlebar. Exercise all three layouts and both themes.
  for (const layout of ["compact", "vertical", "horizontal"]) {
    for (const dark of [0, 1]) {
      await render("shell", 1000, 640, `&layout=${layout}&dark=${dark}`);
      const coverage = await evaluate(`(() => {
        const overlay = document.querySelector('[data-slot="dialog-overlay"]');
        const rect = overlay.getBoundingClientRect();
        const points = ['fixture-titlebar', 'fixture-sidebar', 'fixture-content']
          .map(id => document.getElementById(id)).filter(Boolean).map(el => {
            const r = el.getBoundingClientRect();
            const stack = document.elementsFromPoint(r.x + r.width/2, r.y + r.height/2);
            const target = stack[0];
            return {id:el.id, overlayAbove:stack.indexOf(overlay)>=0 && stack.indexOf(overlay)<stack.indexOf(el),
              blocked:!el.contains(target), target:target?.getAttribute('data-slot')};
          });
        return {rect:[rect.x,rect.y,rect.width,rect.height], points, paint:getComputedStyle(overlay).backgroundColor};
      })()`);
      assert.deepEqual(coverage.rect, [0, 0, 1000, 640]);
      assert.ok(
        coverage.points.every((p) => p.overlayAbove && p.blocked),
        JSON.stringify({ layout, dark, coverage }),
      );
      assert.notEqual(coverage.paint, "rgba(0, 0, 0, 0)");
      const openPopup = '[data-slot="dialog-content"][data-open]';
      const focusInsidePopup = () =>
        evaluate(
          `!!document.querySelector(${JSON.stringify(openPopup)})?.contains(document.activeElement)`,
        );
      await until(focusInsidePopup, "modal focus inside popup");
      // Real pointer to the background must not run its action, even when
      // dismissing the modal. Do the same after restoring its retained draft.
      const key = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
        await send("Input.dispatchKeyEvent", {
          type: "rawKeyDown",
          key,
          code,
          windowsVirtualKeyCode,
          modifiers,
        });
        await send("Input.dispatchKeyEvent", {
          type: "keyUp",
          key,
          code,
          windowsVirtualKeyCode,
          modifiers,
        });
      };
      const clickSelector = async (selector) => {
        const point = await evaluate(
          `(() => {const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
        );
        await send("Input.dispatchMouseEvent", {
          type: "mousePressed",
          ...point,
          button: "left",
          clickCount: 1,
        });
        await send("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          ...point,
          button: "left",
          clickCount: 1,
        });
      };
      await clickSelector('[aria-label="Synthetic draft"]');
      await send("Input.insertText", { text: "retained draft" });
      assert.equal(
        await evaluate(
          `document.querySelector('[aria-label="Synthetic draft"]').value`,
        ),
        "retained draft",
      );
      for (let j = 0; j < 4; j++) {
        await key("Tab", "Tab", 9);
        await until(focusInsidePopup, "modal forward focus containment");
      }
      await key("2", "Digit2", 50, 1);
      await until(
        () =>
          evaluate(`(() => {
        const p=document.querySelector(${JSON.stringify(openPopup)});
        const other=document.getElementById('fixture-other-panel');
        const r=other?.getBoundingClientRect();
        return (!p || p.getClientRects().length===0) && !!r?.width &&
          other.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) &&
          !other.closest('[aria-hidden="true"]');
      })()`),
        "concealed nested modal releases backdrop and accessibility isolation",
      );
      await key("1", "Digit1", 49, 1);
      await until(focusInsidePopup, "retained dialog restores focus");
      assert.equal(
        await evaluate(
          `document.querySelector('[aria-label="Synthetic draft"]').value`,
        ),
        "retained draft",
      );
      await clickSelector(
        layout === "horizontal" ? "#fixture-titlebar" : "#fixture-sidebar",
      );
      await until(
        () => evaluate(`!document.querySelector(${JSON.stringify(openPopup)})`),
        "outside press dismisses only modal",
      );
      assert.equal(
        await evaluate(
          "document.documentElement.dataset.modalBackground??null",
        ),
        null,
      );
      console.log(
        `Modal covers ${layout} ${dark ? "dark" : "light"}: ${JSON.stringify(coverage.points)}; focus, retained draft, outside press passed`,
      );
      const renderedVariant = `${layout}/${dark ? "dark" : "light"}`;
      for (const [id, check] of [
        ["GE-APP-007", "window-wide-modal-backdrop-layer"],
        ["GE-NAT-008", "retained-modal-focus-and-background-isolation"],
      ]) {
        console.log(
          "GE_RENDERER_CHECK " +
            JSON.stringify({ id, check, variant: renderedVariant }),
        );
      }
    }
  }

  // Other shared modal primitives use the same application-level layer.
  // In particular, a modal opened inside a nonmodal popover must escape the
  // latter's panel portal rather than remain trapped in its stacking context.
  for (const variant of ["popover", "sheet", "drawer"]) {
    const kind = variant === "popover" ? "dialog" : variant;
    const content = `[data-slot="${kind}-content"]`;
    await render(
      "shell",
      1000,
      640,
      `&layout=compact&variant=${variant}`,
      content,
    );
    await until(
      () =>
        evaluate(`(() => {
      const overlay=document.querySelector('[data-slot="${kind}-overlay"]');
      const b=document.getElementById('fixture-sidebar');
      const r=b.getBoundingClientRect(), o=overlay?.getBoundingClientRect();
      const stack=document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2);
      return o?.width===1000 && o.height===640 && stack[0]===overlay && (stack.indexOf(b)<0 || stack.indexOf(overlay)<stack.indexOf(b));
    })()`),
      `${variant} window-wide modal above workspace rail`,
    );
    await click(variant === "popover" ? "Close test" : "Close layer");
    await until(
      () => evaluate(`!document.querySelector(${JSON.stringify(content)})`),
      `${variant} closed cleanly`,
    );
    console.log(`Window-wide modal layer passed: ${variant}`);
  }

  for (const [width, height] of [
    [1200, 900],
    [640, 360],
    [480, 320],
  ]) {
    for (const mode of ["merge", "close"]) {
      let box = await render(mode, width, height);
      // Old WebKit can resolve an intrinsic block size to auto. Layout must
      // remain compact even with that fallback instead of stretching a grid.
      await evaluate(
        `document.querySelector(${JSON.stringify(slot)}).style.height = "auto"`,
      );
      box = await bounds();
      assertLayout(box, width, height);
      assert.ok(
        box.height < 330 && box.height < height - 15,
        JSON.stringify({ mode, box }),
      );
      assert.ok(
        box.header.y >= box.y && box.footer.bottom <= box.bottom + 1,
        JSON.stringify(box),
      );
      assert.ok(
        box.footer.y - box.header.bottom < 110,
        "confirmation rows are spread apart",
      );
      console.log(`${mode} ${width}×${height}: ${box.width}×${box.height}`);
    }
    const tall = await render("tall", width, height);
    assertLayout(tall, width, height);
    near(tall.height, height * 0.8);
    const flex = await render("flex", width, height);
    assertLayout(flex, width, height);
    near(flex.height, height * 0.85);
    assert.ok(flex.header.y >= flex.y && flex.footer.bottom <= flex.bottom + 1);
    const big = await render("big", width, height);
    assertLayout(big, width, height);
    assert.ok(
      big.scrollHeight > big.clientHeight,
      "long default dialog must scroll",
    );
    await evaluate(
      `document.querySelector(${JSON.stringify(slot)}).scrollTop = 0`,
    );
    assert.ok(
      (await bounds()).header.y >= big.y,
      "long dialog header can be reached",
    );
    await evaluate(
      `document.querySelector(${JSON.stringify(slot)}).scrollTop = 999999`,
    );
    assert.ok(
      (await bounds()).footer.bottom <= big.bottom + 1,
      "long dialog footer can be reached",
    );
    const pinned = await render("pinned", width, height);
    assertLayout(pinned, width, height, true);
    await click("Expand");
    await until(
      async () => (await bounds()).height > pinned.height,
      "filtered palette expands",
    );
    assertLayout(await bounds(), width, height, true);
  }

  await render("panel", 1000, 640);
  await until(
    () =>
      evaluate(
        `!!document.querySelector('body > [data-slot=\"dialog-portal\"] ${slot}')`,
      ),
    "panel dialog hosted at window level",
  );
  const original = await bounds();
  await click("Picker");
  await until(
    () =>
      evaluate(
        "!!document.querySelector('[data-slot=\"popover-content\"][data-open]')",
      ),
    "nested picker",
  );
  await click("Pick option");
  near((await bounds()).x, original.x);
  near((await bounds()).y, original.y);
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
      evaluate("!document.querySelector('[data-slot=\"popover-content\"]')"),
    "picker dismissed",
  );
  await click("Nested");
  await until(
    () =>
      evaluate(
        `document.querySelectorAll(${JSON.stringify(slot)}).length === 2`,
      ),
    "nested dialog",
  );
  assertLayout(await bounds(), 1000, 640);
  await click("Cancel nested");
  await until(
    () =>
      evaluate(
        `document.querySelectorAll('[data-slot="dialog-content"]').length === 1 &&
         document.querySelectorAll('[data-slot="dialog-overlay"]').length === 1 &&
         document.querySelectorAll('[data-slot="dialog-portal"]').length === 1`,
      ),
    "nested dialog and its closing backdrop/portal removed",
  );
  await click("Close test");
  await until(
    () => evaluate(`!document.querySelector(${JSON.stringify(slot)})`),
    "outer dialog dismissed",
  );
  await render("merge", 1000, 640);
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: 5,
    y: 5,
    button: "left",
    clickCount: 1,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: 5,
    y: 5,
    button: "left",
    clickCount: 1,
  });
  await until(
    () => evaluate(`!document.querySelector(${JSON.stringify(slot)})`),
    "backdrop dismissal",
  );
  // AX tree and actual keyboard interaction are renderer-only evidence: no
  // VoiceOver/NVDA/Orca, native dialog or OS zoom assertion is implied.
  await render("close", 640, 360);
  const { nodes: confirmationAx } = await send("Accessibility.getFullAXTree");
  const dialogAx = confirmationAx.find(
    (n) =>
      !n.ignored &&
      n.role?.value === "dialog" &&
      n.name?.value === "Close merge request #123?",
  );
  assert.ok(
    dialogAx,
    "exact labelled production confirmation in Chromium AX tree",
  );
  assert.equal(
    dialogAx.description?.value,
    "This closes the merge request on the remote. The branch remains available.",
  );
  // Base UI hides non-dialog content while modal. Chromium need not
  // expose a "modal" property even when the background is accessibility-hidden.
  // Record the actual attribute (currently absent), rather than claiming one.
  const modalAttribute = await evaluate(
    `document.querySelector(${JSON.stringify(slot)})?.getAttribute("aria-modal")`,
  );
  console.log(
    "Confirmation AX",
    JSON.stringify({
      name: dialogAx.name?.value,
      description: dialogAx.description?.value,
      modalAttribute,
      properties: dialogAx.properties,
    }),
  );
  const axButtons = confirmationAx
    .filter((n) => !n.ignored && n.role?.value === "button")
    .map((n) => n.name?.value);
  assert.ok(
    axButtons.includes("Cancel") && axButtons.includes("Close merge request"),
  );
  assert.ok(
    !axButtons.includes("Fixture background action"),
    "background action must be hidden from AX while dialog is active",
  );

  assert.equal(
    await evaluate(
      "document.documentElement.dataset.fixtureConfirmation??null",
    ),
    null,
  );
  const focusInside = () =>
    evaluate(
      `!!document.querySelector(${JSON.stringify(slot)})?.contains(document.activeElement)`,
    );
  const sendKey = async (key, modifier = 0) => {
    const code = key === "Tab" ? 9 : 27;
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      code: key,
      windowsVirtualKeyCode: code,
      modifiers: modifier,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code: key,
      windowsVirtualKeyCode: code,
      modifiers: modifier,
    });
  };
  await until(focusInside, "confirmation initial keyboard focus");
  const forwardNames = new Set();
  for (let i = 0; i < 8; i++) {
    await sendKey("Tab");
    await until(focusInside, "tab cyclic containment");
    forwardNames.add(
      await evaluate("document.activeElement.textContent.trim()"),
    );
  }
  assert.ok(
    forwardNames.has("Cancel") && forwardNames.has("Close merge request"),
    JSON.stringify([...forwardNames]),
  );
  const reverseNames = new Set();
  for (let i = 0; i < 8; i++) {
    await sendKey("Tab", 8);
    await until(focusInside, "reverse tab cyclic containment");
    reverseNames.add(
      await evaluate("document.activeElement.textContent.trim()"),
    );
  }
  assert.ok(
    reverseNames.has("Cancel") && reverseNames.has("Close merge request"),
    JSON.stringify([...reverseNames]),
  );
  await sendKey("Escape");
  await until(
    () => evaluate(`!document.querySelector(${JSON.stringify(slot)})`),
    "keyboard cancellation",
  );
  assert.equal(
    await evaluate("document.documentElement.dataset.fixtureConfirmation"),
    "cancel",
  );
  assert.equal(
    await evaluate("document.documentElement.dataset.fixtureBackground??null"),
    null,
  );
  await until(async () => {
    const { nodes } = await send("Accessibility.getFullAXTree");
    return nodes.some(
      (n) =>
        !n.ignored &&
        n.role?.value === "button" &&
        n.name?.value === "Fixture background action",
    );
  }, "background AX restored after Escape");

  console.log(
    "GE_RENDERER_CHECK " +
      JSON.stringify({
        id: "GE-NAT-008",
        check: "actual-confirmation-ax-names-tab-containment-escape-cancel",
        variant: "chromium-ax-keyboard-only",
      }),
  );
  console.log(
    "Modal geometry, scrolling, pinned placement, nested popups, and backdrop interactions passed.",
  );
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) {
    chrome.kill();
    await Promise.race([
      new Promise((resolve) => chrome.once("exit", resolve)),
      delay(1500),
    ]);
  }
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 150,
  });
}
