import { useId, useRef, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { hostLocaleResources } from "@/lib/extensions/appearance-locale-resources";
import { isLanguagePreference } from "@/lib/i18n/locale";
import { applyLanguage, useT } from "@/lib/i18n/runtime";
import { useSaveSettingsPatch, useSettings } from "@/lib/settings/queries";

import { SettingsRow } from "./SettingsLayout";

export function LanguagePreferenceRow() {
  const t = useT();
  const id = useId();
  const helpId = useId();
  const settings = useSettings();
  const save = useSaveSettingsPatch();
  const writing = useRef(false);
  const [failed, setFailed] = useState(false);
  const labels = {
    ...hostLocaleResources.labels,
    system: t(hostLocaleResources.labels.system),
  };

  async function choose(value: unknown) {
    if (
      writing.current ||
      !settings.data ||
      !isLanguagePreference(value) ||
      value === settings.data.uiLanguage
    ) {
      return;
    }
    writing.current = true;
    setFailed(false);
    try {
      const saved = await save.mutateAsync({ uiLanguage: value });
      applyLanguage(saved.uiLanguage);
    } catch {
      // Keep the last applied language if persistence fails.
      setFailed(true);
    } finally {
      writing.current = false;
    }
  }

  return (
    <SettingsRow
      searchId="language"
      control={
        <div className="w-36">
          <Select
            disabled={!settings.data || save.isPending}
            items={labels}
            onValueChange={choose}
            value={settings.data?.uiLanguage ?? "system"}
          >
            <SelectTrigger
              className="w-full rounded-lg"
              aria-labelledby={id}
              aria-describedby={helpId}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {hostLocaleResources.preferences.map((key) => (
                <SelectItem key={key} value={key}>
                  {labels[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      }
    >
      <span className="text-sm font-medium text-foreground" id={id}>
        {t("Interface language")}
      </span>
      <p className="text-xs text-muted-foreground" id={helpId}>
        {t("Applies immediately. Text without a translation stays in English.")}
      </p>
      {failed && (
        <p role="status" className="text-xs text-destructive">
          {t("Could not save the interface language. Try again.")}
        </p>
      )}
    </SettingsRow>
  );
}
