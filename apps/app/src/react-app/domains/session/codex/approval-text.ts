import type { CodexApprovalRequest } from "@/app/lib/codex-session";

/**
 * The command without the shell the engine wraps it in. Unwraps only when the
 * quoting is trivial, so what is shown is always exactly what runs.
 */
export function readableCommand(command: string): string {
  const wrapped = /^(?:\/\S+\/)?(?:zsh|bash|sh) -l?c (.+)$/s.exec(command.trim())?.[1]?.trim();
  if (!wrapped) return command;
  const quoted = /^'([^']*)'$/s.exec(wrapped) ?? /^"([^"\\$`]*)"$/s.exec(wrapped);
  if (quoted?.[1]) return quoted[1];
  return /^[\w./:=@%+-]+$/.test(wrapped) ? wrapped : command;
}

export function approvalText(approval: CodexApprovalRequest): { question: string; reason?: string; command?: string; detail: string[] } {
  if (approval.command) {
    return { question: "Run this command?", reason: approval.reason, command: readableCommand(approval.command), detail: approval.paths ?? [] };
  }
  const [first = "", ...rest] = (approval.summary || approval.action).split("\n").filter((line) => line.trim());
  return approval.reason
    ? { question: "Allow this?", reason: approval.reason, detail: [...rest, ...(approval.paths ?? [])] }
    : { question: first || "Sofia needs your approval", detail: [...rest, ...(approval.paths ?? [])] };
}
