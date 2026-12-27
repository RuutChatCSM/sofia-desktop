/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { Check, Pause, Target, X } from "lucide-react";

import type { TaskGoal } from "@/app/lib/codex-session";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { codexClientForSession, useCodexSessionStore } from "@/react-app/domains/session/codex-session-store";

export function goalStatusText(goal: TaskGoal): string {
  switch (goal.status) {
    case "active": return "Goal";
    case "paused": return "Goal paused";
    case "blocked": return "Stuck, needs you";
    case "usageLimited": return "Stopped at your usage limit";
    case "budgetLimited": return "Stopped at its token budget";
    case "complete": return "Goal met";
  }
}

/** The goal a task is working towards, on top of the composer. */
export function GoalStrip({ sessionId }: { sessionId: string }) {
  const goal = useCodexSessionStore((state) => state.sessions[sessionId]?.goal ?? null);
  const known = useCodexSessionStore((state) => Boolean(state.sessions[sessionId]));
  const [busy, setBusy] = useState(false);

  // The stream carries every later change; this covers a goal set earlier.
  useEffect(() => {
    if (!known) return;
    let cancelled = false;
    void codexClientForSession(sessionId)?.getGoal(sessionId)
      .then((result) => { if (!cancelled) useCodexSessionStore.getState().setGoal(sessionId, result.goal); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [known, sessionId]);

  if (!goal) return null;
  const update = async (status: "active" | "paused" | "cleared") => {
    setBusy(true);
    try {
      const result = await codexClientForSession(sessionId)?.updateGoal(sessionId, { status });
      if (result) useCodexSessionStore.getState().setGoal(sessionId, result.goal);
    } catch (error) {
      toast.error("Couldn't update the goal", { description: error instanceof Error ? error.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const { status } = goal;
  const stuck = status === "blocked" || status === "usageLimited" || status === "budgetLimited";
  return (
    <div data-goal-strip={status} className="flex h-9 items-center gap-2 border-b border-border pe-1.5 ps-3 text-[13px]">
      <span className="flex size-3.5 shrink-0 items-center justify-center" aria-hidden="true">
        {status === "active" ? <span className="sofia-orbit" />
          : status === "complete" ? <Check className="size-3.5 text-studio-success" />
          : stuck ? <span className="size-[7px] rounded-full bg-studio-attention" />
          : <Target className="size-3.5 text-studio-faint" />}
      </span>
      <span role="status" className="shrink-0 font-medium text-foreground">{goalStatusText(goal)}</span>
      <span className="min-w-0 flex-1 truncate text-studio-muted" title={goal.objective}>{goal.objective}</span>
      {status === "active" ? (
        <Button variant="ghost" size="icon-xs" className="text-studio-muted" disabled={busy} aria-label="Pause goal" title="Pause goal" onClick={() => void update("paused")}><Pause /></Button>
      ) : status !== "complete" ? (
        <Button variant="outline" size="xs" disabled={busy} onClick={() => void update("active")}>Resume</Button>
      ) : null}
      <Button variant="ghost" size="icon-xs" className="text-studio-muted" disabled={busy} aria-label={status === "complete" ? "Dismiss" : "Clear goal"} title={status === "complete" ? "Dismiss" : "Clear goal"} onClick={() => void update("cleared")}><X /></Button>
    </div>
  );
}
