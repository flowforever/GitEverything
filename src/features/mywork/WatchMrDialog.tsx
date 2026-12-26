import {
  ClipboardTextIcon,
  EyeIcon,
  GitPullRequestIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  gitlabClipboardMergeRequestUrl,
  gitlabResolveMergeRequest,
} from "@/lib/git/api/gitlab-work";
import type { WatchedMergeRequest } from "@/lib/git/types/gitlab-work";
import { useModalGateRegistration } from "@/lib/hotkeys/modal-gate";
import { useT } from "@/lib/i18n/runtime";
import { isOfflineNow, useOfflineHold } from "@/lib/offline-writes";
import { useSaveSettingsPatch, useSettings } from "@/lib/settings/queries";
import { errorMessage } from "@/lib/tauri/invoke";
import { useSeedOnOpen } from "@/lib/use-seed-on-open";
import { changeWatch, proposalKey, sameWatch } from "./watch-mr-actions";

/** The popup adds exactly one watch. The dedicated Watched queue owns the list. */
export function WatchMrDialog({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: WatchedMergeRequest;
}) {
  const t = useT();
  const [url, setUrl] = useState(initial?.item.url ?? "");
  const [preview, setPreview] = useState<WatchedMergeRequest | null>(
    initial ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"preview" | "watch" | "paste" | null>(
    null,
  );
  const running = useRef(false);
  const session = useRef<object | null>(null);
  const inputId = useId();
  const helpId = useId();
  const settings = useSettings();
  const client = useQueryClient();
  const save = useSaveSettingsPatch();
  const offlineHold = useOfflineHold();
  const watched = settings.data?.myWorkWatchedMergeRequests ?? [];
  useModalGateRegistration(open);
  useSeedOnOpen(open, () => {
    session.current = {};
    setUrl(initial?.item.url ?? "");
    setPreview(initial ?? null);
    setError(null);
  });

  const already =
    !!preview && watched.some((saved) => sameWatch(saved, preview.item.url));
  const unavailable = pending
    ? "Wait for the current request."
    : (offlineHold ??
      (!settings.data
        ? "Wait for your watched merge requests to load."
        : !url.trim()
          ? "Paste a GitLab merge request URL."
          : already
            ? "You already watch this merge request."
            : undefined));

  function edit(value: string) {
    setUrl(value);
    setPreview(null);
    setError(null);
  }
  async function paste() {
    if (running.current || initial) return;
    const owner = session.current;
    running.current = true;
    setPending("paste");
    try {
      const copied = await gitlabClipboardMergeRequestUrl();
      if (session.current !== owner) return;
      if (!copied)
        throw new Error(
          "No supported GitLab merge request URL was found in the clipboard.",
        );
      edit(copied);
    } catch (cause) {
      if (session.current === owner) setError(errorMessage(cause));
    } finally {
      running.current = false;
      setPending(null);
    }
  }
  async function submit() {
    if (running.current || unavailable || isOfflineNow()) return;
    const owner = session.current;
    const confirming = preview !== null;
    running.current = true;
    setPending(confirming ? "watch" : "preview");
    setError(null);
    try {
      // Preview is a read. Revalidate on the explicit Watch click: the MR
      // could close, or the clipboard suggestion's authenticated account or
      // role membership could have changed since the first read.
      const resolved = await gitlabResolveMergeRequest(url.trim(), !!initial);
      if (session.current !== owner) return;
      if (resolved.state === "closed")
        throw new Error(
          "This merge request is closed. Choose an open or merged merge request.",
        );
      if (
        initial &&
        (!proposalKey(resolved) ||
          proposalKey(resolved) !== proposalKey(initial))
      )
        throw new Error(
          "Your account or merge request participation changed. Watch from the Watched queue if you still want to add it.",
        );
      if (!confirming) {
        setPreview(resolved);
        setUrl(resolved.item.url);
        return;
      }
      if (!sameWatch(resolved.item.url, preview.item.url))
        throw new Error("The merge request changed. Verify the link again.");
      await changeWatch(client, save.mutateAsync, resolved.item.url, true);
      if (session.current === owner) {
        session.current = null;
        onOpenChange(false);
      }
    } catch (cause) {
      if (session.current === owner) setError(errorMessage(cause));
    } finally {
      running.current = false;
      setPending(null);
    }
  }
  function close() {
    if (pending === "watch") return;
    session.current = null;
    onOpenChange(false);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="pr-8">{t("Add Watch")}</DialogTitle>
            <DialogDescription>
              {initial
                ? t(
                    "You are not an author, assignee, or reviewer of this merge request. Watch it to keep it in My Work.",
                  )
                : t(
                    "Watch a GitLab merge request in My Work. Manage your watches in the Watched queue.",
                  )}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5 text-xs font-medium">
            <label htmlFor={inputId}>{t("Merge request URL")}</label>
            <div className="flex min-w-0 gap-2">
              <Input
                id={inputId}
                value={url}
                onChange={(event) => edit(event.target.value)}
                readOnly={!!pending || !!initial}
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="https://gitlab.example.com/group/repo/-/merge_requests/42"
                aria-describedby={helpId}
                aria-label={t("Merge request URL")}
                className="min-w-0 flex-1"
                autoFocus={!initial}
              />
              {!initial && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!!pending}
                  onClick={() => void paste()}
                >
                  <ClipboardTextIcon aria-hidden />
                  {t("Paste")}
                </Button>
              )}
            </div>
          </div>
          <p id={helpId} className="text-xs text-muted-foreground">
            {t(
              "Only a verified merge request from a configured GitLab host can be watched.",
            )}
          </p>
          {preview && (
            <div data-watch-preview className="rounded-lg bg-muted/60 p-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <GitPullRequestIcon aria-hidden />
                <span className="min-w-0 truncate">
                  {preview.item.repoFullName}
                </span>
                <span className="shrink-0">!{preview.item.number}</span>
                <span className="ml-auto shrink-0">
                  {preview.state === "opened" ? t("Open") : t("Merged")}
                </span>
              </div>
              <p className="mt-2 text-sm font-semibold break-words">
                {preview.item.title}
              </p>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {preview.item.authorLogin
                  ? `@${preview.item.authorLogin} · `
                  : ""}
                {preview.item.host}
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending === "watch"}
              onClick={close}
            >
              {initial ? t("Not now") : t("Cancel")}
            </Button>
            <DisabledReasonButton
              type="submit"
              disabled={!!unavailable}
              reason={unavailable}
              aria-busy={pending !== null}
            >
              {pending ? (
                <Spinner data-icon="inline-start" />
              ) : preview ? (
                <EyeIcon aria-hidden />
              ) : null}
              {preview ? t("Watch MR") : t("Verify link")}
            </DisabledReasonButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
