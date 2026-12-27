import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "bun:test";
import { nextOccurrence } from "./automation-schedule.js";
import type { CodexEvent, CodexSession } from "./codex-sessions.js";
import { LocalAutomations } from "./local-automations.js";

const at = (iso: string) => new Date(iso).getTime();
const daily = { kind: "daily" as const, timezone: "Europe/Madrid", hour: 9, minute: 0 };
const input = { name: "Morning sales", instructions: "Summarise yesterday", schedule: daily, model: { providerId: "deepseek", modelId: "flash", variant: "high" }, workspaceId: "w" };

test("daily and weekly times follow the clock on the wall", () => {
  expect(nextOccurrence(daily, at("2026-01-10T07:59:00Z"))).toBe(at("2026-01-10T08:00:00Z"));
  expect(nextOccurrence(daily, at("2026-01-10T08:00:00Z"))).toBe(at("2026-01-11T08:00:00Z"));
  // Summer time starts on 29 March 2026: still 9:00, an hour earlier in UTC.
  expect(nextOccurrence(daily, at("2026-03-28T12:00:00Z"))).toBe(at("2026-03-29T07:00:00Z"));
  // 02:30 doesn't exist that night.
  expect(nextOccurrence({ ...daily, hour: 2, minute: 30 }, at("2026-03-28T12:00:00Z"))).toBe(at("2026-03-29T01:30:00Z"));
  expect(nextOccurrence({ ...daily, kind: "weekly", daysOfWeek: [1] }, at("2026-01-10T12:00:00Z"))).toBe(at("2026-01-12T08:00:00Z"));
  // Late evening in Los Angeles is already tomorrow in UTC.
  expect(nextOccurrence({ ...daily, timezone: "America/Los_Angeles", hour: 22 }, at("2026-01-11T05:00:00Z"))).toBe(at("2026-01-11T06:00:00Z"));
  expect(nextOccurrence({ kind: "once", timezone: "UTC", at: 5 }, 5)).toBeNull();
});

const roots: string[] = [];
afterEach(async () => { while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true }); });

async function setup(start: string) {
  const root = await mkdtemp(join(tmpdir(), "sofia-automations-"));
  roots.push(root);
  const clock = { now: at(start) };
  const prompts: unknown[][] = [];
  const listeners = new Set<(event: CodexEvent) => void>();
  let sessions = 0;
  const engine = {
    createSession: async () => ({ id: `s${++sessions}` }) as CodexSession,
    prompt: async (...args: unknown[]) => { prompts.push(args); return {} as CodexSession; },
    abort: async () => {},
    on: (listener: (event: CodexEvent) => void) => { listeners.add(listener); return () => void listeners.delete(listener); },
  };
  const path = join(root, "automations.json");
  const open = () => new LocalAutomations(path, async () => engine, () => clock.now);
  const finish = async (sessionId: string, outcome: "completed" | "failed" = "completed") => {
    for (const listener of [...listeners]) {
      listener({ type: "turn.completed", sessionId, threadId: "t", outcome });
      if (outcome === "failed") listener({ type: "error", sessionId, threadId: "t", message: "No credit left" });
    }
    await Bun.sleep(80);
  };
  return { clock, prompts, path, open, finish };
}

test("a due job runs once, with its model, and records how it went", async () => {
  const { clock, prompts, open, finish } = await setup("2026-01-10T07:00:00Z");
  const automations = open();
  await automations.create(input);
  await automations.tick();
  expect(prompts).toEqual([]);
  clock.now = at("2026-01-10T08:00:05Z");
  await automations.tick();
  await automations.tick();
  expect(prompts).toEqual([["s1", "Summarise yesterday", { model: "flash", providerId: "deepseek", effort: "high" }]]);
  await finish("s1");
  const [item] = await automations.list();
  expect(item?.runs.map((run) => [run.status, run.sessionId])).toEqual([["succeeded", "s1"]]);
  expect(item?.nextDueAt).toBe(at("2026-01-11T08:00:00Z"));
});

test("after days away, only today's run is made up for; an old one is noted as missed", async () => {
  const { clock, prompts, open } = await setup("2026-01-10T07:00:00Z");
  await open().create(input);
  clock.now = at("2026-01-14T10:00:00Z");
  const reopened = open();
  await reopened.tick();
  expect(prompts.length).toBe(1);
  clock.now = at("2026-01-16T07:00:00Z");
  const again = open();
  await again.tick();
  expect(prompts.length).toBe(1);
  const [item] = await again.list();
  expect(item?.runs.map((run) => run.status)).toEqual(["missed", "failed"]);
  expect(item?.runs[1]?.error).toBe("Sofia closed before this finished.");
});

test("a failure says why, and a paused job does not run", async () => {
  const { clock, prompts, open, finish } = await setup("2026-01-10T07:00:00Z");
  const automations = open();
  const { id } = await automations.create(input);
  await automations.runNow(id);
  await expect(automations.runNow(id)).rejects.toThrow("already running");
  await finish("s1", "failed");
  expect((await automations.list())[0]?.runs[0]).toMatchObject({ status: "failed", error: "No credit left" });
  await automations.update(id, { enabled: false });
  clock.now = at("2026-01-10T09:00:00Z");
  await automations.tick();
  expect(prompts.length).toBe(1);
});

test("a damaged file is set aside, never overwritten", async () => {
  const { path, open, clock } = await setup("2026-01-10T07:00:00Z");
  await writeFile(path, "{oops");
  const automations = open();
  expect(await automations.list()).toEqual([]);
  await automations.create(input);
  expect(await readFile(`${path}.unreadable-${clock.now}`, "utf8")).toBe("{oops");
});
