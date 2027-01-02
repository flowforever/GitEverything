import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const source = fs
  .readFileSync(
    new URL("../src/features/project-tools/native-lsp-api.ts", import.meta.url),
    "utf8",
  )
  .replace(
    'import { invoke } from "@/lib/tauri/invoke";',
    "const invoke = async (command, args) => { globalThis.__lspCalls.push([command,args]); return globalThis.__lspResponse; };",
  )
  .replace(
    'import { projectId } from "./native-project-contract";',
    'const projectId = v => typeof v === "string" && /^[a-f0-9-]{36}$/.test(v);',
  );
const api = await import(
  "data:text/javascript;base64," +
    Buffer.from(stripTypeScriptTypes(source)).toString("base64")
);
const scope = { providerId: "ge.project.go", scopeId: "go" },
  activation = {
    leaseId: "lease",
    scopes: [scope],
    goNavigation: { scopeId: "go", head: "a".repeat(40) },
  },
  request = {
    requestId: "00000000-0000-4000-8000-000000000001",
    path: "cmd/main.go",
    head: "a".repeat(40),
    sourceDigest: "b".repeat(64),
    kind: "definition",
    line: 1,
    character: 2,
  };
const raw = {
  requestId: request.requestId,
  leaseId: "lease",
  scopeId: "go",
  providerId: "ge.project.go",
  head: request.head,
  path: request.path,
  sourceDigest: request.sourceDigest,
  partial: false,
  locations: [
    {
      path: "pkg/lib.go",
      sourceDigest: "c".repeat(64),
      range: {
        start: { line: 0, character: 0 },
        end: { line: 0, character: 1 },
      },
    },
  ],
};
test("exact source and native scope", () =>
  assert.equal(
    api.decodeLspNavigation(raw, activation, scope, request).locations.length,
    1,
  ));
for (const key of [
  "requestId",
  "leaseId",
  "scopeId",
  "providerId",
  "head",
  "path",
  "sourceDigest",
])
  test("reject foreign " + key, () =>
    assert.equal(
      api.decodeLspNavigation(
        { ...raw, [key]: "other" },
        activation,
        scope,
        request,
      ),
      null,
    ),
  );
for (const invalid of [
  "../outside.go",
  "/absolute.go",
  ".git/config.go",
  "pkg\\outside.go",
  "pkg%2foutside.go",
])
  test("reject " + invalid, () =>
    assert.equal(
      api.decodeLspNavigation(
        { ...raw, locations: [{ ...raw.locations[0], path: invalid }] },
        activation,
        scope,
        request,
      ),
      null,
    ),
  );
test("invalid coordinates", () =>
  assert.equal(
    api.decodeLspNavigation(
      {
        ...raw,
        locations: [
          {
            ...raw.locations[0],
            range: {
              start: { line: 1, character: 0 },
              end: { line: 0, character: 1 },
            },
          },
        ],
      },
      activation,
      scope,
      request,
    ),
    null,
  ));
test("references never exhaustive", () =>
  assert.equal(
    api.decodeLspNavigation(raw, activation, scope, {
      ...request,
      kind: "references",
    }).partial,
    true,
  ));
test("empty not proven absent", () =>
  assert.equal(
    api.decodeLspNavigation(
      { ...raw, locations: [] },
      activation,
      scope,
      request,
    ).partial,
    true,
  ));
test("exact click invocation only", async () => {
  globalThis.__lspCalls = [];
  globalThis.__lspResponse = raw;
  const v = await api.navigateLiveGo(activation, scope, request);
  assert.equal(v.locations.length, 1);
  assert.deepEqual(globalThis.__lspCalls, [
    ["polyglot_tools_navigate", { leaseId: "lease", scopeId: "go", request }],
  ]);
  await assert.rejects(() =>
    api.navigateLiveGo(activation, { ...scope }, request),
  );
  assert.equal(globalThis.__lspCalls.length, 1);
});

test("exact native target index, digest and scope are rechecked", async () => {
  const text = "package demo\n";
  const digest = Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
  const target = { ...raw.locations[0], sourceDigest: digest };
  globalThis.__lspCalls = [];
  const reply = {
    leaseId: "lease",
    scopeId: "go",
    requestId: request.requestId,
    targetIndex: 0,
    head: request.head,
    target,
    text,
  };
  globalThis.__lspResponse = reply;
  assert.equal(
    await api.readLiveGoTarget(activation, scope, request, target, 0),
    text,
  );
  assert.deepEqual(globalThis.__lspCalls[0], [
    "polyglot_tools_read_navigation_target",
    {
      leaseId: "lease",
      scopeId: "go",
      requestId: request.requestId,
      targetIndex: 0,
    },
  ]);
  globalThis.__lspResponse = { ...reply, text: "other" };
  await assert.rejects(() =>
    api.readLiveGoTarget(activation, scope, request, target, 0),
  );
  globalThis.__lspResponse = { ...reply, targetIndex: 1 };
  await assert.rejects(() =>
    api.readLiveGoTarget(activation, scope, request, target, 0),
  );
  await api.cancelLiveGo(activation, scope, request.requestId);
  assert.equal(
    globalThis.__lspCalls.at(-1)[0],
    "polyglot_tools_cancel_navigation",
  );
});

// Source-only cross-check for this intentionally unqualified native capability.
// This is not native execution or a substitute for hosted Rust compilation.
const nativeRoot =
  "../src-tauri/src/extensions/broker/project_context/native_issuer/polyglot";
const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const nativeLsp = read(`${nativeRoot}/lsp.rs`);
const nativeLinux = read(`${nativeRoot}/lsp/linux.rs`);
const nativeProvider = read(`${nativeRoot}.rs`);
const nativeHeld = read(`${nativeRoot}/lsp_held.rs`);
const rendererProvider = read(
  "../src/features/project-tools/PolyglotToolsRail.tsx",
);
const library = read("../src-tauri/src/lib.rs");
const commands = [
  "polyglot_tools_navigate",
  "polyglot_tools_cancel_navigation",
  "polyglot_tools_read_navigation_target",
];
function heldGate(lsp, linux, provider) {
  assert.match(lsp, /#\[cfg\(all\(test,target_os="linux"\)\)\]\s*mod linux;/);
  assert.match(
    lsp,
    /const fn qualification_enabled\(\)->bool\{cfg!\(all\(test,target_os="linux"\)\)\}/,
  );
  assert.match(
    lsp,
    /fn require_qualification\(\)->Result<\(\)>\{if qualification_enabled\(\)\{Ok\(\(\)\)\}else\{Err\(/,
  );
  for (const command of commands)
    assert.match(
      lsp,
      new RegExp(
        `async fn ${command}\\([^\\n]*?\\)\\s*->[^\\n]*?\\{\\s*require_qualification\\(\\)\\?;`,
      ),
    );
  assert.match(
    linux,
    /pub\(super\) fn navigate\([^\n]+\{\s*require_qualification\(\)\?;/,
  );
  assert.match(
    provider,
    /let go_navigation=if lsp::qualification_enabled\(\)\{receipts\.iter\(\)\.find\(\|x\|x\.provider_id=="ge\.project\.go"\)[^\n]*\}else\{None\};/,
  );
}
test("production and ordinary debug native LSP admission stays closed", () =>
  heldGate(nativeLsp, nativeLinux, nativeProvider));
test("held gate rejects Linux-only, debug, missing IPC check and forged activation mutants", () => {
  for (const mutant of [
    nativeLsp.replace(
      'cfg!(all(test,target_os="linux"))',
      'cfg!(target_os="linux")',
    ),
    nativeLsp.replace(
      '#[cfg(all(test,target_os="linux"))]\nmod linux;',
      '#[cfg(target_os="linux")]\nmod linux;',
    ),
    nativeLsp.replace(
      'cfg!(all(test,target_os="linux"))',
      'cfg!(all(debug_assertions,target_os="linux"))',
    ),
    nativeLsp.replace("    require_qualification()?;", ""),
  ])
    assert.throws(() => heldGate(mutant, nativeLinux, nativeProvider));
  assert.throws(() =>
    heldGate(
      nativeLsp,
      nativeLinux.replace("    require_qualification()?;", ""),
      nativeProvider,
    ),
  );
  assert.throws(() =>
    heldGate(
      nativeLsp,
      nativeLinux,
      nativeProvider.replace("if lsp::qualification_enabled()", "if true"),
    ),
  );
});
test("Renderer needs native proof and no competing language Run", () => {
  assert.match(
    rendererProvider,
    /navigationActivation:\s*result\.status === "ready"\s*&&\s*scoped\?\.activation\?\.goNavigation\s*&&\s*!scoped\.busy\s*&&\s*!scoped\.controlBusy\s*&&\s*!running\(scoped\.run\)/,
  );
  assert.doesNotMatch(
    rendererProvider,
    /navigationActivation:\s*(?:true|scoped\?\.activation\s*,)/,
  );
});
test("integrated registrations keep previous direct Run and installed source commands", () => {
  for (const command of [
    ...commands,
    "polyglot_tools_run_capability",
    "polyglot_tools_trust_tool",
    "polyglot_tools_run",
    "polyglot_tools_run_status",
    "polyglot_tools_stop",
    "project_tools_open_artifact",
    "project_tools_read_artifact",
    "project_tools_close_artifact",
  ])
    assert.equal(
      (library.match(new RegExp(`::${command},`, "g")) ?? []).length,
      1,
      command,
    );
});

function heldModule(provider, stub) {
  assert.match(
    provider,
    /#\[cfg\(all\(test,target_os="linux"\)\)\]\s*pub\(crate\) mod lsp;\s*#\[cfg\(not\(all\(test,target_os="linux"\)\)\)\]\s*#\[path="polyglot\/lsp_held\.rs"\]\s*pub\(crate\) mod lsp;/,
  );
  assert.match(stub, /const fn qualification_enabled\(\) -> bool \{ false \}/);
  for (const name of commands)
    assert.match(
      stub,
      new RegExp(
        String.raw`async fn ${name}\([\s\S]*?\) -> std::result::Result<\(\), String> \{\s*let _ = \([^;]*?\);\s*Err\(HELD\.into\(\)\)\s*\}`,
      ),
    );
  assert.equal((stub.match(/Err\(HELD\.into\(\)\)/g) ?? []).length, 3);
  assert.doesNotMatch(
    stub,
    /Command::|\.spawn\(|std::fs|\.dialog\(|\.app_handle\(|super::|crate::extensions/,
  );
}
test("normal app builds compile deny-only command module, not native LSP implementation", () =>
  heldModule(nativeProvider, nativeHeld));
test("release module selection and stub mutations fail closed", () => {
  assert.throws(() =>
    heldModule(
      nativeProvider.replace(
        '#[cfg(all(test,target_os="linux"))]\npub(crate) mod lsp;',
        '#[cfg(target_os="linux")]\npub(crate) mod lsp;',
      ),
      nativeHeld,
    ),
  );
  assert.throws(() =>
    heldModule(
      nativeProvider,
      nativeHeld.replace("Err(HELD.into())", "Ok(())"),
    ),
  );
  assert.throws(() =>
    heldModule(nativeProvider, nativeHeld.replace("{ false }", "{ true }")),
  );
});
