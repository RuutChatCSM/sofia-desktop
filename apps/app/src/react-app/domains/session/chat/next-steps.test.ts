import { nextSteps, type NextStepsInput } from "./next-steps";

declare const describe: (name: string, run: () => void) => void;
declare const test: (name: string, run: () => void) => void;
declare const expect: (value: unknown) => { toBe: (value: unknown) => void; toEqual: (value: unknown) => void };

const now = 10_000_000_000;
const base: NextStepsInput = { tasks: [], waiting: [], stoppedGoals: [], repositories: [], failedCommand: null, now };
const task = (id: string, status = "idle", minutesAgo = 5) => ({ id, title: id, status, updated: now - minutesAgo * 60_000 });
const repository = { name: "app", branch: "feat/x", changedFiles: 0, conflicts: 0, unpushed: null };

describe("next steps", () => {
  test("puts what is blocked on you first, and lists each task once", () => {
    const steps = nextSteps({
      ...base,
      tasks: [task("idle"), task("busy", "running"), task("asking", "running")],
      waiting: ["asking"],
      repositories: [{ ...repository, changedFiles: 3 }],
      failedCommand: { text: "npm test", exitCode: 1, output: "" },
    });
    expect(steps.map((step) => step.id)).toEqual(["task:asking", "failed-command", "task:busy", "changes:app", "task:idle"]);
  });

  test("names the repository only when there are several", () => {
    const changed = { ...repository, changedFiles: 1, unpushed: 2 };
    expect(nextSteps({ ...base, repositories: [changed] }).map((step) => `${step.title} · ${step.detail}`))
      .toEqual(["Review uncommitted changes · 1 file", "Get feat/x ready to push · 2 commits"]);
    expect(nextSteps({ ...base, repositories: [changed, repository] })[0]?.title).toBe("Review uncommitted changes in app");
  });

  test("suggests nothing for a quiet project, and leaves old tasks alone", () => {
    expect(nextSteps({ ...base, tasks: [task("old", "idle", 60 * 24 * 10)], repositories: [repository] })).toEqual([]);
  });
});
