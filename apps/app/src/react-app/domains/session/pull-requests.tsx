/** @jsxImportSource react */
import { useEffect } from "react";
import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import { create } from "zustand";

import type { PullRequest } from "@/app/lib/codex-session";
import type { SofiaServerClient } from "@/app/lib/sofia-server";
import { cn } from "@/lib/utils";
import { usePlatform } from "@/react-app/kernel/platform";
import { useCodexSessionStore } from "./codex-session-store";

/** The pull request each task opened, by task. */
export const usePullRequests = create<{ byTask: Record<string, PullRequest> }>(() => ({ byTask: {} }));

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
        .then(({ pullRequests }) => { if (current) usePullRequests.setState({ byTask: Object.fromEntries(pullRequests.map((entry) => [entry.sessionId, entry])) }); })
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
  open: { icon: GitPullRequest, label: "open", color: "text-studio-success" },
  draft: { icon: GitPullRequestDraft, label: "draft", color: "text-studio-muted" },
  merged: { icon: GitMerge, label: "merged", color: "text-studio-accent" },
  closed: { icon: GitPullRequestClosed, label: "closed", color: "text-studio-faint" },
} as const;

export function describePullRequest({ number, state, checks }: PullRequest): string {
  const outcome = state === "merged" || state === "closed" || !checks ? "" : `, checks ${checks}`;
  return `Pull request #${number}: ${STATES[state].label}${outcome}`;
}

export function PullRequestIcon({ pullRequest, className }: { pullRequest: PullRequest; className?: string }) {
  const { icon: Icon, color } = STATES[pullRequest.state];
  const failing = pullRequest.checks === "failing" && (pullRequest.state === "open" || pullRequest.state === "draft");
  const label = describePullRequest(pullRequest);
  return (
    <span role="img" aria-label={label} title={label} data-pull-request={pullRequest.state} className={cn("inline-flex shrink-0", failing ? "text-studio-attention" : color, className)}>
      <Icon className="size-3.5" aria-hidden="true" />
    </span>
  );
}

/** In the task's header, next to the branch: opens the pull request. */
export function TaskPullRequest({ sessionId }: { sessionId: string }) {
  const pullRequest = usePullRequests((state) => state.byTask[sessionId]);
  const platform = usePlatform();
  if (!pullRequest) return null;
  return (
    <button type="button" className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-studio-muted hover:bg-muted hover:text-foreground" onClick={() => platform.openLink(pullRequest.url)}>
      <PullRequestIcon pullRequest={pullRequest} />
      <span className="tabular-nums">#{pullRequest.number}</span>
    </button>
  );
}
