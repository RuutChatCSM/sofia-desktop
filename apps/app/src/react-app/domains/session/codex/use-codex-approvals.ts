"use client";

import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";

import type { ApprovalReply, CodexApprovalRequest, CodexSessionClient } from "@/app/lib/codex-session";
import { useCodexSessionStore } from "@/react-app/domains/session/codex-session-store";

/** One pending engine approval and the way to answer it. */
export type ActiveCodexApproval = { approval: CodexApprovalRequest; answer: (reply: ApprovalReply) => Promise<void> };

/** Tasks paused on an approval, in any project, so lists can say so. */
export const useWaitingTasksStore = create<{ ids: readonly string[] }>(() => ({ ids: [] }));

function setWaitingTasks(ids: string[]) {
  const current = useWaitingTasksStore.getState().ids;
  if (current.length === ids.length && current.every((id, index) => id === ids[index])) return;
  useWaitingTasksStore.setState({ ids });
}

const EMPTY: CodexApprovalRequest[] = [];

/**
 * Poll the host ApprovalService for pending codex engine approvals and surface
 * those of the given workspace (the answer routes back to codex).
 * Refreshes whenever the codex stream reports a new approval.requested event.
 */
export function useCodexApprovals(client: CodexSessionClient | null, workspaceId: string): ActiveCodexApproval[] {
  const [pending, setPending] = useState<CodexApprovalRequest[]>(EMPTY);
  const [nonce, setNonce] = useState(0);

  // Trigger a refetch when the codex store emits a new approval event.
  useEffect(() => {
    const store = useCodexSessionStore.getState();
    let last = 0;
    const before = store.sessions;
    const unsub = useCodexSessionStore.subscribe(() => {
      const now = Date.now();
      if (now - last > 500) { last = now; setNonce((n) => n + 1); }
    });
    void before;
    return unsub;
  }, []);

  useEffect(() => {
    if (!client) { setPending(EMPTY); return; }
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await client.getApprovals();
        if (cancelled) return;
        const all = (res.items ?? []).filter((item) => item.action.startsWith("codex."));
        const mine = all.filter((item) => item.workspaceId === workspaceId);
        setWaitingTasks([...new Set(all.flatMap((item) => [item.sessionId, item.parentSessionId]).filter((id) => id !== undefined))]);
        // An unchanged answer must not re-render the page every poll.
        setPending((current) => current.length === mine.length && current.every((item, index) => item.id === mine[index]?.id) ? current : mine);
      } catch {
        if (!cancelled) setPending(EMPTY);
      }
    };
    void poll();
    const interval = setInterval(poll, 2500);
    return () => { cancelled = true; clearInterval(interval); };
  }, [client, workspaceId, nonce]);

  return useMemo(() => client ? pending.map((approval) => ({
    approval,
    answer: async (reply: ApprovalReply) => {
      await client.respondApproval(approval.id, reply);
      setPending((current) => current.filter((item) => item.id !== approval.id));
      setWaitingTasks(useWaitingTasksStore.getState().ids.filter((id) => id !== approval.sessionId && id !== approval.parentSessionId));
    },
  })) : [], [client, pending]);
}

export function getApprovalAction(approval: CodexApprovalRequest): string {
  return approval.action || "codex.approval";
}
