/** Requests from places that do not know the project: the chat, the shortcut. */
export const TERMINAL_EVENT = "sofia:terminal";
export type TerminalRequest = { type: "toggle" } | { type: "new" } | { type: "run"; command: string };

export function requestTerminal(request: TerminalRequest) {
  window.dispatchEvent(new CustomEvent<TerminalRequest>(TERMINAL_EVENT, { detail: request }));
}

/** Whether this window can run a shell at all. */
export function canRunInTerminal(): boolean {
  return typeof window !== "undefined" && Boolean(window.__SOFIA_ELECTRON__?.terminal?.create);
}

/** A copied session shows its prompts; only what follows them is the command. */
export function commandFromCodeBlock(code: string): string {
  const lines = code.trim().split("\n");
  const prompted = lines.filter((line) => /^\s*[$%] /.test(line));
  return (prompted.length > 0 ? prompted.map((line) => line.replace(/^\s*[$%] /, "")) : lines).join("\n");
}
