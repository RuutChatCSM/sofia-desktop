import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { AutomationModel, AutomationSchedule } from "@sofia/types/automations";
import { nextOccurrence } from "./automation-schedule.js";
import type { CodexEvent, CodexSession } from "./codex-sessions.js";

export type LocalAutomationRun = {
  id: string;
  scheduledFor: number | null;
  startedAt: number;
  finishedAt: number | null;
  status: "running" | "succeeded" | "failed" | "cancelled" | "missed";
  sessionId: string | null;
  error: string | null;
};

export type LocalAutomationInput = {
  name: string;
  instructions: string;
  schedule: AutomationSchedule;
  model: AutomationModel;
  workspaceId: string;
};

export type LocalAutomation = LocalAutomationInput & {
  id: string;
  enabled: boolean;
  createdAt: number;
  nextDueAt: number | null;
  runs: LocalAutomationRun[];
};

type Engine = {
  createSession(input: { title: string; workspaceId: string; model?: string; providerId?: string }): Promise<CodexSession>;
  prompt(sessionId: string, text: string, options?: { model?: string; providerId?: string; effort?: string }): Promise<CodexSession>;
  abort(sessionId: string): Promise<void>;
  on(listener: (event: CodexEvent) => void): () => void;
};

const TICK_MS = 20_000;
/** Later than this and a run is no longer the one that was asked for. */
const CATCH_UP_MS = 12 * 60 * 60_000;
const RUNS_KEPT = 30;

/**
 * Jobs that repeat on this computer, while Sofia is open.
 *
 * Kept in one small file. If the computer was asleep or Sofia was closed, only
 * the latest missed time is made up for, and only when it is still recent;
 * otherwise it is written down as missed rather than quietly forgotten.
 */
export class LocalAutomations {
  private items: LocalAutomation[] = [];
  private loading: Promise<void> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private path: string | null,
    private engineFor: (workspaceId: string) => Promise<Engine>,
    private now: () => number = Date.now,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref?.();
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async list(): Promise<LocalAutomation[]> {
    await this.load();
    return structuredClone(this.items);
  }

  async create(input: LocalAutomationInput): Promise<LocalAutomation> {
    await this.load();
    const now = this.now();
    const item: LocalAutomation = { ...input, id: randomUUID(), enabled: true, createdAt: now, nextDueAt: nextOccurrence(input.schedule, now), runs: [] };
    this.items.unshift(item);
    await this.save();
    return structuredClone(item);
  }

  async update(id: string, change: Partial<LocalAutomationInput> & { enabled?: boolean }): Promise<LocalAutomation> {
    const item = await this.find(id);
    Object.assign(item, change);
    item.nextDueAt = item.enabled ? nextOccurrence(item.schedule, this.now()) : null;
    await this.save();
    return structuredClone(item);
  }

  async remove(id: string): Promise<void> {
    await this.find(id);
    this.items = this.items.filter((item) => item.id !== id);
    await this.save();
  }

  async runNow(id: string): Promise<LocalAutomation> {
    const item = await this.find(id);
    if (item.runs.some((run) => run.status === "running")) throw new Error("This is already running.");
    await this.run(item, null);
    return structuredClone(item);
  }

  async stopRun(id: string): Promise<LocalAutomation> {
    const item = await this.find(id);
    const run = item.runs.find((entry) => entry.status === "running");
    if (run?.sessionId) await (await this.engineFor(item.workspaceId)).abort(run.sessionId);
    if (run) await this.finish(run, "cancelled");
    return structuredClone(item);
  }

  /** Start whatever is due. Safe to call at any time. */
  async tick(): Promise<void> {
    await this.load();
    const now = this.now();
    for (const item of [...this.items]) {
      if (!item.enabled || item.nextDueAt === null || item.nextDueAt > now) continue;
      let due = item.nextDueAt;
      for (let next = nextOccurrence(item.schedule, due); next !== null && next <= now; next = nextOccurrence(item.schedule, due)) due = next;
      item.nextDueAt = nextOccurrence(item.schedule, now);
      if (now - due > CATCH_UP_MS || item.runs.some((run) => run.status === "running")) {
        this.record(item, { scheduledFor: due, status: "missed", finishedAt: now, error: now - due > CATCH_UP_MS ? "Sofia wasn't open at the time." : "The last run was still going." });
        await this.save();
        continue;
      }
      await this.save();
      await this.run(item, due);
    }
  }

  private async run(item: LocalAutomation, scheduledFor: number | null): Promise<void> {
    const run = this.record(item, { scheduledFor, status: "running" });
    await this.save();
    try {
      const engine = await this.engineFor(item.workspaceId);
      const { providerId, modelId, variant } = item.model;
      const session = await engine.createSession({ title: item.name, workspaceId: item.workspaceId, model: modelId, providerId });
      run.sessionId = session.id;
      let failure: string | null = null;
      const stop = engine.on((event) => {
        if (!("sessionId" in event) || event.sessionId !== session.id) return;
        if (event.type === "error") failure = event.message;
        if (event.type !== "turn.completed") return;
        stop();
        // The reason for a failure is reported right after the turn ends.
        setTimeout(() => void this.finish(run, event.outcome === "failed" ? "failed" : event.outcome === "cancelled" ? "cancelled" : "succeeded", event.outcome === "failed" ? failure : null), 50);
      });
      await this.save();
      try {
        await engine.prompt(session.id, item.instructions, { model: modelId, providerId, ...(variant ? { effort: variant } : {}) });
      } catch (error) {
        stop();
        throw error;
      }
    } catch (error) {
      await this.finish(run, "failed", error instanceof Error ? error.message : "Sofia couldn't start this.");
    }
  }

  private record(item: LocalAutomation, details: Partial<LocalAutomationRun> & Pick<LocalAutomationRun, "status">): LocalAutomationRun {
    const run: LocalAutomationRun = { id: randomUUID(), scheduledFor: null, startedAt: this.now(), finishedAt: null, sessionId: null, error: null, ...details };
    item.runs.unshift(run);
    item.runs.length = Math.min(item.runs.length, RUNS_KEPT);
    return run;
  }

  private async finish(run: LocalAutomationRun, status: LocalAutomationRun["status"], error: string | null = null): Promise<void> {
    if (run.status !== "running") return;
    Object.assign(run, { status, error, finishedAt: this.now() });
    await this.save();
  }

  private async find(id: string): Promise<LocalAutomation> {
    await this.load();
    const item = this.items.find((entry) => entry.id === id);
    if (!item) throw new Error("This automation no longer exists.");
    return item;
  }

  private load(): Promise<void> {
    this.loading ??= (async () => {
      if (!this.path) return;
      const source = await readFile(this.path, "utf8").catch(() => null);
      if (source === null) return;
      try {
        const value: unknown = JSON.parse(source);
        if (Array.isArray(value)) this.items = value;
      } catch {
        // Never overwrite what couldn't be read.
        await rename(this.path, `${this.path}.unreadable-${this.now()}`).catch(() => undefined);
        return;
      }
      for (const run of this.items.flatMap((item) => item.runs)) {
        if (run.status === "running") Object.assign(run, { status: "failed", error: "Sofia closed before this finished.", finishedAt: this.now() });
      }
    })();
    return this.loading;
  }

  private save(): Promise<void> {
    const { path } = this;
    if (!path) return Promise.resolve();
    const content = JSON.stringify(this.items, null, 2);
    this.writing = this.writing.catch(() => undefined).then(async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(`${path}.tmp`, content, { mode: 0o600 });
      await rename(`${path}.tmp`, path);
    });
    return this.writing;
  }
}
