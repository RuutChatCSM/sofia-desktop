import { create } from "zustand";

import { usePanelTabStore } from "./panel-tab-store";
import type { SessionSubagent } from "./session-subagents";

/** Asks the page to show the side panel of a task on screen. */
export const REVEAL_PANEL_EVENT = "sofia:reveal-side-panel";

/** How a message for a subagent reads in the main chat, which passes it on. */
export function messageForAgent(title: string, text: string): string {
  return `Tell the subagent “${title}”: ${text.trim()}`;
}

/** Which subagent's work is open in a task's Subagents tab; null is the list. */
export const useAgentViewStore = create<{ open: Record<string, string | null>; onScreen: string | null }>(() => ({ open: {}, onScreen: null }));

export function showAgent(sessionId: string, threadId: string | null) {
  useAgentViewStore.setState((state) => ({ open: { ...state.open, [sessionId]: threadId } }));
}

/** Open the Subagents tab beside the chat, on one agent or on the list. */
export function openSubagents(sessionId: string, threadId: string | null = null) {
  showAgent(sessionId, threadId);
  usePanelTabStore.getState().openTab(sessionId, { id: `subagents:${sessionId}`, type: "subagents", label: "Subagents" });
  window.dispatchEvent(new CustomEvent(REVEAL_PANEL_EVENT, { detail: { sessionId } }));
}

export const agentStatusLabels: Record<SessionSubagent["status"], string> = {
  working: "Working", done: "Completed", failed: "Failed", stopped: "Stopped", unknown: "Status unknown",
};

export function agentElapsed(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** How long an agent has been going, or how long it took. */
export function agentTime(agent: SessionSubagent, now = Date.now()): string | null {
  const start = Date.parse(agent.startedAt ?? "");
  const end = agent.status === "working" ? now : Date.parse(agent.updatedAt ?? "");
  return Number.isFinite(start) && Number.isFinite(end) && end >= start ? agentElapsed(end - start) : null;
}

/** The one line that says most about an agent: its step now, or its result. */
export function agentLine(agent: SessionSubagent): string {
  if (agent.status === "working") return agent.activity ?? "Getting started";
  const said = (agent.message ?? agent.result ?? "").split("\n").map((line) => line.replace(/^[#>*\-\s]+|\*\*|`/g, "").trim()).find(Boolean);
  return said ?? agentStatusLabels[agent.status];
}

/** Several agents in one line: "3 subagents finished", "2 working, 1 finished". */
export function agentsSummary(agents: readonly SessionSubagent[]): string {
  if (agents.length === 1) return `${agents[0]!.title}: ${agentStatusLabels[agents[0]!.status].toLowerCase()}`;
  const count = (status: SessionSubagent["status"]) => agents.filter((agent) => agent.status === status).length;
  const parts = ([["working", "working"], ["done", "finished"], ["failed", "failed"], ["stopped", "stopped"]] as const)
    .flatMap(([status, word]) => count(status) ? [`${count(status)} ${word}`] : []);
  return parts.length === 1 && !count("unknown") ? `${agents.length} subagents ${parts[0]!.split(" ")[1]}` : `${agents.length} subagents${parts.length ? `: ${parts.join(", ")}` : ""}`;
}
