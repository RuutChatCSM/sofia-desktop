import { describe, expect, test } from "bun:test";
import { CodexSessionManager } from "./codex-sessions.js";

/** A manager over an engine that only knows which turn runs on each thread. */
function managerWith(running: Record<string, string>) {
  const stopped: string[] = [];
  const engine = {
    async interruptTurn(threadId: string, turnId: string) {
      const active = running[threadId];
      if (active !== turnId) throw new Error(`expected active turn id ${turnId} but found ${active}`);
      stopped.push(threadId);
    },
  };
  const manager = Object.create(CodexSessionManager.prototype);
  return {
    stopped,
    manager: Object.assign(manager, {
      sessions: new Map(),
      reviewTurns: new Map(),
      start: async () => {},
      activeEngine: () => engine,
    }),
  };
}

describe("stopping", () => {
  test("stops the turn that is really running when it was given another", async () => {
    const { manager, stopped } = managerWith({ t: "reviewer-turn" });
    manager.sessions.set("codex-t", { id: "codex-t", threadId: "t", turnId: "outer-turn", status: "running" });
    await manager.abort("codex-t");
    expect(stopped).toEqual(["t"]);
  });

  test("stopping a task stops the workers it started, and only the working ones", async () => {
    const { manager, stopped } = managerWith({ parent: "p1", busy: "b1", other: "o1" });
    manager.sessions.set("codex-parent", { id: "codex-parent", threadId: "parent", turnId: "p1", status: "running" });
    manager.getSubagents = () => [
      { threadId: "busy", turnId: null, agentStatus: "working" },
      { threadId: "done", turnId: null, agentStatus: "completed" },
    ];
    await manager.abort("codex-parent");
    expect(stopped).toEqual(["parent", "busy"]);
  });

  test("one worker stops alone, and only through the task that started it", async () => {
    const { manager, stopped } = managerWith({ parent: "p1", busy: "b1" });
    manager.sessions.set("codex-busy", { id: "codex-busy", threadId: "busy", parentSessionId: "codex-parent", turnId: null, status: "idle" });
    await manager.stopSubagent("codex-parent", "busy");
    expect(stopped).toEqual(["busy"]);
    await expect(manager.stopSubagent("codex-someone-else", "busy")).rejects.toThrow("not a recorded subagent");
  });
});
