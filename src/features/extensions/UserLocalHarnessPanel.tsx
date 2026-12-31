import { Channel } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  decodeLocalHarnessEnvelope,
  decodeLocalHarnessSession,
  type LocalHarnessEnvelope,
  type LocalHarnessProvider,
  type LocalHarnessSession,
  type LocalOpenCodeAuth,
  localHarnessId,
  validLocalHarnessPrompt,
} from "@/lib/extensions/user-local-harness";
import { useT } from "@/lib/i18n/runtime";
import { invoke } from "@/lib/tauri/invoke";
import { parseLocalCompanionStatus } from "./LocalCompanionContextPanel";
import { UserLocalSidecarPanel } from "./UserLocalSidecarPanel";

type Pending =
  | "availability"
  | "prepare-context"
  | "revoke-context"
  | "start"
  | "send"
  | "cancel"
  | "resume"
  | "disconnect"
  | null;
type Pipe = {
  channel: Channel<unknown>;
  info: LocalHarnessSession | null;
  next: number;
  early: LocalHarnessEnvelope | null;
  last: LocalHarnessEnvelope | null;
  ackIssued: number;
  run: string | null;
  runTerminal: boolean;
  awaitingRun: boolean;
  seenRuns: Set<string>;
  terminalFrame: LocalHarnessEnvelope | null;
};
function closeExact(sessionId: string) {
  return invoke<void>("user_local_harness_disconnect", { sessionId });
}
function stateLabel(state: LocalHarnessEnvelope["state"]) {
  switch (state) {
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "disconnected":
      return "Disconnected - terminal outcome unverified";
  }
}

/** Separate native user-local lane. Existing protected/legacy integration
 * stays independent. All renderer payloads are explicit user input or
 * unforgeable-by-UI native session/run references checked again by Core. */
export function UserLocalHarnessPanel() {
  const t = useT();
  const [provider, setProvider] = useState<LocalHarnessProvider>("pi");
  const [openCodeAuth, setOpenCodeAuth] =
    useState<LocalOpenCodeAuth>("githubCopilot");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [bridgeEligibility, setBridgeEligibility] = useState<
    Record<LocalHarnessProvider, boolean | null>
  >({ pi: null, openCode: null });
  const bridgeAvailable = bridgeEligibility[provider];
  const [context, setContext] =
    useState<ReturnType<typeof parseLocalCompanionStatus>>(null);
  const [sidecarContextGeneration, setSidecarContextGeneration] = useState(0);
  const canStart = available === true && context?.prepared === true;
  const [codingTools, setCodingTools] = useState(false);
  const [repoContext, setRepoContext] = useState(false);
  const [session, setSession] = useState<LocalHarnessSession | null>(null);
  const [frame, setFrame] = useState<LocalHarnessEnvelope | null>(null);
  const [displayFrame, setDisplayFrame] = useState<LocalHarnessEnvelope | null>(
    null,
  );
  const [requiresResume, setRequiresResume] = useState(false);
  const [resumeReady, setResumeReady] = useState(false);
  const [terminalBlocked, setTerminalBlocked] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [activeRun, setActiveRun] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [error, setError] = useState("");
  const live = useRef<Pipe | null>(null);
  const lock = useRef<Pending>(null);
  const mounted = useRef(false);
  const contextRequest = useRef(0);

  const markPending = useCallback((next: Pending) => {
    lock.current = next;
    setPending(next);
  }, []);

  const retire = useCallback(
    (pipe: Pipe, message = "", disconnect = true, preserveTerminal = false) => {
      if (live.current !== pipe) return;
      live.current = null;
      pipe.channel.onmessage = () => undefined;
      if (disconnect && pipe.info)
        void closeExact(pipe.info.sessionId).catch(() => undefined);
      if (!mounted.current) return;
      setSession(null);
      setFrame(null);
      setDisplayFrame(preserveTerminal ? pipe.terminalFrame : null);
      setRequiresResume(false);
      setResumeReady(false);
      setTerminalBlocked(false);
      setActiveRun(null);
      setPrompt("");
      setCancelRequested(false);
      markPending(null);
      setError(message);
    },
    [markPending],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      contextRequest.current++;
      const pipe = live.current;
      live.current = null;
      if (pipe) {
        pipe.channel.onmessage = () => undefined;
        if (pipe.info)
          void closeExact(pipe.info.sessionId).catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {
    if (!context?.prepared) return;
    const timer = setTimeout(
      () => setContext(null),
      context.expiresInSeconds * 1000,
    );
    return () => clearTimeout(timer);
  }, [context]);

  async function contextAction(
    action: "availability" | "prepare-context" | "revoke-context",
  ) {
    if (lock.current || live.current) return;
    if (action !== "availability" && available !== true) return;
    const request = ++contextRequest.current;
    setSidecarContextGeneration((value) => value + 1);
    const current = () => mounted.current && contextRequest.current === request;
    markPending(action);
    setError("");
    setContext(null);
    setRepoContext(false);
    setBridgeEligibility({ pi: null, openCode: null });
    try {
      if (action === "availability") {
        const native = await invoke<unknown>("user_local_harness_available");
        if (!current()) return;
        if (typeof native !== "boolean")
          throw new Error("Invalid native eligibility");
        setAvailable(native);
        if (!native) {
          setBridgeEligibility({ pi: false, openCode: false });
          return;
        }
      }
      const raw = await (action === "prepare-context"
        ? invoke<unknown>("user_local_prepare_context")
        : action === "revoke-context"
          ? invoke<unknown>("user_local_revoke_context")
          : invoke<unknown>("user_local_context_status"));
      if (!current()) return;
      const status = parseLocalCompanionStatus(raw);
      if (
        !status ||
        (action === "prepare-context" && !status.prepared) ||
        (action === "revoke-context" && status.prepared)
      )
        throw new Error("Invalid native context");
      setContext(status);
      if (action !== "revoke-context") {
        // A separate native proof checks actual bundled bytes and platform.
        // An unavailable optional bridge must not disable ordinary Harness.
        const [pi, openCode] = await Promise.all([
          invoke<unknown>("user_local_repo_context_available").then(
            (value) => value === true,
            () => false,
          ),
          invoke<unknown>("user_local_opencode_repo_context_available").then(
            (value) => value === true,
            () => false,
          ),
        ]);
        if (current()) setBridgeEligibility({ pi, openCode });
      }
    } catch {
      if (current()) {
        setContext(null);
        if (action === "availability") setAvailable(null);
        setError(
          "Native user-local availability or context could not be verified.",
        );
      }
    } finally {
      if (current()) markPending(null);
    }
  }

  function ingest(pipe: Pipe, raw: unknown) {
    if (live.current !== pipe || !mounted.current) return;
    const next = decodeLocalHarnessEnvelope(raw);
    const invalid = () =>
      retire(
        pipe,
        "Invalid or stale native event. Session delivery stopped; no further outcome inferred.",
        true,
        pipe.terminalFrame !== null,
      );
    if (
      !next ||
      next.sequence !== pipe.next ||
      (pipe.last !== null && pipe.ackIssued < pipe.last.sequence)
    )
      return invalid();
    if (!pipe.info || (pipe.awaitingRun && next.runId !== null)) {
      // Native sends one frame at a time. Bind early data only after its
      // independently returned session/run identity, never from the event.
      if (pipe.early !== null) return invalid();
      pipe.early = next;
      return;
    }
    if (
      next.sessionId !== pipe.info.sessionId ||
      (next.state === "disconnected"
        ? next.runId !== null && next.runId !== pipe.run
        : !pipe.run || next.runId !== pipe.run || pipe.runTerminal) ||
      (next.state !== "disconnected" &&
        pipe.last?.runId === next.runId &&
        !next.assistantText.startsWith(pipe.last.assistantText))
    )
      return invalid();
    pipe.next++;
    pipe.last = next;
    if (next.state !== "running") pipe.runTerminal = true;
    if (next.state !== "disconnected") {
      setDisplayFrame(next);
      if (next.state !== "running") {
        pipe.terminalFrame = next;
        setRequiresResume(next.state === "completed");
        setTerminalBlocked(next.state !== "completed");
      }
    }
    setFrame(next);
  }

  // A native acknowledgement is sent only after React has committed the
  // actual observed frame to this mounted owner. Do not ack inside Channel.
  useEffect(() => {
    const pipe = live.current;
    if (
      !frame ||
      !pipe ||
      !pipe.info ||
      pipe.last !== frame ||
      pipe.ackIssued >= frame.sequence
    )
      return;
    if (frame.state === "disconnected") {
      // Best-effort native retirement notice is not an acknowledged mailbox
      // item: the actor already closed. Keep a prior real terminal result.
      retire(
        pipe,
        pipe.terminalFrame
          ? "Native session disconnected after the terminal event."
          : "Native session disconnected. Terminal outcome is unverified.",
        false,
        pipe.terminalFrame !== null,
      );
      return;
    }
    pipe.ackIssued = frame.sequence;
    const sessionId = pipe.info.sessionId;
    void invoke<void>("user_local_harness_ack", {
      sessionId,
      sequence: frame.sequence,
    })
      .then(() => {
        if (live.current !== pipe || !mounted.current) return;
        if (frame.state !== "running" && pipe.last === frame) {
          setActiveRun(null);
          setCancelRequested(false);
          setResumeReady(frame.state === "completed");
        }
      })
      .catch(() =>
        retire(
          pipe,
          "Native event acknowledgement failed; no further outcome inferred.",
          true,
          pipe.terminalFrame !== null,
        ),
      );
  }, [frame, retire]);

  async function start() {
    if (!canStart || lock.current || live.current) return;
    if (repoContext && (codingTools || bridgeAvailable !== true)) {
      setError("Native bundled Repo-context bridge unavailable.");
      return;
    }
    const capturedProvider = provider;
    const capturedTools = codingTools;
    const capturedAuth = capturedProvider === "openCode" ? openCodeAuth : null;
    const capturedRepoContext =
      !capturedTools && bridgeAvailable === true && repoContext;
    const channel = new Channel<unknown>();
    const pipe: Pipe = {
      channel,
      info: null,
      next: 1,
      early: null,
      last: null,
      ackIssued: 0,
      run: null,
      runTerminal: false,
      awaitingRun: false,
      seenRuns: new Set(),
      terminalFrame: null,
    };
    channel.onmessage = (raw) => ingest(pipe, raw);
    live.current = pipe;
    markPending("start");
    setError("");
    setFrame(null);
    setDisplayFrame(null);
    try {
      const raw = await invoke<unknown>("user_local_harness_start", {
        provider: capturedProvider,
        codingTools: capturedTools,
        openCodeAuth: capturedAuth,
        repoContext: capturedRepoContext,
        channel,
      });
      const info = decodeLocalHarnessSession(
        raw,
        capturedProvider,
        capturedTools,
        capturedAuth,
        capturedRepoContext,
      );
      // Do not leave a late native-owned session alive if the panel retired.
      if (live.current !== pipe || !mounted.current) {
        if (info) void closeExact(info.sessionId).catch(() => undefined);
        return;
      }
      if (!info) {
        retire(pipe, "Native session receipt unavailable or invalid.");
        return;
      }
      pipe.info = info;
      setSession(info);
      const early = pipe.early;
      pipe.early = null;
      if (early) ingest(pipe, early);
    } catch {
      retire(
        pipe,
        "Native selection cancelled or user-local session unavailable.",
      );
    } finally {
      if (live.current === pipe) markPending(null);
    }
  }

  async function sendPrompt() {
    const pipe = live.current;
    if (
      !canStart ||
      !pipe?.info ||
      lock.current ||
      activeRun ||
      requiresResume ||
      terminalBlocked ||
      !validLocalHarnessPrompt(prompt)
    )
      return;
    if (pipe.last && !pipe.runTerminal) return;
    const text = prompt;
    pipe.awaitingRun = true;
    pipe.run = null;
    pipe.runTerminal = false;
    pipe.terminalFrame = null;
    setFrame(null);
    setDisplayFrame(null);
    setError("");
    markPending("send");
    try {
      const id = await invoke<unknown>("user_local_harness_send", {
        sessionId: pipe.info.sessionId,
        prompt: text,
      });
      if (live.current !== pipe || !mounted.current) return;
      if (!localHarnessId(id) || pipe.seenRuns.has(id)) {
        retire(pipe, "Native run receipt unavailable or invalid.");
        return;
      }
      pipe.seenRuns.add(id);
      pipe.run = id;
      pipe.awaitingRun = false;
      setActiveRun(id);
      setPrompt("");
      const early = pipe.early;
      pipe.early = null;
      if (early) ingest(pipe, early);
    } catch {
      retire(
        pipe,
        "Native prompt rejected or session unavailable. Terminal outcome is unverified.",
      );
    } finally {
      if (live.current === pipe) markPending(null);
    }
  }

  async function cancel() {
    const pipe = live.current;
    if (
      !pipe?.info ||
      !activeRun ||
      activeRun !== pipe.run ||
      pipe.runTerminal ||
      lock.current ||
      cancelRequested
    )
      return;
    markPending("cancel");
    setError("");
    try {
      await invoke<void>("user_local_harness_cancel", {
        sessionId: pipe.info.sessionId,
        runId: activeRun,
      });
      if (live.current === pipe && !pipe.runTerminal) setCancelRequested(true);
    } catch {
      if (live.current === pipe) setError("Native cancellation not confirmed.");
    } finally {
      if (live.current === pipe) markPending(null);
    }
  }

  async function resume() {
    const pipe = live.current;
    if (
      !canStart ||
      !pipe?.info ||
      lock.current ||
      !requiresResume ||
      !resumeReady ||
      pipe.terminalFrame?.state !== "completed"
    )
      return;
    markPending("resume");
    setError("");
    try {
      await invoke<void>("user_local_harness_resume", {
        sessionId: pipe.info.sessionId,
      });
      if (live.current !== pipe || !mounted.current) return;
      setRequiresResume(false);
      setResumeReady(false);
    } catch {
      if (live.current === pipe)
        setError("Native resume not approved or unavailable.");
    } finally {
      if (live.current === pipe) markPending(null);
    }
  }

  async function disconnect() {
    const pipe = live.current;
    if (!pipe?.info || lock.current) return;
    markPending("disconnect");
    try {
      await closeExact(pipe.info.sessionId);
      retire(
        pipe,
        pipe.terminalFrame
          ? ""
          : "Native session disconnected. Terminal outcome is unverified.",
        false,
        pipe.terminalFrame !== null,
      );
    } catch {
      retire(
        pipe,
        "Native disconnect not confirmed. No further outcome inferred.",
        false,
        pipe.terminalFrame !== null,
      );
    }
  }

  return (
    <section
      aria-label={t("User-local Harness adapters")}
      className="space-y-3 rounded-xl border bg-card p-4"
    >
      <h2 className="text-sm font-semibold">
        {t("User-local Harness adapters")}
      </h2>
      <p className="text-xs text-muted-foreground">
        {t(
          "Separate from protected and legacy integrations. Native selection and approval are required. These adapters run with your OS user rights, not OS-level confinement.",
        )}
      </p>
      <p role="status" className="text-xs text-muted-foreground">
        {available === null
          ? t("Native user-local availability has not been checked.")
          : available
            ? t(
                "Native owner available; local adapter selection and approval are still required.",
              )
            : t("User-local Harness unavailable on this native host.")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!!session || pending !== null}
          onClick={() => void contextAction("availability")}
        >
          {t("Check native Harness availability")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={
            available !== true ||
            !!session ||
            pending !== null ||
            context?.prepared === true
          }
          onClick={() => void contextAction("prepare-context")}
        >
          {t("Prepare local Harness checkout")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={
            available !== true ||
            !!session ||
            pending !== null ||
            context?.prepared !== true
          }
          onClick={() => void contextAction("revoke-context")}
        >
          {t("Revoke local Harness checkout")}
        </Button>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {context?.prepared
          ? t("Local Harness checkout prepared - native rechecks at start.")
          : t("Local Harness checkout not prepared.")}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs">
          {t("Harness provider")}
          <select
            className="ml-2 rounded border bg-background p-1"
            value={provider}
            disabled={!!session || pending !== null}
            onChange={(event) => {
              const next = event.target.value;
              if (next === "pi" || next === "openCode") {
                setProvider(next);
                setRepoContext(false);
              }
            }}
          >
            <option value="pi">Pi Agent</option>
            <option value="openCode">OpenCode</option>
          </select>
        </label>
        {provider === "openCode" && (
          <label className="text-xs">
            {t("OpenCode sign-in method")}
            <select
              className="ml-2 rounded border bg-background p-1"
              value={openCodeAuth}
              disabled={!!session || pending !== null}
              onChange={(event) => {
                const next = event.target.value;
                if (next === "githubCopilot" || next === "openAiCodex")
                  setOpenCodeAuth(next);
              }}
            >
              <option value="githubCopilot">
                {t("GitHub Copilot (device sign-in)")}
              </option>
              <option value="openAiCodex">
                {t("OpenAI Codex (device sign-in)")}
              </option>
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={codingTools}
            className="size-4 accent-primary"
            disabled={!!session || pending !== null}
            onChange={(event) => {
              const enabled = event.target.checked;
              setCodingTools(enabled);
              if (enabled) setRepoContext(false);
            }}
          />
          {t("Request coding tools")}
        </label>
        {
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={repoContext}
              className="size-4 accent-primary"
              disabled={
                bridgeAvailable !== true ||
                codingTools ||
                !!session ||
                pending !== null
              }
              onChange={(event) => setRepoContext(event.target.checked)}
            />
            {t("Request read-only Repo-context bridge")}
          </label>
        }
        <Button
          type="button"
          size="sm"
          disabled={!canStart || !!session || pending !== null}
          onClick={() => void start()}
        >
          {t("Select and approve local session")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          "Coding tools may read or modify files using your user account. The selected checkout is a host scope, not a filesystem sandbox. No provider credentials are collected here.",
        )}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(
          "Native selection decides whether the current platform and local adapter are supported. An unavailable adapter does not start a session.",
        )}
      </p>
      {provider === "openCode" && (
        <p className="text-xs text-muted-foreground">
          {t(
            "A native OpenCode connection may require the selected official sign-in in a separate native dialog. No credentials or device code enter this renderer.",
          )}
        </p>
      )}
      {(pending === "availability" ||
        pending === "prepare-context" ||
        pending === "revoke-context") && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("Waiting for native context verification…")}
        </p>
      )}
      {
        <>
          <p className="text-xs text-muted-foreground">
            {t(
              "Optional user-local Repo-context bridge: native verification and separate approval for read-only current checkout metadata only; ordinary coding tools disabled. Approved metadata may reach the selected model. No file content or general Host access.",
            )}
          </p>
          <p role="status" className="text-xs text-muted-foreground">
            {bridgeAvailable === true
              ? t("Native bundled bridge eligible for separate approval.")
              : bridgeAvailable === false
                ? t("Native bundled Repo-context bridge unavailable.")
                : t(
                    "Native Repo-context bridge availability has not been checked.",
                  )}
          </p>
        </>
      }
      {pending === "start" && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("Waiting for native selection and approval…")}
        </p>
      )}
      {session && (
        <div className="space-y-2 border-t pt-3">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            <dt>{t("Provider")}</dt>
            <dd>{session.provider === "pi" ? "Pi Agent" : "OpenCode"}</dd>
            <dt>{t("Session")}</dt>
            <dd className="break-all font-mono">{session.sessionId}</dd>
            <dt>{t("Version")}</dt>
            <dd>{session.version}</dd>
            <dt>{t("Executable SHA-256")}</dt>
            <dd className="break-all font-mono">{session.executableSha256}</dd>
            {session.entrypointSha256 && (
              <>
                <dt>{t("Entrypoint SHA-256")}</dt>
                <dd className="break-all font-mono">
                  {session.entrypointSha256}
                </dd>
              </>
            )}
            <dt>{t("Maximum session lifetime (seconds)")}</dt>
            <dd>{session.expiresInSeconds}</dd>
            {session.openCodeAuth && (
              <>
                <dt>{t("OpenCode sign-in method")}</dt>
                <dd>
                  {session.openCodeAuth === "githubCopilot"
                    ? t("GitHub Copilot (device sign-in)")
                    : t("OpenAI Codex (device sign-in)")}
                </dd>
              </>
            )}
            <dt>{t("Model provider")}</dt>
            <dd className="break-all">{session.modelProvider}</dd>
            <dt>{t("Model ID")}</dt>
            <dd className="break-all">{session.modelId}</dd>
            <dt>{t("Provider account")}</dt>
            <dd>{t("Not independently verified")}</dd>
            <dt>{t("Signed extension")}</dt>
            <dd>{t("No")}</dd>
            <dt>{t("Coding tools requested")}</dt>
            <dd>{session.codingTools ? t("Yes") : t("No")}</dd>
            <dt>{t("Repo-context bridge")}</dt>
            <dd>
              {session.repoContext
                ? t("Native confirmed read-only")
                : t("Not requested")}
            </dd>
          </dl>
          <label className="block text-xs">
            {t("Prompt")}
            <textarea
              className="mt-1 min-h-20 w-full resize-y rounded-md border bg-background p-2 text-sm"
              value={prompt}
              maxLength={4096}
              disabled={
                activeRun !== null ||
                pending !== null ||
                requiresResume ||
                terminalBlocked
              }
              onChange={(event) => setPrompt(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={
                !canStart ||
                activeRun !== null ||
                pending !== null ||
                requiresResume ||
                terminalBlocked ||
                !validLocalHarnessPrompt(prompt)
              }
              onClick={() => void sendPrompt()}
            >
              {t("Send")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                activeRun === null ||
                pending !== null ||
                cancelRequested ||
                (frame !== null && frame.state !== "running")
              }
              onClick={() => void cancel()}
            >
              {t("Cancel run")}
            </Button>
            {requiresResume && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canStart || !resumeReady || pending !== null}
                onClick={() => void resume()}
              >
                {t("Resume same live session")}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending !== null}
              onClick={() => void disconnect()}
            >
              {t("Disconnect local session")}
            </Button>
          </div>
          {cancelRequested && (
            <p role="status" className="text-xs text-muted-foreground">
              {t(
                "Cancellation requested. Waiting for a native terminal event.",
              )}
            </p>
          )}
        </div>
      )}
      {displayFrame && (
        <section
          aria-label={t("Native Harness result")}
          className="space-y-1 rounded-md border bg-background p-3"
        >
          <p role="status" className="text-xs font-medium">
            {t(stateLabel(displayFrame.state))}
          </p>
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-sm">
            {displayFrame.assistantText}
          </pre>
        </section>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t(error)}
        </p>
      )}
      <UserLocalSidecarPanel
        key={`${sidecarContextGeneration}:${context?.prepared === true}`}
        prepared={context?.prepared === true}
        blocked={pending !== null || session !== null}
      />
    </section>
  );
}
