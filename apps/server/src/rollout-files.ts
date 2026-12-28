import { constants, existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";

import { sofiaHomeForRollout } from "./rollout-image-blobs.js";
import { readRolloutLines } from "./rollout-lines.js";

const COMPRESSED = ".zst";
const plainPath = (path: string): string => path.endsWith(COMPRESSED) ? path.slice(0, -COMPRESSED.length) : path;

/**
 * The file that holds a rollout right now. Codex compresses idle rollouts to
 * `.jsonl.zst` but keeps recording the `.jsonl` name, and expands them again
 * when they are resumed, so a recorded path may be either.
 */
export function existingRollout(path: string | null | undefined): string | null {
  if (!path) return null;
  const plain = plainPath(path);
  return [plain, `${plain}${COMPRESSED}`].find((candidate) => existsSync(candidate)) ?? null;
}

export const isCompressedRollout = (path: string): boolean => path.endsWith(COMPRESSED);

/** `rollout-<time>-<thread>[_<segment>].jsonl[.zst]` → the thread it belongs to. */
export function rolloutThreadId(path: string): string | null {
  return /^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-(.+?)(?:_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?\.jsonl(?:\.zst)?$/.exec(basename(path))?.[1] ?? null;
}

type RolloutHead = { paginated: boolean; baseThreadId: string | null };

async function readHead(path: string): Promise<RolloutHead> {
  for await (const line of readRolloutLines(path)) {
    const meta = (JSON.parse(line) as { payload?: { history_mode?: unknown; history_base?: { thread_id?: unknown } | null } }).payload;
    const base = meta?.history_base?.thread_id;
    return { paginated: meta?.history_mode === "paginated", baseThreadId: typeof base === "string" ? base : null };
  }
  return { paginated: false, baseThreadId: null };
}

/**
 * Bring a Codex chat into the Sofia home so the engine can continue it.
 *
 * The engine finds paginated history by thread id inside its own home, so it
 * cannot fork one from a path elsewhere. Copying keeps the thread id and never
 * touches the original. A forked or rewound chat continues an earlier file, so
 * every file it builds on comes along. Files already here are left alone: they
 * hold what was said in Sofia since.
 *
 * Returns the local path, or null for older history the engine can fork itself.
 */
export async function adoptPaginatedRollout(source: string, sofiaHome: string): Promise<string | null> {
  const file = existingRollout(source);
  if (!file) throw new Error("no rollout found: the original chat file is gone");
  if (!(await readHead(file)).paginated) return null;
  const sourceHome = sofiaHomeForRollout(file);
  const threadId = rolloutThreadId(file);
  if (!sourceHome || !threadId) return null;

  const filesByThread = new Map<string, string[]>();
  for (const folder of ["sessions", "archived_sessions"]) {
    const root = join(sourceHome, folder);
    for (const entry of await readdir(root, { recursive: true, encoding: "utf8" }).catch(() => [])) {
      const id = rolloutThreadId(entry);
      if (id) filesByThread.set(id, [...filesByThread.get(id) ?? [], join(root, entry)]);
    }
  }
  const needed = new Set<string>();
  const waiting = [threadId];
  const visited = new Set<string>();
  for (let id = waiting.pop(); id; id = waiting.pop()) {
    if (visited.has(id)) continue;
    visited.add(id);
    for (const path of filesByThread.get(id) ?? []) {
      needed.add(path);
      const { baseThreadId } = await readHead(path);
      if (baseThreadId) waiting.push(baseThreadId);
    }
  }
  // The chat itself goes last: an interrupted copy is then simply done again.
  needed.delete(file);
  for (const path of [...needed, file]) {
    const target = join(sofiaHome, relative(sourceHome, path));
    if (existingRollout(target)) continue;
    await mkdir(dirname(target), { recursive: true });
    const partial = `${target}.importing`;
    try {
      await copyFile(path, partial, constants.COPYFILE_FICLONE);
      await rename(partial, target);
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
  }
  return existingRollout(join(sofiaHome, relative(sourceHome, file)));
}
