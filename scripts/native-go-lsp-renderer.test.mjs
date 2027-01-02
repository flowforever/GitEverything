import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import fs from "node:fs";
import { createHash } from "node:crypto";
// Direct production TSX source, real React and DOM, mocked only native transport
// and application context. No build, browser or customer data required.
const req = createRequire(
  process.env.GE_LSP_TEST_PACKAGE_ROOT
    ? `${process.env.GE_LSP_TEST_PACKAGE_ROOT}/package.json`
    : import.meta.url,
);
const ts = req("typescript"),
  { JSDOM } = req("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://app.example.test",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = req("react"),
  { act } = React,
  { createRoot } = req("react-dom/client");
const source = (name) =>
  fs.readFileSync(
    new URL(`../src/features/project-tools/${name}`, import.meta.url),
    "utf8",
  );
function load(name, mocks) {
  const output = ts.transpileModule(source(name), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", output)(
    (name) => (name in mocks ? mocks[name] : req(name)),
    module,
    module.exports,
  );
  return module.exports;
}
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sha = (t) => createHash("sha256").update(t).digest("hex");
const scope = { providerId: "ge.project.go", scopeId: id(1) };
const activation = {
  repoPath: "/fixture/go",
  leaseId: id(2),
  scopes: [scope],
  goNavigation: { scopeId: scope.scopeId, head: "a".repeat(40) },
};
const context = React.createContext(null);
let view, epoch, calls, navResponse, targetResponse, landing;
const native = load("native-lsp-api.ts", {
  "./native-project-contract": {
    projectId: (s) => typeof s === "string" && /^[a-f0-9-]{36}$/.test(s),
  },
  "@/lib/tauri/invoke": {
    invoke: async (command, args) => {
      calls.push([command, args]);
      if (command === "polyglot_tools_navigate") return navResponse(args);
      if (command === "polyglot_tools_read_navigation_target")
        return targetResponse(args);
    },
  },
});
const useUiStore = (selector) => selector({ interactionEpoch: epoch });
useUiStore.getState = () => ({ interactionEpoch: epoch });
const readText = "package demo\nfunc main() {}\n",
  targetText = "package util\nfunc Example() {}\n";
const read = {
  repoPath: activation.repoPath,
  path: "main.go",
  revision: null,
  base64: Buffer.from(readText).toString("base64"),
  source: readText,
  readRevision: 1,
  fresh: true,
  numbered: true,
};
const target = {
  path: "pkg/util.go",
  sourceDigest: sha(targetText),
  range: { start: { line: 1, character: 5 }, end: { line: 1, character: 12 } },
};
const api = load("GoSourceNavigation.tsx", {
  "@/components/ui/button": {
    Button: ({ variant, size, children, ...props }) =>
      React.createElement("button", props, children),
  },
  "@/features/diff/HighlightedCode": {
    HighlightedCode: ({ content }) => React.createElement("pre", null, content),
  },
  "@/features/pulls/definition/open-unchanged-source": {
    DefinitionSourceOpenContext: context,
  },
  "@/lib/i18n/runtime": { useT: () => (s) => s },
  "@/lib/stores/ui": { useUiStore },
  "./PolyglotToolsRail": { usePolyglotTools: () => view },
  "./ProjectTaskGutter": {
    sameRead: (a, b) => Object.keys(a).every((k) => a[k] === b[k]),
    visibleDigest: async (b64, text) =>
      Buffer.from(b64, "base64").toString() === text ? sha(text) : null,
  },
  "./native-lsp-api": native,
});
const Harness = ({ read }) => {
  const contentRef = React.useRef(null);
  return React.createElement(
    context.Provider,
    { value: { open: landing } },
    React.createElement(api.GoSourceNavigation, { read, contentRef }),
    React.createElement(
      "div",
      { ref: contentRef },
      React.createElement("pre", { "data-find-source": "" }, read.source),
    ),
  );
};
function reply({ request, leaseId, scopeId }) {
  return {
    requestId: request.requestId,
    leaseId,
    scopeId,
    providerId: "ge.project.go",
    head: request.head,
    path: request.path,
    sourceDigest: request.sourceDigest,
    locations: [target],
    partial: false,
  };
}
function targetReply({ requestId, leaseId, scopeId, targetIndex }) {
  return {
    requestId,
    leaseId,
    scopeId,
    targetIndex,
    head: activation.goNavigation.head,
    target,
    text: targetText,
  };
}
const delay = () => new Promise((resolve) => setTimeout(resolve, 0));
async function until(predicate) {
  for (let n = 0; n < 100; n++) {
    if (predicate()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
  assert.ok(predicate(), "renderer did not settle");
}
async function fixture(fn) {
  view = { navigationActivation: activation };
  epoch = 0;
  calls = [];
  navResponse = reply;
  targetResponse = targetReply;
  landing = () => false;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = async (readValue = read) =>
    act(async () =>
      root.render(React.createElement(Harness, { read: readValue })),
    );
  const click = async (label) => {
    const b = [...host.querySelectorAll("button")].find(
      (x) => x.textContent === label,
    );
    assert.ok(b, `button ${label}`);
    await act(async () => {
      b.click();
      await delay();
    });
  };
  const caret = () => {
    const text = host.querySelector("pre[data-find-source]").firstChild;
    const selection = document.getSelection();
    selection.removeAllRanges();
    const range = document.createRange();
    range.setStart(text, readText.indexOf("main"));
    range.collapse(true);
    selection.addRange(range);
  };
  try {
    await render();
    await fn({ host, render, click, caret });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    document.getSelection().removeAllRanges();
  }
}
test("live only, no invocation on mount or unsupported/historical source", async () =>
  fixture(async ({ host, render }) => {
    assert.match(host.textContent, /Go to Definition/);
    assert.equal(calls.length, 0);
    await render({ ...read, revision: "HEAD" });
    assert.doesNotMatch(host.textContent, /Go to Definition/);
    await render({ ...read, fresh: false });
    assert.doesNotMatch(host.textContent, /Go to Definition/);
    view = { navigationActivation: { ...activation, goNavigation: undefined } };
    await render();
    assert.doesNotMatch(host.textContent, /Go to Definition/);
    assert.equal(calls.length, 0);
  }));
test("requires exact DOM caret; explicit definition request and verified destination landing", async () =>
  fixture(async ({ host, click, caret, render }) => {
    await click("Go to Definition");
    assert.match(host.textContent, /Place the caret/);
    assert.equal(calls.length, 0);
    let opened;
    landing = (v) => {
      opened = v;
      return true;
    };
    await render();
    caret();
    await click("Go to Definition");
    assert.equal(calls[0][0], "polyglot_tools_navigate");
    assert.equal(calls[0][1].request.sourceDigest, sha(readText));
    assert.equal(calls[0][1].request.line, 1);
    assert.equal(calls[0][1].request.character, 5);
    assert.match(host.textContent, /pkg\/util.go:2:6/);
    await click("pkg/util.go:2:6");
    assert.equal(calls[1][0], "polyglot_tools_read_navigation_target");
    assert.equal(calls[1][1].targetIndex, 0);
    await until(() => !!opened);
    assert.equal(opened.path, target.path);
    assert.equal(opened.sha, "worktree");
    assert.equal(opened.text, targetText);
  }));
test("references partial; changed destination does not land", async () =>
  fixture(async ({ host, click, caret }) => {
    caret();
    await click("Find References");
    assert.match(host.textContent, /Partial language results/);
    targetResponse = (args) => ({ ...targetReply(args), text: "wrong" });
    await click("pkg/util.go:2:6");
    await until(() => /unavailable or source changed/.test(host.textContent));
    assert.match(host.textContent, /unavailable or source changed/);
    assert.equal(
      host.querySelector('[aria-label="Read-only destination preview"]'),
      null,
    );
  }));
test("close while native request pending cancels exact operation and ignores late response", async () =>
  fixture(async ({ host, click, caret }) => {
    let resolve;
    navResponse = (args) =>
      new Promise((r) => {
        resolve = () => r(reply(args));
      });
    caret();
    await click("Go to Definition");
    assert.match(host.textContent, /Waiting for native/);
    await click("Cancel");
    assert.equal(calls[1][0], "polyglot_tools_cancel_navigation");
    assert.equal(calls[1][1].requestId, calls[0][1].request.requestId);
    await act(async () => {
      resolve();
      await delay();
    });
    assert.doesNotMatch(host.textContent, /pkg\/util.go/);
  }));
test("stale read retires native operation and late result", async () =>
  fixture(async ({ host, click, caret, render }) => {
    let resolve;
    navResponse = (args) =>
      new Promise((r) => {
        resolve = () => r(reply(args));
      });
    caret();
    await click("Go to Definition");
    await render({ ...read, path: "other.go", readRevision: 2 });
    assert.equal(calls[1][0], "polyglot_tools_cancel_navigation");
    await act(async () => {
      resolve();
      await delay();
    });
    assert.doesNotMatch(host.textContent, /pkg\/util.go/);
  }));
test("DOM caret rejects different painted text and surrogate split", () => {
  const host = document.createElement("div");
  host.innerHTML = "<pre data-find-source>foo🦀bar</pre>";
  document.body.append(host);
  const sel = document.getSelection();
  const r = document.createRange();
  r.setStart(host.firstChild.firstChild, 4);
  r.collapse(true);
  sel.addRange(r);
  assert.equal(api.readGoSourceCaret(host, "foo🦀bar", sel), null);
  assert.equal(api.readGoSourceCaret(host, "different", sel), null);
  host.remove();
  sel.removeAllRanges();
});

test("verified target with no existing source landing uses read-only bounded Peek", async () =>
  fixture(async ({ host, click, caret }) => {
    caret();
    await click("Go to Definition");
    await until(() => /pkg\/util.go:2:6/.test(host.textContent));
    await click("pkg/util.go:2:6");
    await until(
      () =>
        !!host.querySelector('[aria-label="Read-only destination preview"]'),
    );
    assert.match(
      host.querySelector('[aria-label="Read-only destination preview"]')
        .textContent,
      /func Example/,
    );
  }));
test("navigation target receipt completing after source changes cannot open", async () =>
  fixture(async ({ host, click, caret, render }) => {
    caret();
    await click("Go to Definition");
    await until(() => /pkg\/util.go:2:6/.test(host.textContent));
    let resolve;
    targetResponse = (args) =>
      new Promise((r) => {
        resolve = () => r(targetReply(args));
      });
    await click("pkg/util.go:2:6");
    await render({ ...read, path: "other.go", readRevision: 2 });
    assert.equal(calls.at(-1)[0], "polyglot_tools_cancel_navigation");
    await act(async () => {
      resolve();
      await delay();
    });
    assert.equal(
      host.querySelector('[aria-label="Read-only destination preview"]'),
      null,
    );
  }));
