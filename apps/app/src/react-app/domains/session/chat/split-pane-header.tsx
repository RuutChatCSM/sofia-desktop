/** @jsxImportSource react */
import { ChevronDown, Maximize2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useCodexSessionStore } from "../codex-session-store";

export type SplitPaneChoice = { id: string; title: string };

/** Names one side of a split view and holds what can be done with that side. */
export function SplitPaneHeader({ sessionId, title, focused, choices, onChoose, onMaximize, onClose }: {
  sessionId: string;
  title: string;
  focused: boolean;
  /** Tasks this side can show instead. */
  choices: SplitPaneChoice[];
  onChoose: (sessionId: string) => void;
  onMaximize: () => void;
  onClose: () => void;
}) {
  const running = useCodexSessionStore((state) => state.sessions[sessionId]?.session.status === "running");
  return (
    <div data-split-pane-header="" className="group/pane flex h-9 shrink-0 items-center gap-1 border-b border-border pe-1.5 ps-3">
      <span aria-hidden="true" className="me-1 flex size-3 shrink-0 items-center justify-center">
        {running ? <span className="sofia-orbit" /> : <span className={cn("size-1.5 rounded-full transition-colors", focused ? "bg-studio-accent" : "bg-studio-line-strong")} />}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={choices.length === 0}
          render={
            <button type="button" title={title} className={cn("flex min-w-0 items-center gap-1 text-[13px] outline-none focus-visible:underline", focused ? "font-medium text-foreground" : "text-studio-muted")}>
              <span className="truncate">{title}</span>
              {choices.length > 0 ? <ChevronDown className="size-3 shrink-0 text-studio-faint" aria-hidden="true" /> : null}
            </button>
          }
        />
        <DropdownMenuContent align="start" className="max-h-80 w-72">
          {choices.map((choice) => (
            <DropdownMenuItem key={choice.id} onClick={() => onChoose(choice.id)}><span className="truncate">{choice.title}</span></DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="flex-1" />
      <Button variant="ghost" size="icon-xs" className="text-studio-faint" aria-label="Show only this task" title="Show only this task" onClick={onMaximize}><Maximize2 /></Button>
      <Button variant="ghost" size="icon-xs" className="text-studio-faint" aria-label="Close split" title="Close this side" onClick={onClose}><X /></Button>
    </div>
  );
}
