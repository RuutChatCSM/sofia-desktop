import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";

import { openedPullRequest, parsePullRequestView, TaskPullRequests } from "./task-pull-requests.js";

const URL = "https://github.com/acme/shop/pull/12";
const create = { type: "commandExecution", command: "git push && gh pr create --fill", exitCode: 0, aggregatedOutput: `Creating pull request\n${URL}\n` };

test("only a task that opened a pull request owns it", () => {
  expect(openedPullRequest(create)).toBe(URL);
  expect(openedPullRequest({ ...create, command: "gh pr view 12" })).toBeNull();
  expect(openedPullRequest({ ...create, exitCode: 1 })).toBeNull();
  expect(openedPullRequest({ type: "agentMessage", text: URL })).toBeNull();
  expect(openedPullRequest({ type: "mcpToolCall", tool: "create_pull_request", result: { html_url: URL } })).toBe(URL);
});

test("reads state and checks", () => {
  const view = (value: unknown) => parsePullRequestView(JSON.stringify(value));
  expect(view({ state: "OPEN", isDraft: true, statusCheckRollup: [] })).toEqual({ state: "draft", checks: null });
  expect(view({ state: "OPEN", isDraft: false, statusCheckRollup: [{ conclusion: "SUCCESS" }, { conclusion: "", status: "IN_PROGRESS" }] })).toEqual({ state: "open", checks: "running" });
  expect(view({ state: "OPEN", statusCheckRollup: [{ conclusion: "FAILURE" }, { state: "SUCCESS" }] })).toEqual({ state: "open", checks: "failing" });
  expect(view({ state: "MERGED", statusCheckRollup: [{ state: "SUCCESS" }] })).toEqual({ state: "merged", checks: "passing" });
  expect(parsePullRequestView("not signed in")).toBeNull();
});

test("remembers pull requests, and stops asking once merged", async () => {
  const file = join(await mkdtemp(join(tmpdir(), "sofia-pr-")), "prs.json");
  let asked = 0;
  const requests = new TaskPullRequests(file, async () => { asked += 1; return JSON.stringify({ state: "MERGED" }); });
  requests.note("codex-1", create);
  expect(await requests.list()).toEqual([{ sessionId: "codex-1", url: URL, number: 12, state: "merged", checks: null }]);
  await requests.saved();
  const again = new TaskPullRequests(file, async () => { asked += 1; return null; });
  expect((await again.list())[0]?.state).toBe("merged");
  expect(asked).toBe(1);
});
