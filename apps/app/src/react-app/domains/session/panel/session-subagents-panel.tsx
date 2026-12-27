/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, ArrowLeft, Check, ChevronRight, CircleAlert, CircleStop, RotateCw, Square } from "lucide-react";

import type { SofiaServerClient } from "@/app/lib/sofia-server";
import { MessageList } from "@/components/chat/message-list";
import { MessageListProvider } from "@/components/chat/message-list-provider";
import { SubagentRunLine } from "@/components/chat/subagent-run-line";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

import { useCodexSessionStore } from "../codex-session-store";
import { AgentAvatar } from "./agent-avatar";
import { agentLine, agentStatusLabels, agentTime, messageForAgent, showAgent, useAgentViewStore } from "./agent-view";
import type { SessionSubagent } from "./session-subagents";
import { subagentHistoryMessages, withLiveItems, type SubagentHistoryItem } from "./subagent-history";

const noop = () => {};
const unavailable = async () => { throw new Error("Recorded subagent conversations are read-only."); };

/** Re-render once a second while something is being timed. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function AgentStatusIcon({ status }: { status: SessionSubagent["status"] }) {
  if (status === "working") return <span className="sofia-orbit" role="img" aria-label="Working" />;
  if (status === "done") return <Check className="size-3.5 text-studio-success" role="img" aria-label="Completed" />;
  if (status === "failed") return <CircleAlert className="size-3.5 text-destructive" role="img" aria-label="Failed" />;
  if (status === "stopped") return <CircleStop className="size-3.5 text-studio-muted" role="img" aria-label="Stopped" />;
  return null;
}

type Stop = (threadId: string) => Promise<void>;

function useStopAgent(stopAgent: Stop | undefined) {
  const [stopping, setStopping] = useState<ReadonlySet<string>>(() => new Set());
  const stop = useCallback(async (ids: readonly string[]) => {
    if (!stopAgent) return;
    setStopping((current) => new Set([...current, ...ids]));
    const results = await Promise.allSettled(ids.map((id) => stopAgent(id)));
    // Success shows as the agent's own status; only a failure needs the button back.
    const failed = ids.filter((_, index) => results[index]?.status === "rejected");
    if (!failed.length) return;
    setStopping((current) => new Set([...current].filter((id) => !failed.includes(id))));
    toast.error(failed.length === 1 ? "That subagent could not be stopped." : `${failed.length} subagents could not be stopped.`);
  }, [stopAgent]);
  return { stopping, stop };
}

const GROUPS = [
  { id: "active", label: "Working", statuses: ["working"], limit: 8 },
  { id: "attention", label: "Failed or stopped", statuses: ["failed", "stopped"], limit: 10 },
  { id: "done", label: "Done", statuses: ["done"], limit: 10 },
  { id: "other", label: "Other recorded agents", statuses: ["unknown"], limit: 10 },
] as const;

type PanelProps = {
  sessionId?: string;
  agents: readonly SessionSubagent[];
  loadHistory?: (threadId: string) => Promise<SubagentHistoryItem[]>;
  stopAgent?: Stop;
  messageAgent?: (text: string) => Promise<void>;
  workspaceId?: string;
  client?: SofiaServerClient | null;
};

export function SessionSubagentsPanel({ sessionId = "", agents, loadHistory, stopAgent, messageAgent, workspaceId = "", client = null }: PanelProps) {
  const selected = useAgentViewStore((state) => state.open[sessionId] ?? null);
  useEffect(() => {
    useAgentViewStore.setState({ onScreen: sessionId });
    return () => useAgentViewStore.setState((state) => state.onScreen === sessionId ? { onScreen: null } : state);
  }, [sessionId]);
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const working = agents.filter((agent) => agent.status === "working");
  const now = useNow(working.length > 0);
  const { stopping, stop } = useStopAgent(stopAgent);
  const stoppable = stopAgent ? working.flatMap((agent) => agent.threadId ?? []) : [];

  if (selected && loadHistory) {
    return (
      <AgentConversation
        key={selected}
        threadId={selected}
        agent={agents.find((candidate) => candidate.threadId === selected)}
        now={now}
        loadHistory={loadHistory}
        onBack={() => showAgent(sessionId, null)}
        onStop={stopAgent ? () => void stop([selected]) : undefined}
        stopping={stopping.has(selected)}
        messageAgent={messageAgent}
        workspaceId={workspaceId}
        client={client}
      />
    );
  }

  const task = selectedTask ? agents.find((agent) => agent.id === selectedTask) : undefined;
  return (
    <section data-session-subagent-details="" className="h-full overflow-auto px-3 py-3 text-sm">
      <div className="mx-auto max-w-[760px]">
        {task?.part ? (
          <div className="mb-4 px-2">
            <button type="button" className="mb-3 text-studio-muted hover:text-foreground" onClick={() => setSelectedTask(null)}>← All subagents</button>
            <SubagentRunLine part={task.part} />
          </div>
        ) : null}
        {agents.length === 0 ? (
          <div className="mx-auto max-w-72 px-2 pt-16 text-center">
            <p className="font-medium">No subagents yet</p>
            <p className="mt-1 text-studio-muted">When parts of a task can be done side by side, Sofia gives them to subagents. You can follow each one here.</p>
          </div>
        ) : null}
        {GROUPS.map((group) => {
          const items = agents.filter((agent) => (group.statuses as readonly string[]).includes(agent.status));
          if (!items.length) return null;
          const all = expanded.has(group.id);
          return (
            <section key={group.id} data-subagent-group={group.id} className="mb-4">
              <div className="flex h-7 items-center px-2">
                <h2 className="text-xs font-medium text-studio-muted">{group.label} <span className="tabular-nums">{items.length}</span></h2>
                {group.id === "active" && stoppable.length > 1 ? (
                  <Button variant="ghost" size="xs" className="ms-auto text-studio-muted" disabled={stoppable.every((id) => stopping.has(id))} onClick={() => void stop(stoppable)}>Stop all</Button>
                ) : null}
              </div>
              {items.slice(0, all ? undefined : group.limit).map((agent) => {
                const threadId = agent.threadId;
                const canStop = stopAgent && threadId && agent.status === "working";
                return (
                  <div key={agent.id} data-subagent-id={agent.id} className="group/agent relative flex items-center rounded-lg hover:bg-muted/60">
                    <button
                      type="button"
                      aria-label={`Open conversation: ${agent.title}`}
                      disabled={(!threadId || !loadHistory) && !agent.part}
                      onClick={() => threadId && loadHistory ? showAgent(sessionId, threadId) : setSelectedTask(agent.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      <AgentAvatar id={threadId || agent.id} className="size-6 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{agent.title}</span>
                        <span className="block truncate text-xs text-studio-muted">{agentLine(agent)}</span>
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-studio-muted">{agentTime(agent, now)}</span>
                      <span className={`flex w-4 shrink-0 justify-center ${canStop ? "group-focus-within/agent:opacity-0 group-hover/agent:opacity-0" : ""}`}><AgentStatusIcon status={agent.status} /></span>
                    </button>
                    {canStop ? (
                      <Button variant="ghost" size="icon-xs" title="Stop this subagent" aria-label={`Stop ${agent.title}`} disabled={stopping.has(threadId)} onClick={() => void stop([threadId])}
                        className="absolute end-1 bg-muted text-studio-muted opacity-0 focus-visible:opacity-100 group-focus-within/agent:opacity-100 group-hover/agent:opacity-100"><Square className="size-3 fill-current" /></Button>
                    ) : null}
                  </div>
                );
              })}
              {items.length > group.limit && !all ? (
                <button type="button" onClick={() => setExpanded((value) => new Set([...value, group.id]))} className="ms-10 mt-1 text-xs text-studio-muted hover:text-foreground">Show {items.length - group.limit} more</button>
              ) : null}
            </section>
          );
        })}
      </div>
    </section>
  );
}

function AgentConversation({ threadId, agent, now, loadHistory, onBack, onStop, stopping, messageAgent, workspaceId, client }: {
  threadId: string;
  agent: SessionSubagent | undefined;
  now: number;
  loadHistory: (threadId: string) => Promise<SubagentHistoryItem[]>;
  onBack: () => void;
  onStop?: () => void;
  stopping: boolean;
  messageAgent?: (text: string) => Promise<void>;
  workspaceId: string;
  client: SofiaServerClient | null;
}) {
  const [history, setHistory] = useState<SubagentHistoryItem[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const working = agent?.status === "working";

  useEffect(() => {
    let cancelled = false;
    void loadHistory(threadId).then(
      (items) => { if (!cancelled) { setHistory(items); setError(null); } },
      (failure) => { if (!cancelled) setError(failure instanceof Error ? failure.message : "Could not load this conversation"); },
    ).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [threadId, loadHistory, revision]);

  // One more read when it finishes, so the final report is never missing.
  const wasWorking = useRef(false);
  useEffect(() => {
    if (!working) {
      if (wasWorking.current) setRevision((value) => value + 1);
      wasWorking.current = false;
      return;
    }
    wasWorking.current = true;
    const timer = setInterval(() => setRevision((value) => value + 1), 3000);
    return () => clearInterval(timer);
  }, [working]);

  // Every step and word as it happens; the timer above only reconciles.
  const live = useCodexSessionStore((state) => state.sessions[`codex-${threadId}`]?.items);
  const messages = useMemo(() => subagentHistoryMessages(withLiveItems(history, live ?? []), threadId), [history, live, threadId]);

  // Follow live work unless the reader has scrolled up to look at something.
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  useEffect(() => {
    const element = scrollRef.current;
    if (element && working && followRef.current) element.scrollTop = element.scrollHeight;
  }, [messages, working]);

  const status = agent?.status ?? "unknown";
  const time = agent ? agentTime(agent, now) : null;
  return (
    <section data-subagent-conversation="" className="flex h-full min-h-0 flex-col text-sm">
      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border px-3">
        <Button variant="ghost" size="icon-xs" className="text-studio-muted" aria-label="Back to subagents" title="All subagents" onClick={onBack}><ArrowLeft /></Button>
        <AgentAvatar id={threadId} className="size-6 shrink-0" />
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="truncate font-medium">{agent?.title || "Subagent"}</h2>
          <p className="truncate text-xs text-studio-muted">
            {agentStatusLabels[status]}{time ? <span className="tabular-nums"> · {time}</span> : null}{working && agent ? ` · ${agentLine(agent)}` : ""}
          </p>
        </div>
        <Button variant="ghost" size="icon-xs" className="text-studio-muted" title="Refresh" disabled={loading} onClick={() => { setLoading(true); setRevision((value) => value + 1); }}><RotateCw /><span className="sr-only">Refresh conversation</span></Button>
        {working && onStop ? <Button variant="outline" size="xs" disabled={stopping} onClick={onStop}><Square className="size-2.5 fill-current" />{stopping ? "Stopping" : "Stop"}</Button> : null}
      </header>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto py-5"
        onScroll={(event) => {
          const element = event.currentTarget;
          followRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        }}
      >
        {error ? <p role="alert" className="px-5 pb-3 text-destructive">{error}</p> : null}
        {messages.length ? (
          <MessageListProvider workspaceId={workspaceId} workspaceRoot="" mediaClient={client} sessionId={threadId} showThinking readOnly developerMode={false} displaySuggestions={false} providerConnectedCount={0} dispatchAction={noop} setPrompt={noop} onRevertToUserMessage={noop} onForkAtMessage={noop} onEditUserMessage={noop} onMcpReconnect={unavailable} onMcpReopenAuthorization={unavailable} onMcpRetry={unavailable}>
            <MessageList messages={messages} status={working ? "streaming" : "ready"} />
          </MessageListProvider>
        ) : loading ? <p role="status" className="px-5 text-studio-muted">Loading conversation…</p>
          : error ? null : <p className="px-5 text-studio-muted">{working ? "It has just started. Its work will show here." : "No recorded conversation yet."}</p>}
      </div>
      {messageAgent && agent ? <AgentMessageBox title={agent.title} working={working} send={messageAgent} /> : null}
    </section>
  );
}

/** A word to one agent. The main task passes it on, so it always knows what was asked. */
function AgentMessageBox({ title, working, send }: { title: string; working: boolean; send: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    try {
      await send(messageForAgent(title, text));
      setText("");
      toast.success(`Sofia is passing it on to ${title}`);
    } catch (error) {
      toast.error("Couldn’t send that", { description: error instanceof Error ? error.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="shrink-0 border-t border-border p-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="flex items-end gap-2 rounded-xl border border-border bg-dls-surface py-1.5 pe-1.5 ps-3 focus-within:border-ring/60">
        <textarea
          rows={1}
          value={text}
          aria-label={`Message ${title}`}
          placeholder={working ? `Message ${title}…` : `Give ${title} a follow-up…`}
          className="field-sizing-content max-h-32 min-h-7 min-w-0 flex-1 resize-none bg-transparent py-1 text-[13px] leading-5 outline-none placeholder:text-studio-muted"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void submit();
          }}
        />
        <Button type="submit" size="icon-sm" className="rounded-full" disabled={busy || !text.trim()} aria-label="Send" title="Send through the main task"><ArrowUp /></Button>
      </div>
      <p className="px-1 pt-1.5 text-xs text-studio-muted">Goes through the main task, so Sofia knows what you asked.</p>
    </form>
  );
}

/** One agent as a row in the chat: who, what it is doing, how long, open. */
export function AgentRow({ agent, onOpen }: { agent: SessionSubagent; onOpen?: () => void }) {
  const now = useNow(agent.status === "working");
  return (
    <button
      type="button"
      data-agent-row={agent.id}
      disabled={!onOpen}
      onClick={onOpen}
      aria-label={`Open subagent: ${agent.title}`}
      className="group flex h-9 w-full min-w-0 items-center gap-2 px-2.5 text-left text-sm outline-none enabled:hover:bg-muted/60 focus-visible:bg-muted/60"
    >
      <AgentAvatar id={agent.threadId || agent.id} className="size-4 shrink-0" />
      <span className="max-w-[45%] shrink-0 truncate font-medium text-foreground">{agent.title}</span>
      <span className="min-w-0 flex-1 truncate text-studio-muted">{agentLine(agent)}</span>
      <span className="shrink-0 text-xs tabular-nums text-studio-muted">{agentTime(agent, now)}</span>
      <AgentStatusIcon status={agent.status} />
      {onOpen ? <ChevronRight className="size-3.5 shrink-0 text-studio-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" /> : null}
    </button>
  );
}
