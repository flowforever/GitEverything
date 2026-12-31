/** User-local Harness transport DTOs. Native owns all process/session authority;
 * the renderer accepts only fixed, bounded, owner-correlated observations. */
export type LocalHarnessProvider = "pi" | "openCode";
export type LocalOpenCodeAuth = "githubCopilot" | "openAiCodex";
export type LocalHarnessSession = Readonly<{
  sessionId: string;
  provider: LocalHarnessProvider;
  openCodeAuth: LocalOpenCodeAuth | null;
  expiresInSeconds: number;
  version: "1.12.0" | "2.3.2";
  executableSha256: string;
  entrypointSha256: string | null;
  modelProvider: string;
  modelId: string;
  providerAccountVerified: false;
  signedExtension: false;
  codingTools: boolean;
  repoContext: boolean;
}>;
export type LocalHarnessEnvelope = Readonly<{
  sessionId: string;
  sequence: number;
  runId: string | null;
  state: "running" | "completed" | "failed" | "cancelled" | "disconnected";
  assistantText: string;
}>;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function localHarnessId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
function validUnicode(value: string) {
  return Array.from(value).every((ch) => {
    const n = ch.codePointAt(0)!;
    return n < 0xd800 || n > 0xdfff;
  });
}
function exact(raw: unknown, keys: readonly string[]) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    return null;
  const row = raw as Record<string, unknown>;
  return Object.keys(row).length === keys.length &&
    keys.every((key) => Object.hasOwn(row, key))
    ? row
    : null;
}
export function decodeLocalHarnessSession(
  raw: unknown,
  provider: LocalHarnessProvider,
  codingTools: boolean,
  openCodeAuth: LocalOpenCodeAuth | null,
  repoContext: boolean,
): LocalHarnessSession | null {
  const row = exact(raw, [
    "sessionId",
    "provider",
    "openCodeAuth",
    "expiresInSeconds",
    "version",
    "executableSha256",
    "entrypointSha256",
    "modelProvider",
    "modelId",
    "providerAccountVerified",
    "signedExtension",
    "codingTools",
    "repoContext",
  ]);
  if (
    !row ||
    !localHarnessId(row.sessionId) ||
    row.provider !== provider ||
    row.openCodeAuth !== openCodeAuth ||
    (provider === "pi" ? openCodeAuth !== null : openCodeAuth === null) ||
    row.version !== (provider === "pi" ? "1.12.0" : "2.3.2") ||
    typeof row.executableSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.executableSha256) ||
    (provider === "pi"
      ? typeof row.entrypointSha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(row.entrypointSha256)
      : row.entrypointSha256 !== null) ||
    typeof row.modelProvider !== "string" ||
    !/^[A-Za-z0-9_.:/-]{1,256}$/.test(row.modelProvider) ||
    typeof row.modelId !== "string" ||
    !/^[A-Za-z0-9_.:/-]{1,256}$/.test(row.modelId) ||
    (provider === "openCode" &&
      (openCodeAuth === "githubCopilot"
        ? row.modelProvider !== "github-copilot" || row.modelId !== "auto"
        : row.modelProvider !== "openai" || row.modelId !== "gpt-5.6-sol")) ||
    typeof row.expiresInSeconds !== "number" ||
    !Number.isSafeInteger(row.expiresInSeconds) ||
    row.expiresInSeconds < 1 ||
    row.expiresInSeconds > 600 ||
    row.providerAccountVerified !== false ||
    row.signedExtension !== false ||
    row.codingTools !== codingTools ||
    row.repoContext !== repoContext ||
    (repoContext && codingTools)
  )
    return null;
  return Object.freeze({
    sessionId: row.sessionId,
    provider,
    openCodeAuth,
    expiresInSeconds: row.expiresInSeconds,
    version: provider === "pi" ? "1.12.0" : "2.3.2",
    executableSha256: row.executableSha256,
    entrypointSha256: row.entrypointSha256 as string | null,
    modelProvider: row.modelProvider,
    modelId: row.modelId,
    providerAccountVerified: false,
    signedExtension: false,
    codingTools,
    repoContext,
  });
}
export function decodeLocalHarnessEnvelope(
  raw: unknown,
): LocalHarnessEnvelope | null {
  const row = exact(raw, [
    "sessionId",
    "sequence",
    "runId",
    "state",
    "assistantText",
  ]);
  if (
    !row ||
    !localHarnessId(row.sessionId) ||
    typeof row.sequence !== "number" ||
    !Number.isSafeInteger(row.sequence) ||
    row.sequence < 1 ||
    row.sequence > 4096 ||
    !(row.runId === null || localHarnessId(row.runId)) ||
    !(
      row.state === "running" ||
      row.state === "completed" ||
      row.state === "failed" ||
      row.state === "cancelled" ||
      row.state === "disconnected"
    ) ||
    (row.state !== "disconnected" && row.runId === null) ||
    typeof row.assistantText !== "string" ||
    (row.state === "disconnected" && row.assistantText !== "") ||
    !validUnicode(row.assistantText) ||
    row.assistantText.includes("\0") ||
    row.assistantText.length > 65536 ||
    new TextEncoder().encode(row.assistantText).length > 65536
  )
    return null;
  return Object.freeze({
    sessionId: row.sessionId,
    sequence: row.sequence,
    runId: row.runId,
    state: row.state,
    assistantText: row.assistantText,
  });
}
export function validLocalHarnessPrompt(prompt: string): boolean {
  return (
    prompt.trim().length > 0 &&
    validUnicode(prompt) &&
    !prompt.trimStart().startsWith("/") &&
    Array.from(prompt).every((ch) => {
      const n = ch.codePointAt(0)!;
      return !(
        (n < 32 && n !== 9 && n !== 10) ||
        (n >= 127 && n <= 159) ||
        (n >= 0x202a && n <= 0x202e) ||
        (n >= 0x2066 && n <= 0x2069) ||
        n === 0x061c ||
        n === 0x200e ||
        n === 0x200f ||
        n === 0xfeff
      );
    }) &&
    prompt.length <= 4096 &&
    new TextEncoder().encode(prompt).length <= 4096
  );
}
