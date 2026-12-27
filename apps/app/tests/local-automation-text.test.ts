import { expect, test } from "bun:test"
import { describeWhen, runSummary } from "../src/react-app/domains/automations/local-automation-text"

const at = { timezone: "Europe/Madrid", hour: 9, minute: 5 }

test("schedules read as a sentence", () => {
  expect(describeWhen({ kind: "daily", ...at }, "Europe/Madrid")).toBe("Every day at 09:05")
  expect(describeWhen({ kind: "weekly", daysOfWeek: [1, 2, 3, 4, 5], ...at }, "Europe/Madrid")).toBe("Every weekday at 09:05")
  expect(describeWhen({ kind: "weekly", daysOfWeek: [1], ...at }, "Asia/Tokyo")).toEndWith("at 09:05 (Europe/Madrid)")
})

test("a run says how it went and why", () => {
  const run = { id: "r", scheduledFor: 0, startedAt: 0, finishedAt: 1, sessionId: null, error: null }
  expect(runSummary({ ...run, status: "succeeded" })).toStartWith("Done, ")
  expect(runSummary({ ...run, status: "missed", error: "Sofia wasn't open at the time." })).toEndWith(". Sofia wasn't open at the time.")
})
