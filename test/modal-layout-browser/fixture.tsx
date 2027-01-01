import { useEffect, useState } from "react";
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
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { MergePrDialog } from "@/features/pulls/MergePrDialog";
import { TabPanel } from "@/features/repository/TabPanel";
import "@/features/mywork/work-document-bar.css";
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
        {mode === "shell" && (
          <input aria-label="Synthetic draft" defaultValue="" />
        )}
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
function LayerVariant({ kind }: { kind: string }) {
  const [open, setOpen] = useState(true);
  if (kind === "sheet")
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetTitle>Sheet test</SheetTitle>
          <SheetDescription>Window scoped sheet</SheetDescription>
          <Button onClick={() => setOpen(false)}>Close layer</Button>
        </SheetContent>
      </Sheet>
    );
  if (kind === "drawer")
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <DrawerTitle>Drawer test</DrawerTitle>
          <DrawerDescription>Window scoped drawer</DrawerDescription>
          <Button onClick={() => setOpen(false)}>Close layer</Button>
        </DrawerContent>
      </Drawer>
    );
  if (kind === "popover")
    return (
      <Popover defaultOpen>
        <PopoverTrigger render={<Button />}>
          Open nonmodal popover
        </PopoverTrigger>
        <PopoverContent>
          <Generic mode="shell" />
        </PopoverContent>
      </Popover>
    );
  return <Generic mode="shell" />;
}

// The production App uses the same fixed chrome shell and isolates the content
// in vertical layouts; the rail itself has higher local stacking levels.
function ModalShell() {
  const params = new URLSearchParams(location.search);
  const layout = params.get("layout") ?? "compact";
  const vertical = layout !== "horizontal";
  const dark = params.get("dark") === "1";
  const [active, setActive] = useState(true);
  useEffect(() => {
    if (dark) document.documentElement.classList.add("dark");
    const switchTestPanel = (event: KeyboardEvent) => {
      if (event.altKey && event.key === "2") setActive(false);
      if (event.altKey && event.key === "1") setActive(true);
    };
    document.addEventListener("keydown", switchTestPanel, true);
    return () => document.removeEventListener("keydown", switchTestPanel, true);
  }, [dark]);
  const clickBackground = () => {
    document.documentElement.dataset.modalBackground = "clicked";
  };
  return (
    <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
      <div className="flex h-10 shrink-0 items-center px-2">
        <Button id="fixture-titlebar" onClick={clickBackground}>
          Titlebar action
        </Button>
      </div>
      <div className="gd-desktop-frame flex min-h-0 flex-1">
        {vertical && (
          <aside
            className="work-vertical-tabs flex"
            data-collapsed={layout === "compact" ? "" : undefined}
            data-queue-popover-open=""
          >
            <Button id="fixture-sidebar" onClick={clickBackground}>
              Rail
            </Button>
          </aside>
        )}
        <div
          className={`gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip${vertical ? " isolate" : ""}`}
        >
          <TabPanel active={active}>
            {/* Also covers nested Activity panels where the inner active flag
                stays true while the outer panel is concealed. */}
            <TabPanel active>
              <LayerVariant kind={params.get("variant") ?? "dialog"} />
            </TabPanel>
          </TabPanel>
          <TabPanel active={!active}>
            <Button id="fixture-other-panel" onClick={clickBackground}>
              Other panel action
            </Button>
          </TabPanel>
          <Button id="fixture-content" onClick={clickBackground}>
            Content action
          </Button>
        </div>
      </div>
    </div>
  );
}

function App() {
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(true);
  return type === "shell" ? (
    <ModalShell />
  ) : type === "merge" ? (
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
