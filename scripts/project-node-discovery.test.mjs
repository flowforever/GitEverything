import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { nodeProjectProvider } from "../src/features/project-tools/node-project-provider.ts";
import { safeRelativePath } from "../src/features/project-tools/node-workspaces.ts";

const identity = {
  checkoutId: "fixture-checkout",
  worktreeId: "fixture-worktree",
  generation: "1",
  revision: "fixture-revision",
};
const textTypes = new Set([
  "package.json",
  "pnpm-workspace.yaml",
  ".yarnrc.yml",
]);
const evidenceTypes = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  ".pnp.cjs",
  ".pnp.js",
]);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
function fixture(fn) {
  const root = mkdtempSync(join(tmpdir(), "ge-project-node-"));
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
function file(root, path, value) {
  const target = join(root, path);
  mkdirSync(resolve(target, ".."), { recursive: true });
  writeFileSync(
    target,
    typeof value === "string" ? value : JSON.stringify(value),
  );
}
/** Real synthetic no-subprocess fixture reader implementing the host input
 * shape. It is NOT the proposed native production capability boundary. */
function readFixture(root) {
  const canonical = realpathSync(root);
  const files = [];
  const readPaths = [];
  let complete = true;
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const p = join(directory, entry.name);
      const rel = relative(canonical, p).split(sep).join("/");
      if (!safeRelativePath(rel)) continue;
      if (entry.isSymbolicLink() || lstatSync(p).isSymbolicLink()) {
        complete = false;
        continue;
      }
      if (entry.isDirectory()) {
        visit(p);
        continue;
      }
      if (
        !entry.isFile() ||
        (!textTypes.has(entry.name) && !evidenceTypes.has(entry.name))
      )
        continue;
      if (!realpathSync(p).startsWith(canonical + sep)) {
        complete = false;
        continue;
      }
      if (textTypes.has(entry.name)) {
        const bytes = readFileSync(p);
        readPaths.push(rel);
        files.push({
          path: rel,
          digest: digest(bytes),
          text: bytes.toString("utf8"),
        });
      } else {
        // Presence-only input. Never read/evaluate a PnP JS file or a lockfile.
        const meta = lstatSync(p);
        files.push({
          path: rel,
          digest: digest(
            Buffer.from(rel + ":" + meta.size + ":" + meta.mtimeMs),
          ),
        });
      }
    }
  };
  visit(canonical);
  return { snapshot: { identity, files, complete }, readPaths };
}
const model = (catalog, root) => catalog.projects.find((p) => p.root === root);
const names = (m) => m.tasks.map((t) => t.selector.name);

test("real npm monorepo fixture; exact script keys, no automatic commands", () =>
  fixture((root) => {
    file(root, "package.json", {
      name: "root",
      packageManager: "npm@11.1.0",
      workspaces: ["packages/*", "!packages/excluded"],
      scripts: {
        test: "touch SHOULD_NOT_RUN",
        build: "node -e 'globalThis.leak=1'",
      },
    });
    file(root, "package-lock.json", "lock");
    file(root, "packages/app/package.json", {
      name: "app",
      scripts: { test: "exit 1" },
    });
    file(root, "packages/excluded/package.json", {
      name: "ex",
      scripts: { test: "echo ex" },
    });
    file(root, "node_modules/dependency/package.json", {
      name: "dep",
      scripts: { install: "exit 99" },
    });
    const { snapshot } = readFixture(root);
    const c = nodeProjectProvider.discover(snapshot);
    assert.equal(c.complete, true);
    assert.deepEqual(names(model(c, "")), ["build", "test"]);
    assert.equal(model(c, "packages/app").workspaceRoot, "");
    assert.equal(model(c, "packages/app").manager.manager, "npm");
    assert.equal(model(c, "packages/excluded").workspaceRoot, undefined);
    assert.equal(model(c, "packages/excluded").manager.status, "unavailable");
    assert.equal(model(c, "node_modules/dependency"), undefined);
    assert.equal(existsSync(join(root, "SHOULD_NOT_RUN")), false);
    assert.equal(globalThis.leak, undefined);
    assert.ok(!JSON.stringify(c).includes("touch SHOULD_NOT_RUN"));
    assert.equal(
      model(c, "packages/app").tasks[0].manifestDigest,
      digest(readFileSync(join(root, "packages/app/package.json"))),
    );
  }));

test("pnpm YAML packages block, root without package.json, exclusion and no fallback", () =>
  fixture((root) => {
    file(
      root,
      "pnpm-workspace.yaml",
      "packages:\n  - 'apps/*' # app\n  - 'packages/**'\n  - '!packages/private/**'\n",
    );
    file(root, "pnpm-lock.yaml", "lock");
    file(root, "apps/web/package.json", {
      name: "web",
      scripts: { dev: "vite" },
    });
    file(root, "packages/nested/lib/package.json", {
      scripts: { build: "tsc" },
    });
    file(root, "packages/private/core/package.json", {
      scripts: { build: "tsc" },
    });
    const c = nodeProjectProvider.discover(readFixture(root).snapshot);
    assert.equal(c.complete, true);
    assert.equal(model(c, "").manifestPath, "pnpm-workspace.yaml");
    assert.equal(model(c, "apps/web").workspaceRoot, "");
    assert.equal(model(c, "packages/nested/lib").manager.manager, "pnpm");
    assert.equal(
      model(c, "packages/private/core").manager.status,
      "unavailable",
    );
  }));

test("Yarn PnP without node_modules, loader not even read; declared task exact", () =>
  fixture((root) => {
    file(root, "package.json", {
      packageManager: "yarn@4.5.1",
      scripts: { "test:unit": "yarn test", "/unsafe/": "echo bad" },
    });
    file(root, "yarn.lock", "lock");
    file(root, ".yarnrc.yml", "nodeLinker: pnp\n");
    file(root, ".pnp.cjs", "throw new Error('UNSAFE LOADER MUST NOT RUN');");
    const { snapshot, readPaths } = readFixture(root);
    assert.ok(!readPaths.includes(".pnp.cjs"));
    assert.equal(existsSync(join(root, "node_modules")), false);
    const c = nodeProjectProvider.discover(snapshot);
    const m = model(c, "");
    assert.equal(m.manager.manager, "yarn");
    assert.equal(m.linker, "pnp");
    assert.equal(
      m.tasks.find((t) => t.title === "test:unit").status,
      "discovered",
    );
    assert.equal(
      m.tasks.find((t) => t.title === "/unsafe/").status,
      "unavailable",
    );
    assert.ok(!JSON.stringify(c).includes("UNSAFE LOADER"));
  }));

test("packageManager and locks disagree, no implicit npm fallback", () =>
  fixture((root) => {
    file(root, "package.json", {
      packageManager: "pnpm@10.1.0",
      scripts: { dev: "vite" },
    });
    file(root, "yarn.lock", "lock");
    file(root, "package-lock.json", "lock");
    const m = model(
      nodeProjectProvider.discover(readFixture(root).snapshot),
      "",
    );
    assert.equal(m.manager.status, "ambiguous");
    assert.equal(m.tasks[0].status, "unavailable");
  }));

test("duplicate keys, malformed JSON, unsupported YAML and escaping symlink remain incomplete", () =>
  fixture((root) => {
    const other = mkdtempSync(join(tmpdir(), "ge-project-sensitive-"));
    try {
      file(other, "package.json", { scripts: { secret: "DO_NOT_READ" } });
      file(
        root,
        "package.json",
        '{"name":"a","scripts":{"test":"one","te\\u0073t":"another"}}',
      );
      file(root, "apps/bad/package.json", '{"scripts":');
      file(root, "nested/package.json", { scripts: { dev: "serve" } });
      file(root, "pnpm-workspace.yaml", "packages: &alias [apps/*]\n");
      symlinkSync(
        other,
        join(root, "escape"),
        process.platform === "win32" ? "junction" : "dir",
      );
      const { snapshot, readPaths } = readFixture(root);
      assert.equal(snapshot.complete, false);
      assert.ok(!readPaths.some((p) => p.startsWith("escape/")));
      const cat = nodeProjectProvider.discover(snapshot);
      assert.equal(cat.complete, false);
      assert.ok(
        cat.problems.some((p) => p.code === "malformed-or-duplicate-json"),
      );
      assert.equal(model(cat, "escape"), undefined);
      assert.ok(!JSON.stringify(cat).includes("DO_NOT_READ"));
      assert.equal(model(cat, "nested").tasks[0].status, "unavailable");
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  }));

test("duplicate snapshot files and bad host paths never select arbitrary manifest", () => {
  const text =
    '{"packageManager":"npm@11.1.0","scripts":{"build":"private command"}}';
  const same = {
    path: "package.json",
    digest: digest(Buffer.from(text)),
    text,
  };
  const c = nodeProjectProvider.discover({
    identity,
    complete: true,
    files: [
      same,
      same,
      { ...same, path: "../outside/package.json" },
      { ...same, path: "node_modules/x/package.json" },
    ],
  });
  assert.equal(c.complete, false);
  assert.equal(c.projects.length, 0);
  assert.ok(!JSON.stringify(c).includes("outside/"));
});

test("exact inline source ranges and digest; escaped keys, nested decoys and historical veto", async () =>
  fixture((root) => {
    const text =
      '{\r\n  "description":"scripts",\r\n  "nested":{"scripts":{"decoy":"not a task"}},\r\n  "packageManager":"npm@11.0.0",\r\n  "scripts": {\r\n    "te\\u0073t": "node fixture",\r\n    "build":"echo build"\r\n  }\r\n}';
    file(root, "package.json", text);
    const c = nodeProjectProvider.discover(readFixture(root).snapshot);
    const task = model(c, "").tasks.find((t) => t.title === "test");
    assert.equal(task.location.keyRange.start.line, 6);
    assert.equal(task.location.keyRange.start.column, 5);
    assert.equal(
      text.slice(
        task.location.keyRange.start.offset,
        task.location.keyRange.end.offset,
      ),
      '"te\\u0073t"',
    );
    assert.equal(
      text.slice(
        task.location.valueRange.start.offset,
        task.location.valueRange.end.offset,
      ),
      '"node fixture"',
    );
    assert.deepEqual(names(model(c, "")), ["build", "test"]);
    assert.ok(!JSON.stringify(c).includes("not a task"));
    const second = nodeProjectProvider.discover(readFixture(root).snapshot);
    assert.equal(second.projects[0].tasks[1].id, task.id);
  }));

import { projectTasksForVisibleManifest } from "../src/features/project-tools/project-model.ts";

test("source lens never marks stale digest, wrong file or another checkout; execution remains unavailable", () =>
  fixture((root) => {
    file(root, "package.json", {
      packageManager: "npm@11.0.0",
      scripts: { test: "echo pass" },
    });
    const c = nodeProjectProvider.discover(readFixture(root).snapshot);
    const visible = {
      identity,
      manifestPath: "package.json",
      manifestDigest: c.projects[0].manifestDigest,
      source: "worktree",
    };
    assert.equal(projectTasksForVisibleManifest(c, visible).length, 1);
    assert.equal(
      projectTasksForVisibleManifest(c, visible)[0].execution,
      "unavailable",
    );
    assert.equal(
      projectTasksForVisibleManifest(c, { ...visible, source: "historical" })[0]
        .reason,
      "Historical comparison is not a local execution source",
    );
    assert.deepEqual(
      projectTasksForVisibleManifest(c, {
        ...visible,
        manifestDigest: "0".repeat(64),
      }),
      [],
    );
    assert.deepEqual(
      projectTasksForVisibleManifest(c, {
        ...visible,
        manifestPath: "other/package.json",
      }),
      [],
    );
    assert.deepEqual(
      projectTasksForVisibleManifest(c, {
        ...visible,
        identity: { ...identity, generation: "2" },
      }),
      [],
    );
  }));

import { projectTaskRailGroups } from "../src/features/project-tools/project-model.ts";

test("rail groups only recognized enabled provider, nests declared workspace and keeps stable identity", () =>
  fixture((root) => {
    file(root, "package.json", {
      name: "root",
      packageManager: "npm@11.0.0",
      workspaces: ["packages/*"],
    });
    file(root, "packages/one/package.json", {
      name: "one",
      scripts: { test: "echo pass" },
    });
    const c = nodeProjectProvider.discover(readFixture(root).snapshot);
    assert.deepEqual(projectTaskRailGroups(c, false), []);
    assert.deepEqual(projectTaskRailGroups({ ...c, projects: [] }, true), []);
    const [group] = projectTaskRailGroups(c, true);
    assert.equal(group.title, "NPM Scripts");
    assert.equal(group.projects[0].project.root, "");
    assert.equal(group.projects[0].children[0].project.root, "packages/one");
    const [next] = projectTaskRailGroups(
      { ...c, identity: { ...identity, generation: "2" } },
      true,
    );
    assert.equal(next.id, group.id);
    const [different] = projectTaskRailGroups(
      { ...c, identity: { ...identity, worktreeId: "other-worktree" } },
      true,
    );
    assert.notEqual(different.id, group.id);
  }));

test("shared YAML AST accepts flow workspace and rejects duplicate Yarn linker keys", () =>
  fixture((root) => {
    file(
      root,
      "pnpm-workspace.yaml",
      "packages: ['apps/*', '!apps/private']\n",
    );
    file(root, "pnpm-lock.yaml", "lock");
    file(root, "apps/web/package.json", { scripts: { test: "echo pass" } });
    file(root, "apps/private/package.json", { scripts: { dev: "no" } });
    const c = nodeProjectProvider.discover(readFixture(root).snapshot);
    assert.equal(model(c, "apps/web").manager.manager, "pnpm");
    assert.equal(model(c, "apps/private").manager.status, "unavailable");
    file(root, "isolated/package.json", {
      packageManager: "yarn@4.0.0",
      scripts: { test: "exit 1" },
    });
    file(
      root,
      "isolated/.yarnrc.yml",
      "nodeLinker: pnp\nnodeLinker: node-modules\n",
    );
    const next = nodeProjectProvider.discover(readFixture(root).snapshot);
    assert.equal(model(next, "isolated").linker, "unknown");
    assert.equal(next.complete, false);
    assert.ok(
      next.problems.some(
        (p) => p.code === "unsupported-or-malformed-yarn-config",
      ),
    );
  }));
