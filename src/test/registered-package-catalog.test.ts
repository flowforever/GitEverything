import { expect, it, vi } from "vitest";
import {
  prioritizePackageRepos,
  refreshRegisteredPackages,
} from "@/features/pulls/definition/registered-package-catalog";
import { installTransport } from "@/lib/transport";

it("indexes registered repo manifests once per HEAD, refreshes, and drops removed entries", async () => {
  const repos = [
    { path: "/catalog-other", name: "other" },
    { path: "/catalog-sdk", name: "sdk" },
  ];
  let sha = "a".repeat(40);
  const invoke = vi.fn(
    async (command: string, args?: Record<string, unknown>) => {
      const sdk = args?.repoPath === "/catalog-sdk";
      if (command === "git_code_snapshot_listing")
        return {
          revision: sdk ? sha : "c".repeat(40),
          paths: [
            { path: "packages/core/package.json", undecodable: false },
            { path: "node_modules/ignored/package.json", undecodable: false },
          ],
        };
      if (
        command === "git_code_snapshot_file" &&
        args?.filePath === "packages/core/package.json"
      ) {
        const name = sdk
          ? sha.startsWith("a")
            ? "@test/sdk"
            : "@test/renamed"
          : "other";
        return { base64: btoa(JSON.stringify({ name })) };
      }
      throw Error(command);
    },
  );
  installTransport({
    invoke: <T>(cmd: string, args?: Record<string, unknown>) =>
      invoke(cmd, args) as Promise<T>,
  });
  await refreshRegisteredPackages(repos);
  expect(prioritizePackageRepos(repos, "@test/sdk")[0]).toEqual(repos[1]);
  await refreshRegisteredPackages(repos);
  expect(
    invoke.mock.calls.filter(([cmd]) => cmd === "git_code_snapshot_file"),
  ).toHaveLength(2);
  sha = "b".repeat(40);
  await refreshRegisteredPackages(repos);
  expect(prioritizePackageRepos(repos, "@test/sdk")).toEqual(repos);
  expect(prioritizePackageRepos(repos, "@test/renamed")[0]).toEqual(repos[1]);
  await refreshRegisteredPackages([repos[0]]);
  expect(prioritizePackageRepos(repos, "@test/renamed")).toEqual(repos);
});
