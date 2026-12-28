import { expect, test } from "bun:test";
import { ApprovalService } from "./approvals.js";
import { bridgeCodexApprovals } from "./codex-approvals.js";
import type { CodexSessionManager } from "./codex-sessions.js";
import { TOOL_APPROVAL_METHOD, toolApprovalFrom } from "./tool-approval.js";

const ask = (over: Record<string, unknown> = {}) => ({
  threadId: "t", turnId: "u", serverName: "node_repl", mode: "form",
  message: 'Allow the node_repl MCP server to run tool "js"?',
  _meta: { sofia_approval_kind: "mcp_tool_call", tool_params: { code: "await tab.see()" } },
  requestedSchema: { type: "object", properties: {} }, ...over,
});

test("a tool approval becomes a plain question with what will run", () => {
  expect(toolApprovalFrom(ask())).toMatchObject({ summary: "Use the browser?", detail: ["await tab.see()"] });
  expect(toolApprovalFrom(ask({ serverName: "linear", message: 'Allow the linear MCP server to run tool "create_issue"?' }))?.summary).toBe("Use create_issue from linear?");
});

test("a request that needs more than a yes is not an approval", () => {
  expect(toolApprovalFrom(ask({ requestedSchema: { type: "object", properties: { name: { type: "string" } } } }))).toBeNull();
  expect(toolApprovalFrom(ask({ mode: "url", url: "https://example.com" }))).toBeNull();
  expect(toolApprovalFrom(ask({ mode: "openai/userVerification" }))).toBeNull();
  expect(toolApprovalFrom(null)).toBeNull();
});

test("the browser asks, and Always covers that tool in that task only", async () => {
  let emit: (event: unknown) => void = () => undefined;
  const answers: unknown[] = [];
  const manager = {
    on: (listener: typeof emit) => { emit = listener; return () => undefined; },
    getSession: () => undefined,
    respondApproval: (id: unknown, decision: unknown) => answers.push([id, decision]),
  } as unknown as CodexSessionManager;
  const service = new ApprovalService({ mode: "ask", timeoutMs: 5000 });
  bridgeCodexApprovals(manager, service, "ws");
  const request = (requestId: number, sessionId: string, params = ask()) =>
    emit({ type: "approval.requested", sessionId, threadId: "t", params, requestId, method: TOOL_APPROVAL_METHOD });

  request(1, "a");
  expect(service.list()[0]).toMatchObject({ summary: "Use the browser?\nawait tab.see()", canRemember: true, sessionId: "a" });
  service.respond(service.list()[0]!.id, "always");
  await Bun.sleep(0);
  request(2, "a");
  expect(answers).toEqual([[1, "AcceptForSession"], [2, "Accept"]]);
  expect(service.list()).toHaveLength(0);

  request(3, "b");
  request(4, "a", ask({ serverName: "linear", message: 'Allow the linear MCP server to run tool "create_issue"?' }));
  expect(service.list().map((item) => item.sessionId)).toEqual(["b", "a"]);
  service.respond(service.list()[0]!.id, "deny");
  await Bun.sleep(0);
  expect(answers.at(-1)).toEqual([3, "Decline"]);
});
