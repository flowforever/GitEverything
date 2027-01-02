import type { ArtifactText } from "../../../lib/extensions/node-artifact-source-map.ts";
import {
  declaredArtifactMap,
  resolveArtifactSourceMap,
} from "../../../lib/extensions/node-artifact-source-map.ts";
import type { PackageLocator } from "../../../lib/extensions/node-project-resolution.ts";
import type {
  ArtifactRequest,
  OpenedProjectArtifact,
} from "../../project-tools/native-project-artifact-contract.ts";
import type { ProjectActivation } from "../../project-tools/native-project-contract.ts";
import type {
  ReviewDefinitionInput,
  ReviewDefinitionResult,
  ReviewDefinitionTarget,
} from "./review-definition-types.ts";

export type ArtifactScope = { activation: ProjectActivation; revision: string };
type Route = { locator: PackageLocator; lockPath: string };
const dir = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const sha = async (text: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
export async function exactArtifactRequest(
  scope: ArtifactScope,
  route: Route,
  issuer: string,
  issuerText: string,
  paths: readonly string[],
  read: (path: string) => Promise<string | null>,
  current: () => boolean,
) {
  const locator = route.locator;
  if (!current() || locator.workspace || locator.manager === "yarn-classic")
    return null;
  let version = locator.version;
  if (locator.manager === "yarn-pnp") {
    try {
      const [name, ref] = JSON.parse(locator.locator);
      if (name !== locator.name || typeof ref !== "string") return null;
      version =
        /^(?:npm:|virtual:[^#]+#npm:)(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?)$/.exec(
          ref,
        )?.[1];
    } catch {
      return null;
    }
  }
  if (!version || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/.test(version))
    return null;
  const manifestPath = paths
    .filter(
      (p) =>
        p.endsWith("package.json") &&
        p.slice(p.lastIndexOf("/") + 1) === "package.json" &&
        issuer.startsWith(dir(p)),
    )
    .sort((a, b) => b.length - a.length)[0];
  if (!manifestPath) return null;
  const manifest = await read(manifestPath);
  if (manifest === null || !current()) return null;
  const lock = await read(route.lockPath);
  if (lock === null || !current()) return null;
  const [issuerDigest, manifestDigest, lockDigest] = await Promise.all([
    sha(issuerText),
    sha(manifest),
    sha(lock),
  ]);
  if (!current()) return null;
  const request: ArtifactRequest = {
    revision: scope.revision,
    issuerPath: issuer,
    issuerDigest,
    manifestPath,
    manifestDigest,
    lockPath: route.lockPath,
    lockDigest,
    packageName: locator.name,
    locator: locator.locator,
    version,
  };
  const prefix =
    locator.manager === "npm"
      ? dir(route.lockPath) + locator.locator + "/"
      : dir(manifestPath) + "node_modules/" + locator.name + "/";
  return { request, prefix };
}
type Ports = {
  open: (
    activation: ProjectActivation,
    request: ArtifactRequest,
  ) => Promise<OpenedProjectArtifact>;
  read: (
    activation: ProjectActivation,
    opened: OpenedProjectArtifact,
    path: string,
  ) => Promise<ArtifactText>;
  close: (
    activation: ProjectActivation,
    opened: OpenedProjectArtifact,
  ) => Promise<void>;
  resolve: (input: ReviewDefinitionInput) => Promise<ReviewDefinitionResult>;
};
export type InstalledTarget = ReviewDefinitionTarget & {
  text: string;
  provenance: string;
};
/** One explicit click resolves only the authorized package, then closes the
 * native grant even on cancellation/failure. No persistent package text/cache. */
export async function resolveInstalledSource(
  scope: ArtifactScope,
  request: ArtifactRequest,
  prefix: string,
  input: ReviewDefinitionInput,
  current: () => boolean,
  ports: Ports,
): Promise<InstalledTarget[]> {
  if (!current()) return [];
  const a = scope.activation;
  const opened = await ports.open(a, request);
  try {
    if (!current()) return [];
    const members = new Set(opened.files);
    if (input.paths.some((p) => p.startsWith(prefix))) return [];
    const paths = [...input.paths, ...opened.files.map((p) => prefix + p)];
    const files: Record<string, string | null> = Object.assign(
      Object.create(null),
      input.files,
    );
    const loaded = new Map<string, ArtifactText>();
    let chars = 0;
    const read = async (path: string) => {
      if (!current() || !members.has(path)) return null;
      if (loaded.has(path)) return loaded.get(path)!;
      if (loaded.size >= 80) return null;
      const value = await ports.read(a, opened, path);
      if (!current() || chars + value.text.length > 4_000_000) return null;
      chars += value.text.length;
      loaded.set(path, value);
      return value;
    };
    for (let round = 0; round < 20 && current(); round++) {
      const result = await ports.resolve({ ...input, paths, files });
      if (!current()) return [];
      if (result.read.length) {
        let progress = false;
        for (const key of result.read
          .filter((k) => k.startsWith(prefix) && !Object.hasOwn(files, k))
          .slice(0, 24)) {
          const value = await read(key.slice(prefix.length));
          files[key] = value?.text ?? null;
          progress = true;
        }
        if (!progress) return [];
        continue;
      }
      const targets: InstalledTarget[] = [];
      for (const target of result.targets
        .filter((t) => t.path.startsWith(prefix))
        .slice(0, 12)) {
        const generated = loaded.get(target.path.slice(prefix.length));
        if (!generated) continue;
        const provenance =
          opened.manager +
          " · " +
          opened.name +
          "@" +
          opened.version +
          " · verified installed artifact";
        let mapped: InstalledTarget | undefined;
        const mapPath = declaredArtifactMap(generated);
        if (mapPath) {
          const map = await read(mapPath);
          if (map) {
            const resolved = resolveArtifactSourceMap(
              opened.identity,
              generated,
              map,
              { line: target.line, column: target.column + 1 },
            );
            if (
              resolved.status === "embedded" ||
              resolved.status === "requires-artifact-read"
            ) {
              const text =
                resolved.status === "embedded"
                  ? resolved.text
                  : (await read(resolved.path))?.text;
              const lines = text?.split(/\r\n|\n|\r/);
              if (
                text !== undefined &&
                lines &&
                resolved.original.line <= lines.length &&
                resolved.original.column <=
                  lines[resolved.original.line - 1].length + 1
              )
                mapped = {
                  ...target,
                  line: resolved.original.line,
                  column: resolved.original.column - 1,
                  path: resolved.path,
                  text,
                  provenance:
                    provenance +
                    " · " +
                    (resolved.status === "embedded"
                      ? "embedded source map"
                      : "verified source member") +
                    " (" +
                    resolved.quality +
                    ")",
                };
            }
          }
        }
        targets.push(
          mapped ?? {
            ...target,
            path: generated.path,
            text: generated.text,
            provenance,
          },
        );
      }
      return current() ? targets : [];
    }
    return [];
  } finally {
    await ports.close(a, opened).catch(() => undefined);
  }
}
