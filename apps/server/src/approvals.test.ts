import { describe, expect, test } from "bun:test";

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeCodexAccessMode } from "./codex-access.js";
import { ApprovalService } from "./approvals.js";

function input() {
  return { workspaceId: "ws_1", action: "codex.approval", summary: "Open browser", paths: [], actor: { kind: "agent", name: "codex" } as never };
}

describe("ApprovalService modes", () => {
  test("auto and full never prompt", async () => {
    for (const mode of ["auto", "full"] as const) {
      const svc = new ApprovalService({ mode, timeoutMs: 1000 });
      const r = await svc.requestApproval(input());
      expect(r.allowed).toBe(true);
      expect(svc.list()).toHaveLength(0);
    }
  });

  test("manual, ask, and approve prompt and can be denied", async () => {
    for (const mode of ["manual", "ask", "approve"] as const) {
      const svc = new ApprovalService({ mode, timeoutMs: 5000 });
      const prom = svc.requestApproval(input());
      expect(svc.list()).toHaveLength(1);
      const result = svc.respond(svc.list()[0].id, "deny");
      expect(await prom).toEqual({ id: result!.id, allowed: false, reason: "denied" });
    }
  });

  test("respond allow resolves true", async () => {
    const svc = new ApprovalService({ mode: "ask", timeoutMs: 5000 });
    const prom = svc.requestApproval(input());
    const id = svc.list()[0].id;
    expect(svc.respond(id, "allow")).not.toBeNull();
    expect(await prom).toEqual({ id, allowed: true, reason: undefined });
  });

  test("mode get/set round-trips", () => {
    const svc = new ApprovalService({ mode: "ask", timeoutMs: 1000 });
    expect(svc.getMode()).toBe("ask");
    svc.setMode("full");
    expect(svc.getMode()).toBe("full");
  });
});

test("Always only counts when it was offered", async () => {
  const svc = new ApprovalService({ mode: "ask", timeoutMs: 5000 });
  for (const canRemember of [true, false]) {
    const asked = svc.requestApproval({ ...input(), canRemember });
    svc.respond(svc.list()[0]!.id, "always");
    const result = await asked;
    expect(result.allowed).toBe(true);
    expect(result.remember === true).toBe(canRemember);
  }
});

test("a task asks in Ask mode even when the app's own actions do not", async () => {
  const previous = process.env.SOFIA_HOME;
  process.env.SOFIA_HOME = mkdtempSync(join(tmpdir(), "sofia-approvals-"));
  try {
    const svc = new ApprovalService({ mode: "auto", timeoutMs: 5000, followTaskPermissions: true });
    expect((await svc.requestApproval(input())).allowed).toBe(true);
    const asked = svc.requestTaskApproval(input());
    expect(svc.list()).toHaveLength(1);
    svc.respond(svc.list()[0]!.id, "deny");
    expect((await asked).allowed).toBe(false);
    writeCodexAccessMode("full");
    expect((await svc.requestTaskApproval(input())).allowed).toBe(true);
    // An unattended host that chose "auto" keeps running without anyone there.
    expect((await new ApprovalService({ mode: "auto", timeoutMs: 5000 }).requestTaskApproval(input())).allowed).toBe(true);
  } finally {
    if (previous === undefined) delete process.env.SOFIA_HOME;
    else process.env.SOFIA_HOME = previous;
  }
});

test("a task's request waits for the person and leaves when the task stops", async () => {
  const svc = new ApprovalService({ mode: "ask", timeoutMs: 5, followTaskPermissions: true });
  const asked = svc.requestApproval({ ...input(), sessionId: "codex-1" });
  const other = svc.requestApproval({ ...input(), sessionId: "codex-2" });
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(svc.list()).toHaveLength(2);
  svc.withdraw("codex-1");
  expect((await asked).allowed).toBe(false);
  expect(svc.list().map((item) => item.sessionId)).toEqual(["codex-2"]);
  svc.withdraw("codex-2");
  await other;
});
