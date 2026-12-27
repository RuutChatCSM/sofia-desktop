import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * What changed in a folder git knows nothing about, which is most folders of
 * documents. Names, sizes and times only: enough to say which files are new or
 * different, never enough to undo.
 */
export type FolderSnapshot = Map<string, string>;
export type FolderFileChange = { path: string; status: "added" | "modified" | "deleted" };

const SKIPPED = new Set(["node_modules", "Library", "__pycache__", "venv", "dist", "build", "target"]);
const MAX_ENTRIES = 8_000;
const MAX_DEPTH = 6;

/** Null when the folder is too large to compare, or is the whole home folder. */
export async function snapshotFolder(root: string, limit = MAX_ENTRIES): Promise<FolderSnapshot | null> {
  if ([resolve(homedir()), "/"].includes(resolve(root))) return null;
  const snapshot: FolderSnapshot = new Map();
  let seen = 0;
  let level = [""];
  for (let depth = 0; level.length > 0 && depth <= MAX_DEPTH; depth += 1) {
    const next: string[] = [];
    for (const directory of level) {
      const entries = await readdir(join(root, directory), { withFileTypes: true }).catch(() => []);
      seen += entries.length;
      if (seen > limit) return null;
      await Promise.all(entries.map(async (entry) => {
        // Hidden files, and the lock files Office leaves beside an open document.
        if (entry.name.startsWith(".") || entry.name.startsWith("~$")) return;
        const path = directory ? `${directory}/${entry.name}` : entry.name;
        if (entry.isDirectory()) { if (!SKIPPED.has(entry.name)) next.push(path); return; }
        if (!entry.isFile()) return;
        const info = await stat(join(root, path)).catch(() => null);
        if (info) snapshot.set(path, `${info.size}:${info.mtimeMs}`);
      }));
    }
    level = next;
  }
  return snapshot;
}

export function diffFolder(before: FolderSnapshot, after: FolderSnapshot): FolderFileChange[] {
  const changes: FolderFileChange[] = [];
  for (const [path, mark] of after) {
    const previous = before.get(path);
    if (previous !== mark) changes.push({ path, status: previous === undefined ? "added" : "modified" });
  }
  for (const path of before.keys()) if (!after.has(path)) changes.push({ path, status: "deleted" });
  return changes.sort((left, right) => left.path.localeCompare(right.path));
}
