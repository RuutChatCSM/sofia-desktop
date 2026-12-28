/**
 * The engine asks before using a connected tool (the browser, computer use, any
 * MCP server) by sending an elicitation: a form with nothing to fill in.
 */
export const TOOL_APPROVAL_METHOD = "mcpServer/elicitation/request";

export interface ToolApproval {
  summary: string;
  detail: string[];
  /** Same key, same question: what "Always" covers for the rest of the task. */
  key: string;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

const MAX_DETAIL = 2000;

function detailLines(toolParams: unknown): string[] {
  const params = record(toolParams);
  if (!params || Object.keys(params).length === 0) return [];
  const code = Object.keys(params).length === 1 && typeof params.code === "string" ? params.code : JSON.stringify(params, null, 2);
  const shown = code.length > MAX_DETAIL ? `${code.slice(0, MAX_DETAIL)}\n… ${code.length - MAX_DETAIL} more characters` : code;
  return shown.split("\n").filter((line) => line.trim());
}

/**
 * The yes-or-no question behind an elicitation, or null when it wants something
 * a yes cannot give: typed answers, a visit to a page, a device check.
 */
export function toolApprovalFrom(params: unknown): ToolApproval | null {
  const request = record(params);
  if (!request || !["form", "openai/form", "openaiForm"].includes(String(request.mode))) return null;
  if (Object.keys(record(record(request.requestedSchema)?.properties) ?? {}).length > 0) return null;
  const server = typeof request.serverName === "string" ? request.serverName : "";
  const message = typeof request.message === "string" ? request.message.trim() : "";
  const detail = detailLines(record(request._meta)?.tool_params);
  const tool = /to run tool "([^"]+)"\?$/.exec(message)?.[1];
  const summary = server === "node_repl" ? "Use the browser?"
    : server === "computer-use" ? `Control an app on this computer?${tool ? ` (${tool.replaceAll("_", " ")})` : ""}`
      : tool && server === "sofia_app" ? `Let Sofia use its own app? (${tool.replaceAll("_", " ")})`
        : tool ? `Use ${tool} from ${server}?`
          : message || `Use ${server || "a connected tool"}?`;
  return { summary, detail, key: `${server}\n${message}` };
}
