import { createHash, webcrypto } from "node:crypto";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { decodePolyglotActivation } from "@/features/project-tools/native-polyglot-api";
import { PolyglotRunOutput } from "@/features/project-tools/PolyglotRunOutput";
import {
  PolyglotTaskGutter,
  useVisiblePolyglotTasks,
} from "@/features/project-tools/PolyglotTaskGutter";
import {
  PolyglotToolsProvider,
  PolyglotToolsRail,
} from "@/features/project-tools/PolyglotToolsRail";
import { BUILTIN_CONTRIBUTIONS } from "@/lib/extensions/builtin-contract";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), rows: [] as unknown[] }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@/features/extensions/registry", () => ({
  useExtensionRegistry: () => ({
    isSuccess: true,
    data: { builtIns: mocks.rows },
  }),
}));
vi.mock("@/features/extensions/builtins", () => ({
  useBuiltinStatus: () => "enabled",
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: mocks.invoke }));
vi.mock("@/lib/i18n/runtime", () => ({ useT: () => (s: string) => s }));
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const text =
  '{\n "name":"vendor/demo",\n "scripts":{"build":"private script body"}\n}';
const hash = createHash("sha256").update(text).digest("hex");
const path = "/fixture/polyglot";
const activation = {
  registrationId: id(1),
  worktreeId: id(2),
  leaseId: id(3),
  repoPath: path,
  scopes: [
    { providerId: "ge.project.composer", scopeId: id(4) },
    { providerId: "ge.project.gradle", scopeId: id(5) },
  ],
};
function rows(enabled: string[], epoch = 2) {
  return Object.entries(BUILTIN_CONTRIBUTIONS).map(([id, capabilities]) => ({
    id,
    displayName: id,
    version: "0.15.1",
    digest: "a".repeat(64),
    source: "builtin",
    builtIn: true,
    enabled: enabled.includes(id),
    epoch,
    capabilities,
  }));
}
function Source({ historical = false }: { historical?: boolean }) {
  const tasks = useVisiblePolyglotTasks({
    repoPath: path,
    path: "composer.json",
    revision: historical ? "old" : null,
    base64: Buffer.from(text).toString("base64"),
    source: text,
    readRevision: 1,
    fresh: true,
    numbered: true,
  });
  return <PolyglotTaskGutter tasks={tasks} />;
}
function Workspace({
  historical = false,
  active = true,
}: {
  historical?: boolean;
  active?: boolean;
}) {
  return (
    <PolyglotToolsProvider repoPath={path} active={active}>
      <PolyglotToolsRail repoPath={path} active={active} />
      <Source historical={historical} />
    </PolyglotToolsProvider>
  );
}
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  mocks.rows = rows(["ge.project.composer", "ge.project.gradle"]);
  mocks.invoke.mockReset();
  mocks.invoke.mockImplementation(
    async (command: string, args: Record<string, string>) => {
      if (command === "polyglot_tools_begin") return { requestId: id(6) };
      if (command === "polyglot_tools_activate") return activation;
      if (command === "polyglot_tools_scan")
        return {
          providerId: args.providerId,
          identity: {
            checkoutId: id(1),
            worktreeId: id(2),
            generation: args.scopeId,
            revision: id(7),
          },
          complete: true,
          files:
            args.providerId === "ge.project.composer"
              ? [{ path: "composer.json", text, digest: hash }]
              : [{ path: "build.gradle.kts", digest: "b".repeat(64) }],
        };
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("one explicit activation, exact enabled scopes, real static Composer gutter and Gradle unknown tasks; no Run", async () => {
  const { rerender } = render(<Workspace />);
  expect(mocks.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Activate" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "PHP / Composer" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "vendor/demo" }));
  const gutter = await screen.findByRole("group", {
    name: "Project task locations",
  });
  expect(within(gutter).getByRole("note").textContent).toContain("build");
  expect(gutter.querySelector("button")).toBeNull();
  expect(mocks.invoke).toHaveBeenCalledWith("polyglot_tools_scan", {
    leaseId: id(3),
    providerId: "ge.project.composer",
    scopeId: id(4),
  });
  fireEvent.click(await screen.findByRole("button", { name: "Gradle" }));
  fireEvent.click(screen.getByRole("button", { name: "build.gradle.kts" }));
  expect(
    screen.getByText("Interactive task discovery not available"),
  ).toBeTruthy();
  expect(
    mocks.invoke.mock.calls.filter(([c]) => c === "polyglot_tools_activate"),
  ).toHaveLength(1);
  expect(screen.queryByText(/private script body/)).toBeNull();
  expect(screen.queryByRole("button", { name: /run/i })).toBeNull();
  rerender(<Workspace historical />);
  expect(
    screen.queryByRole("group", { name: "Project task locations" }),
  ).toBeNull();
  mocks.rows = rows([], 3);
  rerender(<Workspace />);
  await waitFor(() =>
    expect(mocks.invoke).toHaveBeenCalledWith("polyglot_tools_retire", {
      leaseId: id(3),
    }),
  );
  expect(screen.queryByText("Language Project Tools")).toBeNull();
});
it("strict scoped activation rejects foreign, disabled and duplicate receipts", () => {
  const enabled = ["ge.project.composer", "ge.project.gradle"] as const;
  expect(decodePolyglotActivation(activation, path, enabled)).toBeTruthy();
  expect(
    decodePolyglotActivation(
      {
        ...activation,
        scopes: [
          activation.scopes[0],
          { providerId: "ge.project.node", scopeId: id(5) },
        ],
      },
      path,
      enabled,
    ),
  ).toBeNull();
  expect(
    decodePolyglotActivation(
      {
        ...activation,
        scopes: [
          activation.scopes[0],
          { ...activation.scopes[1], scopeId: id(4) },
        ],
      },
      path,
      enabled,
    ),
  ).toBeNull();
  expect(
    decodePolyglotActivation(activation, path, ["ge.project.composer"]),
  ).toBeNull();
});

it("Cargo exact observed standard task uses native tool trust, receipt output/Stop and Rerun", async () => {
  const cargoPath = "/fixture/cargo-run";
  const manifest = "[package]\nname='demo'\nversion='0.1.0'";
  const digest = createHash("sha256").update(manifest).digest("hex");
  const a = {
    registrationId: id(21),
    worktreeId: id(22),
    leaseId: id(23),
    repoPath: cargoPath,
    scopes: [{ providerId: "ge.project.cargo", scopeId: id(24) }],
  };
  mocks.rows = rows(["ge.project.cargo"], 7);
  let trusted = false;
  let stopped = false;
  mocks.invoke.mockImplementation(
    async (command: string, args: Record<string, string>) => {
      if (command === "polyglot_tools_begin") return { requestId: id(25) };
      if (command === "polyglot_tools_activate") return a;
      if (command === "polyglot_tools_scan")
        return {
          providerId: "ge.project.cargo",
          identity: {
            checkoutId: id(21),
            worktreeId: id(22),
            generation: id(24),
            revision: id(26),
          },
          complete: true,
          files: [{ path: "Cargo.toml", text: manifest, digest }],
        };
      if (command === "polyglot_tools_run_capability")
        return {
          profileSupported: true,
          available: trusted,
          toolchainLabel: trusted ? "Cargo" : null,
        };
      if (command === "polyglot_tools_trust_tool") {
        trusted = true;
        return;
      }
      if (command === "polyglot_tools_run") {
        stopped = false;
        return { runId: id(27) };
      }
      if (command === "polyglot_tools_run_status")
        return {
          phase: stopped ? "stopped" : "running",
          output: "owned cargo output",
          truncated: false,
          exitCode: null,
        };
      if (command === "polyglot_tools_stop") {
        stopped = true;
        return;
      }
    },
  );
  render(
    <PolyglotToolsProvider repoPath={cargoPath} active>
      <PolyglotToolsRail repoPath={cargoPath} active />
      <PolyglotRunOutput />
    </PolyglotToolsProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Activate" }));
  fireEvent.click(await screen.findByRole("button", { name: "Rust / Cargo" }));
  fireEvent.click(screen.getByRole("button", { name: "demo" }));
  expect(screen.queryByRole("button", { name: "Run build" })).toBeNull();
  fireEvent.click(
    await screen.findByRole("button", { name: "Trust installed toolchain" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Run build" }));
  await screen.findByText("owned cargo output");
  expect(mocks.invoke).toHaveBeenCalledWith("polyglot_tools_run", {
    leaseId: id(23),
    providerId: "ge.project.cargo",
    scopeId: id(24),
    revision: id(26),
    manifestPath: "Cargo.toml",
    manifestDigest: digest,
    selectorKind: "cargo-command",
    selectorName: "build",
  });
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(mocks.invoke).toHaveBeenCalledWith("polyglot_tools_stop", {
    leaseId: id(23),
    scopeId: id(24),
    runId: id(27),
  });
  await screen.findByText("Stopped", {}, { timeout: 2000 });
  fireEvent.click(screen.getByRole("button", { name: "Rerun" }));
  await waitFor(() =>
    expect(
      mocks.invoke.mock.calls.filter(([c]) => c === "polyglot_tools_run"),
    ).toHaveLength(2),
  );
});

it("Gradle explicit task report yields only successful scoped names; exact discovered task Run", async () => {
  const gradlePath = "/fixture/gradle-run";
  const digest = "d".repeat(64);
  const a = {
    registrationId: id(31),
    worktreeId: id(32),
    leaseId: id(33),
    repoPath: gradlePath,
    scopes: [{ providerId: "ge.project.gradle", scopeId: id(34) }],
  };
  mocks.rows = rows(["ge.project.gradle"], 8);
  let trusted = false;
  let discovery = true;
  mocks.invoke.mockImplementation(
    async (command: string, args: Record<string, string>) => {
      if (command === "polyglot_tools_begin") return { requestId: id(35) };
      if (command === "polyglot_tools_activate") return a;
      if (command === "polyglot_tools_scan")
        return {
          providerId: "ge.project.gradle",
          identity: {
            checkoutId: id(31),
            worktreeId: id(32),
            generation: id(34),
            revision: id(36),
          },
          complete: true,
          files: [{ path: "build.gradle.kts", digest }],
        };
      if (command === "polyglot_tools_run_capability")
        return {
          profileSupported: true,
          available: trusted,
          toolchainLabel: trusted ? "Gradle" : null,
        };
      if (command === "polyglot_tools_trust_tool") {
        trusted = true;
        return;
      }
      if (command === "polyglot_tools_run") {
        discovery = args.selectorKind === "gradle-discovery";
        return { runId: discovery ? id(37) : id(38) };
      }
      if (command === "polyglot_tools_run_status")
        return {
          phase: "succeeded",
          output: discovery ? "owned task report" : "owned gradle task output",
          truncated: false,
          exitCode: 0,
          ...(discovery
            ? { discoveredTasks: [":app:build", ":customTask"] }
            : {}),
        };
    },
  );
  render(
    <PolyglotToolsProvider repoPath={gradlePath} active>
      <PolyglotToolsRail repoPath={gradlePath} active />
      <PolyglotRunOutput />
    </PolyglotToolsProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Activate" }));
  fireEvent.click(await screen.findByRole("button", { name: "Gradle" }));
  fireEvent.click(screen.getByRole("button", { name: "build.gradle.kts" }));
  expect(screen.queryByRole("button", { name: "Run :app:build" })).toBeNull();
  fireEvent.click(
    await screen.findByRole("button", { name: "Trust installed toolchain" }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Discover Gradle tasks" }),
  );
  await screen.findByText("owned task report");
  fireEvent.click(
    await screen.findByRole("button", { name: "Run :app:build" }),
  );
  await screen.findByText("owned gradle task output");
  expect(mocks.invoke).toHaveBeenCalledWith("polyglot_tools_run", {
    leaseId: id(33),
    providerId: "ge.project.gradle",
    scopeId: id(34),
    revision: id(36),
    manifestPath: "build.gradle.kts",
    manifestDigest: digest,
    selectorKind: "gradle-task",
    selectorName: ":app:build",
  });
  expect(
    screen.queryByRole("button", { name: "Run :notDiscovered" }),
  ).toBeNull();
});

it("Maven phase uses native exact POM selector and no arbitrary goal", async () => {
  const path = "/fixture/maven-run",
    text =
      "<project><modelVersion>4.0.0</modelVersion><artifactId>demo</artifactId></project>",
    digest = createHash("sha256").update(text).digest("hex");
  const a = {
    registrationId: id(41),
    worktreeId: id(42),
    leaseId: id(43),
    repoPath: path,
    scopes: [{ providerId: "ge.project.maven", scopeId: id(44) }],
  };
  mocks.rows = rows(["ge.project.maven"], 9);
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "polyglot_tools_begin") return { requestId: id(45) };
    if (command === "polyglot_tools_activate") return a;
    if (command === "polyglot_tools_scan")
      return {
        providerId: "ge.project.maven",
        identity: {
          checkoutId: id(41),
          worktreeId: id(42),
          generation: id(44),
          revision: id(46),
        },
        complete: true,
        files: [{ path: "pom.xml", text, digest }],
      };
    if (command === "polyglot_tools_run_capability")
      return {
        profileSupported: true,
        available: true,
        toolchainLabel: "Maven",
      };
    if (command === "polyglot_tools_run") return { runId: id(47) };
    if (command === "polyglot_tools_run_status")
      return {
        phase: "succeeded",
        output: "owned maven output",
        truncated: false,
        exitCode: 0,
      };
  });
  render(
    <PolyglotToolsProvider repoPath={path} active>
      <PolyglotToolsRail repoPath={path} active />
      <PolyglotRunOutput />
    </PolyglotToolsProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Activate" }));
  fireEvent.click(await screen.findByRole("button", { name: "Maven" }));
  fireEvent.click(screen.getByRole("button", { name: "demo" }));
  fireEvent.click(await screen.findByRole("button", { name: "Run verify" }));
  await screen.findByText("owned maven output");
  expect(mocks.invoke).toHaveBeenCalledWith("polyglot_tools_run", {
    leaseId: id(43),
    providerId: "ge.project.maven",
    scopeId: id(44),
    revision: id(46),
    manifestPath: "pom.xml",
    manifestDigest: digest,
    selectorKind: "maven-phase",
    selectorName: "verify",
  });
  expect(
    screen.queryByRole("button", { name: "Run arbitrary:goal" }),
  ).toBeNull();
});
