import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  decodePolyglotSnapshot,
  projectProviderIds,
} from "../src/features/project-tools/polyglot-project-model.ts";
import { discoverPolyglotProject } from "../src/features/project-tools/polyglot-project-provider.ts";

const dom = new JSDOM();
globalThis.DOMParser = dom.window.DOMParser;
const identity = {
  checkoutId: "checkout",
  worktreeId: "worktree",
  generation: "generation",
  revision: "observation",
};
const manifest = (path, text) => ({
  path,
  digest: createHash("sha256")
    .update(text ?? path)
    .digest("hex"),
  ...(text === undefined ? {} : { text }),
});
function inspect(id, files, complete = true) {
  const providerId = `ge.project.${id}`;
  const snapshot = decodePolyglotSnapshot(
    { providerId, identity, files, complete },
    providerId,
    identity,
  );
  assert.ok(snapshot);
  return discoverPolyglotProject(snapshot);
}
test("all eleven independent provider IDs are exact; wrong scope or unapproved text rejects", () => {
  assert.equal(new Set(projectProviderIds).size, 11);
  const providerId = "ge.project.cargo";
  const value = {
    providerId,
    identity,
    files: [manifest("Cargo.toml", "[package]\nname='demo'")],
    complete: true,
  };
  assert.ok(decodePolyglotSnapshot(value, providerId, identity));
  for (const changed of [
    { providerId: "ge.project.python" },
    { identity: { ...identity, generation: "old" } },
    { files: [manifest("pyproject.toml", "[project]")] },
    { files: [manifest("Cargo.lock", "not allowed")] },
    { files: [manifest("../Cargo.toml", "x")] },
    { files: [...value.files, ...value.files] },
  ])
    assert.equal(
      decodePolyglotSnapshot({ ...value, ...changed }, providerId, identity),
      null,
    );
  assert.equal(
    decodePolyglotSnapshot(
      {
        providerId: "ge.project.gradle",
        identity,
        files: [manifest("build.gradle", "execute")],
        complete: true,
      },
      "ge.project.gradle",
      identity,
    ),
    null,
  );
});
test("Maven XML strict namespace, exact artifact and standard phases; DTD and malformed inputs denied", () => {
  const valid =
    '<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><artifactId>demo</artifactId></project>';
  const c = inspect("maven", [manifest("app/pom.xml", valid)]);
  assert.equal(c.projects[0].name, "demo");
  assert.equal(c.projects[0].root, "app");
  assert.deepEqual(
    c.projects[0].tasks.map((t) => t.selector.name),
    ["validate", "compile", "test", "package", "verify"],
  );
  for (const bad of [
    '<!DOCTYPE project [<!ENTITY x SYSTEM "file:///example">]>' + valid,
    valid.replace("</project>", ""),
    valid.replace(
      "http://maven.apache.org/POM/4.0.0",
      "https://example.invalid",
    ),
  ]) {
    const c = inspect("maven", [manifest("pom.xml", bad)]);
    assert.equal(c.complete, false);
    assert.equal(c.projects.length, 0);
  }
});
test("Cargo and Python TOML real parser: standard cargo tasks, declared Python entrypoints only, no fabricated span", () => {
  const cargo = inspect("cargo", [
    manifest(
      "crates/demo/Cargo.toml",
      "[package]\nname='demo'\nversion='0.1.0'",
    ),
    manifest("Cargo.lock"),
  ]);
  assert.equal(cargo.projects[0].name, "demo");
  assert.equal(cargo.projects.length, 1);
  assert.ok(
    cargo.projects[0].tasks.every(
      (t) => t.location === null && t.source === "standard-tool-command",
    ),
  );
  const py = inspect("python", [
    manifest(
      "pyproject.toml",
      "[project]\nname='demo'\n[project.scripts]\ncli='module:main'\nwrong='bash -c bad'",
    ),
  ]);
  assert.deepEqual(
    py.projects[0].tasks.map((t) => t.selector.name),
    ["unittest", "cli"],
  );
  assert.equal(py.projects[0].tasks[1].location, null);
  assert.equal(
    inspect("cargo", [
      manifest("Cargo.toml", "[package]\nname='demo'\nname='duplicate'"),
    ]).complete,
    false,
  );
});
test("Go exact module directive and workspace evidence; malformed/duplicate module denied", () => {
  const c = inspect("go", [
    manifest("go.mod", "module example.com/demo\n\ngo 1.25\n"),
    manifest("nested/go.work", "go 1.25\nuse ./app\n"),
  ]);
  assert.equal(c.projects[0].name, "example.com/demo");
  assert.deepEqual(
    c.projects[0].tasks.map((x) => x.title),
    ["build", "test"],
  );
  assert.equal(c.projects[1].tasks.length, 0);
  assert.equal(c.projects[1].taskDiscovery, "interactive-required");
  assert.equal(
    inspect("go", [manifest("go.mod", "module example/a\nmodule example/b")])
      .complete,
    false,
  );
});
test("Gradle, Swift, Ruby, CMake, Make recognize evidence, never guess dynamic task names", () => {
  for (const [id, path] of [
    ["gradle", "build.gradle.kts"],
    ["swift", "Package.swift"],
    ["ruby", "Gemfile"],
    ["cmake", "CMakeLists.txt"],
    ["make", "Makefile"],
  ]) {
    const c = inspect(id, [manifest(path)]);
    assert.equal(c.projects[0].recognition, "presence-only");
    assert.equal(c.projects[0].taskDiscovery, "interactive-required");
    if (id === "gradle")
      assert.deepEqual(
        c.projects[0].tasks.map((t) => t.selector),
        [{ kind: "gradle-discovery", name: "tasks" }],
      );
    else assert.deepEqual(c.projects[0].tasks, []);
  }
});
test("Composer exact JSON script locations and .NET inert XML, all Runner states unavailable", () => {
  const text =
    '{\n "name":"vendor/demo",\n "scripts":{"build":"secret command","test":["example"]}\n}';
  const c = inspect("composer", [manifest("composer.json", text)]);
  assert.equal(c.projects[0].tasks.length, 2);
  const build = c.projects[0].tasks[0];
  assert.equal(
    text.slice(
      build.location.keyRange.start.offset,
      build.location.keyRange.end.offset,
    ),
    '"build"',
  );
  assert.equal(build.location.keyRange.start.line, 3);
  assert.ok(!JSON.stringify(c).includes("secret command"));
  const net = inspect("dotnet", [
    manifest(
      "demo.csproj",
      '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>',
    ),
  ]);
  assert.deepEqual(
    net.projects[0].tasks.map((t) => t.selector.kind),
    ["dotnet-command"],
  );
  for (const t of [...c.projects[0].tasks, ...net.projects[0].tasks]) {
    assert.equal(t.status, "unavailable");
    assert.equal(t.reason, "Native Runner unavailable");
  }
});
