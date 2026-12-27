import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type IMarker, type ITheme } from "@xterm/xterm";
import { create } from "zustand";

import { localServerUrl } from "./terminal-output";

/**
 * Terminals belong to a project and live here, outside React: closing the pane,
 * switching tasks or moving the terminal never touches a running program. The
 * view only borrows a terminal's element while it is on screen.
 */
export type TerminalPlacement = "panel" | "bottom";

export type TerminalCommand = { text: string; exitCode: number | null; running: boolean };

export type TerminalInfo = {
  id: string;
  workspaceId: string;
  cwd: string;
  status: "starting" | "running" | "exited" | "failed";
  exitCode: number | null;
  error: string | null;
  /** The last command the shell reported; null when the shell reports nothing. */
  command: TerminalCommand | null;
  /** A local server this terminal is running. */
  serverUrl: string | null;
};

type Runtime = {
  terminal: Terminal;
  fit: FitAddon;
  element: HTMLDivElement;
  ptyId: string | null;
  opened: boolean;
  outputStart: IMarker | null;
  outputEnd: IMarker | null;
  pendingCommand: string;
  firstOutput: (() => void) | null;
  onOpened: (() => void) | null;
};

type TerminalStore = {
  terminals: TerminalInfo[];
  activeByWorkspace: Record<string, string>;
  placement: TerminalPlacement;
  bottomOpen: boolean;
  setActive: (workspaceId: string, id: string) => void;
  setPlacement: (placement: TerminalPlacement) => void;
  setBottomOpen: (open: boolean) => void;
};

const PLACEMENT_KEY = "sofia:terminal-placement";
const runtimes = new Map<string, Runtime>();

function storedPlacement(): TerminalPlacement {
  try {
    return localStorage.getItem(PLACEMENT_KEY) === "bottom" ? "bottom" : "panel";
  } catch {
    return "panel";
  }
}

export const useTerminalStore = create<TerminalStore>((set) => ({
  terminals: [],
  activeByWorkspace: {},
  placement: storedPlacement(),
  bottomOpen: false,
  setActive: (workspaceId, id) => set((state) => ({ activeByWorkspace: { ...state.activeByWorkspace, [workspaceId]: id } })),
  setPlacement: (placement) => {
    try { localStorage.setItem(PLACEMENT_KEY, placement); } catch { /* still applies until restart */ }
    set({ placement });
  },
  setBottomOpen: (bottomOpen) => set({ bottomOpen }),
}));

function bridge() {
  const api = typeof window === "undefined" ? undefined : window.__SOFIA_ELECTRON__?.terminal;
  if (!api?.create || !api.write || !api.resize || !api.kill || !api.onData || !api.onExit) return null;
  return { create: api.create, write: api.write, resize: api.resize, kill: api.kill, onData: api.onData, onExit: api.onExit, foreground: api.foreground };
}

export function terminalAvailable(): boolean {
  return bridge() !== null;
}

function patch(id: string, change: Partial<TerminalInfo>) {
  useTerminalStore.setState((state) => ({
    terminals: state.terminals.map((entry) => entry.id === id ? { ...entry, ...change } : entry),
  }));
}

/** Terminal colours from the app's own, so it changes with the theme. */
export function terminalTheme(): ITheme {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) => style.getPropertyValue(`--studio-${name}`).trim();
  const background = color("panel");
  const channels = background.match(/[\da-f]{2}/gi)?.map((part) => parseInt(part, 16)) ?? [0, 0, 0];
  const dark = channels.reduce((sum, value) => sum + value, 0) < 384;
  const palette = dark
    ? { black: "#3a3d47", red: "#f58a99", green: "#62cf9f", yellow: "#f5b14c", blue: "#7fa7ff", magenta: "#c9a2ff", cyan: "#6fd3dd", white: "#d5d7de" }
    : { black: "#17181c", red: "#b32c43", green: "#0b7049", yellow: "#8f5204", blue: "#2f55cf", magenta: "#8338b8", cyan: "#0b6a78", white: "#696c77" };
  return {
    background,
    foreground: color("ink"),
    cursor: color("ink"),
    cursorAccent: background,
    selectionBackground: dark ? "#3b4470" : "#cfd6ff",
    ...palette,
    brightBlack: color("faint"),
    brightRed: palette.red,
    brightGreen: palette.green,
    brightYellow: palette.yellow,
    brightBlue: palette.blue,
    brightMagenta: palette.magenta,
    brightCyan: palette.cyan,
    brightWhite: color("ink"),
  };
}

let listening = false;
function listen() {
  const api = bridge();
  if (listening || !api) return;
  listening = true;
  const find = (ptyId: string) => [...runtimes].find(([, runtime]) => runtime.ptyId === ptyId);
  api.onData(({ terminalId, data }) => {
    const entry = find(terminalId);
    if (!entry) return;
    const [id, runtime] = entry;
    runtime.terminal.write(data);
    runtime.firstOutput?.();
    const url = localServerUrl(data);
    if (url) patch(id, { serverUrl: url });
  });
  api.onExit(({ terminalId, exitCode }) => {
    const entry = find(terminalId);
    if (!entry) return;
    entry[1].ptyId = null;
    patch(entry[0], { status: "exited", exitCode, serverUrl: null });
  });
  const retheme = () => {
    const theme = terminalTheme();
    for (const runtime of runtimes.values()) runtime.terminal.options.theme = theme;
  };
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
}

function createRuntime(id: string): Runtime {
  const element = document.createElement("div");
  element.className = "h-full w-full";
  const terminal = new Terminal({
    cursorBlink: true,
    fontFamily: "ui-monospace, 'SFMono-Regular', Menlo, 'Cascadia Code', 'Liberation Mono', monospace",
    fontSize: 12.5,
    lineHeight: 1.35,
    scrollback: 10_000,
    macOptionIsMeta: true,
    theme: terminalTheme(),
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  const runtime: Runtime = { terminal, fit, element, ptyId: null, opened: false, outputStart: null, outputEnd: null, pendingCommand: "", firstOutput: null, onOpened: null };

  terminal.onData((data) => {
    if (runtime.ptyId) void bridge()?.write(runtime.ptyId, data);
  });
  terminal.onResize(({ cols, rows }) => {
    if (runtime.ptyId) void bridge()?.resize(runtime.ptyId, cols, rows);
  });
  // The shell integration's marks: what ran, where its output starts and ends.
  terminal.parser.registerOscHandler(633, (data) => {
    if (data.startsWith("E;")) runtime.pendingCommand = data.slice(2).trim();
    return true;
  });
  terminal.parser.registerOscHandler(133, (data) => {
    const [kind, code] = data.split(";");
    if (kind === "C") {
      runtime.outputStart?.dispose();
      runtime.outputEnd?.dispose();
      runtime.outputStart = terminal.registerMarker(0) ?? null;
      runtime.outputEnd = null;
      patch(id, { command: { text: runtime.pendingCommand, exitCode: null, running: true }, serverUrl: null });
    } else if (kind === "D") {
      runtime.outputEnd = terminal.registerMarker(0) ?? null;
      patch(id, { command: { text: runtime.pendingCommand, exitCode: Number(code) || 0, running: false }, serverUrl: null });
    }
    return true;
  });
  return runtime;
}

async function start(id: string, cwd: string, command?: string) {
  const runtime = runtimes.get(id);
  const api = bridge();
  if (!runtime || !api) return;
  const ready = new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 3_000);
    runtime.firstOutput = () => {
      runtime.firstOutput = null;
      window.clearTimeout(timer);
      // The prompt itself follows the first bytes a shell prints.
      window.setTimeout(resolve, 200);
    };
  });
  // A shell draws its first prompt for the width it is given, so give it the real one.
  if (!runtime.opened) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 500);
      runtime.onOpened = () => { window.clearTimeout(timer); resolve(); };
    });
  }
  try {
    const { terminalId } = await api.create({ cwd, cols: runtime.terminal.cols, rows: runtime.terminal.rows });
    if (runtimes.get(id) !== runtime) {
      void api.kill(terminalId);
      return;
    }
    runtime.ptyId = terminalId;
    void api.resize(terminalId, runtime.terminal.cols, runtime.terminal.rows);
    patch(id, { status: "running" });
    if (command) {
      await ready;
      type(runtime, command);
    }
  } catch (error) {
    patch(id, { status: "failed", error: error instanceof Error ? error.message : "The terminal couldn't start." });
  }
}

/** Pasted rather than typed, so a command of several lines arrives as one. */
function type(runtime: Runtime, command: string) {
  runtime.terminal.paste(command.trim());
  if (runtime.ptyId) void bridge()?.write(runtime.ptyId, "\r");
}

export function openTerminal(input: { workspaceId: string; cwd: string; command?: string }): string {
  listen();
  const id = crypto.randomUUID();
  runtimes.set(id, createRuntime(id));
  useTerminalStore.setState((state) => ({
    terminals: [...state.terminals, { id, workspaceId: input.workspaceId, cwd: input.cwd, status: "starting", exitCode: null, error: null, command: null, serverUrl: null }],
    activeByWorkspace: { ...state.activeByWorkspace, [input.workspaceId]: id },
  }));
  void start(id, input.cwd, input.command);
  return id;
}

/** Run in the terminal on screen when its shell is waiting, else in a new one. */
export async function runInTerminal(input: { workspaceId: string; cwd: string; command: string }): Promise<void> {
  const state = useTerminalStore.getState();
  const active = state.terminals.find((entry) => entry.id === state.activeByWorkspace[input.workspaceId]);
  const runtime = active ? runtimes.get(active.id) : undefined;
  if (active?.status === "running" && runtime && !(await terminalBusy(active.id))) {
    type(runtime, input.command);
    return;
  }
  openTerminal(input);
}

export async function terminalBusy(id: string): Promise<boolean> {
  const info = useTerminalStore.getState().terminals.find((entry) => entry.id === id);
  if (info?.command) return info.command.running;
  const ptyId = runtimes.get(id)?.ptyId;
  return ptyId ? (await bridge()?.foreground?.(ptyId))?.busy ?? false : false;
}

export function restartTerminal(id: string) {
  const info = useTerminalStore.getState().terminals.find((entry) => entry.id === id);
  const runtime = runtimes.get(id);
  if (!info || !runtime || runtime.ptyId) return;
  runtime.terminal.reset();
  patch(id, { status: "starting", exitCode: null, error: null, command: null, serverUrl: null });
  void start(id, info.cwd);
}

export function closeTerminal(id: string) {
  const runtime = runtimes.get(id);
  runtimes.delete(id);
  if (runtime?.ptyId) void bridge()?.kill(runtime.ptyId);
  runtime?.terminal.dispose();
  runtime?.element.remove();
  useTerminalStore.setState((state) => {
    const closed = state.terminals.find((entry) => entry.id === id);
    const terminals = state.terminals.filter((entry) => entry.id !== id);
    if (!closed) return { terminals };
    const siblings = state.terminals.filter((entry) => entry.workspaceId === closed.workspaceId);
    const index = siblings.findIndex((entry) => entry.id === id);
    const next = siblings[index + 1] ?? siblings[index - 1];
    const activeByWorkspace = { ...state.activeByWorkspace };
    if (activeByWorkspace[closed.workspaceId] === id) {
      if (next) activeByWorkspace[closed.workspaceId] = next.id;
      else delete activeByWorkspace[closed.workspaceId];
    }
    return { terminals, activeByWorkspace };
  });
}

export function terminalRuntime(id: string): Terminal | null {
  return runtimes.get(id)?.terminal ?? null;
}

/** Put a terminal on screen; returns what takes it off again. */
export function mountTerminal(id: string, container: HTMLElement): () => void {
  const runtime = runtimes.get(id);
  if (!runtime) return () => {};
  container.append(runtime.element);
  if (!runtime.opened) {
    runtime.opened = true;
    runtime.terminal.open(runtime.element);
  }
  const fit = () => {
    if (container.clientWidth > 40 && container.clientHeight > 40) runtime.fit.fit();
  };
  fit();
  runtime.onOpened?.();
  runtime.onOpened = null;
  const observer = new ResizeObserver(fit);
  observer.observe(container);
  runtime.terminal.focus();
  return () => {
    observer.disconnect();
    if (runtime.element.parentElement === container) runtime.element.remove();
  };
}

function readLines(terminal: Terminal, from: number, to: number): string {
  const lines: string[] = [];
  for (let index = Math.max(0, from); index < to; index += 1) {
    const line = terminal.buffer.active.getLine(index);
    if (!line) break;
    const text = line.translateToString(true);
    // A long line wraps on screen but is one line of output.
    if (line.isWrapped && lines.length > 0) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  return lines.join("\n").replace(/^\n+|\s+$/g, "");
}

/** The selection, else the last command's output, else what is on screen. */
export function terminalText(id: string): { command: string | null; output: string } {
  const runtime = runtimes.get(id);
  if (!runtime) return { command: null, output: "" };
  const { terminal, outputStart, outputEnd } = runtime;
  if (terminal.hasSelection()) return { command: null, output: terminal.getSelection().trim() };
  const buffer = terminal.buffer.active;
  const end = buffer.baseY + buffer.cursorY;
  const command = useTerminalStore.getState().terminals.find((entry) => entry.id === id)?.command?.text ?? null;
  if (command && outputStart && !outputStart.isDisposed) {
    return { command, output: readLines(terminal, outputStart.line, outputEnd && !outputEnd.isDisposed ? outputEnd.line : end + 1) };
  }
  return { command: null, output: readLines(terminal, end - terminal.rows, end + 1) };
}
