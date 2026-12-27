import type { AutomationSchedule } from "@sofia/types/automations"
import type { LocalAutomationRun } from "@/app/lib/sofia-server"
import { formatAutomationWeekdays } from "./automation-format"

/** "Every weekday at 09:00". The time zone shows only when it isn't here. */
export function describeWhen(schedule: AutomationSchedule, here = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  if (schedule.kind === "once") return `Once, ${moment(schedule.at)}`
  const time = `${String(schedule.hour).padStart(2, "0")}:${String(schedule.minute).padStart(2, "0")}`
  const zone = schedule.timezone === here ? "" : ` (${schedule.timezone})`
  if (schedule.kind === "daily" || schedule.daysOfWeek.length === 7) return `Every day at ${time}${zone}`
  if (schedule.daysOfWeek.join() === "1,2,3,4,5") return `Every weekday at ${time}${zone}`
  return `Every ${formatAutomationWeekdays(schedule.daysOfWeek)} at ${time}${zone}`
}

function moment(at: number): string {
  return new Date(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

export function runSummary(run: LocalAutomationRun): string {
  if (run.status === "running") return "Working on it now"
  const when = moment(run.scheduledFor ?? run.startedAt)
  const word = { succeeded: "Done", failed: "Didn't finish", cancelled: "Stopped", missed: "Missed" }[run.status]
  return `${word}, ${when}${run.error ? `. ${run.error}` : ""}`
}
