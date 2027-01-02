import { parse as parseToml } from "smol-toml";
import { parseUniqueJson } from "./node-json.ts";
import type {
  PolyglotCatalog,
  PolyglotManifest,
  PolyglotProject,
  PolyglotSnapshot,
  PolyglotTaskDescriptor,
  PolyglotTaskSelector,
} from "./polyglot-project-model.ts";

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const own = (v: unknown, k: string): unknown =>
  record(v) && Object.hasOwn(v, k) ? v[k] : undefined;
const safeName = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= 256 &&
  v.trim() === v &&
  !v.startsWith("-") &&
  ![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const parent = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf("/")));
const displayName = (file: PolyglotManifest) =>
  base(parent(file.path)) || base(file.path);
function boundedToml(text: string) {
  // Parse only bounded static inputs. Never interpret values as executable code.
  if (text.length > 64 * 1024 || text.includes("\0")) throw Error("toml-size");
  const value: unknown = parseToml(text);
  const pending: [unknown, number][] = [[value, 0]];
  let nodes = 0;
  while (pending.length) {
    const [node, depth] = pending.pop()!;
    if (++nodes > 16000 || depth > 40) throw Error("toml-complexity");
    if (record(node) || Array.isArray(node))
      for (const value of Object.values(node)) pending.push([value, depth + 1]);
  }
  return value;
}
function checkedXml(text: string, kind: "project" | "Project"): Element {
  // XML parser is the inert browser DOM parser, with DTD/entities rejected
  // before parsing. No XSLT, HTML insertion, external/resource processing.
  if (
    text.length > 64 * 1024 ||
    /<!\s*(DOCTYPE|ENTITY)/i.test(text) ||
    text.includes("\0") ||
    typeof DOMParser === "undefined"
  )
    throw Error("xml-unsupported");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const root = doc.documentElement;
  if (
    doc.doctype ||
    doc.getElementsByTagName("parsererror").length ||
    root.localName !== kind
  )
    throw Error("xml-invalid");
  const allowed =
    kind === "project"
      ? ["", "http://maven.apache.org/POM/4.0.0"]
      : ["", "http://schemas.microsoft.com/developer/msbuild/2003"];
  if (!allowed.includes(root.namespaceURI ?? "")) throw Error("xml-namespace");
  // Bound depth/node count and reject other processing instructions.
  const pending: [Node, number][] = [[doc, 0]];
  let nodes = 0;
  while (pending.length) {
    const [node, depth] = pending.pop()!;
    if (++nodes > 10000 || depth > 40 || node.nodeType === 7)
      throw Error("xml-complexity");
    for (const child of Array.from(node.childNodes))
      pending.push([child, depth + 1]);
  }
  return root;
}
function directText(root: Element, key: string): string | null {
  const children = Array.from(root.children).filter(
    (el) => el.localName === key && el.namespaceURI === root.namespaceURI,
  );
  if (children.length !== 1 || children[0].children.length !== 0) return null;
  const value = children[0].textContent?.trim();
  return safeName(value) && !value.includes("${") ? value : null;
}
function goIdentity(text: string, name: string): string | null {
  if (text.length > 64 * 1024 || text.includes("\0")) throw Error("go-size");
  // Accept conservative ordinary module paths and known workspace version
  // directive. No import/build evaluation or parsing executable Go source.
  const directives = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("//"));
  if (name === "go.mod") {
    const matches = directives.filter((line) => /^module(?:\s|$)/.test(line));
    if (matches.length !== 1) throw Error("go-module");
    const value = /^module\s+([A-Za-z0-9._~/-]+)(?:\s+\/\/.*)?$/.exec(
      matches[0],
    )?.[1];
    if (
      !value ||
      !safeName(value) ||
      value.startsWith("/") ||
      value.split("/").some((p) => !p || p === "." || p === "..")
    )
      throw Error("go-module");
    return value;
  }
  const versions = directives.filter((line) => /^go(?:\s|$)/.test(line));
  if (
    versions.length !== 1 ||
    !/^go\s+\d+\.\d+(?:\.\d+)?(?:\s+\/\/.*)?$/.test(versions[0])
  )
    throw Error("go-work");
  return null;
}
function parseManifest(
  snapshot: PolyglotSnapshot,
  file: PolyglotManifest,
): PolyglotProject | null {
  const name = base(file.path),
    root = parent(file.path);
  let label = displayName(file);
  const tasks: PolyglotTaskDescriptor[] = [];
  let recognition: PolyglotProject["recognition"] = "parsed";
  let taskDiscovery: PolyglotProject["taskDiscovery"] = "static";
  const add = (
    selector: PolyglotTaskSelector,
    source: PolyglotTaskDescriptor["source"],
    location: PolyglotTaskDescriptor["location"] = null,
  ) => {
    if (!safeName(selector.name) || tasks.length >= 256) return;
    tasks.push({
      providerId: snapshot.providerId,
      id: JSON.stringify([
        snapshot.providerId,
        snapshot.identity.checkoutId,
        snapshot.identity.worktreeId,
        file.path,
        selector.kind,
        selector.name,
      ]),
      projectRoot: root,
      selector,
      manifestPath: file.path,
      manifestDigest: file.digest,
      location,
      title: selector.name,
      status: "unavailable",
      reason: "Native Runner unavailable",
      source,
    });
  };
  const text = file.text;
  const evidence = () => {
    recognition = "presence-only";
    taskDiscovery = "interactive-required";
  };
  switch (snapshot.providerId) {
    case "ge.project.maven": {
      if (name !== "pom.xml" || text === undefined) return null;
      const xml = checkedXml(text, "project");
      const artifact = directText(xml, "artifactId");
      if (!artifact || directText(xml, "modelVersion") !== "4.0.0")
        throw Error("maven-model");
      label = artifact;
      for (const phase of [
        "validate",
        "compile",
        "test",
        "package",
        "verify",
      ] as const)
        add({ kind: "maven-phase", name: phase }, "standard-tool-command");
      break;
    }
    case "ge.project.gradle":
      if (
        ![
          "build.gradle",
          "build.gradle.kts",
          "settings.gradle",
          "settings.gradle.kts",
        ].includes(name) ||
        text !== undefined
      )
        return null;
      evidence();
      add({ kind: "gradle-discovery", name: "tasks" }, "standard-tool-command");
      break;
    case "ge.project.cargo": {
      if (name !== "Cargo.toml" || text === undefined) return null;
      const value = boundedToml(text);
      const pkg = own(value, "package");
      const workspace = own(value, "workspace");
      const pkgName = own(pkg, "name");
      if (!safeName(pkgName) && !record(workspace)) throw Error("cargo-model");
      if (safeName(pkgName)) label = pkgName;
      for (const command of ["check", "build", "test"] as const)
        add({ kind: "cargo-command", name: command }, "standard-tool-command");
      break;
    }
    case "ge.project.python": {
      if (name !== "pyproject.toml") {
        if (
          !["Pipfile", "setup.py", "setup.cfg", "requirements.txt"].includes(
            name,
          ) ||
          text !== undefined
        )
          return null;
        evidence();
        break;
      }
      if (text === undefined) return null;
      const value = boundedToml(text);
      const project = own(value, "project");
      const tool = own(value, "tool");
      const poetry = own(tool, "poetry");
      if (
        !record(project) &&
        !record(poetry) &&
        !record(own(value, "build-system"))
      )
        throw Error("python-model");
      const projectName = own(project, "name") ?? own(poetry, "name");
      if (safeName(projectName)) label = projectName;
      const scripts = own(project, "scripts") ?? own(poetry, "scripts");
      if (scripts !== undefined && !record(scripts))
        throw Error("python-scripts");
      add(
        { kind: "python-command", name: "unittest" },
        "standard-tool-command",
      );
      // Entry point declarations are not installed executable paths. Return
      // names only; no import, command string, invocation or fake source span.
      if (record(scripts))
        for (const [key, val] of Object.entries(scripts)) {
          if (
            typeof val === "string" &&
            /^[A-Za-z_][\w.]*(?::[A-Za-z_][\w.]*)?$/.test(val)
          )
            add({ kind: "python-entry-point", name: key }, "declared");
        }
      break;
    }
    case "ge.project.go": {
      if (!["go.mod", "go.work"].includes(name) || text === undefined)
        return null;
      const module = goIdentity(text, name);
      if (module) {
        label = module;
        for (const command of ["build", "test"] as const)
          add({ kind: "go-command", name: command }, "standard-tool-command");
      } else taskDiscovery = "interactive-required";
      break;
    }
    case "ge.project.dotnet": {
      if (/\.slnx?$/.test(name) && text === undefined) {
        evidence();
        break;
      }
      if (!/\.(cs|fs|vb)proj$/.test(name) || text === undefined) return null;
      checkedXml(text, "Project");
      add({ kind: "dotnet-command", name: "build" }, "standard-tool-command");
      break;
    }
    case "ge.project.swift":
      if (name !== "Package.swift" || text !== undefined) return null;
      evidence();
      break;
    case "ge.project.composer": {
      if (name !== "composer.json" || text === undefined) return null;
      const parsed = parseUniqueJson(text);
      if (!record(parsed.value)) throw Error("composer-model");
      const packageName = own(parsed.value, "name");
      if (safeName(packageName)) label = packageName;
      const scripts = own(parsed.value, "scripts");
      if (scripts !== undefined && !record(scripts))
        throw Error("composer-scripts");
      if (record(scripts))
        for (const [key, val] of Object.entries(scripts)) {
          const loc = parsed.scripts.get(key);
          if (
            loc &&
            (typeof val === "string" ||
              (Array.isArray(val) && val.every((v) => typeof v === "string")))
          )
            add({ kind: "composer-script", name: key }, "declared", {
              keyRange: loc.keyRange,
              valueRange: loc.valueRange,
            });
        }
      break;
    }
    case "ge.project.ruby":
      if (!["Gemfile", "Rakefile"].includes(name) || text !== undefined)
        return null;
      evidence();
      break;
    case "ge.project.cmake":
      if (
        !["CMakeLists.txt", "CMakePresets.json"].includes(name) ||
        text !== undefined
      )
        return null;
      evidence();
      break;
    case "ge.project.make":
      if (
        !["Makefile", "makefile", "GNUmakefile"].includes(name) ||
        text !== undefined
      )
        return null;
      evidence();
      break;
  }
  return {
    providerId: snapshot.providerId,
    root,
    name: label,
    manifestPath: file.path,
    manifestDigest: file.digest,
    recognition,
    taskDiscovery,
    tasks,
  };
}
/** Pure projection of a scoped native snapshot. No registry, filesystem,
 * process, network, build-script evaluation or language edits. */
export function discoverPolyglotProject(
  snapshot: PolyglotSnapshot,
): PolyglotCatalog {
  const projects: PolyglotProject[] = [];
  const problems: { path: string; code: string }[] = [];
  for (const file of snapshot.files) {
    try {
      const project = parseManifest(snapshot, file);
      if (project) projects.push(project);
    } catch {
      problems.push({
        path: file.path,
        code: "unsupported-or-invalid-static-manifest",
      });
    }
  }
  const recognized =
    snapshot.providerId === "ge.project.gradle"
      ? projects.filter(
          (entry, index) =>
            !projects.some(
              (other, otherIndex) =>
                other.root === entry.root &&
                otherIndex !== index &&
                ((base(other.manifestPath).startsWith("settings.gradle") &&
                  !base(entry.manifestPath).startsWith("settings.gradle")) ||
                  (base(other.manifestPath).startsWith("settings.gradle") ===
                    base(entry.manifestPath).startsWith("settings.gradle") &&
                    otherIndex < index)),
            ),
        )
      : projects;
  return {
    schemaVersion: 1,
    providerId: snapshot.providerId,
    identity: snapshot.identity,
    complete: snapshot.complete && problems.length === 0,
    projects: recognized,
    problems,
  };
}
