import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";

import { TaskUsageReader, tokenCost, usageCost } from "./task-usage.js";

const line = (type: string, payload: unknown) => `${JSON.stringify({ type, payload })}\n`;
const step = (total: number, last: { input: number; cached?: number; output: number }) => line("event_msg", {
  type: "token_count",
  info: {
    total_token_usage: { total_tokens: total },
    last_token_usage: { input_tokens: last.input, cached_input_tokens: last.cached ?? 0, output_tokens: last.output, total_tokens: last.input + last.output },
    model_context_window: 1000,
  },
});

test("adds up a task across models and reads only what is new", async () => {
  const root = await mkdtemp(join(tmpdir(), "task-usage-"));
  try {
    const path = join(root, "rollout.jsonl");
    await writeFile(path, line("session_meta", { model_provider: "a" }) + line("turn_context", { model: "one" })
      + step(110, { input: 100, output: 10 })
      // Reported twice: the second is not another step.
      + step(110, { input: 100, output: 10 }));
    const reader = new TaskUsageReader();
    expect(await reader.read(path)).toMatchObject({ contextTokens: 110, contextWindow: 1000, totalTokens: 110 });
    const next = line("turn_context", { model: "two" }) + step(330, { input: 200, cached: 150, output: 20 });
    // A line still being written waits for its end.
    await appendFile(path, next.slice(0, -20));
    expect((await reader.read(path))?.totalTokens).toBe(110);
    await appendFile(path, next.slice(-20));
    const usage = await reader.read(path);
    expect(usage?.contextTokens).toBe(220);
    expect(usage?.totalTokens).toBe(330);
    expect(usage?.models).toEqual([
      { provider: "a", model: "one", tokens: { input: 100, cached: 0, cacheWrite: 0, output: 10 } },
      { provider: "a", model: "two", tokens: { input: 200, cached: 150, cacheWrite: 0, output: 20 } },
    ]);
    expect(await reader.read(join(root, "missing.jsonl"))).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("cached tokens are charged once, and an unknown price gives no total", async () => {
  const price = { input: 2, output: 10, cacheRead: 0.5 };
  expect(tokenCost({ input: 1_000_000, cached: 600_000, cacheWrite: 0, output: 100_000 }, price)).toBeCloseTo(0.8 + 0.3 + 1);
  const models = ["known", "other"].map((model) => ({ provider: "a", model, tokens: { input: 1_000_000, cached: 0, cacheWrite: 0, output: 0 } }));
  const priceOf = async (_provider: string, model: string) => model === "known" ? price : null;
  expect(await usageCost({ models: models.slice(0, 1) }, priceOf)).toBeCloseTo(2);
  expect(await usageCost({ models }, priceOf)).toBeNull();
});
