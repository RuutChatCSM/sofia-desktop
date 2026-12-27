import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";

import { TurnChangeTracker, TurnUndoConflictError } from "./turn-changes.js";

const roots: string[] = [];
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true });
});

/** A repository where one turn edited a.txt, added new.txt and deleted gone.txt. */
async function repositoryAfterTurn() {
  const root = await mkdtemp(join(tmpdir(), "sofia-undo-test-"));
  roots.push(root);
  const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8" });
  const lines = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`);
  git("init", "-q");
  await writeFile(join(root, "a.txt"), `${lines.join("\n")}\n`);
  await writeFile(join(root, "gone.txt"), "old\n");
  git("add", ".");
  git("commit", "-qm", "base");
  // The user's own uncommitted edit, made before the turn.
  await writeFile(join(root, "a.txt"), `${["mine", ...lines.slice(1)].join("\n")}\n`);
  const tracker = new TurnChangeTracker(null);
  await tracker.beginTurn("s", root);
  await writeFile(join(root, "a.txt"), `${["mine", ...lines.slice(1, 29), "sofia"].join("\n")}\n`);
  await writeFile(join(root, "new.txt"), "new\n");
  await rm(join(root, "gone.txt"));
  await tracker.finalizeTurn("s", "t");
  return { root, tracker, git, read: (name: string) => readFile(join(root, name), "utf8") };
}

describe("undo", () => {
  test("takes back the turn, keeps the user's own edit, and can be redone", async () => {
    const { root, tracker, git, read } = await repositoryAfterTurn();
    expect(await tracker.undo("s", "t")).toEqual({ files: 3 });
    expect(await read("a.txt")).toStartWith("mine\n");
    expect(await read("a.txt")).toEndWith("line 30\n");
    expect(existsSync(join(root, "new.txt"))).toBe(false);
    expect(await read("gone.txt")).toBe("old\n");
    expect(git("diff", "--cached", "--name-only")).toBe("");

    await tracker.undo("s", "t", { redo: true });
    expect(await read("a.txt")).toEndWith("sofia\n");
    expect(await read("new.txt")).toBe("new\n");
    expect(existsSync(join(root, "gone.txt"))).toBe(false);
  });

  test("takes back one file and leaves the rest of the turn", async () => {
    const { root, tracker, read } = await repositoryAfterTurn();
    expect(await tracker.undo("s", "t", { path: "new.txt" })).toEqual({ files: 1 });
    expect(existsSync(join(root, "new.txt"))).toBe(false);
    expect(await read("a.txt")).toEndWith("sofia\n");
    await expect(tracker.undo("s", "t", { path: "nope.txt" })).rejects.toThrow("on its own");
  });

  test("changes nothing when any file was edited since", async () => {
    const { root, tracker, read } = await repositoryAfterTurn();
    await writeFile(join(root, "new.txt"), "edited later\n");
    const before = await read("a.txt");
    await expect(tracker.undo("s", "t")).rejects.toBeInstanceOf(TurnUndoConflictError);
    expect(await read("a.txt")).toBe(before);
    expect(await read("new.txt")).toBe("edited later\n");
    expect(existsSync(join(root, "gone.txt"))).toBe(false);
  });

  test("refuses a turn it has no record of", async () => {
    await expect(new TurnChangeTracker(null).undo("s", "missing")).rejects.toThrow("no record");
  });
});

describe("commit", () => {
  test("commits only the turn's files and leaves other staged work staged", async () => {
    const { root, tracker, git } = await repositoryAfterTurn();
    git("config", "user.name", "t");
    git("config", "user.email", "t@example.com");
    await writeFile(join(root, "unrelated.txt"), "mine\n");
    git("add", "unrelated.txt");
    const result = await tracker.commit("s", "t", "Sofia's work");
    expect(result.files).toBe(3);
    expect(git("log", "-1", "--format=%h %s").trim()).toBe(`${result.commit} Sofia's work`);
    expect(git("show", "--name-status", "--format=", "HEAD").trim().split("\n").sort()).toEqual(["A\tnew.txt", "D\tgone.txt", "M\ta.txt"]);
    expect(git("status", "--porcelain").trim()).toBe("A  unrelated.txt");
    await expect(tracker.commit("s", "t", "again")).rejects.toThrow("nothing left to commit");
  });

  test("reports why a hook refused, and commits nothing", async () => {
    const { root, tracker, git } = await repositoryAfterTurn();
    git("config", "user.name", "t");
    git("config", "user.email", "t@example.com");
    await writeFile(join(root, ".git/hooks/pre-commit"), "#!/bin/sh\necho 'lint failed' >&2\nexit 1\n", { mode: 0o755 });
    await expect(tracker.commit("s", "t", "x")).rejects.toThrow("lint failed");
    expect(git("log", "--oneline").trim().split("\n")).toHaveLength(1);
  });
});
