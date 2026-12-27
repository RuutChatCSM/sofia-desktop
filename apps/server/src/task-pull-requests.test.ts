import { mkdtemp, writeFile } from "node:fs/promises";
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

test("reads state, size and which checks failed", () => {
  const view = (value: unknown) => parsePullRequestView(JSON.stringify(value));
  expect(view({ state: "OPEN", isDraft: true, title: "Add a cart", additions: 12, deletions: 3, statusCheckRollup: [] }))
    .toEqual({ state: "draft", checks: null, title: "Add a cart", additions: 12, deletions: 3, failing: [] });
  expect(view({ state: "OPEN", isDraft: false, statusCheckRollup: [{ conclusion: "SUCCESS" }, { conclusion: "", status: "IN_PROGRESS" }] })).toMatchObject({ state: "open", checks: "running" });
  expect(view({ state: "OPEN", statusCheckRollup: [{ name: "unit", conclusion: "FAILURE" }, { context: "deploy", state: "ERROR" }, { name: "lint", conclusion: "SUCCESS" }] }))
    .toMatchObject({ state: "open", checks: "failing", failing: ["unit", "deploy"] });
  expect(view({ state: "MERGED", statusCheckRollup: [{ state: "SUCCESS" }] })).toMatchObject({ state: "merged", checks: "passing" });
  expect(parsePullRequestView("not signed in")).toBeNull();
});

test("remembers every pull request, and stops asking once merged", async () => {
  const file = join(await mkdtemp(join(tmpdir(), "sofia-pr-")), "prs.json");
  const second = "https://github.com/acme/shop/pull/15";
  let asked = 0;
  const requests = new TaskPullRequests(file, async (url) => { asked += 1; return JSON.stringify({ state: "MERGED", title: url.endsWith("12") ? "First" : "Second" }); });
  requests.note("codex-1", create);
  requests.note("codex-1", { ...create, aggregatedOutput: second });
  requests.note("codex-1", create);
  expect((await requests.list()).map(({ sessionId, number, state, title }) => [sessionId, number, state, title]))
    .toEqual([["codex-1", 12, "merged", "First"], ["codex-1", 15, "merged", "Second"]]);
  await requests.saved();
  const again = new TaskPullRequests(file, async () => { asked += 1; return null; });
  expect((await again.list()).map((entry) => entry.title)).toEqual(["First", "Second"]);
  expect(asked).toBe(2);
});

test("reads the single pull request older versions stored, and fills in what it lacks", async () => {
  const file = join(await mkdtemp(join(tmpdir(), "sofia-pr-")), "prs.json");
  await writeFile(file, JSON.stringify({ "codex-1": { url: URL, state: "merged", checks: null } }));
  const requests = new TaskPullRequests(file, async () => JSON.stringify({ state: "MERGED", title: "First", additions: 4, deletions: 1 }));
  expect(await requests.list()).toEqual([{ sessionId: "codex-1", url: URL, number: 12, state: "merged", checks: null, title: "First", additions: 4, deletions: 1, failing: [] }]);
});
