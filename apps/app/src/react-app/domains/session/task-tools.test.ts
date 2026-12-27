import { stripInjectedCodexContext } from "./sync/codex-context-fragments";
import { isReviewPayload } from "./sync/codex-transcript-adapter";
import { lineNotesAsPrompt } from "./changes/line-notes";
import { planAsPrompt, visiblePlanSteps } from "./chat/plan-progress";
import { goalStatusText } from "./surface/goal-strip";
import { appendToDraft, readComposerDraftRequest } from "./surface/composer/composer-draft-request";
import { carryModeToTask, NEW_TASK_SCOPE, settleModeAfterSend, taskModeFor, useTaskModeStore } from "./task-mode";

declare const describe: (name: string, fn: () => void) => void;
declare const test: (name: string, fn: () => void) => void;
declare const expect: (value: unknown) => {
  toBe: (expected: unknown) => void;
  toBeNull: () => void;
  toEqual: (expected: unknown) => void;
};

const step = (content: string, status: string) => ({ id: content, content, status, priority: "medium" as const });

describe("task modes", () => {
  test("a mode picked before the task exists moves to the task, once", () => {
    useTaskModeStore.getState().setMode(NEW_TASK_SCOPE, "plan");
    carryModeToTask("t1");
    expect(taskModeFor("t1")).toBe("plan");
    expect(taskModeFor(NEW_TASK_SCOPE)).toBe("build");
    carryModeToTask("t2");
    expect(taskModeFor("t2")).toBe("build");
  });

  test("goal applies to one message; the other modes stay", () => {
    useTaskModeStore.getState().setMode("t3", "goal");
    settleModeAfterSend("t3", "goal");
    expect(taskModeFor("t3")).toBe("build");
    useTaskModeStore.getState().setMode("t3", "ask");
    settleModeAfterSend("t3", "ask");
    expect(taskModeFor("t3")).toBe("ask");
  });
});

describe("drafts from the shell", () => {
  test("never replace what the user typed", () => {
    expect(appendToDraft("", "note")).toBe("note");
    expect(appendToDraft("my words\n", "note")).toBe("my words\n\nnote");
  });

  test("ignore malformed requests", () => {
    expect(readComposerDraftRequest(new CustomEvent("x", { detail: { sessionId: "s", text: "" } }))).toBeNull();
    expect(readComposerDraftRequest(new CustomEvent("x", { detail: { sessionId: "s", text: "hi" } }))).toEqual({ sessionId: "s", text: "hi" });
  });

  test("the plan becomes an editable list", () => {
    const steps = visiblePlanSteps([step("Read", "completed"), step("  ", "pending"), step("Write", "pending")]);
    expect(planAsPrompt(steps)).toBe("Update the plan to this:\n1. Read (done)\n2. Write\n");
  });

  test("line notes say which file, line and code they are about", () => {
    expect(lineNotesAsPrompt([
      { path: "b.ts", side: "new", line: 9, code: "  const `x` = 1", text: "rename\nplease" },
      { path: "a.ts", side: "old", line: 2, code: "", text: "why?" },
    ])).toBe("Please address these notes on the changes:\n- a.ts:2 (removed line)\n  why?\n- b.ts:9 `const 'x' = 1`\n  rename\n  please");
  });
});

test("a blocked goal says it needs the user", () => {
  expect(goalStatusText({ objective: "x", status: "blocked", tokenBudget: null, tokensUsed: 0, timeUsedSeconds: 0 })).toBe("Stuck, needs you");
});

describe("second opinion in the transcript", () => {
  test("shows a plain request and hides the engine's record of it", () => {
    expect(stripInjectedCodexContext("Review the current code changes (staged, unstaged, and untracked files) and provide prioritized findings.")).toBe("Give me a second opinion on these changes.");
    expect(stripInjectedCodexContext("<user_action>\n  <context>User initiated a review task.</context>\n  <results>\n  fine\n  </results>\n  </user_action>")).toBe("");
  });

  test("hides only the reviewer's JSON", () => {
    expect(isReviewPayload('{\n  "findings": [')).toBe(true);
    expect(isReviewPayload('```json\n{"findings": []}')).toBe(true);
    expect(isReviewPayload("The findings are fine.")).toBe(false);
  });
});
