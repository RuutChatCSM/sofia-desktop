import { expect, test } from "bun:test";

import type { PullRequest } from "../src/app/lib/codex-session";
import { fixPullRequestPrompt, orderPullRequests, repositoryOf, summarizePullRequests } from "../src/react-app/domains/session/pull-request-order";

const entry = (number: number, over: Partial<PullRequest> = {}): PullRequest => ({
  sessionId: "a", number, url: `https://github.com/acme/shop/pull/${number}`, state: "open", checks: "passing",
  title: `Change ${number}`, additions: 1, deletions: 0, failing: [], ...over,
});

test("the pull request that needs you comes first, and finished ones last", () => {
  const { a, b } = orderPullRequests([
    entry(1, { checks: "failing", failing: ["unit"] }),
    entry(2, { state: "merged", checks: "failing" }),
    entry(3, { state: "draft" }),
    entry(4),
    entry(5, { state: "merged" }),
    entry(6, { sessionId: "b" }),
  ]);
  expect(a.map(({ number }) => number)).toEqual([1, 4, 3, 5, 2]);
  expect(b.map(({ number }) => number)).toEqual([6]);
  // A merged pull request's red checks are history.
  expect(summarizePullRequests(a)).toBe("5 pull requests: 1 with failed checks, 1 open, 1 draft, 2 merged");
  expect(summarizePullRequests(b)).toBe("Pull request #6: open");
  expect(repositoryOf(a[0])).toBe("shop");
});

test("asking for a fix names what failed, without a wall of names", () => {
  expect(fixPullRequestPrompt(entry(1, { failing: ["unit", "lint"] }))).toContain("pull/1 (unit, lint). Find out why");
  expect(fixPullRequestPrompt(entry(1, { failing: ["a", "b", "c", "d", "e", "f", "g"] }))).toContain("(a, b, c, d, e, and 2 more)");
  expect(fixPullRequestPrompt(entry(1))).toContain("pull/1. Find out why");
});
