import type { PullRequest } from "@/app/lib/codex-session";

/** Nothing left to do on it. */
export function isSettled({ state }: Pick<PullRequest, "state">): boolean {
  return state === "merged" || state === "closed";
}

function urgency(entry: PullRequest): number {
  if (isSettled(entry)) return 4;
  if (entry.checks === "failing") return 0;
  if (entry.state === "draft") return 3;
  return entry.checks === "running" ? 2 : 1;
}

const LESS_KNOWN = { title: null, additions: null, deletions: null, failing: [] };

/** By task: failing first, then ready, running and draft, then what is done. Newest first within each. */
export function orderPullRequests(pullRequests: readonly PullRequest[]): Record<string, PullRequest[]> {
  const byTask: Record<string, PullRequest[]> = {};
  // The server lists them oldest first. A remote one that is a version behind sends less about each.
  for (const entry of pullRequests) (byTask[entry.sessionId] ??= []).unshift({ ...LESS_KNOWN, ...entry });
  for (const entries of Object.values(byTask)) entries.sort((a, b) => urgency(a) - urgency(b));
  return byTask;
}

export function repositoryOf({ url }: Pick<PullRequest, "url">): string {
  return new URL(url).pathname.split("/")[2] ?? "";
}

/** For screen readers and tooltips: "6 pull requests: 1 with failed checks, 5 merged". */
export function summarizePullRequests(entries: readonly PullRequest[]): string {
  const groups: Array<[string, (entry: PullRequest) => boolean]> = [
    ["with failed checks", (entry) => !isSettled(entry) && entry.checks === "failing"],
    ["open", (entry) => entry.state === "open" && entry.checks !== "failing"],
    ["draft", (entry) => entry.state === "draft" && entry.checks !== "failing"],
    ["merged", (entry) => entry.state === "merged"],
    ["closed", (entry) => entry.state === "closed"],
  ];
  const parts = groups.flatMap(([label, matches]) => {
    const count = entries.filter(matches).length;
    return count ? [`${count} ${label}`] : [];
  });
  if (entries.length === 1) return `Pull request #${entries[0].number}: ${parts[0].replace(/^1 /, "")}`;
  return `${entries.length} pull requests: ${parts.join(", ")}`;
}

export function fixPullRequestPrompt({ url, failing }: PullRequest): string {
  const names = failing.slice(0, 5).join(", ");
  const which = names ? ` (${names}${failing.length > 5 ? `, and ${failing.length - 5} more` : ""})` : "";
  return `Checks failed on ${url}${which}. Find out why, fix what this pull request caused, and tell me about anything that was already broken.`;
}
