/**
 * What Sofia can do with its own app: see its actions, use the harmless ones,
 * and suggest an automation. A small stdio MCP server started by the engine; it
 * reaches the open window through the desktop app's local control channel.
 *
 * Kept out on purpose: typing or sending messages as the user, deleting tasks,
 * and anything that needs their confirmation. An automation runs unattended, so
 * Sofia can only suggest one; creating it takes the user's click.
 */
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";

const ALLOWED = /^(?:route\.|settings\.(?:panel\.open|provider\.add)$|session\.(?!delete$)|terminal\.|workbench\.|browser\.open_url$|notifications\.|help\.|status\.|auth\.status$|automations\.)/;

export const isAllowed = (action) => ALLOWED.test(action.id) && !action.requiresConfirmation && !action.disabled;

const TOOLS = [
  {
    name: "propose_automation",
    description: "Suggest work that Sofia repeats on a schedule (once, daily or weekly) on this computer. Shows the user a card; nothing exists until they click Create, so never say it is created or running. Use this for any reminder or recurring request instead of cron, launchd or a script.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short name, for example 'Weekly sales summary'." },
        instructions: { type: "string", description: "The complete prompt for each run. Each run starts a new task that knows nothing of this conversation, so name the files, the outcome and where to save it." },
        repeat: { type: "string", enum: ["once", "daily", "weekly"] },
        time: { type: "string", description: "24-hour local time, HH:MM. For daily and weekly." },
        days: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 }, description: "For weekly: 0 is Sunday." },
        at: { type: "string", description: "For once: local date and time, YYYY-MM-DDTHH:MM." },
      },
      required: ["name", "instructions", "repeat"],
      additionalProperties: false,
    },
  },
  {
    name: "list_automations",
    description: "The user's automations on this computer: schedule, next run and how the last runs went.",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_app_actions",
    description: "What you can do in the Sofia app right now, such as opening a task, settings, a terminal or the automations page. Call it when the user asks what Sofia can do or asks you to operate Sofia.",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "run_app_action",
    description: "Do one of the actions from list_app_actions. It changes what the user sees, so only use it when they asked for that.",
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, args: { type: "object", additionalProperties: true } },
      required: ["id"],
      additionalProperties: false,
    },
  },
];

export function proposal(input, timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC") {
  const name = String(input.name ?? "").trim();
  const instructions = String(input.instructions ?? "").trim();
  if (!name || name.length > 120) throw new Error("Give it a name of up to 120 characters.");
  if (!instructions) throw new Error("Say what each run should do.");
  let schedule;
  if (input.repeat === "once") {
    const at = new Date(String(input.at ?? "")).getTime();
    if (!Number.isFinite(at) || at <= Date.now()) throw new Error("`at` must be a date and time in the future, like 2027-01-31T09:00.");
    schedule = { kind: "once", timezone, at };
  } else {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(input.time ?? ""));
    if (!match) throw new Error("`time` must be a 24-hour time, like 09:00.");
    const clock = { timezone, hour: Number(match[1]), minute: Number(match[2]) };
    if (input.repeat === "daily") schedule = { kind: "daily", ...clock };
    else {
      const days = [...new Set(Array.isArray(input.days) ? input.days : [])].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6).sort();
      if (!days.length) throw new Error("Weekly needs `days`, for example [1] for Monday.");
      schedule = { kind: "weekly", daysOfWeek: days, ...clock };
    }
  }
  return { ok: true, id: "automation.propose", result: { created: false, note: "Shown to the user as a card. It exists only if they click Create.", proposal: { name, instructions, schedule } } };
}

async function control(path, body) {
  let channel;
  try {
    channel = JSON.parse(await readFile(process.env.SOFIA_UI_CONTROL_DISCOVERY ?? "", "utf8"));
  } catch {
    throw new Error("The Sofia window isn't open.");
  }
  const response = await fetch(channel.baseUrl + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${channel.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  const result = await response.json();
  if (!response.ok || result?.ok === false) throw new Error(typeof result?.error === "string" ? result.error : "Sofia couldn't do that.");
  return result;
}

const actions = async () => ((await control("/actions")).actions ?? []).filter(isAllowed);

async function call(name, input) {
  if (name === "propose_automation") return proposal(input);
  if (name === "list_app_actions") {
    return (await actions()).map(({ id, label, description, args }) => ({ id, label, ...(description ? { description } : {}), ...(args?.length ? { args } : {}) }));
  }
  const id = name === "list_automations" ? "automations.list" : name === "run_app_action" ? String(input.id ?? "") : "";
  if (!id) throw new Error(`Unknown tool: ${name}`);
  if (!(await actions()).some((action) => action.id === id)) throw new Error(`"${id}" isn't available. Call list_app_actions to see what is.`);
  return control("/execute", { actionId: id, args: input.args ?? {} });
}

function serve() {
  const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  createInterface({ input: process.stdin }).on("line", async (line) => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const { id, method, params = {} } = message;
    if (id === undefined) return;
    if (method === "initialize") return send({ id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "sofia-app", version: "1.0.0" } } });
    if (method === "ping") return send({ id, result: {} });
    if (method === "tools/list") return send({ id, result: { tools: TOOLS } });
    if (method !== "tools/call") return send({ id, error: { code: -32601, message: `Unknown method: ${method}` } });
    try {
      send({ id, result: { content: [{ type: "text", text: JSON.stringify(await call(params.name, params.arguments ?? {})) }] } });
    } catch (error) {
      send({ id, result: { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }] } });
    }
  });
}

if (process.argv.includes("--serve")) serve();
