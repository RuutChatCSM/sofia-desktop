/** The pull requests tasks opened, and how those pull requests are doing now. */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type PullRequest = {
  sessionId: string;
  url: string;
  number: number;
  state: "open" | "draft" | "merged" | "closed";
  checks: "passing" | "failing" | "running" | null;
  title: string | null;
  additions: number | null;
  deletions: number | null;
  /** Names of the checks that failed. */
  failing: string[];
};

type Stored = Omit<PullRequest, "sessionId" | "number">;
type View = Omit<Stored, "url">;

const PULL_REQUEST_URL = /https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/pull\/\d+/g;
const FRESH_MS = 60_000;
const MAX_REFRESHED = 20;
const VIEW_FIELDS = "state,isDraft,title,additions,deletions,statusCheckRollup";
const FAILED = /^(FAILURE|ERROR|TIMED_OUT|ACTION_REQUIRED|STARTUP_FAILURE)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The pull request an item opened. Only opening one counts: a task that merely
 * read or mentioned somebody's pull request does not own it.
 */
export function openedPullRequest(item: Record<string, unknown>): string | null {
  let output: unknown;
  if (item.type === "commandExecution") {
    const command = Array.isArray(item.command) ? item.command.join(" ") : String(item.command ?? "");
    if (!/\bgh\s+pr\s+create\b/.test(command) || (typeof item.exitCode === "number" && item.exitCode !== 0)) return null;
    output = item.aggregatedOutput;
  } else if (item.type === "mcpToolCall" && /create_?pull_?request$/i.test(String(item.tool ?? "")) && !item.error) {
    output = JSON.stringify(item.result ?? "");
  }
  return typeof output === "string" ? output.match(PULL_REQUEST_URL)?.at(-1) ?? null : null;
}

/** What `gh pr view` says, in our words. */
export function parsePullRequestView(raw: string): View | null {
  let view: unknown;
  try { view = JSON.parse(raw); } catch { return null; }
  if (!isRecord(view)) return null;
  const state = view.state === "MERGED" ? "merged" : view.state === "CLOSED" ? "closed" : view.isDraft === true ? "draft" : "open";
  const checks = (Array.isArray(view.statusCheckRollup) ? view.statusCheckRollup : []).filter(isRecord);
  // Actions report a conclusion once finished; plain commit statuses only a state.
  const outcomeOf = (check: Record<string, unknown>) => String(check.conclusion || check.state || "PENDING");
  const outcomes = checks.map(outcomeOf);
  const count = (value: unknown) => typeof value === "number" ? value : null;
  return {
    state,
    title: typeof view.title === "string" && view.title.trim() ? view.title.trim() : null,
    additions: count(view.additions),
    deletions: count(view.deletions),
    failing: [...new Set(checks.filter((check) => FAILED.test(outcomeOf(check))).map((check) => String(check.name || check.context || "A check")))],
    checks: outcomes.length === 0 ? null
      : outcomes.some((outcome) => FAILED.test(outcome)) ? "failing"
      : outcomes.every((outcome) => /^(SUCCESS|NEUTRAL|SKIPPED|CANCELLED|STALE)$/.test(outcome)) ? "passing" : "running",
  };
}

function viewWithGh(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("gh", ["pr", "view", url, "--json", VIEW_FIELDS], { timeout: 15_000, env: { ...process.env, GH_PROMPT_DISABLED: "1" } },
      (error, stdout) => resolve(error ? null : stdout));
  });
}

const UNREAD: View = { state: "open", checks: null, title: null, additions: null, deletions: null, failing: [] };

/** One entry per task from older versions, a list since. */
function readStored(value: unknown): Stored[] {
  return (Array.isArray(value) ? value : [value]).flatMap((entry) =>
    isRecord(entry) && typeof entry.url === "string" ? [{ ...UNREAD, ...entry, url: entry.url }] : []);
}

export class TaskPullRequests {
  /** Every pull request a task opened, oldest first. */
  private readonly found: Map<string, Stored[]>;
  private readonly readAt = new Map<string, number>();
  private refreshing: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();

  constructor(private readonly file: string, private readonly view: (url: string) => Promise<string | null> = viewWithGh) {
    let stored: unknown = {};
    try { stored = JSON.parse(readFileSync(file, "utf8")); } catch { /* none yet */ }
    this.found = new Map(Object.entries(isRecord(stored) ? stored : {}).map(([sessionId, value]) => [sessionId, readStored(value)]));
  }

  note(sessionId: string, item: Record<string, unknown>): void {
    const url = openedPullRequest(item);
    const known = this.found.get(sessionId) ?? [];
    if (!url || known.some((entry) => entry.url === url)) return;
    this.found.set(sessionId, [...known, { ...UNREAD, url }]);
    this.save();
  }

  /** Every known pull request, asking GitHub again when the last answer is over a minute old. */
  async list(): Promise<PullRequest[]> {
    this.refreshing ??= this.refresh().finally(() => { this.refreshing = null; });
    await this.refreshing;
    return [...this.found].flatMap(([sessionId, entries]) => entries.map((stored) => ({ sessionId, ...stored, number: Number(stored.url.split("/").at(-1)) })));
  }

  private async refresh(): Promise<void> {
    const now = Date.now();
    // Merged is final, once its title is known. The newest are the ones still being worked on.
    const due = [...this.found.values()].flat()
      .filter((entry) => (entry.state !== "merged" || entry.title === null) && now - (this.readAt.get(entry.url) ?? 0) > FRESH_MS)
      .slice(-MAX_REFRESHED);
    let changed = false;
    await Promise.all(due.map(async (entry) => {
      this.readAt.set(entry.url, now);
      const raw = await this.view(entry.url);
      const next = raw ? parsePullRequestView(raw) : null;
      if (!next || JSON.stringify({ ...entry, ...next }) === JSON.stringify(entry)) return;
      Object.assign(entry, next);
      changed = true;
    }));
    if (changed) this.save();
  }

  private save(): void {
    const body = JSON.stringify(Object.fromEntries(this.found));
    this.saving = this.saving.then(async () => {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(`${this.file}.tmp`, body);
      await rename(`${this.file}.tmp`, this.file);
    }).catch(() => undefined);
  }

  saved(): Promise<void> { return this.saving; }
}

let shared: TaskPullRequests | null = null;
export function taskPullRequests(): TaskPullRequests {
  const home = process.env.SOFIA_HOME?.trim() || process.env.SOFIA_CODEX_HOME?.trim() || join(homedir(), ".sofia");
  return shared ??= new TaskPullRequests(join(home, ".task-pull-requests.json"));
}
