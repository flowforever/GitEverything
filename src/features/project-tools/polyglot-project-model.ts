import type {
  ProjectTaskDescriptor,
  SnapshotIdentity,
  SourceRange,
} from "./project-model.ts";
export const projectProviderIds = [
  "ge.project.maven",
  "ge.project.gradle",
  "ge.project.cargo",
  "ge.project.python",
  "ge.project.go",
  "ge.project.dotnet",
  "ge.project.swift",
  "ge.project.composer",
  "ge.project.ruby",
  "ge.project.cmake",
  "ge.project.make",
] as const;
export type PolyglotProvider = (typeof projectProviderIds)[number];
export type PolyglotTaskSelector =
  | {
      kind: "maven-phase";
      name: "validate" | "compile" | "test" | "package" | "verify";
    }
  | { kind: "cargo-command"; name: "check" | "build" | "test" }
  | { kind: "python-entry-point"; name: string }
  | { kind: "python-command"; name: "unittest" }
  | { kind: "gradle-discovery"; name: "tasks" }
  | { kind: "gradle-task"; name: string }
  | { kind: "go-command"; name: "build" | "test" }
  | { kind: "dotnet-command"; name: "build" }
  | { kind: "composer-script"; name: string };
export type PolyglotTaskDescriptor = Readonly<{
  providerId: PolyglotProvider;
  id: string;
  projectRoot: string;
  selector: PolyglotTaskSelector;
  manifestPath: string;
  manifestDigest: string;
  location: Readonly<{ keyRange: SourceRange; valueRange: SourceRange }> | null;
  title: string;
  status: "unavailable";
  reason: "Native Runner unavailable";
  source: "declared" | "standard-tool-command" | "native-discovered";
}>;
export type SharedProjectTask = ProjectTaskDescriptor | PolyglotTaskDescriptor;
export type PolyglotProject = Readonly<{
  providerId: PolyglotProvider;
  root: string;
  name: string;
  manifestPath: string;
  manifestDigest: string;
  recognition: "parsed" | "presence-only";
  taskDiscovery: "static" | "interactive-required";
  tasks: readonly PolyglotTaskDescriptor[];
}>;
export type PolyglotManifest = Readonly<{
  path: string;
  digest: string;
  text?: string;
}>;
export type PolyglotSnapshot = Readonly<{
  providerId: PolyglotProvider;
  identity: SnapshotIdentity;
  files: readonly PolyglotManifest[];
  complete: boolean;
}>;
export type PolyglotCatalog = Readonly<{
  schemaVersion: 1;
  providerId: PolyglotProvider;
  identity: SnapshotIdentity;
  complete: boolean;
  projects: readonly PolyglotProject[];
  problems: readonly { path: string; code: string }[];
}>;
/** Identical native closed allowlist. Executable build programs remain evidence only. */
export function manifestMode(
  id: PolyglotProvider,
  name: string,
): "text" | "evidence" | null {
  switch (id) {
    case "ge.project.maven":
      return name === "pom.xml" ? "text" : null;
    case "ge.project.gradle":
      return [
        "build.gradle",
        "build.gradle.kts",
        "settings.gradle",
        "settings.gradle.kts",
        "gradle.properties",
        "libs.versions.toml",
      ].includes(name)
        ? "evidence"
        : null;
    case "ge.project.cargo":
      return name === "Cargo.toml"
        ? "text"
        : name === "Cargo.lock"
          ? "evidence"
          : null;
    case "ge.project.python":
      return name === "pyproject.toml"
        ? "text"
        : [
              "poetry.lock",
              "uv.lock",
              "Pipfile",
              "Pipfile.lock",
              "setup.py",
              "setup.cfg",
              "requirements.txt",
            ].includes(name)
          ? "evidence"
          : null;
    case "ge.project.go":
      return ["go.mod", "go.work"].includes(name)
        ? "text"
        : ["go.sum", "go.work.sum"].includes(name)
          ? "evidence"
          : null;
    case "ge.project.dotnet":
      return /\.(cs|fs|vb)proj$/.test(name)
        ? "text"
        : /\.slnx?$/.test(name)
          ? "evidence"
          : null;
    case "ge.project.swift":
      return ["Package.swift", "Package.resolved"].includes(name)
        ? "evidence"
        : null;
    case "ge.project.composer":
      return name === "composer.json"
        ? "text"
        : name === "composer.lock"
          ? "evidence"
          : null;
    case "ge.project.ruby":
      return ["Gemfile", "Gemfile.lock", "Rakefile"].includes(name)
        ? "evidence"
        : null;
    case "ge.project.cmake":
      return ["CMakeLists.txt", "CMakePresets.json"].includes(name)
        ? "evidence"
        : null;
    case "ge.project.make":
      return ["Makefile", "makefile", "GNUmakefile"].includes(name)
        ? "evidence"
        : null;
  }
}
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const sameIdentity = (a: unknown, b: SnapshotIdentity) =>
  record(a) &&
  a.checkoutId === b.checkoutId &&
  a.worktreeId === b.worktreeId &&
  a.generation === b.generation &&
  a.revision === b.revision;
const validPath = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= 1024 &&
  v.split("/").length <= 25 &&
  v
    .split("/")
    .every(
      (p) =>
        p.length > 0 &&
        p.length <= 255 &&
        p !== "." &&
        p !== ".." &&
        p.toLowerCase() !== ".git" &&
        ![...p].some(
          (c) =>
            c.charCodeAt(0) < 32 ||
            c.charCodeAt(0) === 127 ||
            c === "\\" ||
            c === ":",
        ),
    );
/** Expected identity comes from exact selected host lease/observation, never project content. */
export function decodePolyglotSnapshot(
  value: unknown,
  provider: PolyglotProvider,
  identity: SnapshotIdentity,
): PolyglotSnapshot | null {
  if (
    !record(value) ||
    value.providerId !== provider ||
    !sameIdentity(value.identity, identity) ||
    typeof value.complete !== "boolean" ||
    !Array.isArray(value.files) ||
    value.files.length > 4096
  )
    return null;
  const seen = new Set<string>();
  const files: PolyglotManifest[] = [];
  let total = 0;
  const encoder = new TextEncoder();
  for (const f of value.files) {
    if (
      !record(f) ||
      !validPath(f.path) ||
      seen.has(f.path) ||
      typeof f.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(f.digest)
    )
      return null;
    const mode = manifestMode(provider, f.path.split("/").at(-1) ?? "");
    if (
      mode === null ||
      (mode === "text" ? typeof f.text !== "string" : f.text !== undefined)
    )
      return null;
    if (typeof f.text === "string") {
      const size = encoder.encode(f.text).length;
      total += size;
      if (size > 256 * 1024 || total > 2 * 1024 * 1024) return null;
    }
    seen.add(f.path);
    files.push({
      path: f.path,
      digest: f.digest,
      ...(typeof f.text === "string" ? { text: f.text } : {}),
    });
  }
  return { providerId: provider, identity, files, complete: value.complete };
}
