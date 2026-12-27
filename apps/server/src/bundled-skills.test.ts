import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { BUNDLED_SKILLS, bundledSkillRoots } from "./bundled-skills.js";

test("the document skills are found, each as its own root", () => {
  const roots = bundledSkillRoots();
  expect(roots.map((root) => root.split("/").pop())).toEqual([...BUNDLED_SKILLS]);
});

test("a build without them offers none", () => {
  expect(bundledSkillRoots(["/nowhere"])).toEqual([]);
});

test("the desktop app packages every one", () => {
  const config = readFileSync(join(import.meta.dir, "../../desktop/electron-builder.base.yml"), "utf8");
  for (const skill of BUNDLED_SKILLS) expect(config).toContain(`${skill}/**`);
});
