import { File } from "lucide-react";

import { fileLabel, shortGroup, visibleMenuItems, type ComposerMenuItem } from "./composer-menu-items";

declare const describe: (name: string, run: () => void) => void;
declare const test: (name: string, run: () => void) => void;
declare const expect: (value: unknown) => { toEqual: (expected: unknown) => void };

const row = (title: string, extra: Partial<ComposerMenuItem> = {}): ComposerMenuItem =>
  ({ id: title, group: "Skills", title, icon: File, run: () => {}, ...extra }) as ComposerMenuItem;
const titles = (items: ComposerMenuItem[]) => items.map((item) => item.title);

describe("composer menu rows", () => {
  test("a long group is cut short, but searching reaches all of it", () => {
    const items = shortGroup(["alpha", "beta", "gamma", "delta"].map((name) => row(name)), 2, { title: "All skills", icon: File });
    expect(titles(visibleMenuItems(items, ""))).toEqual(["alpha", "beta", "All skills"]);
    expect(titles(visibleMenuItems(items, "delta"))).toEqual(["delta"]);
  });
  test("a group is not cut to hide a single row", () => {
    expect(titles(shortGroup([row("a"), row("b"), row("c")], 2, { title: "All", icon: File }))).toEqual(["a", "b", "c"]);
  });
  test("a name beats a mention of the word", () => {
    const items = [row("Explain", { detail: "Understand a plan" }), row("Plan", { detail: "Agree first" })];
    expect(titles(visibleMenuItems(items, "plan"))[0]).toEqual("Plan");
  });
  test("other words find a row", () => {
    expect(titles(visibleMenuItems([row("Thinking", { keywords: "reasoning effort" })], "reason"))).toEqual(["Thinking"]);
  });
  test("a path reads as a name and a place", () => {
    expect(fileLabel("src/app/main.ts")).toEqual({ title: "main.ts", detail: "src/app" });
    expect(fileLabel("docs/")).toEqual({ title: "docs" });
  });
});
