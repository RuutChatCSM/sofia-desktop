import { codexTurnPermissions, type CodexAccessMode } from "./codex-access.js";

/**
 * How Sofia works on the next message.
 *   build  do the work
 *   plan   agree on a plan first (the engine's plan collaboration mode)
 *   ask    answer only: the turn's sandbox cannot write
 *   goal   keep taking turns until the objective is met
 */
export const TASK_MODES = ["build", "plan", "ask", "goal"] as const;
export type TaskMode = (typeof TASK_MODES)[number];

export function isTaskMode(value: unknown): value is TaskMode {
  return typeof value === "string" && (TASK_MODES as readonly string[]).includes(value);
}

/** Ask is enforced by the sandbox, not by asking the model nicely. */
export function taskModePermissions(access: CodexAccessMode, mode: TaskMode | undefined) {
  const permissions = codexTurnPermissions(access);
  if (mode !== "ask") return permissions;
  return { ...permissions, approvalPolicy: "never", sandboxPolicy: { type: "readOnly", networkAccess: true } };
}

export type CollaborationMode = {
  mode: "plan" | "default";
  settings: { model: string; reasoning_effort: string | null; developer_instructions: null };
};

/** The engine keeps a collaboration mode until told otherwise, so leaving plan must be explicit. */
export function collaborationModeFor(mode: TaskMode, model: string, effort: string | undefined): CollaborationMode {
  return {
    mode: mode === "plan" ? "plan" : "default",
    settings: { model, reasoning_effort: effort ?? null, developer_instructions: null },
  };
}

export type TaskGoal = {
  objective: string;
  status: "active" | "paused" | "blocked" | "usageLimited" | "budgetLimited" | "complete";
  tokenBudget: number | null;
  tokensUsed: number;
  timeUsedSeconds: number;
};

const GOAL_STATUSES = ["active", "paused", "blocked", "usageLimited", "budgetLimited", "complete"] as const;

export function parseTaskGoal(value: unknown): TaskGoal | null {
  if (!value || typeof value !== "object") return null;
  const goal = value as Record<string, unknown>;
  const status = GOAL_STATUSES.find((candidate) => candidate === goal.status);
  if (typeof goal.objective !== "string" || !status) return null;
  const count = (entry: unknown) => (typeof entry === "number" && Number.isFinite(entry) ? entry : 0);
  return {
    objective: goal.objective,
    status,
    tokenBudget: typeof goal.tokenBudget === "number" ? goal.tokenBudget : null,
    tokensUsed: count(goal.tokensUsed),
    timeUsedSeconds: count(goal.timeUsedSeconds),
  };
}
