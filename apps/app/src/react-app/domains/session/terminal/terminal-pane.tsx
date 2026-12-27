/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Globe, MessageSquarePlus, PanelBottom, PanelRight, Play, Plus, Sparkles, SquareTerminal, X } from "lucide-react";
import "@xterm/xterm/css/xterm.css";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import type { SofiaServerClient } from "@/app/lib/sofia-server";
import { draftInComposer, sendToTask } from "../surface/composer/composer-draft-request";
import { failureAsPrompt, isFailure, outputAsPrompt, projectScripts } from "./terminal-output";
import {
  closeTerminal,
  mountTerminal,
  openTerminal,
  restartTerminal,
  runInTerminal,
  terminalAvailable,
  terminalBusy,
  terminalRuntime,
  terminalText,
  useTerminalStore,
  type TerminalInfo,
  type TerminalPlacement,
} from "./terminal-store";

export type TerminalPaneProps = {
  workspaceId: string;
  workspaceRoot: string;
  isRemoteWorkspace: boolean;
  /** The task that output is handed to; without one there is nobody to ask. */
  sessionId: string | null;
  client: SofiaServerClient | null;
  placement: TerminalPlacement;
  onMove: (placement: TerminalPlacement) => void;
  onClose: () => void;
  onOpenUrl: (url: string) => void;
};

function terminalLabel(info: TerminalInfo): string {
  if (info.command?.running) return info.command.text || "Running";
  return info.cwd.split(/[\\/]/).filter(Boolean).pop() ?? "Terminal";
}

const RUNNERS: [string, string][] = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lock", "bun"], ["bun.lockb", "bun"]];

function useProjectScripts(client: SofiaServerClient | null, workspaceId: string, open: boolean) {
  const [scripts, setScripts] = useState<{ name: string; command: string }[]>([]);
  useEffect(() => {
    if (!open || !client) return;
    let cancelled = false;
    void (async () => {
      const file = await client.readWorkspaceFile(workspaceId, "package.json").catch(() => null);
      if (!file || cancelled) return;
      const declared = /"packageManager"\s*:\s*"(pnpm|yarn|bun|npm)@/.exec(file.content)?.[1];
      let runner = declared ?? "npm";
      if (!declared) {
        for (const [lock, name] of RUNNERS) {
          if (await client.readWorkspaceFile(workspaceId, lock).then(() => true, () => false)) { runner = name; break; }
        }
      }
      if (!cancelled) setScripts(projectScripts(file.content, runner));
    })();
    return () => { cancelled = true; };
  }, [client, open, workspaceId]);
  return scripts;
}

function TerminalScreen({ id }: { id: string }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => container.current ? mountTerminal(id, container.current) : undefined, [id]);
  return <div ref={container} data-terminal-screen="" className="min-h-0 flex-1 overflow-hidden py-2 ps-3 pe-1 [&_.xterm]:h-full [&_.xterm-viewport]:!bg-transparent" />;
}

/** Every terminal of one project, wherever the user keeps them. */
export function TerminalPane(props: TerminalPaneProps) {
  const { workspaceId, workspaceRoot, sessionId } = props;
  const all = useTerminalStore((state) => state.terminals);
  const activeId = useTerminalStore((state) => state.activeByWorkspace[workspaceId]);
  const terminals = all.filter((entry) => entry.workspaceId === workspaceId);
  const active = terminals.find((entry) => entry.id === activeId) ?? terminals[0];
  const [menuOpen, setMenuOpen] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);
  const scripts = useProjectScripts(props.client, workspaceId, menuOpen);
  const unavailable = props.isRemoteWorkspace
    ? "Terminals run on this computer, and this project lives on another one."
    : terminalAvailable() ? null : "Terminals are part of the desktop app.";

  const started = useRef(false);
  useEffect(() => {
    if (unavailable || started.current) return;
    started.current = true;
    const exists = useTerminalStore.getState().terminals.some((entry) => entry.workspaceId === workspaceId);
    if (!exists) openTerminal({ workspaceId, cwd: workspaceRoot });
  }, [unavailable, workspaceId, workspaceRoot]);

  if (unavailable || !active) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-[13px] text-studio-muted">
        <SquareTerminal className="size-5 text-studio-faint" aria-hidden="true" />
        {unavailable ?? <Button variant="outline" size="sm" onClick={() => openTerminal({ workspaceId, cwd: workspaceRoot })}>New terminal</Button>}
      </div>
    );
  }

  const close = async (id: string) => {
    // One more click when something is still running; a waiting shell just closes.
    if (closing !== id && await terminalBusy(id)) {
      setClosing(id);
      return;
    }
    setClosing(null);
    closeTerminal(id);
    if (terminals.length === 1) props.onClose();
  };
  const share = () => {
    if (!sessionId) return;
    const { command, output } = terminalText(active.id);
    if (!output) {
      toast("Nothing to add yet", { description: "Run a command or select some text first." });
      return;
    }
    draftInComposer(sessionId, outputAsPrompt(command, output));
  };
  const failed = active.command && !active.command.running && isFailure(active.command.exitCode) ? active.command : null;
  const fix = () => {
    if (!sessionId || !failed) return;
    terminalRuntime(active.id)?.clearSelection();
    sendToTask(sessionId, failureAsPrompt(failed.text, failed.exitCode ?? 1, terminalText(active.id).output));
  };

  return (
    <section
      aria-label="Terminal"
      data-terminal-pane={props.placement}
      className="flex h-full min-h-0 flex-col bg-studio-panel"
      onKeyDownCapture={(event) => {
        if (event.metaKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
          event.preventDefault();
          event.stopPropagation();
          terminalRuntime(active.id)?.clear();
        }
      }}
    >
      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-1.5">
        <div role="tablist" aria-label="Terminals" className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {terminals.map((entry) => (
            <div key={entry.id} className={cn("group/term flex h-7 min-w-0 max-w-[180px] shrink-0 items-center rounded-md text-[13px]", entry.id === active.id ? "bg-muted text-foreground" : "text-studio-muted hover:text-foreground")}>
              <button
                type="button"
                role="tab"
                aria-selected={entry.id === active.id}
                title={entry.command?.text || entry.cwd}
                className="flex h-full min-w-0 items-center gap-1.5 ps-2 outline-none focus-visible:underline"
                onClick={() => useTerminalStore.getState().setActive(workspaceId, entry.id)}
              >
                {entry.command?.running
                  ? <span className="sofia-orbit" aria-hidden="true" />
                  : entry.command && isFailure(entry.command.exitCode)
                    ? <span className="mx-[2.5px] size-[7px] shrink-0 rounded-full bg-studio-danger" aria-hidden="true" />
                    : <SquareTerminal className="size-3 shrink-0 text-studio-faint" aria-hidden="true" />}
                <span className="truncate">{terminalLabel(entry)}</span>
              </button>
              {closing === entry.id ? (
                <button type="button" autoFocus className="shrink-0 px-2 text-xs font-medium text-studio-danger" onBlur={() => setClosing(null)} onClick={() => void close(entry.id)}>Stop it?</button>
              ) : (
                <button type="button" aria-label={`Close ${terminalLabel(entry)}`} className={cn("me-1 ms-0.5 flex size-5 shrink-0 items-center justify-center rounded text-studio-faint hover:text-foreground focus-visible:opacity-100", entry.id !== active.id && "opacity-0 group-hover/term:opacity-100")} onClick={() => void close(entry.id)}>
                  <X className="size-3" aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          <Button variant="ghost" size="icon-xs" className="shrink-0 text-studio-muted" aria-label="New terminal" title="New terminal" onClick={() => openTerminal({ workspaceId, cwd: workspaceRoot })}><Plus /></Button>
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" className="-ms-1 shrink-0 text-studio-muted" aria-label="Run a project script" title="Run a project script"><ChevronDown /></Button>} />
            <DropdownMenuContent align="start" className="w-56">
              {scripts.length === 0 ? <DropdownMenuItem disabled>No scripts in this project</DropdownMenuItem> : scripts.map((script) => (
                <DropdownMenuItem key={script.name} onClick={() => void runInTerminal({ workspaceId, cwd: workspaceRoot, command: script.command })}>
                  <Play className="size-3.5" />
                  {script.name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => terminalRuntime(active.id)?.clear()}>Clear<span className="ms-auto text-xs text-studio-faint">⌘K</span></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {sessionId ? <Button variant="ghost" size="icon-xs" className="shrink-0 text-studio-muted" aria-label="Add output to the chat" title="Add the selection, or the last command's output, to the chat" onClick={share}><MessageSquarePlus /></Button> : null}
        <Button
          variant="ghost"
          size="icon-xs"
          className="shrink-0 text-studio-muted"
          aria-label={props.placement === "panel" ? "Move terminal below the chat" : "Move terminal to the side"}
          title={props.placement === "panel" ? "Move below the chat" : "Move to the side"}
          onClick={() => props.onMove(props.placement === "panel" ? "bottom" : "panel")}
        >
          {props.placement === "panel" ? <PanelBottom /> : <PanelRight />}
        </Button>
        {props.placement === "bottom" ? <Button variant="ghost" size="icon-xs" className="shrink-0 text-studio-muted" aria-label="Hide terminal" title="Hide (⌘J). Programs keep running." onClick={props.onClose}><X /></Button> : null}
      </header>
      <TerminalScreen key={active.id} id={active.id} />
      {active.status === "exited" || active.status === "failed" ? (
        <TerminalNotice text={active.status === "failed" ? active.error ?? "The terminal couldn't start." : "This shell has ended."}>
          <Button variant="outline" size="xs" onClick={() => restartTerminal(active.id)}>Start again</Button>
        </TerminalNotice>
      ) : active.serverUrl ? (
        <TerminalNotice icon={<Globe className="size-3.5 text-studio-success" aria-hidden="true" />} text={active.serverUrl.replace(/^https?:\/\/|\/$/g, "")}>
          <Button variant="outline" size="xs" onClick={() => props.onOpenUrl(active.serverUrl!)}>Open preview</Button>
        </TerminalNotice>
      ) : failed && sessionId ? (
        <TerminalNotice icon={<span className="size-[7px] rounded-full bg-studio-danger" aria-hidden="true" />} text={<><code className="font-mono text-xs text-foreground">{failed.text}</code> failed</>}>
          <Button variant="outline" size="xs" onClick={fix}><Sparkles />Fix with Sofia</Button>
        </TerminalNotice>
      ) : null}
    </section>
  );
}

function TerminalNotice({ icon, text, children }: { icon?: React.ReactNode; text: React.ReactNode; children: React.ReactNode }) {
  return (
    <div role="status" className="flex h-9 shrink-0 items-center gap-2 border-t border-border pe-2 ps-3 text-[13px] text-studio-muted">
      {icon}
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {children}
    </div>
  );
}
