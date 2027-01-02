import {
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { HighlightedCode } from "@/features/diff/HighlightedCode";
import { DefinitionSourceOpenContext } from "@/features/pulls/definition/open-unchanged-source";
import { useT } from "@/lib/i18n/runtime";
import { useUiStore } from "@/lib/stores/ui";
import {
  cancelLiveGo,
  type LiveGoNavigation,
  type LspLocation,
  type LspNavigationResult,
  navigateLiveGo,
  readLiveGoTarget,
} from "./native-lsp-api";
import type { PolyglotActivation, ProviderScope } from "./native-polyglot-api";
import { usePolyglotTools } from "./PolyglotToolsRail";
import {
  type ReadSnapshot,
  sameRead,
  visibleDigest,
} from "./ProjectTaskGutter";

/** The painted text must be exactly the held source after newline presentation.
 * A DOM caret is UTF-16, just like the negotiated native LSP position. */
export function readGoSourceCaret(
  host: HTMLElement,
  source: string,
  selection: Selection | null,
) {
  if (!selection?.anchorNode || !selection.focusNode || !selection.rangeCount)
    return null;
  const pre = host.querySelector<HTMLElement>("pre[data-find-source]");
  if (
    !pre ||
    !pre.contains(selection.anchorNode) ||
    !pre.contains(selection.focusNode)
  )
    return null;
  const normalize = (s: string) => s.replace(/\r\n/g, "\n");
  const painted = normalize(pre.textContent ?? "");
  const exact = normalize(source);
  if (
    painted !== exact &&
    !(
      exact.endsWith("\n") &&
      painted === exact.slice(0, -1) &&
      pre.hasAttribute("data-source-trailing-newline")
    )
  )
    return null;
  try {
    const range = pre.ownerDocument.createRange();
    range.selectNodeContents(pre);
    range.setEnd(selection.anchorNode, selection.anchorOffset);
    const prefix = normalize(range.toString());
    if (!exact.startsWith(prefix)) return null;
    const lines = prefix.split("\n"),
      line = lines.length - 1;
    const character = lines[line].length;
    const row = exact.split("\n")[line];
    if (
      !row ||
      character >= row.length ||
      /[\uDC00-\uDFFF]/.test(row[character])
    )
      return null;
    return { line, character };
  } catch {
    return null;
  }
}
export function eligibleGoSource(
  read: ReadSnapshot,
  activation: PolyglotActivation | undefined,
) {
  return (
    !!activation?.goNavigation &&
    activation.repoPath === read.repoPath &&
    read.revision === null &&
    read.path.endsWith(".go") &&
    read.fresh &&
    read.numbered &&
    read.base64 != null &&
    read.source !== undefined
  );
}
type Operation = {
  activation: PolyglotActivation;
  scope: ProviderScope;
  request: LiveGoNavigation;
  read: ReadSnapshot;
  epoch: number;
  retired: boolean;
  pending: boolean;
};
type Result = { operation: Operation; result: LspNavigationResult };
export function GoSourceNavigation({
  read,
  contentRef,
}: {
  read: ReadSnapshot;
  contentRef: RefObject<HTMLDivElement | null>;
}) {
  const t = useT();
  const view = usePolyglotTools();
  const activation = view?.navigationActivation;
  const scope = activation?.scopes.find(
    (s) =>
      s.providerId === "ge.project.go" &&
      s.scopeId === activation.goNavigation?.scopeId,
  );
  const eligible = eligibleGoSource(read, activation) && !!scope;
  const opening = useContext(DefinitionSourceOpenContext);
  const interactionEpoch = useUiStore((s) => s.interactionEpoch);
  const latest = useRef({ read, activation, scope, eligible, opening });
  latest.current = { read, activation, scope, eligible, opening };
  const active = useRef<Operation | null>(null);
  const [status, setStatus] = useState<
    "idle" | "running" | "unavailable" | "caret" | "target"
  >("idle");
  const [result, setResult] = useState<Result | null>(null);
  const [peek, setPeek] = useState<{
    operation: Operation;
    target: LspLocation;
    text: string;
  } | null>(null);
  const targetAttempt = useRef(0);
  const current = (op: Operation) =>
    !op.retired &&
    active.current === op &&
    latest.current.eligible &&
    latest.current.activation === op.activation &&
    latest.current.scope === op.scope &&
    sameRead(latest.current.read, op.read) &&
    useUiStore.getState().interactionEpoch === op.epoch;
  const retire = () => {
    const op = active.current;
    active.current = null;
    targetAttempt.current++;
    if (op) {
      op.retired = true;
      void cancelLiveGo(op.activation, op.scope, op.request.requestId).catch(
        () => undefined,
      );
    }
  };
  // Stale results are suppressed synchronously even before cleanup effects.
  // biome-ignore lint/correctness/useExhaustiveDependencies: exact scope/read lifetime is the dependency; handler identity is deliberately not.
  useLayoutEffect(() => {
    retire();
    setResult(null);
    setPeek(null);
    setStatus("idle");
    return retire;
  }, [
    interactionEpoch,
    activation,
    scope,
    eligible,
    read.repoPath,
    read.path,
    read.revision,
    read.readRevision,
    read.base64,
    read.source,
    read.fresh,
    read.numbered,
  ]);
  async function navigate(kind: LiveGoNavigation["kind"]) {
    if (
      !eligible ||
      !activation?.goNavigation ||
      !scope ||
      read.base64 == null ||
      read.source === undefined ||
      active.current?.pending
    )
      return;
    const position =
      contentRef.current &&
      readGoSourceCaret(
        contentRef.current,
        read.source,
        document.getSelection(),
      );
    if (!position) {
      setStatus("caret");
      return;
    }
    retire();
    setResult(null);
    setPeek(null);
    setStatus("running");
    const captured = { ...read };
    const expectedActivation = activation;
    const epoch = useUiStore.getState().interactionEpoch;
    let id: string;
    try {
      id = crypto.randomUUID();
    } catch {
      setStatus("unavailable");
      return;
    }
    const op: Operation = {
      activation,
      scope,
      request: {
        requestId: id,
        path: read.path,
        head: activation.goNavigation.head,
        sourceDigest: "",
        kind,
        ...position,
      },
      read: captured,
      epoch,
      retired: false,
      pending: true,
    };
    active.current = op;
    try {
      const hash = await visibleDigest(read.base64, read.source);
      if (!current(op) || latest.current.activation !== expectedActivation)
        return;
      if (!hash) {
        setStatus("unavailable");
        return;
      }
      op.request = { ...op.request, sourceDigest: hash };
      const next = await navigateLiveGo(activation, scope, op.request);
      if (!current(op)) return;
      setResult({ operation: op, result: next });
      setStatus("idle");
    } catch {
      if (current(op)) setStatus("unavailable");
    } finally {
      op.pending = false;
      if (active.current === op && !current(op)) setStatus("idle");
    }
  }
  async function openTarget(op: Operation, target: LspLocation, index: number) {
    if (!current(op)) return;
    const generation = ++targetAttempt.current;
    setPeek(null);
    setStatus("target");
    try {
      // Native retained result index (not a renderer path) is reverified against
      // active scope/HEAD and source+destination digest before landing.
      const text = await readLiveGoTarget(
        op.activation,
        op.scope,
        op.request,
        target,
        index,
      );
      if (!current(op) || generation !== targetAttempt.current) return;
      const row = text.replace(/\r\n/g, "\n").split("\n")[
        target.range.start.line
      ];
      if (row === undefined || target.range.start.character > row.length)
        throw Error();
      const opened = latest.current.opening?.open({
        repoPath: op.read.repoPath,
        sha: "worktree",
        path: target.path,
        line: target.range.start.line + 1,
        column: target.range.start.character,
        name: target.path,
        text,
      });
      if (!opened) setPeek({ operation: op, target, text });
      setStatus("idle");
    } catch {
      if (current(op) && generation === targetAttempt.current)
        setStatus("unavailable");
    }
  }
  if (!eligible) return null;
  const shown = result && current(result.operation) ? result : null;
  const shownPeek = peek && current(peek.operation) ? peek : null;
  const busy = status === "running" && !!active.current?.pending;
  const targetBusy = status === "target";
  return (
    <section
      data-go-lsp-navigation=""
      aria-label={t("Read-only Go navigation")}
      className="shrink-0 border-b px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-muted-foreground">
          {t("Go · local language server")}
        </span>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy || targetBusy}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => void navigate("definition")}
        >
          {t("Go to Definition")}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy || targetBusy}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => void navigate("references")}
        >
          {t("Find References")}
        </Button>
        {(busy || shown || shownPeek) && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              retire();
              setResult(null);
              setPeek(null);
              setStatus("idle");
            }}
          >
            {busy ? t("Cancel") : t("Close")}
          </Button>
        )}
      </div>
      {busy && (
        <p role="status">
          {t("Waiting for native language server approval or result…")}
        </p>
      )}
      {status === "caret" && (
        <p role="status">{t("Place the caret on Go source first.")}</p>
      )}
      {status === "unavailable" && (
        <p role="status">
          {t("Language navigation unavailable or source changed.")}
        </p>
      )}
      {status === "target" && (
        <p role="status">{t("Verifying destination source…")}</p>
      )}
      {shown && (
        <div
          aria-label={t("Language navigation results")}
          className="max-h-48 overflow-auto"
        >
          <p role="status">
            {shown.result.partial
              ? t("Partial language results")
              : t("Language navigation results")}{" "}
            · {shown.result.locations.length}
          </p>
          {shown.result.locations.map((target, index) => (
            <Button
              key={`${target.path}:${target.range.start.line}:${target.range.start.character}:${index}`}
              type="button"
              size="xs"
              variant="ghost"
              disabled={targetBusy}
              className="flex w-full justify-start"
              onClick={() => void openTarget(shown.operation, target, index)}
            >
              {target.path}:{target.range.start.line + 1}:
              {target.range.start.character + 1}
            </Button>
          ))}
          {shown.result.locations.length === 0 && (
            <p>{t("No verified local target; coverage may be incomplete.")}</p>
          )}
        </div>
      )}
      {shownPeek && (
        <div
          className="max-h-48 overflow-auto"
          aria-label={t("Read-only destination preview")}
        >
          <p>
            {shownPeek.target.path}:{shownPeek.target.range.start.line + 1}
          </p>
          <HighlightedCode
            path={shownPeek.target.path}
            content={shownPeek.text
              .replace(/\r\n/g, "\n")
              .split("\n")
              .slice(
                Math.max(0, shownPeek.target.range.start.line - 4),
                shownPeek.target.range.start.line + 5,
              )
              .join("\n")}
          />
        </div>
      )}
    </section>
  );
}
