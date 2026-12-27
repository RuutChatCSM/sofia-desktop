import type { RepositoryState } from "@/app/lib/codex-session";
import { failureAsPrompt } from "../terminal/terminal-output";

/** One thing worth doing next. It opens a task, or drafts a message to send. */
export type NextStep = {
  id: string;
  tone: "attention" | "working" | "change" | "done";
  title: string;
  detail: string;
} & ({ sessionId: string } | { prompt: string });

export type NextStepsInput = {
  tasks: readonly { id: string; title: string; status: "running" | "idle" | "error" | string; updated: number }[];
  waiting: readonly string[];
  /** Goals that stopped before they were met, by task. */
  stoppedGoals: readonly string[];
  repositories: readonly RepositoryState[];
  failedCommand: { text: string; exitCode: number; output: string } | null;
  now: number;
};

const MAX_STEPS = 5;
const RECENT_MS = 3 * 24 * 60 * 60 * 1000;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function ago(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

/**
 * What to suggest, from what is actually unfinished: first what is blocked on
 * you, then what is broken, then what is moving, then loose ends.
 */
export function nextSteps(input: NextStepsInput): NextStep[] {
  const steps: NextStep[] = [];
  const seen = new Set<string>();
  const task = (id: string, tone: NextStep["tone"], detail: string) => {
    const found = input.tasks.find((entry) => entry.id === id);
    if (!found || seen.has(id)) return;
    seen.add(id);
    steps.push({ id: `task:${id}`, tone, title: found.title, detail, sessionId: id });
  };
  const several = input.repositories.length > 1;
  const inRepository = (repository: RepositoryState) => several ? ` in ${repository.name}` : "";

  for (const id of input.waiting) task(id, "attention", "Waiting for your OK");
  for (const repository of input.repositories) {
    if (repository.conflicts) steps.push({
      id: `conflicts:${repository.name}`, tone: "attention", title: `Resolve merge conflicts${inRepository(repository)}`, detail: plural(repository.conflicts, "file"),
      prompt: `Resolve the merge conflicts${inRepository(repository)}. Read both sides first, keep the intent of each, run the tests, and tell me about any choice that was not clear-cut.`,
    });
  }
  if (input.failedCommand) {
    const { text, exitCode, output } = input.failedCommand;
    steps.push({ id: "failed-command", tone: "attention", title: `Fix ${text}`, detail: "Failed in your terminal", prompt: failureAsPrompt(text, exitCode, output) });
  }
  for (const id of input.stoppedGoals) task(id, "attention", "Goal not met yet");
  for (const entry of input.tasks) if (entry.status === "running") task(entry.id, "working", "Working");
  for (const repository of input.repositories) {
    if (repository.changedFiles && !repository.conflicts) steps.push({
      id: `changes:${repository.name}`, tone: "change", title: `Review uncommitted changes${inRepository(repository)}`, detail: plural(repository.changedFiles, "file"),
      prompt: `Review the uncommitted changes${inRepository(repository)}. Say what they do, point out bugs or anything half-finished, and suggest how to split them into commits. Do not change anything yet.`,
    });
    if (repository.unpushed) steps.push({
      id: `unpushed:${repository.name}`, tone: "change", title: `Get ${repository.branch ?? "this branch"} ready to push${inRepository(repository)}`, detail: plural(repository.unpushed, "commit"),
      prompt: `Look at the ${plural(repository.unpushed, "commit")} on ${repository.branch ?? "this branch"}${inRepository(repository)} that are not pushed yet. Run the checks, tell me if anything should be fixed first, and draft a pull request description. Do not push.`,
    });
  }
  const recent = input.tasks
    .filter((entry) => entry.status !== "running" && input.now - entry.updated < RECENT_MS)
    .sort((left, right) => right.updated - left.updated);
  for (const entry of recent) {
    if (steps.length >= MAX_STEPS) break;
    task(entry.id, entry.status === "error" ? "attention" : "done", entry.status === "error" ? "Stopped with an error" : ago(input.now - entry.updated));
  }
  return steps.slice(0, MAX_STEPS);
}
