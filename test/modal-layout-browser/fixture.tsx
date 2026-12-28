import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { MergePrDialog } from "@/features/pulls/MergePrDialog";
import { PALETTE_DIALOG_CLASS } from "@/features/shortcuts/palette-dialog";

const type = new URLSearchParams(location.search).get("mode") ?? "merge";
function Generic({ mode }: { mode: string }) {
  const [expanded, setExpanded] = useState(false);
  const [nested, setNested] = useState(false);
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className={
          mode === "tall"
            ? "flex h-[80vh] flex-col sm:max-w-4xl"
            : mode === "pinned"
              ? PALETTE_DIALOG_CLASS
              : mode === "flex"
                ? "flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-[48rem]"
                : undefined
        }
        staticPosition={mode === "flex"}
      >
        <DialogHeader>
          <DialogTitle className="pr-8">Synthetic dialog</DialogTitle>
          <DialogDescription>
            Test content for layout regression.
          </DialogDescription>
        </DialogHeader>
        {mode === "big" &&
          Array.from({ length: 45 }, (_, i) => (
            <p key={i}>
              Row {i} {"this is a long sample. ".repeat(4)}
            </p>
          ))}
        {mode === "flex" && (
          <div className="min-h-0 overflow-y-auto">
            {Array.from({ length: 45 }, (_, i) => (
              <p key={i}>
                Row {i} {"this is a long sample. ".repeat(4)}
              </p>
            ))}
          </div>
        )}
        {mode === "pinned" && expanded && (
          <ul className="min-h-0 overflow-y-auto">
            {Array.from({ length: 12 }, (_, i) => (
              <li key={i}>Row {i}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button onClick={() => setExpanded(!expanded)}>Expand</Button>
          <Popover>
            <PopoverTrigger render={<Button />}>Picker</PopoverTrigger>
            <PopoverContent>
              <button>Pick option</button>
            </PopoverContent>
          </Popover>
          <Button onClick={() => setNested(true)}>Nested</Button>
          <Button onClick={() => setOpen(false)}>Close test</Button>
        </DialogFooter>
        <Dialog open={nested} onOpenChange={setNested}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Nested test</DialogTitle>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={() => setNested(false)}>Cancel nested</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
function App() {
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(true);
  return type === "merge" ? (
    <MergePrDialog
      open={open}
      onClose={() => setOpen(false)}
      number={123}
      host="GitLab"
      prNoun="merge request"
      headRefName={"feature/" + "long-branch-name-".repeat(5)}
      baseRefName="master"
      strategyLabel="Create a merge commit"
      deleteBranch={checked}
      onDeleteBranchChange={setChecked}
      headIsDefault={false}
      deletionBlocked={false}
      pending={false}
      onConfirm={() => setOpen(false)}
    />
  ) : type === "close" ? (
    <>
      <Button
        onClick={() => {
          document.documentElement.dataset.fixtureBackground = "clicked";
        }}
      >
        Fixture background action
      </Button>
      <ConfirmDialog
        open={open}
        onCancel={() => {
          document.documentElement.dataset.fixtureConfirmation = "cancel";
          setOpen(false);
        }}
        title="Close merge request #123?"
        body="This closes the merge request on the remote. The branch remains available."
        confirmLabel="Close merge request"
        onConfirm={() => {
          document.documentElement.dataset.fixtureConfirmation = "confirm";
          setOpen(false);
        }}
      />
    </>
  ) : type === "panel" ? (
    <PanelPortalBoundary>
      <Generic mode={type} />
    </PanelPortalBoundary>
  ) : (
    <Generic mode={type} />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
