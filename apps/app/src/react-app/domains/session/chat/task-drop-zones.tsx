/** @jsxImportSource react */
import { useState } from "react";
import { Columns2, MessageCircle } from "lucide-react";

import type { SofiaServerClient } from "@/app/lib/sofia-server";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { attachTask, TASK_DRAG_TYPE, useTaskDrag } from "../task-context";

/** Where a task dragged from the sidebar can go: into this chat, or beside it. */
export function TaskDropZones({ client, sessionId, workspaceId, onOpenBeside }: {
  client: SofiaServerClient;
  /** The chat this covers. */
  sessionId: string;
  workspaceId: string;
  /** Absent when there is no room for a second chat. */
  onOpenBeside?: (sessionId: string) => void;
}) {
  const task = useTaskDrag((state) => state.task);
  const [over, setOver] = useState<"attach" | "beside" | null>(null);
  if (!task || task.sessionId === sessionId) return null;

  const drop = (target: "attach" | "beside") => {
    setOver(null);
    useTaskDrag.setState({ task: null });
    if (target === "beside") return onOpenBeside?.(task.sessionId);
    void attachTask(client, task, sessionId)
      .then(() => window.dispatchEvent(new Event("sofia:focusPrompt")))
      .catch((error: unknown) => toast.error("Couldn’t add that task", { description: error instanceof Error ? error.message : undefined }));
  };
  const canOpenBeside = Boolean(onOpenBeside) && task.workspaceId === workspaceId;
  const zone = (target: "attach" | "beside", width: string) => (
    <div
      data-task-drop={target}
      className={width}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(TASK_DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = target === "attach" ? "copy" : "move";
        if (over !== target) setOver(target);
      }}
      onDragLeave={(event) => {
        // Moving on to the other half is not leaving.
        const next = event.relatedTarget;
        if (!(next instanceof Element && next.closest("[data-task-drop]"))) setOver(null);
      }}
      onDrop={(event) => { event.preventDefault(); drop(target); }}
    />
  );
  const label = (target: "attach" | "beside", Icon: typeof Columns2, text: string) => (
    <span
      className={cn(
        "inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-[background-color,color,opacity] duration-150",
        over === target ? "bg-studio-accent text-studio-panel shadow-(--studio-pop-shadow)" : "bg-popover text-studio-muted",
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />{text}
    </span>
  );

  // The chat stays readable under a tint that covers exactly what the drop will
  // use: all of it, or the half where the second chat opens. Nothing shows until
  // the pointer arrives, so sorting the sidebar does not make the chat flash.
  return (
    <div className="absolute inset-0 z-40">
      <div aria-hidden="true" className={cn("pointer-events-none absolute inset-0 bg-dls-canvas/60 transition-opacity duration-150", over ? "opacity-100" : "opacity-0")}>
        <div className={cn("absolute inset-y-0 end-0 bg-studio-accent/14 transition-[inset-inline-start] duration-200 ease-out motion-reduce:transition-none", over === "beside" ? "start-1/2 border-s border-studio-accent/50" : "start-0")} />
        <div className={cn("absolute inset-y-0 start-0 flex items-center justify-center", canOpenBeside ? "end-1/2" : "end-0")}>{label("attach", MessageCircle, "Add to this chat")}</div>
        {canOpenBeside ? <div className="absolute inset-y-0 end-0 flex w-1/2 items-center justify-center">{label("beside", Columns2, "Open beside")}</div> : null}
      </div>
      <div className="absolute inset-0 flex">
        {zone("attach", "min-w-0 flex-1")}
        {canOpenBeside ? zone("beside", "w-1/2") : null}
      </div>
    </div>
  );
}
