import { describe, expect, test } from "bun:test";
import { describeAgentStep, recordedSubagentState } from "./codex-subagent-outcome.js";
import { DELEGATION_POLICY } from "./delegation.js";
import { applyEngineCapabilitiesToml } from "./codex-config.js";

describe("subagents", () => {
  test("a finished worker carries the start of its report", () => {
    const line = (payload: unknown) => JSON.stringify({ type: "event_msg", timestamp: "2026-12-27T09:43:01Z", payload });
    const raw = [line({ type: "task_started", turn_id: "t" }), line({ type: "task_complete", turn_id: "t", last_agent_message: "Two tests are missing." })].join("\n");
    expect(recordedSubagentState(raw)).toMatchObject({ agentStatus: "completed", agentResult: "Two tests are missing." });
  });

  test("steps read as plain words", () => {
    expect(describeAgentStep({ type: "commandExecution", command: "/bin/zsh -lc 'npm test'" })).toBe("Running npm test");
    expect(describeAgentStep({ type: "fileChange", changes: [{ path: "src/a/cart.ts" }] })).toBe("Editing cart.ts");
    expect(describeAgentStep({ type: "userMessage" })).toBeNull();
  });

  test("the engine is told to decide on delegation itself", () => {
    const toml = applyEngineCapabilitiesToml("");
    expect(Bun.TOML.parse(toml)).toMatchObject({ features: { multi_agent_v2: { enabled: true, multi_agent_mode_hint_text: DELEGATION_POLICY } } });
  });
});
