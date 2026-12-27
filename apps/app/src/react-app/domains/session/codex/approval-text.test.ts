import { approvalText, readableCommand } from "./approval-text";

declare const describe: (name: string, run: () => void) => void;
declare const test: (name: string, run: () => void) => void;
declare const expect: (value: unknown) => { toBe: (value: unknown) => void; toEqual: (value: unknown) => void };

describe("approval text", () => {
  test("drops the shell around a plainly quoted command", () => {
    expect(readableCommand("/bin/zsh -lc 'bin/rails db:migrate'")).toBe("bin/rails db:migrate");
    expect(readableCommand('/bin/bash -lc "npm test"')).toBe("npm test");
    expect(readableCommand("/bin/zsh -lc ls")).toBe("ls");
  });

  test("shows the whole thing when unwrapping could mislead", () => {
    for (const command of ["/bin/zsh -lc 'echo 'x", '/bin/zsh -lc "echo $HOME"', "/bin/zsh -lc 'ls' && rm -rf x", "git push"]) {
      expect(readableCommand(command)).toBe(command);
    }
  });

  test("asks about a command, and falls back to the summary without one", () => {
    const base = { id: "1", workspaceId: "w", action: "codex.approval", summary: "Sofia needs approval: write a file\n{}", paths: [], createdAt: 0, actor: null };
    expect(approvalText({ ...base, command: "/bin/zsh -lc ls", reason: "List files" })).toEqual({ question: "Run this command?", reason: "List files", command: "ls", detail: [] });
    expect(approvalText(base)).toEqual({ question: "Sofia needs approval: write a file", detail: ["{}"] });
  });
});
