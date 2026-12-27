import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diffFolder, snapshotFolder, type FolderFileChange, type FolderSnapshot } from "./folder-changes.js";
import { createGitRun, readTurnDeltaForRoot, snapshotWorkspaceTrees, type RepositoryBaseline, type RepositoryTurnDelta } from "./git-changes.js";

export type TurnChangeRecord = {
  sessionId: string;
  turnId: string;
  startedAt: number;
  finalizedAt: number;
  snapshot: { revision: null; files: []; repositories: RepositoryTurnDelta[] };
  unavailable?: string;
  /** What changed in a folder without git: which files, but not how. */
  folder?: { root: string; files: FolderFileChange[] };
};

/** The files no longer match what the turn left behind, so nothing was touched. */
export class TurnUndoConflictError extends Error {}

type Baseline = { root: string; startedAt: number; repositories: RepositoryBaseline[]; folder?: FolderSnapshot };

/** Captured before the engine can write; frozen before the next prompt can start. */
export class TurnChangeTracker {
  private baselines = new Map<string, Baseline>();
  private records = new Map<string, Map<string, TurnChangeRecord>>();

  constructor(private directory: string | null) {}

  async beginTurn(sessionId: string, root: string): Promise<void> {
    const startedAt = Date.now();
    // Do not leave an earlier baseline available if this capture fails.
    this.baselines.delete(sessionId);
    try {
      const repositories = await snapshotWorkspaceTrees(root);
      const folder = repositories.length ? null : await snapshotFolder(root);
      this.baselines.set(sessionId, { root, startedAt, repositories, ...(folder ? { folder } : {}) });
    } catch (error) {
      console.warn("[changes] baseline unavailable", sessionId, error);
    }
  }

  async finalizeTurn(sessionId: string, turnId: string): Promise<TurnChangeRecord> {
    const existing = this.records.get(sessionId)?.get(turnId);
    if (existing) return existing;
    const baseline = this.baselines.get(sessionId);
    this.baselines.delete(sessionId);
    const record: TurnChangeRecord = {
      sessionId, turnId, startedAt: baseline?.startedAt ?? Date.now(), finalizedAt: Date.now(),
      snapshot: { revision: null, files: [], repositories: [] },
    };
    try {
      if (!baseline?.repositories.length) {
        record.unavailable = "No repository baseline was captured.";
        const after = baseline?.folder ? await snapshotFolder(baseline.root) : null;
        const files = baseline?.folder && after ? diffFolder(baseline.folder, after) : [];
        if (baseline && files.length) record.folder = { root: baseline.root, files };
      }
      else {
        const delta = await readTurnDeltaForRoot(baseline.root, baseline.repositories, { includeHunks: true, includePatch: true });
        record.snapshot.repositories = delta.repositories;
      }
    } catch (error) {
      record.unavailable = error instanceof Error ? error.message : "Could not read turn changes.";
    }
    const records = this.records.get(sessionId) ?? new Map<string, TurnChangeRecord>();
    records.set(turnId, record);
    this.records.set(sessionId, records);
    if (this.directory) {
      try {
        const directory = join(this.directory, this.key(sessionId));
        await mkdir(directory, { recursive: true });
        const path = join(directory, `${this.key(turnId)}.json`);
        await writeFile(`${path}.tmp`, JSON.stringify(record), { mode: 0o600 });
        await rename(`${path}.tmp`, path);
      } catch (error) {
        console.warn("[changes] could not persist turn changes", sessionId, turnId, error);
      }
    }
    return record;
  }

  async list(sessionId: string): Promise<TurnChangeRecord[]> {
    const records = this.records.get(sessionId) ?? new Map<string, TurnChangeRecord>();
    if (this.directory) {
      const directory = join(this.directory, this.key(sessionId));
      for (const file of await readdir(directory).catch(() => [])) {
        if (!file.endsWith(".json")) continue;
        try {
          const value = JSON.parse(await readFile(join(directory, file), "utf8"));
          if (value.sessionId === sessionId && typeof value.turnId === "string" && Array.isArray(value.snapshot?.repositories)) {
            if (!records.has(value.turnId)) records.set(value.turnId, value);
          }
        } catch { /* A damaged record must not prevent opening the conversation. */ }
      }
    }
    this.records.set(sessionId, records);
    return [...records.values()].sort((a, b) => a.startedAt - b.startedAt);
  }

  /**
   * Reverse one turn's recorded patch in the working tree (or put it back).
   *
   * All or nothing: every repository is checked before any is written, and a
   * file edited since in the same place refuses the whole undo. Later work is
   * never overwritten, and the index and history are left alone.
   */
  async undo(sessionId: string, turnId: string, options: { redo?: boolean; path?: string } = {}): Promise<{ files: number }> {
    const record = (await this.list(sessionId)).find((entry) => entry.turnId === turnId);
    if (!record) throw new Error("There is no record of what this turn changed.");
    const { path } = options;
    const repositories = record.snapshot.repositories
      .map((repository) => path === undefined ? repository : { ...repository, files: repository.files.filter((file) => file.path === path) })
      .filter((repository) => repository.files.length > 0);
    if (path !== undefined && (repositories.length !== 1 || repositories[0]?.files[0]?.oldPath)) {
      throw new Error("This file can't be undone on its own. Undo the whole turn instead.");
    }
    if (record.unavailable || repositories.length === 0 || repositories.some((repository) => !repository.patch)) {
      throw new Error("This turn's changes were not recorded in enough detail to undo.");
    }
    const directory = await mkdtemp(join(tmpdir(), "sofia-undo-"));
    try {
      const steps = await Promise.all(repositories.map(async (repository, index) => {
        const patch = join(directory, `${index}.patch`);
        await writeFile(patch, repository.patch ?? "", { mode: 0o600 });
        const direction = [
          ...(options.redo ? [] : ["--reverse"]),
          // `--include` takes a pattern; a file name is not one.
          ...(path === undefined ? [] : [`--include=${path.replace(/[\\*?[\]]/g, "\\$&")}`]),
        ];
        return { run: createGitRun(repository.root), args: ["--whitespace=nowarn", ...direction, patch] };
      }));
      for (const step of steps) {
        if ((await step.run(["apply", "--check", ...step.args])).code !== 0) {
          throw new TurnUndoConflictError("These files have changed since, so nothing was undone.");
        }
      }
      for (const step of steps) {
        if ((await step.run(["apply", ...step.args])).code !== 0) throw new Error("Git could not apply the change.");
      }
      return { files: repositories.reduce((total, repository) => total + repository.files.length, 0) };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  /**
   * Commit the files one turn changed, and only those: anything else the user
   * has staged stays staged. Runs the repository's own hooks and identity.
   */
  async commit(sessionId: string, turnId: string, message: string): Promise<{ files: number; commit: string }> {
    const record = (await this.list(sessionId)).find((entry) => entry.turnId === turnId);
    const repositories = record?.snapshot.repositories.filter((repository) => repository.files.length > 0) ?? [];
    if (!record || record.unavailable || repositories.length === 0) throw new Error("There is no record of what this turn changed.");
    // One message cannot commit two histories atomically.
    if (repositories.length > 1) throw new Error("This turn changed more than one repository. Commit them separately.");
    const [{ root, files }] = repositories;
    const recorded = files.flatMap((file) => file.oldPath ? [file.oldPath, file.path] : [file.path]);
    const status = await gitOutput(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--", ...recorded]);
    const paths = status.split("\0").filter(Boolean).map((entry) => entry.slice(3));
    if (paths.length === 0) throw new Error("There is nothing left to commit from this turn.");
    // A new file is unknown to `commit -- <path>` until the index has heard of it.
    await gitOutput(root, ["add", "-A", "--", ...paths]);
    await gitOutput(root, ["commit", "-m", message, "--", ...paths]);
    return { files: paths.length, commit: (await gitOutput(root, ["rev-parse", "--short", "HEAD"])).trim() };
  }

  private key(id: string): string {
    return createHash("sha256").update(id).digest("hex");
  }
}

/** Git with its own explanation as the error; paths are names, never patterns. */
function gitOutput(root: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", ["-C", root, ...args], {
      timeout: 120_000,
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, GIT_LITERAL_PATHSPECS: "1", GIT_TERMINAL_PROMPT: "0" },
    }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim().split("\n").slice(-6).join("\n") || "Git could not finish."));
      else resolve(stdout);
    });
  });
}
