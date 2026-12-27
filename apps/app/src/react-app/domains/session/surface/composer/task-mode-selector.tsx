/** @jsxImportSource react */
import { useState } from "react";
import { Check, ChevronDown, Hammer, ListChecks, MessageCircle, Target } from "lucide-react";

import type { TaskMode } from "@/app/lib/codex-session";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { NEW_TASK_SCOPE, useTaskModeStore } from "@/react-app/domains/session/task-mode";

export const TASK_MODES = [
  { mode: "build", title: "Build", description: "Does the work.", icon: Hammer },
  { mode: "plan", title: "Plan", description: "Agrees on a plan with you before changing anything.", icon: ListChecks },
  { mode: "ask", title: "Ask", description: "Answers questions. Can't change files.", icon: MessageCircle },
  { mode: "goal", title: "Goal", description: "Keeps going until your goal is met.", icon: Target },
] as const satisfies ReadonlyArray<{ mode: TaskMode; title: string; description: string; icon: typeof Hammer }>;

export function TaskModeSelector({ sessionId, disabled }: { sessionId?: string | null; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const scope = sessionId || NEW_TASK_SCOPE;
  const mode = useTaskModeStore((state) => state.modes[scope] ?? "build");
  const current = TASK_MODES.find((entry) => entry.mode === mode) ?? TASK_MODES[0];
  const Icon = current.icon;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        disabled={disabled}
        data-task-mode={mode}
        aria-label={`Mode: ${current.title}`}
        title={disabled ? "You can change mode once this turn finishes" : `Mode: ${current.title}`}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-studio-muted transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-expanded:bg-muted"
      >
        <Icon className="size-3.5" aria-hidden="true" />
        <span className="@max-[30rem]/composer:sr-only">{current.title}</span>
        <ChevronDown className="size-3 @max-[30rem]/composer:hidden" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 gap-0 p-1">
        <PopoverTitle className="sr-only">Mode</PopoverTitle>
        <div role="group" aria-label="Modes">
          {TASK_MODES.map((entry) => (
            <button
              key={entry.mode}
              type="button"
              aria-pressed={entry.mode === mode}
              className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                useTaskModeStore.getState().setMode(scope, entry.mode);
                setOpen(false);
              }}
            >
              <entry.icon className="mt-[3px] size-3.5 shrink-0 text-studio-muted" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium">{entry.title}</span>
                <span className="block text-xs text-studio-muted">{entry.description}</span>
              </span>
              {entry.mode === mode ? <Check className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
