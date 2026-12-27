import { dirname, join } from "node:path";
import { automationModelSchema, automationScheduleSchema } from "@sofia/types/automations";
import { z } from "zod";
import { ApiError } from "./errors.js";
import { LocalAutomations } from "./local-automations.js";
import { addRoute, type RequestContext, type Route } from "./routes/registry.js";
import type { ServerConfig, TokenScope } from "./types.js";

const inputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  instructions: z.string().trim().min(1).max(100_000),
  schedule: automationScheduleSchema,
  model: automationModelSchema,
  workspaceId: z.string().trim().min(1).max(160),
}).strict();
const changeSchema = inputSchema.partial().extend({ enabled: z.boolean().optional() }).strict();

const running = new WeakMap<ServerConfig, LocalAutomations>();

export function stopLocalAutomations(config: ServerConfig): void {
  running.get(config)?.stop();
}

/** Repeating jobs kept and run by this server, with no account needed. */
export function registerLocalAutomationRoutes(options: {
  routes: Route[];
  config: ServerConfig;
  engineFor: ConstructorParameters<typeof LocalAutomations>[1];
  readJsonBody: (request: Request) => Promise<Record<string, unknown>>;
  requireClientScope: (ctx: RequestContext, required: TokenScope) => void;
  ensureWritable: (config: ServerConfig) => void;
}): void {
  const { routes, config, readJsonBody } = options;
  const automations = new LocalAutomations(config.configPath ? join(dirname(config.configPath), "automations.json") : null, options.engineFor);
  running.set(config, automations);
  if (!config.readOnly) automations.start();

  const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
    const result = schema.safeParse(body);
    if (!result.success) throw new ApiError(400, "invalid_automation", result.error.issues[0]?.message ?? "This automation isn't complete.");
    return result.data;
  };
  const changing = (ctx: RequestContext) => {
    options.ensureWritable(config);
    options.requireClientScope(ctx, "collaborator");
  };
  const reply = async (work: Promise<unknown>) => {
    try {
      return Response.json({ ok: true, automation: await work });
    } catch (error) {
      throw new ApiError(409, "automation_unavailable", error instanceof Error ? error.message : "That didn't work.");
    }
  };

  addRoute(routes, "GET", "/automations", "client", async () => Response.json({ ok: true, automations: await automations.list() }));
  addRoute(routes, "POST", "/automations", "client", async (ctx) => {
    changing(ctx);
    return reply(automations.create(parse(inputSchema, await readJsonBody(ctx.request))));
  });
  addRoute(routes, "PATCH", "/automations/:automationId", "client", async (ctx) => {
    changing(ctx);
    return reply(automations.update(ctx.params.automationId ?? "", parse(changeSchema, await readJsonBody(ctx.request))));
  });
  addRoute(routes, "DELETE", "/automations/:automationId", "client", async (ctx) => {
    changing(ctx);
    return reply(automations.remove(ctx.params.automationId ?? "").then(() => null));
  });
  addRoute(routes, "POST", "/automations/:automationId/run", "client", async (ctx) => {
    changing(ctx);
    return reply(automations.runNow(ctx.params.automationId ?? ""));
  });
  addRoute(routes, "POST", "/automations/:automationId/stop", "client", async (ctx) => {
    changing(ctx);
    return reply(automations.stopRun(ctx.params.automationId ?? ""));
  });
}
