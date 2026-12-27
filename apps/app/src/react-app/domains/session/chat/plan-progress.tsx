/** @jsxImportSource react */
import { useState } from "react";
import { Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import type { TodoItem } from "@/app/types";
import { cn } from "@/lib/utils";
import { draftInComposer } from "@/react-app/domains/session/surface/composer/composer-draft-request";

export function visiblePlanSteps(todos: readonly TodoItem[]): TodoItem[] {
  return todos.filter((todo) => todo.content.trim());
}

/** The plan as editable text: what the user changes and sends back to Sofia. */
export function planAsPrompt(steps: readonly TodoItem[]): string {
  const lines = steps.map((step, index) => `${index + 1}. ${step.content.trim()}${step.status === "completed" ? " (done)" : ""}`);
  return `Update the plan to this:\n${lines.join("\n")}\n`;
}

const MAX_SEGMENTS = 10;

/** The plan, reduced to a bar in the header; the steps open on demand. */
export function PlanProgress({ sessionId, todos }: { sessionId: string; todos: readonly TodoItem[] }) {
  const [open, setOpen] = useState(false);
  const steps = visiblePlanSteps(todos);
  if (steps.length === 0) return null;
  const done = steps.filter((step) => step.status === "completed").length;
  const edit = (text: string) => {
    setOpen(false);
    draftInComposer(sessionId, text);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-plan-progress=""
        aria-label={`Plan, ${done} of ${steps.length} steps done`}
        className="flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-[13px] text-studio-muted transition-colors hover:bg-muted hover:text-foreground aria-expanded:bg-muted"
      >
        <span aria-hidden="true" className="flex gap-[3px] max-sm:hidden">
          {steps.length <= MAX_SEGMENTS ? steps.map((step) => (
            <span
              key={step.id}
              className={cn(
                "h-[3px] w-3.5 rounded-full",
                step.status === "completed" ? "bg-studio-success" : step.status === "in_progress" ? "bg-studio-accent" : "bg-studio-line-strong",
              )}
            />
          )) : (
            <span className="h-[3px] w-20 overflow-hidden rounded-full bg-studio-line-strong">
              <span className="block h-full bg-studio-success" style={{ width: `${(done / steps.length) * 100}%` }} />
            </span>
          )}
        </span>
        <span className="tabular-nums">{done} of {steps.length}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-0 p-0">
        <PopoverTitle className="sr-only">Plan</PopoverTitle>
        <ol className="max-h-80 overflow-y-auto px-3 py-2">
          {steps.map((step) => (
            <li
              key={step.id}
              className={cn(
                "flex items-start gap-2.5 py-1 text-[13px] leading-5",
                step.status === "in_progress" ? "text-foreground" : "text-studio-muted",
                step.status === "cancelled" && "line-through",
              )}
            >
              <span className="flex h-5 w-3.5 shrink-0 items-center justify-center">
                {step.status === "completed" ? <Check className="size-3.5 text-studio-success" aria-label="Done" />
                  : step.status === "in_progress" ? <span className="sofia-orbit" role="img" aria-label="In progress" />
                    : step.status === "cancelled" ? <X className="size-3.5" aria-label="Cancelled" />
                      : <span className="size-3 rounded-full border-[1.5px] border-studio-line-strong" role="img" aria-label="Not started" />}
              </span>
              <span className="min-w-0 wrap-anywhere">{step.content}</span>
            </li>
          ))}
        </ol>
        <div className="flex gap-1 border-t border-border p-1.5">
          <Button variant="ghost" size="sm" onClick={() => edit(planAsPrompt(steps))}>Edit plan</Button>
          <Button variant="ghost" size="sm" onClick={() => edit("Add this step to the plan: ")}>Add a step</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
