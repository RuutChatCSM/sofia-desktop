import { useMemo } from 'react';
import type { DynamicToolUIPart } from 'ai';
import { ChevronRight, MessageCircle, Users } from 'lucide-react';
import { collaborationActivity } from '@/lib/collaboration-activity';
import { useMessageList } from '@/components/chat/message-list-provider';
import { useCodexSessionStore } from '@/react-app/domains/session/codex-session-store';
import { AgentAvatar } from '@/react-app/domains/session/panel/agent-avatar';
import { agentsSummary, openSubagents, useAgentViewStore } from '@/react-app/domains/session/panel/agent-view';
import { AgentRow } from '@/react-app/domains/session/panel/session-subagents-panel';
import { deriveCodexSubagents, deriveRecordedSubagents, mergeSessionSubagents, type SessionSubagent } from '@/react-app/domains/session/panel/session-subagents';

/**
 * Subagents in the chat. Starting some shows one live row per agent, which
 * opens that agent's work; messages and waits stay a single quiet line.
 */
export function CollaborationActivity({ part, parts }: { part: DynamicToolUIPart; parts?: DynamicToolUIPart[] }) {
  const { sessionId, readOnly } = useMessageList();
  const children = useCodexSessionStore((state) => state.sessions[sessionId]?.subagentSessions);
  const items = useCodexSessionStore((state) => state.sessions[sessionId]?.items);
  const known = useMemo(() => mergeSessionSubagents(deriveRecordedSubagents(children ?? []), deriveCodexSubagents(items ?? [])), [children, items]);
  const names = new Map(known.map((agent) => [agent.id, agent.title]));
  const identities = new Map((children ?? []).flatMap((child) => child.agentPath ? [[child.agentPath, child.threadId] as const] : []));
  const activities = (parts ?? [part]).map((value) => collaborationActivity(value, names, identities));
  const activity = collaborationActivity(part, names, identities);
  const agents = activities.flatMap((value) => value.agents).filter((agent, index, all) => all.findIndex((value) => value.id === agent.id) === index);

  const listed = useAgentViewStore((state) => state.onScreen === sessionId);
  if (agents.length && activities.every((value) => value.label.endsWith('started working') || value.label.endsWith(' starting'))) {
    const live = agents.map((agent): SessionSubagent => known.find((value) => value.id === agent.id) ?? { id: agent.id, title: agent.name, status: 'working' });
    // Rows while there is something to watch. Once they are done, or while the
    // Subagents tab already lists them, one line is enough.
    if (listed || live.every((agent) => agent.status !== 'working')) {
      return (
        <button
          type="button"
          data-collaboration-activity={part.toolCallId}
          data-agent-summary=""
          disabled={readOnly}
          onClick={() => openSubagents(sessionId, live.length === 1 ? live[0]?.threadId : null)}
          className="group flex min-w-0 max-w-full items-center gap-2 text-left text-sm text-muted-foreground enabled:hover:text-foreground"
        >
          <span className="flex shrink-0 -space-x-1">{live.slice(0, 4).map((agent) => <AgentAvatar key={agent.id} id={agent.threadId || agent.id} className="size-4" />)}</span>
          <span className="min-w-0 truncate">{agentsSummary(live)}</span>
          {readOnly ? null : <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />}
        </button>
      );
    }
    return (
      <div data-collaboration-activity={part.toolCallId} data-agent-rows="" className="my-1 divide-y divide-border overflow-hidden rounded-[10px] border border-border">
        {live.map((agent) => <AgentRow key={agent.id} agent={agent} onOpen={!readOnly && agent.threadId ? () => openSubagents(sessionId, agent.threadId) : undefined} />)}
      </div>
    );
  }
  return (
    <div data-collaboration-activity={part.toolCallId} className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
      {activity.message && !agents.length ? <MessageCircle aria-hidden="true" className="size-4 shrink-0" />
        : agents.length ? agents.slice(0, 4).map((agent) => <AgentAvatar key={agent.id} id={agent.id} className="size-4" />)
          : <Users aria-hidden="true" className="size-4 shrink-0" />}
      <span className="min-w-0 truncate">{activity.label}</span>
    </div>
  );
}
