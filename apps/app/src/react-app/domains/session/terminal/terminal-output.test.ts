import { commandFromCodeBlock } from "./terminal-request";
import { failureAsPrompt, isFailure, localServerUrl, outputAsPrompt, projectScripts, tail } from "./terminal-output";

declare const describe: (name: string, run: () => void) => void;
declare const test: (name: string, run: () => void) => void;
declare const expect: (value: unknown) => { toBe: (value: unknown) => void; toEqual: (value: unknown) => void; toContain: (value: unknown) => void };

describe("terminal output", () => {
  test("finds the server a dev command printed, through its colours", () => {
    expect(localServerUrl("  \u001b[32m➜\u001b[39m  Local:   \u001b[36mhttp://localhost:\u001b[1m5173\u001b[22m/\u001b[39m\r\n")).toBe("http://localhost:5173/");
    expect(localServerUrl("Listening on http://0.0.0.0:3000.")).toBe("http://localhost:3000");
    expect(localServerUrl("see https://example.com")).toBe(null);
  });

  test("runs what follows the prompts in a copied session", () => {
    expect(commandFromCodeBlock("$ npm i\nadded 3 packages\n$ npm test\n")).toBe("npm i\nnpm test");
    expect(commandFromCodeBlock("npm i\nnpm test\n")).toBe("npm i\nnpm test");
  });

  test("a stopped command is not a failed one", () => {
    expect([0, 1, 2, 130, 143, null].map(isFailure)).toEqual([false, true, true, false, false, false]);
  });

  test("shares the end of long output and says what is missing", () => {
    const text = tail(Array.from({ length: 100 }, (_, index) => `line ${index}`).join("\n"), 10);
    expect(text.split("\n").length).toBe(11);
    expect(text).toContain("[90 earlier lines left out]");
    expect(text).toContain("line 99");
  });

  test("output cannot close its own code block", () => {
    expect(outputAsPrompt("cat a.md", "```js\nx\n```")).toContain("````\n```js");
    expect(failureAsPrompt("npm test", 1, "")).toContain("`npm test` failed in my terminal with exit code 1");
  });

  test("offers project scripts, common ones first, without lifecycle hooks", () => {
    const text = JSON.stringify({ scripts: { lint: "x", postinstall: "x", test: "x", dev: "x", "odd; rm": "x" } });
    expect(projectScripts(text, "pnpm").map((script) => script.command)).toEqual(["pnpm run dev", "pnpm run test", "pnpm run lint"]);
    expect(projectScripts("not json", "npm")).toEqual([]);
  });
});
