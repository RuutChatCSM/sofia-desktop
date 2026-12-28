declare const describe: (name: string, fn: () => void) => void;
declare const test: (name: string, fn: () => void) => void;
declare const expect: (value: unknown) => { toBe: (expected: unknown) => void; toEqual: (expected: unknown) => void };

import { shouldCheckAgain, UPDATE_CHECK_INTERVAL_MS, updatedSinceLastRun, updateNotice } from "./app-update";

describe("app updates", () => {
  test("looks again after the interval, but not while an update is waiting", () => {
    const now = UPDATE_CHECK_INTERVAL_MS * 3;
    expect(shouldCheckAgain({ status: null, lastCheckAt: null, now })).toBe(true);
    expect(shouldCheckAgain({ status: { state: "idle" }, lastCheckAt: now - 1000, now })).toBe(false);
    expect(shouldCheckAgain({ status: { state: "error" }, lastCheckAt: now - UPDATE_CHECK_INTERVAL_MS, now })).toBe(true);
    for (const state of ["checking", "downloading", "ready"] as const) {
      expect(shouldCheckAgain({ status: { state }, lastCheckAt: 0, now })).toBe(false);
    }
  });

  test("announces an update, its progress, and when it is ready", () => {
    expect(updateNotice({ state: "available", version: "1.2.3" })).toEqual({ kind: "available", version: "1.2.3", manualUrl: null });
    expect(updateNotice({ state: "downloading", downloadedBytes: 50, totalBytes: 200 })).toEqual({ kind: "downloading", percent: 25 });
    expect(updateNotice({ state: "downloading" })).toEqual({ kind: "downloading", percent: null });
    expect(updateNotice({ state: "ready", version: "1.2.3" })).toEqual({ kind: "ready", version: "1.2.3" });
  });

  test("reports a failed download or install, but not a failed look for updates", () => {
    expect(updateNotice({ state: "error", failedAction: "download" })).toEqual({ kind: "failed" });
    expect(updateNotice({ state: "error", failedAction: "check" })).toBe(null);
    expect(updateNotice({ state: "blocked", version: "2.0.0" })).toBe(null);
    expect(updateNotice(null)).toBe(null);
  });

  test("says Sofia was updated only after a newer version starts", () => {
    expect(updatedSinceLastRun("0.2.1", "0.2.2")).toBe(true);
    expect(updatedSinceLastRun("0.2.2", "0.2.2")).toBe(false);
    expect(updatedSinceLastRun("0.2.2", "0.2.1")).toBe(false);
    expect(updatedSinceLastRun(null, "0.2.2")).toBe(false);
  });
});
