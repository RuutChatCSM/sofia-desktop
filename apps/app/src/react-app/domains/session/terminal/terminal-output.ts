/** What a terminal's output means: pure text handling, no DOM. */

const ANSI = /\u001b(?:\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/g;
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?(?:\/[^\s"'<>)\]]*)?/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

/** The last local server address printed in a chunk, as something a browser can open. */
export function localServerUrl(chunk: string): string | null {
  const found = chunk.replace(ANSI, "").match(LOCAL_URL)?.at(-1);
  return found ? found.replace(/\/\/(?:0\.0\.0\.0|\[::1?\])/, "//localhost").replace(/[.,;:]+$/, "") : null;
}

/** Long enough to hold a stack trace, short enough to read in a message. */
export const MAX_SHARED_LINES = 80;

export function tail(text: string, lines = MAX_SHARED_LINES): string {
  const all = text.replace(/\s+$/, "").split("\n");
  return all.length > lines ? `[${all.length - lines} earlier lines left out]\n${all.slice(-lines).join("\n")}` : all.join("\n");
}

function fenced(text: string): string {
  // A fence longer than any run of backticks inside it cannot be closed early.
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

export function outputAsPrompt(command: string | null, output: string): string {
  return `${command ? `Output of \`${command}\` in my terminal:` : "From my terminal:"}\n${fenced(tail(output))}\n`;
}

export function failureAsPrompt(command: string, exitCode: number, output: string): string {
  const text = output.trim() ? `\n${fenced(tail(output))}\n` : "\n";
  return `\`${command}\` failed in my terminal with exit code ${exitCode}. Find out why and fix it, then run it again to check.${text}`;
}

/** Ctrl-C and a closed pipe end a command without anything being wrong. */
export function isFailure(exitCode: number | null): boolean {
  return exitCode !== null && ![0, 130, 141, 143].includes(exitCode);
}

/** The scripts a project offers, most useful first. */
export function projectScripts(packageJson: string, runner: string): { name: string; command: string }[] {
  let scripts: unknown;
  try {
    scripts = (JSON.parse(packageJson) as { scripts?: unknown }).scripts;
  } catch {
    return [];
  }
  if (!scripts || typeof scripts !== "object") return [];
  const order = ["dev", "start", "test", "build", "lint", "typecheck"];
  const rank = (name: string) => { const index = order.indexOf(name); return index < 0 ? order.length : index; };
  return Object.keys(scripts)
    .filter((name) => /^[\w:.-]+$/.test(name) && !/^(pre|post)(install|dev|start|test|build|publish)|^prepare$/.test(name))
    .sort((left, right) => rank(left) - rank(right))
    .slice(0, 8)
    .map((name) => ({ name, command: `${runner} run ${name}` }));
}
