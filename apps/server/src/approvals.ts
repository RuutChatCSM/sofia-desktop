import type { ApprovalConfig, ApprovalRequest } from "./types.js";
import { readCodexAccessMode } from "./codex-access.js";
import { shortId } from "./utils.js";

interface ApprovalResult {
  id: string;
  allowed: boolean;
  /** Allowed for the rest of the task, not just this once. */
  remember?: boolean;
  reason?: string;
}

interface PendingApproval {
  request: ApprovalRequest;
  resolve: (result: ApprovalResult) => void;
  timeout?: NodeJS.Timeout;
}

export class ApprovalService {
  private config: ApprovalConfig;
  private pending = new Map<string, PendingApproval>();

  constructor(config: ApprovalConfig) {
    this.config = config;
  }

  getMode(): string {
    return this.config.mode;
  }

  setMode(mode: ApprovalConfig["mode"]): void {
    this.config = { ...this.config, mode };
  }

  list(): ApprovalRequest[] {
    return Array.from(this.pending.values()).map((entry) => entry.request);
  }

  /** What Sofia itself asks for while working on a task. */
  requestTaskApproval(input: Omit<ApprovalRequest, "id" | "createdAt">): Promise<ApprovalResult> {
    return this.requestApproval(input, this.config.followTaskPermissions ? readCodexAccessMode() : this.config.mode);
  }

  async requestApproval(
    input: Omit<ApprovalRequest, "id" | "createdAt">,
    mode: ApprovalConfig["mode"] = this.config.mode,
  ): Promise<ApprovalResult> {
    // ChatGPT-style permission modes: "ask" always prompts, "full" (Full access)
    // never prompts, and "auto"/"manual" keep the legacy semantics. "approve"
    // (Approve for me) should only prompt for unsafe actions; without a safety
    // classifier it conservatively prompts, so a denial never slips through.
    const neverPrompts = mode === "auto" || mode === "full";
    if (neverPrompts) {
      return { id: "auto", allowed: true };
    }
    const id = shortId();
    const request: ApprovalRequest = {
      ...input,
      id,
      createdAt: Date.now(),
    };

    const result = await new Promise<ApprovalResult>((resolve) => {
      // A task waits as long as it takes: stepping away is not a "no".
      const timeout = input.sessionId && this.config.followTaskPermissions ? undefined : setTimeout(() => {
        this.pending.delete(id);
        resolve({ id, allowed: false, reason: "timeout" });
      }, this.config.timeoutMs);

      this.pending.set(id, { request, resolve, timeout });
    });

    return result;
  }

  /** Drop what a task was asking for once it has stopped or moved on. */
  withdraw(sessionId: string): void {
    for (const { request } of [...this.pending.values()]) if (request.sessionId === sessionId) this.respond(request.id, "deny");
  }

  respond(id: string, reply: "allow" | "always" | "deny"): ApprovalResult | null {
    const pending = this.pending.get(id);
    if (!pending) return null;
    if (pending.timeout) clearTimeout(pending.timeout);
    this.pending.delete(id);
    const result: ApprovalResult = {
      id,
      allowed: reply !== "deny",
      ...(reply === "always" && pending.request.canRemember ? { remember: true } : {}),
      reason: reply === "deny" ? "denied" : undefined,
    };
    pending.resolve(result);
    return result;
  }
}
