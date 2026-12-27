import type { AutomationSchedule } from "@sofia/types/automations";

const DAY_MS = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

/** The wall clock in a time zone, written as if it were UTC. */
function wallClock(at: number, timeZone: string): number {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US-u-ca-gregory", {
      timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
    });
    formatters.set(timeZone, format);
  }
  const part = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(part.year ?? 0, (part.month ?? 1) - 1, part.day, part.hour, part.minute);
}

/** The next time a schedule is due after a moment, or null when it is over. */
export function nextOccurrence(schedule: AutomationSchedule, after: number): number | null {
  if (schedule.kind === "once") return schedule.at > after ? schedule.at : null;
  const today = Math.floor(wallClock(after, schedule.timezone) / DAY_MS) * DAY_MS;
  for (let offset = 0; offset <= 8; offset += 1) {
    const day = today + offset * DAY_MS;
    if (schedule.kind === "weekly" && !schedule.daysOfWeek.includes(new Date(day).getUTCDay())) continue;
    const wanted = day + (schedule.hour * 60 + schedule.minute) * 60_000;
    // Clocks change: settle on the offset in force at that time. A time that
    // is skipped in spring lands just after the gap.
    const first = wanted - (wallClock(wanted, schedule.timezone) - wanted);
    const at = wanted - (wallClock(first, schedule.timezone) - first);
    const due = wallClock(at, schedule.timezone) === wanted ? at : Math.max(first, at);
    if (due > after) return due;
  }
  return null;
}
