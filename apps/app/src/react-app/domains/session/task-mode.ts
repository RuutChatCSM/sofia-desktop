import { create } from "zustand";

import type { TaskMode } from "@/app/lib/codex-session";

/** The scope of the composer on the new-task screen, before a task exists. */
export const NEW_TASK_SCOPE = "new";

type TaskModeState = {
  modes: Record<string, TaskMode>;
  setMode: (scope: string, mode: TaskMode) => void;
};

/** How Sofia works on the next message, per task. Build unless chosen otherwise. */
export const useTaskModeStore = create<TaskModeState>((set) => ({
  modes: {},
  setMode: (scope, mode) => set((state) => ({ modes: { ...state.modes, [scope]: mode } })),
}));

export function taskModeFor(scope: string): TaskMode {
  return useTaskModeStore.getState().modes[scope] ?? "build";
}

/** The mode picked before the task existed belongs to the task it created. */
export function carryModeToTask(sessionId: string) {
  const { modes, setMode } = useTaskModeStore.getState();
  const mode = modes[NEW_TASK_SCOPE];
  if (!mode || mode === "build") return;
  setMode(sessionId, mode);
  setMode(NEW_TASK_SCOPE, "build");
}

/** A goal is set once and then lives on the task; the next message is ordinary again. */
export function settleModeAfterSend(sessionId: string, sent: TaskMode) {
  if (sent === "goal") useTaskModeStore.getState().setMode(sessionId, "build");
}
