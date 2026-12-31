import { Button } from "@/components/ui/button";
import {
  type UserModeProviderChoice,
  userModeChoiceKey,
} from "@/lib/extensions/user-mode-wasm";
import { useT } from "@/lib/i18n/runtime";

export type CapabilityBindingAction = "list" | "bind" | "unbind";

/** Native choices are exact compatible catalog rows. No arbitrary provider
 * name, contract, permission, payload or callback can be entered here. */
export function UserModeCapabilityControls({
  choices,
  disabled,
  onAction,
}: {
  choices: UserModeProviderChoice[] | null;
  disabled: boolean;
  onAction: (
    action: CapabilityBindingAction,
    choice?: UserModeProviderChoice,
  ) => void;
}) {
  const t = useT();
  return (
    <section
      aria-label={t("Platform capability provider binding")}
      className="space-y-2 border-t pt-3 text-xs"
    >
      <h4 className="text-sm font-medium">
        {t("Platform capability provider binding")}
      </h4>
      <p className="text-muted-foreground">
        {t(
          "Native host-mediated request contracts only. Choose an exact compatible provider; native approval is required. No automatic fallback, direct plugin calls, events or general write grant.",
        )}
      </p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => onAction("list")}
      >
        {t("Refresh compatible providers")}
      </Button>
      {choices?.length === 0 && (
        <p role="status" className="text-muted-foreground">
          {t("No enabled compatible provider requests are available.")}
        </p>
      )}
      {choices && choices.length > 0 && (
        <ul className="space-y-2">
          {choices.map((choice) => (
            <li
              key={userModeChoiceKey(choice)}
              className="space-y-1 rounded-md border p-2"
            >
              <p className="font-medium break-words">
                {choice.capabilityId} @ {choice.version} · {choice.operation}
              </p>
              <p className="break-words">
                {choice.provider.identity.id} @{" "}
                {choice.provider.identity.version}
              </p>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-muted-foreground">
                <dt>{t("Package SHA-256")}</dt>
                <dd className="break-all font-mono">
                  {choice.provider.identity.packageSha256}
                </dd>
                <dt>{t("Source lock SHA-256")}</dt>
                <dd className="break-all font-mono">
                  {choice.provider.identity.sourceLockSha256}
                </dd>
                <dt>{t("Contract schema SHA-256")}</dt>
                <dd className="break-all font-mono">{choice.schemaDigest}</dd>
              </dl>
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {choice.selected
                    ? t("Selected for this app session")
                    : t("Not selected")}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() =>
                    onAction(choice.selected ? "unbind" : "bind", choice)
                  }
                >
                  {choice.selected
                    ? t("Revoke provider binding")
                    : t("Select and approve provider")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
