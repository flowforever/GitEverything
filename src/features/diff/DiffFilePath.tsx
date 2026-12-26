import { CopyIconButton } from "@/components/CopyIconButton";
import { PathText } from "@/components/path-text";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useT } from "@/lib/i18n/runtime";

/** Keep the copy target independent of the visual path truncation. */
export function DiffFilePath({ path }: { path: string }) {
  const t = useT();
  return (
    <span className="diff-file-path flex min-w-0 flex-1 items-center gap-0.5">
      <PathText
        path={path}
        className="font-mono text-xs text-muted-foreground"
      />
      <CopyIconButton
        text={path}
        className="size-5 rounded-sm"
        label={t("Copy file path")}
        toast={t("Path copied")}
        onCopyStart={() => recordDiagnostic("diff_toolbar_copy_started")}
        onCopyResult={(ok) =>
          recordDiagnostic(
            ok ? "diff_toolbar_copy_succeeded" : "diff_toolbar_copy_failed",
          )
        }
      />
    </span>
  );
}
