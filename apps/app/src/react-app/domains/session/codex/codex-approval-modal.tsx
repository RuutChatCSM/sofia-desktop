"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { ApprovalReply } from "@/app/lib/codex-session";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useCodexSessionStore } from "../codex-session-store";
import { approvalSlotFor, useApprovalSlotStore } from "./approval-slot";
import { approvalText } from "./approval-text";
import type { ActiveCodexApproval } from "./use-codex-approvals";

/** Long enough that a key pressed for something else cannot answer a bar that just appeared. */
const KEY_GUARD_MS = 600;

/** Typing somewhere keeps its keys; an empty message box has nothing to lose. */
function keysAreFree(): boolean {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body) return true;
  if (focused.closest("[data-approval-bar]")) return !(focused instanceof HTMLButtonElement);
  if (focused.closest("[data-terminal-screen], [role=dialog], [role=menu]")) return false;
  if (focused.isContentEditable) return !focused.textContent?.trim();
  return !focused.matches("input, textarea, select, button, a");
}

function KeyHint({ children }: { children: string }) {
  return <kbd aria-hidden="true" className="font-sans text-[11px] font-normal opacity-60">{children}</kbd>;
}

/** The question on one line, the exact command on the next, the answer beside it. */
export function ApprovalBar({ active, from, keys = true }: {
  active: ActiveCodexApproval;
  /** The task that asked, when it is not the one this bar sits on. */
  from?: string;
  /** Only one bar on screen may listen for keys. */
  keys?: boolean;
}) {
  const { approval, answer } = active;
  const [busy, setBusy] = useState(false);
  const { question, reason, command, detail } = approvalText(approval);

  const reply = async (value: ApprovalReply) => {
    if (busy) return;
    setBusy(true);
    try {
      await answer(value);
    } catch (error) {
      toast.error("Couldn’t send your answer", { description: error instanceof Error ? error.message : undefined });
      setBusy(false);
    }
  };
  const replyRef = useRef(reply);
  replyRef.current = reply;

  useEffect(() => {
    if (!keys) return;
    // Counts from the last key too: a second Enter after sending is not an answer.
    let quietSince = Date.now();
    const onKeyDown = (event: KeyboardEvent) => {
      const quietFor = Date.now() - quietSince;
      quietSince = Date.now();
      if (event.isComposing || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key !== "Enter" && event.key !== "Escape") return;
      if (event.defaultPrevented || quietFor < KEY_GUARD_MS || !keysAreFree()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void replyRef.current(event.key === "Enter" ? "allow" : "deny");
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [keys]);

  return (
    <div role="alertdialog" aria-label="Sofia needs approval" data-approval-bar="" className="border-b border-border py-2 pe-2 ps-3">
      <div className="flex min-w-0 items-start gap-2 text-[13px] leading-5">
        <span aria-hidden="true" className="mt-[7px] size-[7px] shrink-0 rounded-full bg-studio-attention" />
        <p className="min-w-0 wrap-anywhere">
          {from ? <span className="text-studio-muted">{from}: </span> : null}
          <span className="font-medium text-foreground">{question}</span>
          {reason ? <span className="ms-2 text-studio-muted">{reason}</span> : null}
        </p>
      </div>
      <div className="mt-1 flex flex-wrap items-end justify-end gap-x-3 gap-y-1.5">
        <div className="max-h-32 min-w-0 flex-[1_1_180px] self-center overflow-auto ps-[15px] font-mono text-xs leading-5 text-foreground">
          {command ? (
            <div className="whitespace-pre-wrap wrap-anywhere" title={approval.command}>
              <span className="select-none text-studio-faint">$ </span>{command}
            </div>
          ) : null}
          {detail.map((line, index) => <div key={index} className="wrap-anywhere text-studio-muted">{line}</div>)}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button variant="ghost" size="sm" disabled={busy} className="text-studio-muted" onClick={() => void reply("deny")}>
            Deny{keys ? <KeyHint>esc</KeyHint> : null}
          </Button>
          {approval.canRemember ? (
            <Button variant="ghost" size="sm" disabled={busy} className="text-studio-muted" title="Allow this same request for the rest of the task" onClick={() => void reply("always")}>
              Always
            </Button>
          ) : null}
          <Button size="sm" disabled={busy} className="ms-1" onClick={() => void reply("allow")}>
            Allow{keys ? <KeyHint>↵</KeyHint> : null}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Pending approvals, each on the composer of the task that asked. One bar per
 * composer, oldest first; with no composer on screen, a dialog.
 */
export function CodexApprovals({ approvals }: { approvals: readonly ActiveCodexApproval[] }) {
  const slots = useApprovalSlotStore((state) => state.slots);
  const sessions = useCodexSessionStore((state) => state.sessions);
  const bySlot = new Map<HTMLElement, ActiveCodexApproval>();
  // Those asked by a task on screen first, so a visitor never takes its place.
  // A subagent has no message box of its own; the task that started it answers.
  const ownerOf = (entry: ActiveCodexApproval) => entry.approval.parentSessionId ?? entry.approval.sessionId;
  const onScreen = (entry: ActiveCodexApproval) => slots.some((slot) => slot.sessionId === ownerOf(entry));
  for (const entry of [...approvals.filter(onScreen), ...approvals.filter((item) => !onScreen(item))]) {
    const element = approvalSlotFor(slots, ownerOf(entry));
    if (element && !bySlot.has(element)) bySlot.set(element, entry);
  }
  const focused = slots.find((slot) => slot.focused && bySlot.has(slot.element))?.element ?? (bySlot.size === 1 ? [...bySlot.keys()][0] : undefined);
  const first = approvals[0];

  if (bySlot.size > 0) {
    return [...bySlot].map(([element, entry]) => createPortal(
      <ApprovalBar
        active={entry}
        keys={element === focused}
        from={(onScreen(entry) && !entry.approval.parentSessionId) || !entry.approval.sessionId ? undefined : sessions[entry.approval.sessionId]?.session.title ?? (entry.approval.parentSessionId ? "A subagent" : "Another task")}
      />,
      element,
      entry.approval.id,
    ));
  }
  if (!first) return null;
  return (
    <AlertDialog open>
      <AlertDialogContent className="gap-0 overflow-hidden p-0">
        <AlertDialogHeader className="sr-only">
          <AlertDialogTitle>Sofia needs approval</AlertDialogTitle>
          <AlertDialogDescription>{first.approval.summary}</AlertDialogDescription>
        </AlertDialogHeader>
        <ApprovalBar key={first.approval.id} active={first} keys={false} from={first.approval.sessionId ? sessions[first.approval.sessionId]?.session.title : undefined} />
      </AlertDialogContent>
    </AlertDialog>
  );
}
