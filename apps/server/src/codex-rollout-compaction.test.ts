import { expect, test } from "bun:test";

import { parseRolloutItems } from "./codex-rollout-items.js";

const line = (type: string, payload: Record<string, unknown>) => JSON.stringify({ type, payload });
const reply = (id: string, text: string) => line("response_item", { type: "message", role: "assistant", id, content: [{ type: "output_text", text }] });
const started = (turn_id: string) => line("event_msg", { type: "task_started", turn_id });
const types = (lines: string[]) => parseRolloutItems(lines.join("\n")).map(({ item }) => item.type === "agentMessage" ? item.text : item.type);

test("the summary a chat is compacted to is not shown as a reply", () => {
  expect(types([
    started("t1"), reply("a", "Hi!"),
    started("t2"), reply("b", "**Current State** done"),
    line("compacted", { message: "Another model produced this summary:\n**Current State** done" }),
  ])).toEqual(["Hi!", "contextCompaction"]);
});

test("a real reply just before a compaction stays", () => {
  expect(types([started("t1"), reply("a", "The tests pass."), line("compacted", { message: "Summary of earlier work" })]))
    .toEqual(["The tests pass.", "contextCompaction"]);
});
