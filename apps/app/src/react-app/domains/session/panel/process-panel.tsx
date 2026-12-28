/** @jsxImportSource react */
import * as React from "react";
import { ArrowDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { refreshBackgroundProcesses, terminateBackgroundProcess, useBackgroundProcesses } from "../codex-session-store";
import { processFolder, processOutput, processUrl } from "./process-view";

const REFRESH_MS = 1000;

/** The live output of one command Sofia left running. Read only. */
export function ProcessPanel({ sessionId, itemId, onOpenUrl }: { sessionId: string; itemId: string; onOpenUrl: (url: string) => void }) {
  const process = useBackgroundProcesses(sessionId).find((entry) => entry.itemId === itemId);
  const running = process?.status === "running";
  const output = process ? processOutput(process) : "";
  const url = running && process ? processUrl(process) : null;
  const [stopping, setStopping] = React.useState(false);
  const [following, setFollowing] = React.useState(true);
  const screen = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    void refreshBackgroundProcesses(sessionId);
    if (!running) return;
    const timer = window.setInterval(() => void refreshBackgroundProcesses(sessionId), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [sessionId, running]);

  // Stay at the newest line until the reader scrolls up to look at something.
  React.useLayoutEffect(() => {
    if (following && screen.current) screen.current.scrollTop = screen.current.scrollHeight;
  }, [output, following]);

  const stop = async () => {
    if (!process) return;
    setStopping(true);
    try { await terminateBackgroundProcess(sessionId, process.processId || process.itemId); } finally { setStopping(false); }
  };
  const status = !process ? "Ended" : running ? "Running" : process.exitCode ? `Failed with code ${process.exitCode}` : "Finished";

  return (
    <section data-testid="process-panel" className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border pe-2 ps-4 text-[13px]">
        <span aria-hidden="true" className={`size-[7px] shrink-0 rounded-full ${running ? "bg-studio-success" : "bg-studio-faint"}`} />
        <span className="shrink-0 text-foreground">{status}</span>
        <span className="min-w-0 flex-1 truncate text-studio-faint" title={process?.cwd ?? undefined}>{process ? processFolder(process) : null}</span>
        {url ? <Button size="sm" variant="ghost" onClick={() => onOpenUrl(url)}>Open</Button> : null}
        {running ? <Button size="sm" variant="ghost" disabled={stopping} onClick={() => void stop()}>{stopping ? "Stopping…" : "Stop"}</Button> : null}
      </header>
      <div className="relative min-h-0 flex-1">
        <div
          ref={screen}
          tabIndex={0}
          role="log"
          aria-label="Output"
          className="h-full overflow-auto px-4 py-3 font-mono text-xs leading-5 outline-none"
          onScroll={(event) => {
            const box = event.currentTarget;
            setFollowing(box.scrollHeight - box.scrollTop - box.clientHeight < 24);
          }}
        >
          {process ? <p className="mb-2 whitespace-pre-wrap text-studio-faint wrap-anywhere">$ {process.command}</p> : null}
          {output
            ? <pre className="whitespace-pre-wrap text-studio-muted wrap-anywhere">{output}</pre>
            : <p className="font-sans text-[13px] text-studio-faint">{running ? "Nothing printed yet." : "No output to show."}</p>}
        </div>
        {!following ? (
          <Button size="sm" variant="outline" className="absolute bottom-3 end-4" onClick={() => setFollowing(true)}><ArrowDown className="size-3.5" />Latest</Button>
        ) : null}
      </div>
    </section>
  );
}
