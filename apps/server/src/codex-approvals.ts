// Codex approval bridge: connects codex engine approval requests to the shared
// ApprovalService modal flow (GET /approvals + POST /approvals/:id). When a
// codex approval request arrives we create an ApprovalService entry; the user
// responds via the existing modal, and we translate the reply back to a codex
// decision via CodexSessionManager.respondApproval.
import type { ApprovalService } from "./approvals.js";
import type { CodexSessionManager } from "./codex-sessions.js";
import { TOOL_APPROVAL_METHOD, toolApprovalFrom } from "./tool-approval.js";

const APPROVAL_METHODS = new Set([
  "item/commandExecution/requestApproval",
  "item/fileChange/requestApproval",
  "item/permissions/requestApproval",
  TOOL_APPROVAL_METHOD,
]);

function approvalSummary(params: unknown): { summary: string; action: string } {
  const p = (params ?? {}) as Record<string, unknown>;
  const command = typeof p.command === "string" ? p.command : "";
  if (command) return { summary: `Sofia wants to run: ${command}`, action: "codex.command_execution" };
  const reason = typeof p.reason === "string" ? p.reason : "";
  if (reason) return { summary: `Sofia needs approval: ${reason}`, action: "codex.approval" };
  return { summary: "Sofia requests approval", action: "codex.approval" };
}

export function bridgeCodexApprovals(
  manager: CodexSessionManager,
  approvals: ApprovalService,
  workspaceId: string,
): () => void {
  // The engine keeps no "Always" for tools while it asks about each one.
  const alwaysAllowed = new Map<string, Set<string>>();
  return manager.on((event) => {
    if (event.type === "turn.completed") approvals.withdraw(event.sessionId);
    if (event.type !== "approval.requested") return;
    const method = (event as { method?: string }).method;
    if (!method || !APPROVAL_METHODS.has(method)) return;
    const requestId = (event as { requestId?: string | number }).requestId;
    if (requestId === undefined) return;
    const tool = method === TOOL_APPROVAL_METHOD ? toolApprovalFrom(event.params) : null;
    if (tool && event.sessionId && alwaysAllowed.get(event.sessionId)?.has(tool.key)) {
      manager.respondApproval(requestId, "Accept", method);
      return;
    }
    const { summary, action } = tool
      ? { summary: [tool.summary, ...tool.detail].join("\n"), action: "codex.tool_call" }
      : approvalSummary(event.params);
    const params = event.params as { permissions?: Record<string, unknown>; command?: string | null; reason?: string | null } | null;
    const permissions = params?.permissions;
    const command = params?.command?.trim();
    const reason = params?.reason?.trim();
    const parentSessionId = event.sessionId ? manager.getSession?.(event.sessionId)?.parentSessionId : undefined;
    // Fire-and-forget; the ApprovalService resolves when the user responds.
    approvals
      .requestTaskApproval({
        workspaceId,
        action,
        summary: permissions ? `${summary}\n${JSON.stringify(permissions, null, 2)}` : summary,
        paths: [],
        ...(command ? { command } : {}),
        ...(reason ? { reason } : {}),
        // Widening a task's own permissions stays a decision made each time.
        canRemember: !permissions,
        ...(event.sessionId ? { sessionId: event.sessionId } : {}),
        ...(parentSessionId ? { parentSessionId } : {}),
        actor: { type: "host" },
      })
      .then((result) => {
        if (tool && result.remember && event.sessionId) {
          const keys = alwaysAllowed.get(event.sessionId) ?? new Set<string>();
          alwaysAllowed.set(event.sessionId, keys.add(tool.key));
        }
        manager.respondApproval(requestId, result.allowed ? result.remember ? "AcceptForSession" : "Accept" : "Decline", method, permissions);
      })
      .catch(() => {
        manager.respondApproval(requestId, "Decline", method);
      });
  });
}
