import { compareVersions } from "../../../../app/lib/version-gate";
import type { SettingsUpdateStatus } from "./electron-updater-state";

export const RELEASES_URL = "https://github.com/RuutChatCSM/sofia-desktop/releases";
export const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

export function releaseNotesUrl(version: string) {
  return `${RELEASES_URL}/tag/v${version.replace(/^v/i, "")}`;
}

export function updatedSinceLastRun(previous: string | null, current: string) {
  return previous !== null && compareVersions(current, previous) === 1;
}

/** Whether to look again: never while an update is on its way or waiting. */
export function shouldCheckAgain(input: {
  status: SettingsUpdateStatus;
  lastCheckAt: number | null;
  now: number;
}) {
  const state = input.status?.state;
  if (state === "checking" || state === "downloading" || state === "ready") return false;
  return input.lastCheckAt === null || input.now - input.lastCheckAt >= UPDATE_CHECK_INTERVAL_MS;
}

export type UpdateNotice =
  | { kind: "available"; version: string | null; manualUrl: string | null }
  | { kind: "downloading"; percent: number | null }
  | { kind: "ready"; version: string | null }
  | { kind: "failed" };

/**
 * What the sidebar says about updates, if anything. A failed look for updates
 * stays quiet, because Sofia tries again by itself and there may be no update.
 */
export function updateNotice(status: SettingsUpdateStatus): UpdateNotice | null {
  switch (status?.state) {
    case "available":
      return { kind: "available", version: status.version ?? null, manualUrl: status.manualUrl ?? null };
    case "downloading": {
      const total = status.totalBytes ?? 0;
      return { kind: "downloading", percent: total > 0 ? Math.min(100, Math.floor(((status.downloadedBytes ?? 0) / total) * 100)) : null };
    }
    case "ready":
      return { kind: "ready", version: status.version ?? null };
    case "error":
      return status.failedAction === "check" ? null : { kind: "failed" };
    default:
      return null;
  }
}
