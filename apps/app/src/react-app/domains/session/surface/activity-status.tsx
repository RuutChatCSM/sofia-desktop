/** @jsxImportSource react */
import * as React from "react";

import type { BackgroundProcess } from "@/app/lib/codex-session";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { shouldSurfaceActivity } from "@/react-app/domains/session/activity";
import {
  cleanBackgroundProcesses,
  refreshBackgroundProcesses,
  terminateBackgroundProcess,
  useBackgroundProcesses,
} from "@/react-app/domains/session/codex-session-store";
import { openProcessOutput, processFolder, processName, processUrl } from "@/react-app/domains/session/panel/process-view";
import { useSessionActivities } from "@/react-app/domains/session/use-session-activities";

/**
 * What Sofia left running, as a small pill beside the other composer controls.
 * A server that is simply up is not work in progress, so it never takes a row
 * of the message box: the list is one click away and the output has its own tab.
 *
 * Only live processes raise it. One that finished or failed is history, and a
 * failure belongs to the attention feed. It also waits for the turn to end:
 * until then every short command would blink through here.
 */
export function RunningPill({ sessionId, turnActive = false, compact = false, onOpenUrl }: {
  sessionId: string;
  turnActive?: boolean;
  compact?: boolean;
  onOpenUrl?: (url: string) => void;
}) {
  const live = shouldSurfaceActivity(useSessionActivities(sessionId), turnActive);
  const processes = useBackgroundProcesses(sessionId).filter((process) => process.status === "running");
  const [open, setOpen] = React.useState(false);
  const [stopping, setStopping] = React.useState<string | null>(null);

  React.useEffect(() => {
    // Reconcile on session change *and* when the turn ends: a process that
    // exited without emitting an exit item would otherwise stay "running" here.
    void refreshBackgroundProcesses(sessionId);
  }, [sessionId, turnActive]);
  React.useEffect(() => { if (open) void refreshBackgroundProcesses(sessionId); }, [open, sessionId]);

  if (!live || processes.length === 0) return null;
  const stop = async (id: string, action: () => Promise<unknown>) => {
    setStopping(id);
    try { await action(); } finally { setStopping(null); }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-testid="running-pill"
        aria-label={`${processes.length} running`}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-studio-muted transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <RunningDot />
        <span className="tabular-nums">{processes.length}{compact ? "" : " running"}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-80 gap-0 p-1">
        <RunningList
          processes={processes}
          stopping={stopping}
          onOutput={(process) => { setOpen(false); openProcessOutput(sessionId, process); }}
          onOpenUrl={onOpenUrl ? (url) => { setOpen(false); onOpenUrl(url); } : undefined}
          onStop={(process) => void stop(process.itemId, () => terminateBackgroundProcess(sessionId, process.processId || process.itemId))}
          onStopAll={() => void stop("all", () => cleanBackgroundProcesses(sessionId))}
        />
      </PopoverContent>
    </Popover>
  );
}

const ACTION = "h-6 shrink-0 rounded-md px-1.5 text-xs text-studio-muted hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/** The list behind the pill, free of the store. The row itself opens the output. */
export function RunningList({ processes, stopping, onOutput, onOpenUrl, onStop, onStopAll }: {
  processes: BackgroundProcess[];
  stopping: string | null;
  onOutput: (process: BackgroundProcess) => void;
  onOpenUrl?: (url: string) => void;
  onStop: (process: BackgroundProcess) => void;
  onStopAll: () => void;
}) {
  return (
    <>
      <ul className="max-h-64 overflow-y-auto">
        {processes.map((process) => {
          const name = processName(process);
          const url = processUrl(process);
          const folder = processFolder(process);
          return (
            <li key={process.itemId} data-testid="background-process-row" className="flex items-center gap-0.5 rounded-lg pe-1.5 hover:bg-accent/50">
              <button
                type="button"
                title={process.command}
                aria-label={`Show output of ${name}`}
                className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onOutput(process)}
              >
                <span className="block truncate text-foreground">{name}</span>
                {url || folder ? <span className="block truncate text-xs text-studio-faint">{url ? url.replace(/^https?:\/\//, "").replace(/\/$/, "") : folder}</span> : null}
              </button>
              {url && onOpenUrl ? <button type="button" className={ACTION} onClick={() => onOpenUrl(url)}>Open</button> : null}
              <button type="button" className={ACTION} aria-label={`Stop ${name}`} disabled={stopping !== null} onClick={() => onStop(process)}>
                {stopping === process.itemId ? "Stopping…" : "Stop"}
              </button>
            </li>
          );
        })}
      </ul>
      {processes.length > 1 ? (
        <div className="mt-1 flex justify-end border-t border-border pe-1.5 pt-1">
          <button type="button" className={ACTION} disabled={stopping !== null} onClick={onStopAll}>{stopping === "all" ? "Stopping…" : "Stop all"}</button>
        </div>
      ) : null}
    </>
  );
}

/** Alive, not busy, so it does not pulse. */
export function RunningDot() {
  return <span aria-hidden="true" className="size-[7px] shrink-0 rounded-full bg-studio-success" />;
}
