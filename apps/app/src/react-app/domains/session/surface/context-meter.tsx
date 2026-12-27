/** @jsxImportSource react */
import { useCallback, useEffect, useState } from "react";

import type { SessionUsage } from "@/app/lib/codex-session";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { codexClientForSession, useCodexSessionStore } from "../codex-session-store";
import { compactNumber, contextShare, formatCost } from "./context-usage";

const RADIUS = 6;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * How full the context window is, as a ring beside the send button. It stays
 * grey until space runs low; the numbers and the cost are one click away.
 */
export function ContextMeter({ sessionId }: { sessionId: string }) {
  const live = useCodexSessionStore((state) => state.sessions[sessionId]?.context);
  const status = useCodexSessionStore((state) => state.sessions[sessionId]?.session.status);
  const [read, setRead] = useState<{ sessionId: string; usage: SessionUsage | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [compacting, setCompacting] = useState(false);

  const refresh = useCallback(async () => {
    const result = await codexClientForSession(sessionId)?.usage(sessionId);
    if (result) setRead({ sessionId, usage: result.usage });
  }, [sessionId]);
  // Once per opened task and again when a turn ends; steps in between stream in.
  useEffect(() => { if (status) void refresh().catch(() => undefined); }, [refresh, status]);
  useEffect(() => { if (open) void refresh().catch(() => undefined); }, [live, open, refresh]);

  const usage = read?.sessionId === sessionId ? read.usage : null;
  const tokens = live?.contextTokens ?? usage?.contextTokens ?? 0;
  const contextWindow = live?.contextWindow ?? usage?.contextWindow ?? null;
  const share = contextShare(tokens, contextWindow);
  if (!tokens || share === null || !contextWindow) return null;

  const percent = Math.round(share * 100);
  const low = share >= 0.8;
  const compact = async () => {
    setCompacting(true);
    try {
      await codexClientForSession(sessionId)?.compact(sessionId);
      setOpen(false);
    } catch (error) {
      toast.error("Couldn’t compact", { description: error instanceof Error ? error.message : undefined });
    } finally {
      setCompacting(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-context-meter={percent}
        aria-label={`Context ${percent}% full`}
        title={`Context ${percent}% full`}
        className="flex size-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <svg viewBox="0 0 16 16" className="size-4 -rotate-90" fill="none" strokeWidth="2" aria-hidden="true">
          <circle cx="8" cy="8" r={RADIUS} className="stroke-studio-faint opacity-40" />
          <circle
            cx="8" cy="8" r={RADIUS} strokeLinecap="round"
            strokeDasharray={`${Math.max(0.04, share) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
            className={cn("transition-[stroke-dasharray]", low ? "stroke-studio-attention" : "stroke-studio-muted")}
          />
        </svg>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-64 gap-0 rounded-xl p-3 text-[13px]">
        <div className="flex items-baseline justify-between">
          <span className="font-medium text-foreground">Context</span>
          <span className="tabular-nums text-studio-muted">{compactNumber(tokens)} of {compactNumber(contextWindow)}</span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-accent">
          <div className={cn("h-full rounded-full", low ? "bg-studio-attention" : "bg-studio-muted")} style={{ width: `${Math.max(1, percent)}%` }} />
        </div>
        <p className="mt-2 text-xs leading-relaxed text-studio-muted">
          {low ? "Nearly full. Sofia will summarise earlier messages to make room." : "Everything Sofia keeps in mind for this task."}
        </p>
        {usage ? (
          <dl className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3">
            <div className="flex justify-between gap-3">
              <dt className="text-studio-muted">Tokens used</dt>
              <dd className="tabular-nums text-foreground">{compactNumber(usage.totalTokens)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-studio-muted">Cost</dt>
              <dd className="tabular-nums text-foreground" title="Tokens at the provider’s list price. A subscription or discount is not included.">
                {usage.cost === null ? <span className="text-studio-muted">No price listed</span> : `About ${formatCost(usage.cost)}`}
              </dd>
            </div>
          </dl>
        ) : null}
        <Button variant="outline" size="sm" className="mt-3 w-full" disabled={compacting || status === "running"} onClick={() => void compact()}>
          {status === "running" ? "Compact when this finishes" : "Compact now"}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
