import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  decodeDisabledExecutableExact,
  decodeExecutablePackageInspection,
  type DisabledExecutableExact as Exact,
  type ExecutablePackageInspection,
  sameDisabledExecutable,
} from "@/lib/extensions/executable-quarantine-inspection";
import {
  decodeUserModeCancel,
  decodeUserModeProviderChoices,
  decodeUserModeReviewNoteCreated,
  decodeUserModeWasmResult,
  decodeUserModeWasmStatus,
  type UserModeProviderChoice,
  type UserModeWasmResult,
  type UserModeWasmStatus,
  userModeChoiceKey,
  userModeProviderSelection,
} from "@/lib/extensions/user-mode-wasm";
import { useT } from "@/lib/i18n/runtime";
import { invoke } from "@/lib/tauri/invoke";
import { parseLocalCompanionStatus } from "./LocalCompanionContextPanel";
import {
  type CapabilityBindingAction,
  UserModeCapabilityControls,
} from "./UserModeCapabilityControls";
import {
  type UserModeWasmAction,
  UserModeWasmControls,
} from "./UserModeWasmControls";

function sameUserModeInstallation(a: Exact, b: Exact) {
  const x = a.identity,
    y = b.identity;
  return (
    a.incarnation === b.incarnation &&
    x.id === y.id &&
    x.publisher === y.publisher &&
    x.version === y.version &&
    x.packageSha256 === y.packageSha256 &&
    x.sourceLockSha256 === y.sourceLockSha256 &&
    x.originSha256 === y.originSha256 &&
    x.appSourceVersion === y.appSourceVersion &&
    x.appBundleVersion === y.appBundleVersion &&
    x.enabled === y.enabled
  );
}

function decodeExactList(raw: unknown): Exact[] | null {
  if (!Array.isArray(raw) || raw.length > 16) return null;
  const rows = raw.map(decodeDisabledExecutableExact);
  if (rows.some((row) => row === null)) return null;
  const exact = rows.filter((row): row is Exact => row !== null);
  if (
    new Set(exact.map((row) => row.identity.id)).size !== exact.length ||
    new Set(exact.map((row) => row.incarnation)).size !== exact.length ||
    new Set(exact.map((row) => row.epoch)).size > 1
  )
    return null;
  return exact;
}

export function UserModeExecutablePanel({
  developerMode = false,
}: {
  developerMode?: boolean;
}) {
  const t = useT();
  const [rows, setRows] = useState<Exact[]>([]);
  const [source, setSource] = useState("");
  const [replace, setReplace] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [registryObserved, setRegistryObserved] = useState(false);
  const [inspection, setInspection] =
    useState<ExecutablePackageInspection | null>(null);
  const [userMode, setUserMode] = useState<{
    exact: Exact;
    status: UserModeWasmStatus;
    result: UserModeWasmResult | null;
    noteOutcome?: "created" | "dismissed" | "unconfirmed";
  } | null>(null);
  const [userModeError, setUserModeError] = useState(false);
  const [providerChoices, setProviderChoices] = useState<{
    exact: Exact;
    choices: UserModeProviderChoice[];
  } | null>(null);
  const userRun = useRef<{
    exact: Exact;
    token: number;
    requestId: string;
    cancelPending: boolean;
    cancelRequested: boolean;
  } | null>(null);
  const [runningExact, setRunningExact] = useState<Exact | null>(null);
  const [cancelPending, setCancelPending] = useState(false);
  const [cancelRequested, setCancelRequested] = useState(false);
  const userModeEpoch = useRef(0);
  const previousDeveloperMode = useRef(developerMode);
  useEffect(() => {
    if (previousDeveloperMode.current !== developerMode) {
      previousDeveloperMode.current = developerMode;
      userModeEpoch.current++;
      setUserMode(null);
      setProviderChoices(null);
      setUserModeError(false);
    }
  }, [developerMode]);
  const pending = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      pending.current = false;
      const ownedRun = userRun.current;
      userRun.current = null;
      if (ownedRun && !ownedRun.cancelRequested)
        void invoke<void>("executable_user_mode_cancel", {
          identity: ownedRun.exact,
          requestId: ownedRun.requestId,
        }).catch(() => undefined);
    },
    [],
  );

  async function refreshRows(action: () => Promise<unknown>) {
    if (pending.current) return;
    pending.current = true;
    const request = ++generation.current;
    setInspection(null);
    setUserMode(null);
    setProviderChoices(null);
    setUserModeError(false);
    setBusy(true);
    setError(false);
    try {
      const next = decodeExactList(await action());
      if (generation.current !== request) return;
      if (!next) throw new Error("Invalid user-mode package response");
      setRows(next);
      setRegistryObserved(true);
      setReplace("");
    } catch {
      if (generation.current === request) {
        setError(true);
        setRegistryObserved(false);
        setRows([]);
      }
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function inspect(identity: Exact) {
    if (pending.current) return;
    pending.current = true;
    const request = ++generation.current;
    setBusy(true);
    setError(false);
    setInspection(null);
    if (userMode && !sameDisabledExecutable(userMode.exact, identity))
      setUserMode(null);
    if (
      providerChoices &&
      !sameDisabledExecutable(providerChoices.exact, identity)
    )
      setProviderChoices(null);
    setUserModeError(false);
    try {
      const raw = await invoke<unknown>("executable_user_mode_inspect", {
        identity,
      });
      if (generation.current !== request) return;
      const report = decodeExecutablePackageInspection(raw, identity);
      if (!report) throw new Error("Invalid exact disabled package inspection");
      setInspection(report);
    } catch {
      if (generation.current === request) setError(true);
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function userModeAction(identity: Exact, action: UserModeWasmAction) {
    if (pending.current) return;
    const prior =
      userMode && sameDisabledExecutable(userMode.exact, identity)
        ? userMode
        : null;
    const observed =
      inspection && sameDisabledExecutable(inspection.exact, identity)
        ? inspection
        : null;
    const canUse =
      observed?.package.appVersionMatches === true &&
      (observed.package.sourceKind !== "local-directory" || developerMode);
    if (
      ((action === "run" || action === "enable") && !canUse) ||
      (action === "run" &&
        (prior?.status.reason !== "ready" ||
          !prior.status.targetPrepared ||
          !(
            prior.status.role === "pure-transform" ||
            prior.status.role === "typed-consumer"
          ))) ||
      (action === "enable" &&
        (!prior ||
          prior.status.enabled ||
          prior.status.reason !== "disabled" ||
          prior.status.role === "unsupported-mixed")) ||
      (action === "disable" && prior?.status.enabled !== true)
    )
      return;
    let requestId: string | null = null;
    if (action === "run") {
      try {
        requestId = crypto.randomUUID();
      } catch {
        setUserModeError(true);
        return;
      }
    }
    pending.current = true;
    setBusy(true);
    setError(false);
    setInspection(
      action === "enable" || action === "disable" ? null : observed,
    );
    setUserModeError(false);
    setUserMode(null);
    setProviderChoices(null);
    const request = ++generation.current;
    const modeEpoch = userModeEpoch.current;
    if (action === "run") {
      userRun.current = {
        exact: identity,
        token: request,
        requestId: requestId!,
        cancelPending: false,
        cancelRequested: false,
      };
      setRunningExact(identity);
      setCancelPending(false);
      setCancelRequested(false);
    }
    const current = () =>
      generation.current === request && userModeEpoch.current === modeEpoch;
    try {
      const raw = await (action === "status"
        ? invoke<unknown>("executable_user_mode_status", { identity })
        : action === "enable"
          ? invoke<unknown>("executable_user_mode_enable", { identity })
          : action === "disable"
            ? invoke<unknown>("executable_user_mode_disable", { identity })
            : invoke<unknown>("executable_user_mode_run", {
                identity,
                requestId,
              }));
      if (!current()) return;
      if (action === "run") {
        const result = requestId
          ? decodeUserModeWasmResult(raw, requestId)
          : null;
        if (!result || !prior) throw new Error("Invalid user-mode result");
        setUserMode({ exact: identity, status: prior.status, result });
      } else {
        const status = decodeUserModeWasmStatus(raw);
        if (!status) throw new Error("Invalid user-mode status");
        if (action === "status") {
          if (!sameDisabledExecutable(status.exact, identity))
            throw new Error("Unexpected exact user-mode status");
          setUserMode({ exact: identity, status, result: null });
        } else {
          if (
            status.enabled !== (action === "enable") ||
            status.exact.epoch === identity.epoch ||
            status.exact.incarnation !== identity.incarnation ||
            !sameUserModeInstallation(status.exact, identity)
          )
            throw new Error("Unexpected user-mode permission or installation");
          // Mutation rotates the native registry epoch. Do not reuse the old
          // exact identity or treat an enable response as a run authorization.
          const rows = decodeExactList(
            await invoke<unknown>("executable_user_mode_list"),
          );
          if (!current()) return;
          if (!rows) throw new Error("Invalid exact refreshed package list");
          const matching = rows.filter((row) =>
            sameDisabledExecutable(row, status.exact),
          );
          if (matching.length !== 1)
            throw new Error("Missing current user-mode identity");
          setRows(rows);
          setReplace("");
          setUserMode({ exact: matching[0]!, status, result: null });
        }
      }
    } catch {
      if (current()) setUserModeError(true);
    } finally {
      if (generation.current === request) {
        if (userRun.current?.token === request) {
          userRun.current = null;
          setRunningExact(null);
          setCancelPending(false);
          setCancelRequested(false);
        }
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function reviewNoteAction(
    identity: Exact,
    action: "create" | "dismiss",
  ) {
    const prior = userMode;
    if (
      pending.current ||
      !prior?.result?.reviewNoteProposal ||
      !sameDisabledExecutable(prior.exact, identity)
    )
      return;
    // One affine offer. Retire the renderer copy before asking native, including
    // a rejected/abandoned confirmation. Never retry an uncertain write.
    const { reviewNoteProposal: proposal, ...result } = prior.result;
    pending.current = true;
    const request = ++generation.current;
    const modeEpoch = userModeEpoch.current;
    const current = () =>
      generation.current === request && userModeEpoch.current === modeEpoch;
    setBusy(true);
    setUserModeError(false);
    setUserMode({ ...prior, result, noteOutcome: undefined });
    try {
      const raw =
        action === "create"
          ? await invoke<unknown>("executable_user_mode_review_note_create", {
              identity,
              token: proposal.token,
            })
          : await invoke<unknown>("executable_user_mode_review_note_dismiss", {
              identity,
              token: proposal.token,
            });
      if (!current()) return;
      if (
        action === "create"
          ? !decodeUserModeReviewNoteCreated(raw)
          : raw !== true
      )
        throw new Error("Unconfirmed review-note operation");
      setUserMode({
        ...prior,
        result,
        noteOutcome: action === "create" ? "created" : "dismissed",
      });
    } catch {
      if (current())
        setUserMode({ ...prior, result, noteOutcome: "unconfirmed" });
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function cancelUserRun(identity: Exact) {
    const run = userRun.current;
    if (
      !run ||
      run.cancelPending ||
      run.cancelRequested ||
      !sameDisabledExecutable(run.exact, identity)
    )
      return;
    run.cancelPending = true;
    setCancelPending(true);
    try {
      const raw = await invoke<unknown>("executable_user_mode_cancel", {
        identity,
        requestId: run.requestId,
      });
      if (userRun.current !== run) return;
      const requested = decodeUserModeCancel(raw);
      if (requested !== true)
        throw new Error("Native cancellation not confirmed");
      run.cancelRequested = true;
      setCancelRequested(true);
      setUserModeError(false);
    } catch {
      if (userRun.current === run) setUserModeError(true);
    } finally {
      if (userRun.current === run) {
        run.cancelPending = false;
        setCancelPending(false);
      }
    }
  }
  async function prepareUserTarget(identity: Exact) {
    if (
      pending.current ||
      !userMode ||
      !sameDisabledExecutable(userMode.exact, identity) ||
      userMode.status.targetPrepared ||
      !(
        userMode.status.reason === "ready" ||
        userMode.status.reason === "disabled"
      ) ||
      !(
        userMode.status.role === "pure-transform" ||
        userMode.status.role === "typed-consumer" ||
        userMode.status.role === "action-only"
      )
    )
      return;
    pending.current = true;
    const request = ++generation.current;
    const modeEpoch = userModeEpoch.current;
    setBusy(true);
    setUserModeError(false);
    setUserMode(null);
    setProviderChoices(null);
    const current = () =>
      generation.current === request && userModeEpoch.current === modeEpoch;
    try {
      // Existing native owner-scoped picker and confirmation: no renderer
      // checkout path, provider credentials or execution authority.
      const prepared = parseLocalCompanionStatus(
        await invoke<unknown>("executable_user_mode_prepare_context"),
      );
      if (!current()) return;
      if (!prepared?.prepared)
        throw new Error("Native checkout preparation unavailable");
      const status = decodeUserModeWasmStatus(
        await invoke<unknown>("executable_user_mode_status", { identity }),
      );
      if (!current()) return;
      if (
        !status ||
        !sameDisabledExecutable(status.exact, identity) ||
        !status.targetPrepared
      )
        throw new Error("Current native target not prepared");
      setUserMode({ exact: identity, status, result: null });
    } catch {
      if (current()) setUserModeError(true);
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function revokeUserTarget(identity: Exact) {
    if (
      pending.current ||
      !userMode ||
      !sameDisabledExecutable(userMode.exact, identity) ||
      !userMode.status.targetPrepared
    )
      return;
    pending.current = true;
    const request = ++generation.current;
    const modeEpoch = userModeEpoch.current;
    setBusy(true);
    setUserModeError(false);
    setUserMode(null);
    setProviderChoices(null);
    const current = () =>
      generation.current === request && userModeEpoch.current === modeEpoch;
    try {
      await invoke<void>("executable_user_mode_revoke_context");
      if (!current()) return;
      const status = decodeUserModeWasmStatus(
        await invoke<unknown>("executable_user_mode_status", { identity }),
      );
      if (!current()) return;
      if (
        !status ||
        !sameDisabledExecutable(status.exact, identity) ||
        status.targetPrepared
      )
        throw new Error("Native target revocation not confirmed");
      setUserMode({ exact: identity, status, result: null });
    } catch {
      if (current()) setUserModeError(true);
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  function capabilityAvailable(identity: Exact) {
    return (
      userMode !== null &&
      sameDisabledExecutable(userMode.exact, identity) &&
      userMode.status.enabled &&
      userMode.status.reason === "ready" &&
      userMode.status.role === "typed-consumer" &&
      inspection !== null &&
      sameDisabledExecutable(inspection.exact, identity) &&
      inspection.package.schemaVersion === 5 &&
      inspection.package.appVersionMatches &&
      inspection.package.declaredPermissions.includes(
        "Request only explicitly approved typed platform contracts",
      ) &&
      (inspection.package.sourceKind !== "local-directory" || developerMode)
    );
  }
  async function capabilityAction(
    identity: Exact,
    action: CapabilityBindingAction,
    choice?: UserModeProviderChoice,
  ) {
    if (pending.current || !capabilityAvailable(identity)) return;
    const verified =
      providerChoices && sameDisabledExecutable(providerChoices.exact, identity)
        ? providerChoices.choices
        : null;
    const selected =
      choice &&
      verified?.find(
        (row) => userModeChoiceKey(row) === userModeChoiceKey(choice),
      );
    if (
      action !== "list" &&
      (!selected || selected.selected !== (action === "unbind"))
    )
      return;
    pending.current = true;
    const request = ++generation.current;
    const modeEpoch = userModeEpoch.current;
    setBusy(true);
    setUserModeError(false);
    setProviderChoices(null);
    const current = () =>
      generation.current === request && userModeEpoch.current === modeEpoch;
    try {
      if (action !== "list" && selected) {
        const args = {
          consumer: identity,
          selection: userModeProviderSelection(selected),
        };
        const raw = await (action === "bind"
          ? invoke<unknown>("executable_user_mode_bind_capability", args)
          : invoke<unknown>("executable_user_mode_unbind_capability", args));
        if (!current()) return;
        if (
          action === "bind" ? raw !== null && raw !== undefined : raw !== true
        )
          throw new Error("Native provider binding not confirmed");
      }
      const choices = decodeUserModeProviderChoices(
        await invoke<unknown>("executable_user_mode_capability_choices", {
          consumer: identity,
        }),
        identity,
      );
      if (!current()) return;
      if (!choices) throw new Error("Invalid native capability choices");
      if (selected && action !== "list") {
        const refreshed = choices.find(
          (row) => userModeChoiceKey(row) === userModeChoiceKey(selected),
        );
        if (
          action === "bind"
            ? refreshed?.selected !== true
            : refreshed?.selected === true
        )
          throw new Error("Native current binding differs from action");
      }
      setProviderChoices({ exact: identity, choices });
    } catch {
      if (current()) setUserModeError(true);
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  const previous = rows.find((row) => row.incarnation === replace);
  function installRemote() {
    if (!source.trim()) return;
    void refreshRows(() =>
      invoke<unknown>("executable_user_mode_install_remote", {
        source: source.trim(),
        replace: previous ?? null,
      }),
    );
  }
  function installLocal() {
    if (!developerMode) return;
    void refreshRows(() =>
      invoke<unknown>("executable_user_mode_install_local", {
        replace: previous ?? null,
      }),
    );
  }
  return (
    <section
      aria-label={t("User-mode executable plugins")}
      className="space-y-3 rounded-xl border bg-card p-4"
    >
      <h2 className="text-sm font-semibold">
        {t("User-mode executable plugins")}
      </h2>
      <p className="text-xs text-muted-foreground">
        {t(
          "Separate user-approved WASM execution. Native availability depends on the exact installed Worker and current host. No protected trust or OS confinement is implied.",
        )}
      </p>
      <p role="status" className="text-xs text-muted-foreground">
        {registryObserved
          ? t(
              "Native registry read. Refresh an exact package status to check Worker availability.",
            )
          : t("Native user-mode availability has not been verified.")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void refreshRows(() => invoke<unknown>("executable_user_mode_list"))
          }
        >
          {t("Refresh installed user-mode packages")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || !developerMode}
          onClick={installLocal}
        >
          {t("Choose local user-mode directory")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          "Public GitHub/npm acquisition requires native approval. Local directory acquisition requires Developer Mode.",
        )}
      </p>
      <div className="flex gap-2">
        <Input
          aria-label={t("Public user-mode package source")}
          placeholder="GitHub URL or npm:name@version"
          value={source}
          disabled={busy}
          onChange={(event) => setSource(event.target.value)}
        />
        <Button
          type="button"
          size="sm"
          disabled={busy || !source.trim()}
          onClick={installRemote}
        >
          {t("Acquire user-mode package")}
        </Button>
      </div>
      {rows.length > 0 && (
        <div className="space-y-2">
          <label className="text-xs">
            {t("Install or upgrade")}
            <select
              aria-label={t("Upgrade exact user-mode package")}
              disabled={busy}
              value={replace}
              onChange={(event) => setReplace(event.target.value)}
              className="ml-2 rounded border bg-background p-1"
            >
              <option value="">{t("Install new package")}</option>
              {rows.map((row) => (
                <option key={row.incarnation} value={row.incarnation}>
                  {row.identity.id} @ {row.identity.version}
                </option>
              ))}
            </select>
          </label>
          <ul className="space-y-3">
            {rows.map((row) => (
              <li
                key={row.incarnation}
                className="space-y-2 rounded-md border p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium break-words">
                      {row.identity.id} @ {row.identity.version}
                    </p>
                    <p className="break-all font-mono text-xs text-muted-foreground">
                      {row.identity.packageSha256}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void inspect(row)}
                    >
                      {t("Inspect package")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void refreshRows(() =>
                          invoke<unknown>("executable_user_mode_remove", {
                            identity: row,
                          }),
                        )
                      }
                    >
                      {t("Remove user-mode package")}
                    </Button>
                  </div>
                </div>
                <UserModeWasmControls
                  exact={row}
                  status={
                    userMode && sameDisabledExecutable(userMode.exact, row)
                      ? userMode.status
                      : null
                  }
                  result={
                    userMode && sameDisabledExecutable(userMode.exact, row)
                      ? userMode.result
                      : null
                  }
                  noteOutcome={
                    userMode && sameDisabledExecutable(userMode.exact, row)
                      ? userMode.noteOutcome
                      : undefined
                  }
                  onReviewNote={(action) => void reviewNoteAction(row, action)}
                  inspection={
                    inspection && sameDisabledExecutable(inspection.exact, row)
                      ? inspection
                      : null
                  }
                  developerMode={developerMode}
                  running={
                    runningExact !== null &&
                    sameDisabledExecutable(runningExact, row)
                  }
                  cancelPending={cancelPending}
                  cancelRequested={cancelRequested}
                  onCancel={() => void cancelUserRun(row)}
                  onPrepare={() => void prepareUserTarget(row)}
                  onRevokeTarget={() => void revokeUserTarget(row)}
                  disabled={busy}
                  onAction={(action) => void userModeAction(row, action)}
                />
                {capabilityAvailable(row) && (
                  <UserModeCapabilityControls
                    choices={
                      providerChoices &&
                      sameDisabledExecutable(providerChoices.exact, row)
                        ? providerChoices.choices
                        : null
                    }
                    disabled={busy}
                    onAction={(action, choice) =>
                      void capabilityAction(row, action, choice)
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(error || userModeError) && (
        <p role="alert" className="text-xs text-destructive">
          {t(
            "User-mode operation cancelled, unavailable or stale. Refresh the exact package before retrying.",
          )}
        </p>
      )}
      {busy && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("Waiting for native user-mode operation…")}
        </p>
      )}
    </section>
  );
}
