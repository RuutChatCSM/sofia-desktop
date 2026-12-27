import { contextFileName, taskAsContext } from "./task-context";

declare const describe: (name: string, run: () => void) => void;
declare const test: (name: string, run: () => void) => void;
declare const expect: (value: unknown) => { toBe: (value: unknown) => void; toContain: (value: unknown) => void; not: { toContain: (value: unknown) => void } };

const user = (text: string) => ({ item: { type: "userMessage", content: [{ type: "text", text }] } });
const sofia = (text: string) => ({ item: { type: "agentMessage", text } });

describe("a task as context", () => {
  test("keeps what was said and leaves the steps out", () => {
    const text = taskAsContext("Slugs", [user("Fix slug()"), { item: { type: "commandExecution", command: "npm test" } }, sofia("Fixed.")]);
    expect(text).toContain("## User\n\nFix slug()\n\n## Sofia\n\nFixed.");
    expect(text).not.toContain("npm test");
    expect(taskAsContext("Empty", [])).toBe(null);
  });

  test("drops the oldest messages first", () => {
    const text = taskAsContext("Long", [user("first ".repeat(9_000)), sofia("latest ".repeat(8_000))]);
    expect(text).toContain("Earlier messages left out");
    expect(text).toContain("latest");
    expect(text).not.toContain("first first");
  });

  test("names the file after the task", () => {
    expect(contextFileName('Fix "a/b": slug()')).toBe("Task - Fix a b slug.md");
  });
});
