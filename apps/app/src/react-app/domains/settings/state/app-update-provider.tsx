/** @jsxImportSource react */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { toast } from "@/components/ui/sonner";
import { t } from "@/i18n";
import { useDesktopConfig } from "@/react-app/domains/cloud/desktop-config-provider";
import { useLocal } from "@/react-app/kernel/local-provider";
import { usePlatform } from "@/react-app/kernel/platform";
import { notifyAlert } from "@/react-app/shell/notifications";
import { releaseNotesUrl, updatedSinceLastRun } from "./app-update";
import { useElectronUpdaterState } from "./electron-updater-state";

const AUTO_CHECK_KEY = "sofia.react.settings.update-auto-check";
// The old key was written as "off" just by opening Settings, so it never
// recorded a choice. This one starts on, like other desktop apps.
const AUTO_DOWNLOAD_KEY = "sofia.react.settings.update-download-in-background";
const LAST_RUN_VERSION_KEY = "sofia.lastRunVersion";

function readFlag(key: string) {
  try {
    return window.localStorage.getItem(key) !== "0";
  } catch {
    return true;
  }
}

function useStoredFlag(key: string) {
  const [value, setValue] = useState(() => readFlag(key));
  const toggle = useCallback(() => setValue((current) => {
    try {
      window.localStorage.setItem(key, current ? "0" : "1");
    } catch { /* storage unavailable: the choice lasts until Sofia closes */ }
    return !current;
  }), [key]);
  return [value, toggle] as const;
}

function useAppUpdateState() {
  const local = useLocal();
  const desktopConfig = useDesktopConfig();
  const [updateAutoCheck, toggleUpdateAutoCheck] = useStoredFlag(AUTO_CHECK_KEY);
  const [updateAutoDownload, toggleUpdateAutoDownload] = useStoredFlag(AUTO_DOWNLOAD_KEY);
  const { setPrefs } = local;
  const releaseChannel = local.prefs.releaseChannel ?? "stable";
  const onReleaseChannelChange = useCallback(
    (next: "stable" | "alpha") => setPrefs((previous) => ({ ...previous, releaseChannel: next })),
    [setPrefs],
  );
  const setError = useCallback((message: string | null) => {
    if (!message) return;
    notifyAlert({
      kind: "update",
      title: t("notifications.updater_error"),
      body: message,
      dedupeKey: "updater-error",
    });
  }, []);
  const updater = useElectronUpdaterState({
    releaseChannel,
    onReleaseChannelChange,
    updateAutoCheck,
    updateAutoDownload,
    desktopConfig: desktopConfig.config,
    refreshDesktopConfig: desktopConfig.refreshFresh,
    setError,
  });
  return useMemo(
    () => ({ ...updater, updateAutoCheck, toggleUpdateAutoCheck, updateAutoDownload, toggleUpdateAutoDownload }),
    [updater, updateAutoCheck, toggleUpdateAutoCheck, updateAutoDownload, toggleUpdateAutoDownload],
  );
}

type AppUpdate = ReturnType<typeof useAppUpdateState>;
const AppUpdateContext = createContext<AppUpdate | null>(null);

/** Says once that Sofia changed version; updates can also install on quit. */
function useUpdatedMessage(appVersion: string | null) {
  const platform = usePlatform();
  useEffect(() => {
    if (!appVersion) return;
    try {
      const previous = window.localStorage.getItem(LAST_RUN_VERSION_KEY);
      window.localStorage.setItem(LAST_RUN_VERSION_KEY, appVersion);
      if (!updatedSinceLastRun(previous, appVersion)) return;
    } catch {
      return;
    }
    toast.success(t("app_update.updated", { version: appVersion }), {
      action: { label: t("app_update.whats_new"), onClick: () => platform.openLink(releaseNotesUrl(appVersion)) },
    });
  }, [appVersion, platform]);
}

/** Looks for updates while Sofia is open, whichever screen is showing. */
export function AppUpdateProvider({ children }: { children: ReactNode }) {
  const update = useAppUpdateState();
  useUpdatedMessage(update.appVersion);
  return <AppUpdateContext.Provider value={update}>{children}</AppUpdateContext.Provider>;
}

export function useAppUpdate(): AppUpdate {
  const update = useContext(AppUpdateContext);
  if (!update) throw new Error("useAppUpdate needs AppUpdateProvider");
  return update;
}

/** For parts of the app that also render on their own, such as the sidebar. */
export function useOptionalAppUpdate(): AppUpdate | null {
  return useContext(AppUpdateContext);
}
