import { parseDurableTurnOutcomes } from "./codex-turn-outcomes.js";

export type RecordedAgentState = {
  agentStatus: "working" | "completed" | "failed" | "interrupted" | "unknown";
  agentUpdatedAt?: string;
  /** The first lines of what a finished worker reported. */
  agentResult?: string;
};

/** Recover the latest explicit worker lifecycle event, never infer state from idle. */
export function recordedSubagentState(raw: string): RecordedAgentState {
  let latest: { turnId: string; terminal: boolean; timestamp?: string; result?: string } | undefined;
  for (const line of raw.slice(-8 * 1024 * 1024).split("\n")) {
    try {
      const entry = JSON.parse(line);
      const payload = entry?.payload;
      if (entry?.type !== "event_msg" || !payload || typeof payload.turn_id !== "string") continue;
      if (!["task_started", "turn_started", "task_complete", "turn_complete", "turn_aborted"].includes(payload.type)) continue;
      latest = { turnId: payload.turn_id, terminal: !["task_started", "turn_started"].includes(payload.type), ...(typeof entry.timestamp === "string" && Number.isFinite(Date.parse(entry.timestamp)) ? {timestamp: entry.timestamp} : {}), ...(typeof payload.last_agent_message === "string" && payload.last_agent_message.trim() ? {result: payload.last_agent_message.trim().slice(0, 280)} : {}) };
    } catch { /* Truncated records are not state evidence. */ }
  }
  if (!latest) return {agentStatus: "unknown"};
  if (!latest.terminal) return {agentStatus: "working", ...(latest.timestamp ? {agentUpdatedAt:latest.timestamp} : {})};
  const outcome = parseDurableTurnOutcomes(raw).find(outcome => outcome.turnId === latest.turnId);
  if (!outcome) return {agentStatus: "unknown"};
  return {
    agentStatus: outcome.outcome === "cancelled" ? "interrupted" : outcome.outcome,
    ...(latest.timestamp ? {agentUpdatedAt: latest.timestamp} : {}),
    ...(latest.result ? {agentResult: latest.result} : {}),
  };
}

/** One worker step in a few plain words, or null when it says nothing new. */
export function describeAgentStep(item: Record<string, unknown>): string | null {
  const short = (value: string) => {
    const line = value.trim().split("\n")[0] ?? "";
    return line.length > 80 ? `${line.slice(0, 79)}…` : line;
  };
  switch (item.type) {
    case "commandExecution": {
      const command = typeof item.command === "string" ? item.command.replace(/^\S*\/?(?:zsh|bash|sh) -l?c (['"]?)([\s\S]*)\1$/, "$2") : "";
      return command ? `Running ${short(command)}` : "Running a command";
    }
    case "fileChange": {
      const paths = (Array.isArray(item.changes) ? item.changes : []).flatMap((change) => change && typeof change === "object" && "path" in change && typeof change.path === "string" ? [change.path] : []);
      return paths.length === 1 ? `Editing ${paths[0]!.split("/").at(-1)}` : paths.length ? `Editing ${paths.length} files` : "Editing files";
    }
    case "mcpToolCall": return typeof item.server === "string" ? `Using ${item.server}` : "Using a tool";
    case "webSearch": return "Searching the web";
    case "reasoning": return "Thinking";
    case "agentMessage": return "Writing";
    default: return null;
  }
}
