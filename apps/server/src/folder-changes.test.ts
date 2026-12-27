import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "bun:test";

import { diffFolder, snapshotFolder } from "./folder-changes.js";
import { TurnChangeTracker } from "./turn-changes.js";

const roots: string[] = [];
afterEach(async () => { while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true }); });
async function folder() {
  const root = await mkdtemp(join(tmpdir(), "sofia-folder-"));
  roots.push(root);
  return root;
}

test("a turn in a folder without git records its new, changed and removed files", async () => {
  const root = await folder();
  await writeFile(join(root, "sales.csv"), "a");
  await writeFile(join(root, "old.txt"), "a");
  const tracker = new TurnChangeTracker(null);
  await tracker.beginTurn("s", root);
  await mkdir(join(root, "for the meeting"));
  await writeFile(join(root, "for the meeting", "deck.pptx"), "deck");
  await writeFile(join(root, "for the meeting", "~$deck.pptx"), "lock");
  await writeFile(join(root, ".hidden"), "x");
  await writeFile(join(root, "sales.csv"), "longer");
  await rm(join(root, "old.txt"));
  const record = await tracker.finalizeTurn("s", "t");
  expect(record.folder).toEqual({ root, files: [
    { path: "for the meeting/deck.pptx", status: "added" },
    { path: "old.txt", status: "deleted" },
    { path: "sales.csv", status: "modified" },
  ] });
  // Names and times are not enough to put anything back.
  await expect(tracker.undo("s", "t")).rejects.toThrow("not recorded in enough detail");
});

test("a turn that changed nothing records no files", async () => {
  const root = await folder();
  const tracker = new TurnChangeTracker(null);
  await tracker.beginTurn("s", root);
  expect((await tracker.finalizeTurn("s", "t")).folder).toBeUndefined();
});

test("a folder too large to compare, and the home folder, are left alone", async () => {
  const root = await folder();
  for (const name of ["a", "b", "c"]) await writeFile(join(root, name), "");
  expect(await snapshotFolder(root, 2)).toBeNull();
  expect(await snapshotFolder(homedir())).toBeNull();
  expect(diffFolder(new Map([["a", "1"]]), new Map([["a", "1"]]))).toEqual([]);
});
