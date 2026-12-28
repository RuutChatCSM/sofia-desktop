/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { ArrowUpRight, Download, RotateCw } from "lucide-react";

import { Spinner } from "@/react-app/domains/settings/settings-section";
import { toast } from "@/components/ui/sonner";
import { t } from "@/i18n";
import { ConfirmModal } from "@/react-app/design-system/modals/confirm-modal";
import { useOptionalAppUpdate } from "@/react-app/domains/settings/state/app-update-provider";
import { releaseNotesUrl, updateNotice } from "@/react-app/domains/settings/state/app-update";
import { usePlatform } from "@/react-app/kernel/platform";
import { useUiStateStore } from "@/react-app/shell/ui-state-store";
import { useSessionActivityStore } from "../status/session-activity-store";

const anyTaskRunning = () =>
  Object.values(useSessionActivityStore.getState().recordsByWorkspaceId)
    .some((records) => Object.values(records).some((record) => record.runActive));

/** Tells people about a new version where they already are. */
export function UpdateNotice() {
  const update = useOptionalAppUpdate();
  const platform = usePlatform();
  const sidebarOpen = useUiStateStore((state) => state.sidebarOpen);
  const [confirming, setConfirming] = useState(false);
  const notice = updateNotice(update?.updateStatus ?? null);

  const restart = () => {
    if (anyTaskRunning()) setConfirming(true);
    else void update?.installUpdateAndRestart();
  };

  // With the sidebar closed the notice can't be seen, so say it once instead.
  const readyVersion = notice?.kind === "ready" ? notice.version ?? "" : null;
  useEffect(() => {
    if (readyVersion === null || sidebarOpen) return;
    toast.info(t("app_update.ready", { version: readyVersion }), {
      id: "app-update-ready",
      action: { label: t("app_update.restart"), onClick: restart },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per version and sidebar change
  }, [readyVersion, sidebarOpen]);

  if (!update || !notice) return null;

  const version = "version" in notice ? notice.version : null;
  const title = notice.kind === "available"
    ? t("app_update.available", { version: version ?? "" })
    : notice.kind === "ready"
      ? t("app_update.ready", { version: version ?? "" })
      : notice.kind === "downloading"
        ? t("app_update.downloading")
        : t("app_update.failed");
  const action = notice.kind === "ready"
    ? { label: t("app_update.restart"), icon: RotateCw, run: restart }
    : notice.kind === "available"
      ? notice.manualUrl
        ? { label: t("app_update.get"), icon: ArrowUpRight, run: () => platform.openLink(notice.manualUrl ?? "") }
        : { label: t("app_update.update"), icon: Download, run: () => void update.downloadUpdate() }
      : notice.kind === "failed"
        ? { label: t("app_update.retry"), icon: RotateCw, run: () => void update.checkForUpdates() }
        : null;

  return (
    <>
      <div role="status" data-testid="update-notice" data-state={notice.kind} className="mb-1.5 me-1.5 rounded-lg border border-sidebar-border bg-sidebar-accent/50 p-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-medium text-sidebar-foreground" title={title}>{title}</span>
          {notice.kind === "downloading"
            ? notice.percent === null
              ? <Spinner className="size-3.5" />
              : <span className="tabular-nums text-muted-foreground">{notice.percent}%</span>
            : version
              ? <button type="button" className="shrink-0 text-muted-foreground hover:text-foreground hover:underline" onClick={() => platform.openLink(releaseNotesUrl(version))}>{t("app_update.whats_new")}</button>
              : null}
        </div>
        {action ? (
          <button type="button" onClick={action.run} className="mt-2 flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-studio-action font-medium text-studio-on-action transition-opacity hover:opacity-90 max-lg:min-h-11">
            <action.icon className="size-3.5" />
            {action.label}
          </button>
        ) : null}
      </div>
      <ConfirmModal
        open={confirming}
        title={t("settings.update_restart_confirm_title")}
        message={t("settings.update_restart_confirm_message")}
        confirmLabel={t("app_update.restart")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => {
          setConfirming(false);
          void update.installUpdateAndRestart();
        }}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
