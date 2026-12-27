import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { terminalShellLaunch } from "./terminal-shell.mjs";

test("other shells start as login shells with nothing else changed", { skip: process.platform === "win32" }, async () => {
  const env = { HOME: "/home/a" };
  assert.deepEqual(await terminalShellLaunch({ shellPath: "/bin/bash", env, directory: "/nowhere" }), { args: ["-l"], env });
});

test("zsh keeps the user's own startup files and marks commands", { skip: !existsSync("/bin/zsh") }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "sofia-zsh-"));
  await writeFile(path.join(root, ".zshenv"), "export FROM_ENV=1\n");
  await writeFile(path.join(root, ".zprofile"), "export FROM_PROFILE=1\n");
  await writeFile(path.join(root, ".zshrc"), "export FROM_RC=1\nPS1='> '\n");
  const launch = await terminalShellLaunch({
    shellPath: "/bin/zsh",
    directory: path.join(root, "integration"),
    env: { HOME: root, PATH: "/usr/bin:/bin", TERM: "xterm-256color" },
  });
  const run = spawnSync("/bin/zsh", [...launch.args, "-i"], {
    env: launch.env,
    input: 'echo "$FROM_ENV$FROM_PROFILE$FROM_RC $ZDOTDIR $HISTFILE"\nfalse\nexit\n',
    encoding: "utf8",
  });
  assert.match(run.stdout, new RegExp(`111 ${root} ${root}/.zsh_history`));
  assert.ok(run.stdout.includes("\u001b]633;E;false\u0007\u001b]133;C\u0007"), JSON.stringify(run.stdout));
  assert.ok(run.stdout.includes("\u001b]133;D;1\u0007"));
});
