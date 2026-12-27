/**
 * How full a task's context is, and what the task has used so far.
 *
 * Read from the engine's own record of the task, so it is right for tasks
 * opened after a restart and for ones that switched model halfway. Records only
 * grow, so each read continues where the last one stopped.
 */
import { open } from "node:fs/promises";

export type TokenPrice = {
  /** US dollars per million tokens. */
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
};

export type TokenCounts = { input: number; cached: number; cacheWrite: number; output: number };

export type TaskUsage = {
  /** Tokens the model saw on its latest step: what fills the context window. */
  contextTokens: number;
  contextWindow: number | null;
  totalTokens: number;
  /** Tokens per provider and model, since each has its own price. */
  models: { provider: string; model: string; tokens: TokenCounts }[];
};

type Progress = {
  offset: number;
  rest: Buffer;
  provider: string;
  model: string;
  total: number;
  contextTokens: number;
  contextWindow: number | null;
  models: Map<string, { provider: string; model: string; tokens: TokenCounts }>;
};

const CHUNK_BYTES = 4 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function newProgress(): Progress {
  return { offset: 0, rest: Buffer.alloc(0), provider: "", model: "", total: 0, contextTokens: 0, contextWindow: null, models: new Map() };
}

function readLine(progress: Progress, line: string): void {
  // Most lines are messages and tool output; parsing them all would be waste.
  if (!line.includes('"token_count"') && !line.includes('"turn_context"') && !line.includes('"session_meta"')) return;
  let entry: unknown;
  try { entry = JSON.parse(line); } catch { return; }
  if (!isRecord(entry) || !isRecord(entry.payload)) return;
  const { payload } = entry;
  if (entry.type === "session_meta" || entry.type === "turn_context") {
    const provider = payload.model_provider ?? payload.model_provider_id;
    if (typeof provider === "string") progress.provider = provider;
    if (typeof payload.model === "string") progress.model = payload.model;
    return;
  }
  if (entry.type !== "event_msg" || payload.type !== "token_count" || !isRecord(payload.info)) return;
  const { last_token_usage: last, total_token_usage: total, model_context_window: window } = payload.info;
  if (!isRecord(last)) return;
  progress.contextTokens = count(last.total_tokens);
  if (count(window)) progress.contextWindow = count(window);
  // The same step is reported again when only limits changed.
  const running = isRecord(total) ? count(total.total_tokens) : 0;
  if (running === progress.total) return;
  progress.total = running;
  const key = `${progress.provider}\n${progress.model}`;
  const used = progress.models.get(key) ?? { provider: progress.provider, model: progress.model, tokens: { input: 0, cached: 0, cacheWrite: 0, output: 0 } };
  used.tokens.input += count(last.input_tokens);
  used.tokens.cached += count(last.cached_input_tokens);
  used.tokens.cacheWrite += count(last.cache_write_input_tokens);
  used.tokens.output += count(last.output_tokens);
  progress.models.set(key, used);
}

export class TaskUsageReader {
  private readonly progress = new Map<string, Progress>();
  private readonly reading = new Map<string, Promise<TaskUsage | null>>();

  read(path: string): Promise<TaskUsage | null> {
    const running = this.reading.get(path);
    if (running) return running;
    const next = this.advance(path).finally(() => this.reading.delete(path));
    this.reading.set(path, next);
    return next;
  }

  private async advance(path: string): Promise<TaskUsage | null> {
    const file = await open(path, "r").catch(() => null);
    if (!file) return null;
    try {
      const { size } = await file.stat();
      let progress = this.progress.get(path);
      if (!progress || size < progress.offset) progress = newProgress();
      this.progress.set(path, progress);
      const chunk = Buffer.alloc(Math.min(CHUNK_BYTES, Math.max(0, size - progress.offset)));
      while (progress.offset < size) {
        const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, size - progress.offset), progress.offset);
        if (bytesRead === 0) break;
        progress.offset += bytesRead;
        const data = Buffer.concat([progress.rest, chunk.subarray(0, bytesRead)]);
        const end = data.lastIndexOf(10);
        progress.rest = Buffer.from(data.subarray(end + 1));
        if (end >= 0) for (const line of data.toString("utf8", 0, end).split("\n")) readLine(progress, line);
      }
      if (progress.models.size === 0) return null;
      const models = [...progress.models.values()].map((entry) => ({ ...entry, tokens: { ...entry.tokens } }));
      return {
        contextTokens: progress.contextTokens,
        contextWindow: progress.contextWindow,
        totalTokens: models.reduce((sum, { tokens }) => sum + tokens.input + tokens.output, 0),
        models,
      };
    } finally {
      await file.close();
    }
  }
}

/** What these tokens cost at list price. Cached tokens are part of the input count. */
export function tokenCost(tokens: TokenCounts, price: TokenPrice): number {
  const cached = Math.min(tokens.cached, tokens.input);
  const written = Math.min(tokens.cacheWrite, tokens.input - cached);
  const fresh = tokens.input - cached - written;
  return (fresh * price.input + cached * (price.cacheRead ?? price.input) + written * (price.cacheWrite ?? price.input) + tokens.output * price.output) / 1_000_000;
}

/** Null when any model used has no known price: a partial sum would read as the whole. */
export async function usageCost(
  usage: Pick<TaskUsage, "models">,
  priceOf: (provider: string, model: string) => Promise<TokenPrice | null>,
): Promise<number | null> {
  let cost = 0;
  for (const { provider, model, tokens } of usage.models) {
    const price = await priceOf(provider, model);
    if (!price) return null;
    cost += tokenCost(tokens, price);
  }
  return cost;
}
