import type { BackgroundProcess } from "@/app/lib/codex-session";
import { stripToolImages } from "@/lib/tool-images";
import { activityTitleForCommand } from "../activity";
import { localServerUrl, stripAnsi } from "../terminal/terminal-output";
import { REVEAL_PANEL_EVENT } from "./agent-view";
import { usePanelTabStore } from "./panel-tab-store";

/** Shows one running process's output in its own side-panel tab. */
export function openProcessOutput(sessionId: string, process: BackgroundProcess) {
  usePanelTabStore.getState().openTab(sessionId, {
    id: `process:${process.itemId}`,
    type: "process",
    label: processName(process),
    path: process.itemId,
  });
  window.dispatchEvent(new CustomEvent(REVEAL_PANEL_EVENT, { detail: { sessionId } }));
}

/** "Running the dev server" is a sentence about Sofia; here it is a thing: "Dev server". */
export function processName(process: Pick<BackgroundProcess, "command" | "title">): string {
  const title = process.title?.trim() || activityTitleForCommand(process.command);
  const name = title.replace(/^Running\s+(?:the\s+)?/i, "").trim() || title;
  return name === title || /^(?:dev server|tests?|task|a task)$/i.test(name) ? `${name.charAt(0).toUpperCase()}${name.slice(1)}` : name;
}

export function processOutput(process: BackgroundProcess): string {
  return process.aggregatedOutput ? stripToolImages(stripAnsi(process.aggregatedOutput)).trimEnd() : "";
}

export function processUrl(process: BackgroundProcess): string | null {
  return localServerUrl(process.aggregatedOutput ?? "");
}

export function processFolder(process: BackgroundProcess): string | null {
  return process.cwd?.split(/[\\/]/).filter(Boolean).pop() ?? null;
}
