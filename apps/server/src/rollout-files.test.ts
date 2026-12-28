import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { zstdCompressSync } from "node:zlib";

import { adoptPaginatedRollout, existingRollout, rolloutThreadId } from "./rollout-files.js";
import { readRolloutLines } from "./rollout-lines.js";

const CHAT = "01a1795f-cf34-7922-be76-c351d383b2cf";
const PARENT = "01a13dd5-f7d3-7d22-857a-048a36fcb273";
const SEGMENT = "01a1688b-ef6c-7640-ac22-be5b20f1e34c";
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function homes() {
  const root = mkdtempSync(join(tmpdir(), "sofia-rollouts-"));
  roots.push(root);
  return { codex: join(root, "codex"), sofia: join(root, "sofia") };
}

function writeRollout(home: string, name: string, meta: Record<string, unknown>, compressed = true, folder = "sessions/2026/10/26"): string {
  const path = join(home, folder, `rollout-2026-10-26T19-01-24-${name}.jsonl`);
  mkdirSync(dirname(path), { recursive: true });
  const text = `${JSON.stringify({ type: "session_meta", payload: { history_mode: "paginated", ...meta } })}\n{"type":"event_msg","note":"é"}\n`;
  writeFileSync(compressed ? `${path}.zst` : path, compressed ? zstdCompressSync(Buffer.from(text)) : text);
  return path;
}

describe("Codex chat files", () => {
  test("a compressed chat is found under its recorded name and read line by line", async () => {
    const { codex } = homes();
    const recorded = writeRollout(codex, CHAT, {});
    expect(existingRollout(recorded)).toBe(`${recorded}.zst`);
    const lines: string[] = [];
    for await (const line of readRolloutLines(`${recorded}.zst`)) lines.push(line);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("é");
    for await (const line of readRolloutLines(`${recorded}.zst`)) { expect(line).toContain("session_meta"); break; }
  });

  test("the thread id is read from rewound files too", () => {
    expect(rolloutThreadId(`/x/rollout-2026-10-23T12-36-03-${PARENT}_${SEGMENT}.jsonl.zst`)).toBe(PARENT);
    expect(rolloutThreadId("rollout-2026-10-23T12-36-03-legacy_id.jsonl")).toBe("legacy_id");
    expect(rolloutThreadId("notes.jsonl")).toBeNull();
  });

  test("adopting brings the chat and everything it builds on, and leaves the original alone", async () => {
    const { codex, sofia } = homes();
    const chat = writeRollout(codex, CHAT, { history_base: { thread_id: PARENT } });
    writeRollout(codex, `${PARENT}_${SEGMENT}`, { history_base: { thread_id: PARENT } }, true, "archived_sessions");
    writeRollout(codex, PARENT, {}, false);
    writeRollout(codex, "01a1ffff-0000-7000-8000-000000000000", {});
    const before = readFileSync(`${chat}.zst`);
    const adopted = await adoptPaginatedRollout(chat, sofia);
    expect(adopted).toBe(`${chat.replace(codex, sofia)}.zst`);
    expect(readdirSync(join(sofia, "sessions/2026/10/26")).sort()).toHaveLength(2);
    expect(readdirSync(join(sofia, "archived_sessions"))).toHaveLength(1);
    expect(readFileSync(`${chat}.zst`).equals(before)).toBe(true);
  });

  test("a chat already continued here is never overwritten", async () => {
    const { codex, sofia } = homes();
    const chat = writeRollout(codex, CHAT, {});
    const local = writeRollout(sofia, CHAT, { continued: true }, false);
    expect(await adoptPaginatedRollout(chat, sofia)).toBe(local);
    expect(readFileSync(local, "utf8")).toContain("continued");
    expect(existsSync(`${local}.zst`)).toBe(false);
  });

  test("older history is left to the engine, and a missing file says so", async () => {
    const { codex, sofia } = homes();
    expect(await adoptPaginatedRollout(writeRollout(codex, CHAT, { history_mode: "legacy" }), sofia)).toBeNull();
    await expect(adoptPaginatedRollout(join(codex, "sessions/gone.jsonl"), sofia)).rejects.toThrow("no rollout found");
  });
});
