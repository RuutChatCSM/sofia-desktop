import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { automationProposalSchema } from "@sofia/types/automations";
// @ts-expect-error A plain script, run by the engine as its own process.
import { isAllowed, proposal } from "./sofia-app-mcp.mjs";

test("a suggestion matches what the app accepts", () => {
  const input = { name: "Plan", instructions: "Plan my week" };
  for (const when of [{ repeat: "daily", time: "09:30" }, { repeat: "weekly", time: "9:00", days: [5, 1, 1] }, { repeat: "once", at: "2099-01-31T09:00" }]) {
    expect(automationProposalSchema.safeParse(proposal({ ...input, ...when }).result.proposal).success).toBe(true);
  }
  expect(() => proposal({ ...input, repeat: "daily", time: "25:00" })).toThrow("24-hour");
  expect(() => proposal({ ...input, repeat: "weekly", time: "09:00" })).toThrow("days");
  expect(() => proposal({ ...input, repeat: "once", at: "2001-01-01T09:00" })).toThrow("future");
});

test("Sofia can move around the app but not speak, send or delete for the user", () => {
  for (const id of ["session.open", "settings.panel.open", "terminal.new", "automations.list"]) expect(isAllowed({ id })).toBe(true);
  for (const id of ["session.delete", "composer.send", "composer.set_text", "voice.start", "eval.app.relaunch", "workspace.create", "browser.set_proxy", "diagnostics.export"]) expect(isAllowed({ id })).toBe(false);
  expect(isAllowed({ id: "session.rename", requiresConfirmation: true })).toBe(false);
});

test("the tools reach the window, and refuse actions outside the list", async () => {
  const root = await mkdtemp(join(tmpdir(), "sofia-app-mcp-"));
  const executed: unknown[] = [];
  const window = Bun.serve({ port: 0, async fetch(request) {
    if (request.headers.get("authorization") !== "Bearer secret") return new Response("{}", { status: 401 });
    if (new URL(request.url).pathname === "/actions") return Response.json({ ok: true, actions: [{ id: "session.open", label: "Open" }, { id: "session.delete", label: "Delete" }] });
    executed.push(await request.json());
    return Response.json({ ok: true });
  } });
  const channel = join(root, "channel.json");
  await writeFile(channel, JSON.stringify({ baseUrl: `http://127.0.0.1:${window.port}`, token: "secret" }));
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "sofia-app-mcp.mjs"), "--serve"], { stdin: "pipe", stdout: "pipe", env: { ...process.env, SOFIA_UI_CONTROL_DISCOVERY: channel } });
  const lines = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
  const call = async (name: string, args = {}) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })}\n`);
    child.stdin.flush();
    return JSON.parse((await lines.read()).value ?? "{}").result;
  };
  try {
    expect(JSON.parse((await call("list_app_actions")).content[0].text).map((action: { id: string }) => action.id)).toEqual(["session.open"]);
    expect((await call("run_app_action", { id: "session.delete" })).isError).toBe(true);
    await call("run_app_action", { id: "session.open", args: { sessionId: "s" } });
    expect(executed).toEqual([{ actionId: "session.open", args: { sessionId: "s" } }]);
  } finally {
    child.kill();
    window.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});
