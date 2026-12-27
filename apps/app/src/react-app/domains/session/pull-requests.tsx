/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react";
import { ChevronRight, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import { create } from "zustand";

import type { PullRequest } from "@/app/lib/codex-session";
import type { SofiaServerClient } from "@/app/lib/sofia-server";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { usePlatform } from "@/react-app/kernel/platform";
import { useCodexSessionStore } from "./codex-session-store";
import { fixPullRequestPrompt, isSettled, orderPullRequests, repositoryOf, summarizePullRequests } from "./pull-request-order";
import { sendToTask } from "./surface/composer/composer-draft-request";

/** The pull requests each task opened, the one that needs you first. */
export const usePullRequests = create<{ byTask: Record<string, PullRequest[]> }>(() => ({ byTask: {} }));

const REFRESH_MS = 90_000;

/** Kept current while the app is in front: after each turn, on return, and while checks run. */
export function usePullRequestUpdates(client: SofiaServerClient | null) {
  const running = useCodexSessionStore((state) => Object.values(state.sessions).filter(({ session }) => session.status === "running").length);
  useEffect(() => {
    if (!client) return;
    let current = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void client.listPullRequests()
        .then(({ pullRequests }) => { if (current) usePullRequests.setState({ byTask: orderPullRequests(pullRequests) }); })
        // An icon, not a feature: without GitHub's CLI there is just less to show.
        .catch(() => undefined);
    };
    read();
    const timer = setInterval(read, REFRESH_MS);
    window.addEventListener("focus", read);
    return () => { current = false; clearInterval(timer); window.removeEventListener("focus", read); };
  }, [client, running]);
}

const STATES = {
  open: { icon: GitPullRequest, label: "Open", color: "text-studio-success" },
  draft: { icon: GitPullRequestDraft, label: "Draft", color: "text-studio-muted" },
  merged: { icon: GitMerge, label: "Merged", color: "text-studio-accent" },
  closed: { icon: GitPullRequestClosed, label: "Closed", color: "text-studio-faint" },
} as const;

function look(pullRequest: PullRequest): { color: string; label: string } {
  if (!isSettled(pullRequest)) {
    if (pullRequest.checks === "failing") return { color: "text-studio-attention", label: "Checks failed" };
    if (pullRequest.checks === "running") return { color: "text-studio-accent", label: "Checks running" };
  }
  return STATES[pullRequest.state];
}

function StateIcon({ pullRequest }: { pullRequest: PullRequest }) {
  const Icon = STATES[pullRequest.state].icon;
  return <Icon className={cn("size-3.5 shrink-0", look(pullRequest).color)} aria-hidden="true" />;
}

function PullRequestRow({ pullRequest, onFix }: { pullRequest: PullRequest; onFix: (pullRequest: PullRequest) => void }) {
  const platform = usePlatform();
  const { color, label } = look(pullRequest);
  const failing = !isSettled(pullRequest) && pullRequest.checks === "failing";
  return (
    <li data-pull-request={pullRequest.state} className="flex items-center gap-1 rounded-md pr-1.5 hover:bg-muted focus-within:bg-muted">
      <button type="button" title={pullRequest.title ?? undefined} className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => platform.openLink(pullRequest.url)}>
        <span className="block truncate text-[13px] text-foreground">{pullRequest.title ?? `Pull request #${pullRequest.number}`}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-studio-muted">
          <StateIcon pullRequest={pullRequest} />
          <span className={cn("shrink-0", color)}>{label}</span>
          <span className="min-w-0 truncate">{repositoryOf(pullRequest)}</span>
          <span className="shrink-0 tabular-nums">#{pullRequest.number}</span>
          {pullRequest.additions !== null && pullRequest.deletions !== null ? (
            <span className="ml-auto shrink-0 pl-1 tabular-nums">
              <span className="text-studio-success">+{pullRequest.additions.toLocaleString()}</span>{" "}
              <span className="text-studio-danger">−{pullRequest.deletions.toLocaleString()}</span>
            </span>
          ) : null}
        </span>
        {failing && pullRequest.failing.length ? (
          <span className="mt-0.5 block truncate text-xs text-studio-muted" title={pullRequest.failing.join("\n")}>
            {pullRequest.failing[0]}{pullRequest.failing.length > 1 ? ` and ${pullRequest.failing.length - 1} more` : ""}
          </span>
        ) : null}
      </button>
      {failing ? <Button variant="outline" size="sm" onClick={() => onFix(pullRequest)}>Fix it</Button> : null}
    </li>
  );
}

function PullRequestList({ pullRequests, onFix }: { pullRequests: PullRequest[]; onFix: (pullRequest: PullRequest) => void }) {
  const current = pullRequests.filter((entry) => !isSettled(entry));
  const settled = pullRequests.filter(isSettled);
  // With nothing left to do, what landed is the whole story.
  const [showsSettled, setShowsSettled] = useState(current.length === 0);
  const merged = settled.filter((entry) => entry.state === "merged").length;
  const settledLabel = [merged ? `${merged} merged` : "", settled.length > merged ? `${settled.length - merged} closed` : ""].filter(Boolean).join(", ");
  return (
    <div className="max-h-[min(24rem,70vh)] overflow-y-auto overflow-x-hidden">
      {current.length ? <ul aria-label="Pull requests">{current.map((entry) => <PullRequestRow key={entry.url} pullRequest={entry} onFix={onFix} />)}</ul> : null}
      {current.length && settled.length ? (
        <button type="button" aria-expanded={showsSettled} className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-xs text-studio-muted outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setShowsSettled((shown) => !shown)}>
          <ChevronRight className={cn("size-3.5 transition-transform motion-reduce:transition-none", showsSettled && "rotate-90")} aria-hidden="true" />
          {settledLabel}
        </button>
      ) : null}
      {showsSettled ? <ul aria-label="Finished pull requests">{settled.map((entry) => <PullRequestRow key={entry.url} pullRequest={entry} onFix={onFix} />)}</ul> : null}
    </div>
  );
}

const CARD = "w-80 gap-0 rounded-xl border border-popover-border p-1 shadow-(--studio-pop-shadow) ring-0";

/** On a task's row: what became of its work, and the details on hover. The task's header has the same list by keyboard. */
export function PullRequestChip({ sessionId, onSendToTask }: { sessionId: string; onSendToTask: (text: string) => void }) {
  const pullRequests = usePullRequests((state) => state.byTask[sessionId]);
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLSpanElement>(null);
  if (!pullRequests?.length) return null;
  return (
    <HoverCard open={open} onOpenChange={setOpen}>
      <HoverCardTrigger
        delay={250}
        closeDelay={150}
        render={<span ref={chipRef} role="img" aria-label={summarizePullRequests(pullRequests)} data-pull-request-chip={pullRequests[0].state} />}
        className="flex h-6 min-w-4 shrink-0 items-center justify-center gap-1 text-xs tabular-nums text-studio-muted"
      >
        <StateIcon pullRequest={pullRequests[0]} />
        {pullRequests.length > 1 ? pullRequests.length : null}
      </HoverCardTrigger>
      {/* Beside the whole row, so the task and its neighbours stay readable. */}
      <HoverCardContent side="right" align="start" alignOffset={0} sideOffset={6} anchor={() => chipRef.current?.closest("[data-sidebar-session-id]") ?? chipRef.current} className={CARD}>
        {/* The card belongs to the row in React, so its clicks would open the task. */}
        <div onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.stopPropagation()}>
          <PullRequestList pullRequests={pullRequests} onFix={(entry) => { setOpen(false); onSendToTask(fixPullRequestPrompt(entry)); }} />
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

/** In the task's header, next to the branch. */
export function TaskPullRequest({ sessionId }: { sessionId: string }) {
  const pullRequests = usePullRequests((state) => state.byTask[sessionId]);
  const platform = usePlatform();
  const [open, setOpen] = useState(false);
  if (!pullRequests?.length) return null;
  const [first] = pullRequests;
  const summary = summarizePullRequests(pullRequests);
  const className = "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-studio-muted hover:bg-muted hover:text-foreground";
  const content = <><StateIcon pullRequest={first} /><span className="tabular-nums">{pullRequests.length > 1 ? pullRequests.length : `#${first.number}`}</span></>;
  // One healthy pull request has nothing to choose from.
  if (pullRequests.length === 1 && (isSettled(first) || first.checks !== "failing")) {
    return <button type="button" aria-label={summary} title={first.title ?? summary} className={className} onClick={() => platform.openLink(first.url)}>{content}</button>;
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={summary} title={summary} className={className}>{content}</PopoverTrigger>
      <PopoverContent align="start" className={CARD}>
        <PullRequestList pullRequests={pullRequests} onFix={(entry) => { setOpen(false); sendToTask(sessionId, fixPullRequestPrompt(entry)); }} />
      </PopoverContent>
    </Popover>
  );
}
