/** What is unfinished in a project, for suggesting what to do next. */
import path from "node:path";

import { createGitRun, discoverRepositories } from "./git-changes.js";

export type RepositoryState = {
  /** Folder name, to tell repositories in one workspace apart. */
  name: string;
  branch: string | null;
  changedFiles: number;
  conflicts: number;
  /** Commits not on the upstream branch yet; null when there is no upstream. */
  unpushed: number | null;
};

const MAX_REPOSITORIES = 8;

export function parseRepositoryState(name: string, status: string): RepositoryState {
  const state: RepositoryState = { name, branch: null, changedFiles: 0, conflicts: 0, unpushed: null };
  for (const line of status.split("\n")) {
    if (line.startsWith("# branch.head ")) {
      const branch = line.slice("# branch.head ".length).trim();
      state.branch = branch === "(detached)" ? null : branch;
    } else if (line.startsWith("# branch.ab ")) {
      state.unpushed = Number(/\+(\d+)/.exec(line)?.[1] ?? 0);
    } else if (/^[12u?] /.test(line)) {
      state.changedFiles += 1;
      if (line.startsWith("u ")) state.conflicts += 1;
    }
  }
  return state;
}

export async function readProjectState(root: string): Promise<RepositoryState[]> {
  const repositories = (await discoverRepositories(root)).slice(0, MAX_REPOSITORIES);
  const states = await Promise.all(repositories.map(async (directory) => {
    const result = await createGitRun(directory)(["status", "--porcelain=v2", "--branch"]);
    return result.code === 0 ? parseRepositoryState(path.basename(directory), result.stdout) : null;
  }));
  return states.filter((state) => state !== null);
}
