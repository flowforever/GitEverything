import { describe, expect, it } from "vitest";
import {
  lockedRegistryVersion,
  lockedYarnVersion,
  registryVersionTagNames,
} from "@/features/pulls/definition/registry-source-tags";

const name = "@team/sdk";
const path = `node_modules/${name}`;
const entry = {
  resolved: "https://registry.example/sdk/-/sdk-2.4.1-rc.1.tgz",
  version: "2.4.1-rc.1",
};
const lock = (packages: Record<string, unknown>) =>
  JSON.stringify({ packages });

describe("registry source tag candidates", () => {
  it("uses the exact prerelease and supports a scoped workspace tag", () => {
    expect(lockedRegistryVersion(lock({ [path]: entry }), name)).toBe(
      "2.4.1-rc.1",
    );
    expect(registryVersionTagNames(name, entry.version)).toEqual([
      "@team/sdk@2.4.1-rc.1",
      "v2.4.1-rc.1",
      "2.4.1-rc.1",
    ]);
  });

  it("leaves conflicting versions, npm aliases and Git refs unresolved", () => {
    expect(
      lockedRegistryVersion(
        lock({
          [path]: entry,
          [`node_modules/consumer/${path}`]: { ...entry, version: "3.0.0" },
        }),
        name,
      ),
    ).toBeNull();
    expect(
      lockedRegistryVersion(
        lock({ [path]: { ...entry, name: "other" } }),
        name,
      ),
    ).toBeNull();
    expect(
      lockedRegistryVersion(
        lock({
          [path]: {
            ...entry,
            resolved: "git+https://example.org/team/sdk#tag",
          },
        }),
        name,
      ),
    ).toBeNull();
    expect(registryVersionTagNames(name, "2.4.1~1")).toEqual([]);
  });
});

it("treats only unambiguous classic Yarn exact selections as a version hint", () => {
  const header = "# yarn lockfile v1\n\n";
  const block =
    '"@team/sdk@^2.4.0", "@team/sdk@~2.4.0":\n  version "2.4.1"\n  resolved "https://registry.example/sdk-2.4.1.tgz"';
  expect(lockedYarnVersion(header + block, name)).toBe("2.4.1");
  expect(
    lockedYarnVersion(
      header +
        block +
        '\n\n"@team/sdk@^3.0.0":\n  version "3.0.1"\n  resolved "https://registry.example/sdk-3.0.1.tgz"',
      name,
    ),
  ).toBeNull();
  expect(
    lockedYarnVersion(
      header +
        block.replaceAll("@team/sdk@^2.4.0", "@team/sdk@npm:other@2.4.1"),
      name,
    ),
  ).toBeNull();
  expect(
    lockedYarnVersion(header + block.replace("https://", "git+https://"), name),
  ).toBeNull();
  expect(lockedYarnVersion(block, name)).toBeNull();
});

it("accepts a classic registry SHA-1 tarball fragment, not a Git object id", () => {
  const lock = (fragment: string) =>
    '# yarn lockfile v1\n\n"@team/sdk@^2.4.0":\n  version "2.4.1"\n' +
    `  resolved "https://registry.example/sdk-2.4.1.tgz#${fragment}"`;
  expect(lockedYarnVersion(lock("a".repeat(40)), name)).toBe("2.4.1");
  expect(lockedYarnVersion(lock("a".repeat(64)), name)).toBeNull();
  expect(lockedYarnVersion(lock("g".repeat(40)), name)).toBeNull();
});
