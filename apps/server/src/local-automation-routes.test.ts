import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "bun:test";
import { registerLocalAutomationRoutes, stopLocalAutomations } from "./local-automation-routes.js";
import type { RequestContext, Route } from "./routes/registry.js";
import type { ServerConfig } from "./types.js";

let cleanup = async () => {};
afterEach(() => cleanup());

test("automations are created, checked, changed and deleted over the API", async () => {
  const root = await mkdtemp(join(tmpdir(), "sofia-automation-routes-"));
  const config = { configPath: join(root, "server.json"), readOnly: false } as ServerConfig;
  cleanup = async () => { stopLocalAutomations(config); await rm(root, { recursive: true, force: true }); };
  const routes: Route[] = [];
  registerLocalAutomationRoutes({
    routes, config, engineFor: async () => { throw new Error("That project is no longer here."); },
    readJsonBody: (request) => request.json(), requireClientScope: () => {}, ensureWritable: () => {},
  });
  const call = async (method: string, path: string, body?: unknown) => {
    const route = routes.find((entry) => entry.method === method && entry.regex.test(path))!;
    const params = Object.fromEntries(route.keys.map((key, index) => [key, route.regex.exec(path)?.[index + 1] ?? ""]));
    const request = new Request(`http://localhost${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    return (await route.handler({ request, params } as unknown as RequestContext)).json();
  };
  const input = { name: "Plan", instructions: "Plan my week", schedule: { kind: "daily", timezone: "UTC", hour: 9, minute: 0 }, model: { providerId: "p", modelId: "m" }, workspaceId: "w" };
  await expect(call("POST", "/automations", { ...input, schedule: { ...input.schedule, hour: 99 } })).rejects.toMatchObject({ status: 400 });
  const { automation } = await call("POST", "/automations", input);
  await call("PATCH", `/automations/${automation.id}`, { enabled: false });
  await call("POST", `/automations/${automation.id}/run`);
  const { automations } = await call("GET", "/automations");
  expect(automations).toMatchObject([{ name: "Plan", enabled: false, nextDueAt: null, runs: [{ status: "failed", error: "That project is no longer here." }] }]);
  await call("DELETE", `/automations/${automation.id}`);
  expect((await call("GET", "/automations")).automations).toEqual([]);
});
