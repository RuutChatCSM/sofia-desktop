import { expect, test } from "bun:test";

import { parseRepositoryState } from "./project-state.js";

test("reads branch, changes, conflicts and unpushed commits", () => {
  const status = [
    "# branch.oid abc", "# branch.head feat/x", "# branch.upstream origin/feat/x", "# branch.ab +2 -1",
    "1 .M N... 100644 100644 100644 a a slug.js", "u UU N... 1 2 3 4 a b c both.ts", "? new.ts", "",
  ].join("\n");
  expect(parseRepositoryState("app", status)).toEqual({ name: "app", branch: "feat/x", changedFiles: 3, conflicts: 1, unpushed: 2 });
  expect(parseRepositoryState("app", "# branch.oid abc\n# branch.head (detached)\n")).toEqual({ name: "app", branch: null, changedFiles: 0, conflicts: 0, unpushed: null });
});
