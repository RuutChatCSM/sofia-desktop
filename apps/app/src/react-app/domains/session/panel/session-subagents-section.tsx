import { AgentAvatar } from "./agent-avatar";
import { summarizeSessionSubagents, type SessionSubagent } from "./session-subagents";

/** The native aggregate opens a dedicated subagent overview pane. */
export function SessionSubagentsSection({ agents, onOpen }: { agents: readonly SessionSubagent[]; onOpen: () => void }) {
  if (!agents.length) return null;
  const summary = summarizeSessionSubagents(agents);
  const settled=summary.done;
  return <div data-session-subagents="" className="border-t border-border pt-3">
    <h2 className="mb-1.5 text-muted-foreground">Subagents</h2>
    <button type="button" aria-label="Open subagents" onClick={onOpen} className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted">
      <span className="flex gap-1" aria-hidden="true">{summary.avatars.map(agent => <AgentAvatar key={agent.id} id={agent.threadId || agent.id} className="size-4" />)}</span>
      <span className="whitespace-nowrap">{summary.working?`${summary.working} working`:settled?`${settled} done`:"View agents"}</span>
      {summary.working && settled ? <span className="ms-auto whitespace-nowrap text-muted-foreground">{settled} done</span> : null}
    </button>
  </div>;
}
