import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import {
  HARNESS_CAPABILITIES,
  type HarnessCapability,
  HarnessJsonlReader,
  type HarnessScope,
} from "@/lib/extensions/agent-harness-contract";
import { BuiltinTurnPreview } from "@/lib/extensions/agent-harness-legacy-turn";
import { HarnessPreviewConnection } from "@/lib/extensions/agent-harness-preview";
import type { TerminalState } from "../../packages/plugin-sdk/harness-reference.mjs";
import {
  type FixtureHarnessProvider,
  referenceFixtureRegistration,
  type runHarnessReferenceConformance,
} from "../../packages/plugin-sdk/harness-reference-conformance.mjs";

const providers: FixtureHarnessProvider[] = ["pi", "opencode"];
const outcomes: TerminalState[] = ["completed", "cancelled", "failed"];
const caps: HarnessCapability[] = [
  "startSession",
  "subscribeEvents",
  "sendMessage",
  "cancelRun",
];
const time = "2026-01-01T00:00:00.000Z";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
// Vitest's browser environment rewrites import.meta.url for local modules.
// Invoke only the fixed SDK-owned Node conformance entry, with bounded time
// and output, so its fixed Pi child uses actual filesystem paths.
async function runFixture(
  provider: FixtureHarnessProvider,
  outcome: TerminalState,
): Promise<Awaited<ReturnType<typeof runHarnessReferenceConformance>>> {
  const script = resolve(
    process.cwd(),
    "packages/plugin-sdk/harness-reference-conformance.mjs",
  );
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [script, provider, outcome],
    { timeout: 10000, maxBuffer: 2 * 1024 * 1024 },
  );
  return JSON.parse(stdout);
}
describe("fixed Harness provider references use the existing Core v1 registration and ledger", () => {
  for (const provider of providers) {
    for (const outcome of outcomes) {
      it(`${provider} actual offline fixture transcript -> exact real Core parser and lifecycle (${outcome})`, async () => {
        const result = await runFixture(provider, outcome);
        const { binding, registration } = result;
        expect(Object.keys(registration.capabilities)).toEqual(
          HARNESS_CAPABILITIES,
        );
        expect(registration.nativeAuthority).toBe(false);
        expect(registration.providerInteropVerified).toBe(false);
        expect(registration.releaseEligible).toBe(false);
        expect(registration.registration).toBe("fresh-host-launched-fixture");
        const scope: HarnessScope = (({ sessionId: _, ...rest }) => rest)(
          binding.ref,
        );
        const host = new HarnessPreviewConnection(
          {
            scope,
            transportId: binding.transportId,
            capabilities: caps,
            consent: true,
            expiresAt: 100,
          },
          () => 1,
        );
        // Real parser receives bytes independently of either source protocol.
        const reader = new HarnessJsonlReader();
        const frames = result.frames.flatMap((frame) => {
          const bytes = new TextEncoder().encode(JSON.stringify(frame) + "\n");
          return [
            ...reader.push(bytes.slice(0, 7)),
            ...reader.push(bytes.slice(7)),
          ];
        });
        reader.finish();
        const hello = frames.shift();
        expect(hello?.type).toBe("hello");
        expect(host.handshake(hello, binding.transportId)).toEqual(caps);
        host.registerVerifiedSession(binding.ref, "host-launched", time);
        let cancelReceipt = false;
        let authorizations = 0;
        for (const frame of frames) {
          if (frame.type === "event") {
            expect(
              host.accept(
                { ...frame, generation: "foreign" },
                binding.transportId,
              ),
            ).toBe("rejected");
            expect(host.accept(frame, "foreign-transport")).toBe("rejected");
            expect(host.accept(frame, binding.transportId)).toBe("accepted");
            if (frame.kind === "run.started") {
              // Transcript conformance, not permission to send a real prompt:
              // current Core intent API registers only after active run starts.
              expect(() =>
                host.authorizeIntent(
                  binding.ref,
                  "sendMessage",
                  binding.runId,
                  result.requestId,
                  false,
                  digest(result.draft),
                ),
              ).toThrow();
              host.authorizeIntent(
                binding.ref,
                "sendMessage",
                binding.runId,
                result.requestId,
                true,
                digest(result.draft),
              );
              authorizations++;
              if (outcome === "cancelled") {
                expect(() =>
                  host.authorizeIntent(
                    binding.ref,
                    "cancelRun",
                    "foreign-run",
                    result.cancelId,
                    true,
                  ),
                ).toThrow();
                host.authorizeIntent(
                  binding.ref,
                  "cancelRun",
                  binding.runId,
                  result.cancelId,
                  true,
                );
                authorizations++;
              }
            }
            if (frame.kind === "run.ended") {
              expect(host.read(binding.ref)?.session.state).toBe(outcome);
              if (outcome === "cancelled") expect(cancelReceipt).toBe(true);
              expect(
                host.accept(
                  { ...frame, seq: frame.seq + 1, eventId: "late-terminal" },
                  binding.transportId,
                ),
              ).toBe("stale");
              expect(host.accept(frame, binding.transportId)).toBe("duplicate");
            }
          } else if (frame.type === "receipt") {
            expect(
              host.acceptReceipt(
                { ...frame, runId: "foreign-run" },
                binding.transportId,
              ),
            ).toBe("rejected");
            expect(host.acceptReceipt(frame, binding.transportId)).toBe(
              "accepted",
            );
            if (frame.operation === "cancelRun") {
              expect(frame.state).toBe("handled");
              cancelReceipt = true;
              expect(host.read(binding.ref)?.session.state).toBe("working");
            }
          }
        }
        expect(authorizations).toBe(outcome === "cancelled" ? 2 : 1);
        expect(host.read(binding.ref)?.session.state).toBe(outcome);
        expect(host.read(binding.ref)?.usage).toEqual([]);
        if (provider === "pi") {
          const toolFrames = frames.filter(
            (f) => f.type === "event" && f.kind.startsWith("tool."),
          );
          expect(
            toolFrames.map((f) => f.type === "event" && [f.kind, f.payload]),
          ).toEqual(
            ["tool.start", "tool.progress", "tool.end"].map((kind) => [
              kind,
              { toolId: "tool_fixture", category: "read" },
            ]),
          );
          expect(JSON.stringify(frames)).not.toMatch(
            /synthetic-private-input|synthetic-private-output|synthetic-private-detail/,
          );
        }
        host.revoke();
        expect(host.read(binding.ref)).toBeNull();
        const terminal = frames.at(-1);
        expect(host.accept(terminal, binding.transportId)).toBe("rejected");
      });
    }
  }

  it("registration is a declaration, not a grant; unsupported providers/features cannot expand it", async () => {
    for (const provider of providers) {
      const r = await runFixture(provider, "completed");
      const { sessionId: _, ...scope } = r.binding.ref;
      const host = new HarnessPreviewConnection(
        {
          scope,
          transportId: r.binding.transportId,
          capabilities: ["subscribeEvents"],
          consent: true,
          expiresAt: 100,
        },
        () => 1,
      );
      expect(host.handshake(r.frames[0], r.binding.transportId)).toEqual([
        "subscribeEvents",
      ]);
      expect(() =>
        host.registerVerifiedSession(r.binding.ref, "host-launched", time),
      ).toThrow("session-capability-unavailable");
      expect(r.registration.capabilities.review).toBe("unsupported");
      expect(r.registration.capabilities.reconnectSession).toBe("unsupported");
      expect(r.registration.capabilities.usage).toBe("unsupported");
    }
    // A retired or unknown provider label cannot register a product adapter.
    expect(() =>
      referenceFixtureRegistration("python" as FixtureHarnessProvider),
    ).toThrow();
    expect(() =>
      referenceFixtureRegistration("codex" as FixtureHarnessProvider),
    ).toThrow();
  });

  it("Codex continues existing native callback mirror without inventing external identity or protocol sequence", () => {
    const ref = {
      adapterId: "builtin.codex-turn",
      accountId: "unverified-local-cli",
      connectionId: "connection",
      repoId: "repo",
      worktreeId: "checkout",
      generation: "generation",
      sessionId: "session",
    };
    const mirror = new BuiltinTurnPreview(
      {
        ref,
        runId: "run",
        provider: "codex",
        mode: "session",
        approved: true,
        expiresAt: 100,
        isCurrent: () => true,
      },
      () => 1,
    );
    expect(
      mirror.observe(ref, "run", {
        kind: "nativeSession",
        id: "native-thread",
      }),
    ).toBe("accepted");
    expect(
      mirror.observe({ ...ref, worktreeId: "sibling" }, "run", {
        kind: "nativeSession",
        id: "foreign",
      }),
    ).toBe("ignored");
    expect(
      mirror.observe(ref, "run", { kind: "steeringReady", turnId: "turn" }),
    ).toBe("accepted");
    const done = {
      kind: "done" as const,
      text: "synthetic",
      costUsd: null,
      isError: false,
    };
    expect(mirror.observe(ref, "run", done)).toBe("accepted");
    mirror.settleNativeReturn(ref, "run", done);
    expect(mirror.read()).toMatchObject({
      state: "completed",
      nativeSessionId: "native-thread",
      steeringReady: false,
      originalExternalSessionVerified: false,
      sequence: "unavailable-in-legacy-channel",
    });
    expect(
      mirror.observe(ref, "run", { kind: "nativeSession", id: "late" }),
    ).toBe("ignored");
  });
});
