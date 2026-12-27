import { describe, expect, test } from "bun:test";
import { applyEngineCapabilitiesToml } from "./codex-config.js";
import { DELEGATION_POLICY, delegationPolicy, isDelegationMode } from "./delegation.js";

describe("when Sofia uses subagents", () => {
  test("it decides for itself unless told otherwise", () => {
    expect(delegationPolicy(undefined)).toBe(DELEGATION_POLICY);
    expect(delegationPolicy("auto")).toBe(DELEGATION_POLICY);
    expect(applyEngineCapabilitiesToml("")).toContain("the user does not have to ask");
  });

  test("only when asked replaces the rule and keeps the tools", () => {
    const toml = applyEngineCapabilitiesToml("", {}, "asked");
    expect(toml).toContain("multi_agent_v2 = { enabled = true");
    expect(toml).toContain("Use sub-agents only when the user");
    expect(toml).not.toContain("the user does not have to ask");
  });

  test("off removes the tools", () => {
    const toml = applyEngineCapabilitiesToml("", { multi_agent_v2: false }, "auto");
    expect(toml).not.toContain("multi_agent_v2 = { enabled");
    // The engine has older subagent tools it would otherwise fall back to.
    expect(toml).toMatch(/\[agents\]\nenabled = false/);
    expect(applyEngineCapabilitiesToml("")).not.toContain("[agents]");
  });

  test("only the three modes are accepted", () => {
    expect(["auto", "asked", "off"].every(isDelegationMode)).toBe(true);
    expect(isDelegationMode("always")).toBe(false);
  });
});
