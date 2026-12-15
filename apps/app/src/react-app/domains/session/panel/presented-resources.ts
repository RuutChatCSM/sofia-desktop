// What the session summary shows is what Sofia chose to show, not everything
// it touched. Reading an image, screenshotting a page to check its own work or
// a simulator capture are working steps: they stay on their rows in the
// transcript. The summary lists only:
//   * whatever Sofia passes to its `present` tool (files and images with a
//     caption, the "here is the proof" step), and
//   * images it embeds in the final answer of a turn.
// Outputs additionally lists documents Sofia created (a file added, not a file
// it merely mentioned or edited).
import type { CodexTrackedItem } from "../codex-session-store";

/** The engine tool Sofia calls to put files or images in front of the user. */
export const PRESENT_TOOL_NAME = "present";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsedArguments(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value;
  if (typeof value !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** A tool call is a presentation when the agent called `present` (on any MCP server). */
export function isPresentToolCall(item: Record<string, unknown>): boolean {
  if (item.type !== "dynamicToolCall" && item.type !== "mcpToolCall") return false;
  return item.tool === PRESENT_TOOL_NAME;
}

/** File paths a `present` call put in front of the user (`paths`, `files` or a single `path`). */
export function presentedPaths(item: Record<string, unknown>): string[] {
  if (!isPresentToolCall(item) || item.status === "failed") return [];
  const args = parsedArguments(item.arguments);
  const raw = [args.paths, args.files, args.path].flatMap((value) => Array.isArray(value) ? value : [value]);
  const paths: string[] = [];
  for (const entry of raw) {
    const path = typeof entry === "string" ? entry : isRecord(entry) && typeof entry.path === "string" ? entry.path : "";
    if (path.trim()) paths.push(path.trim());
  }
  return [...new Set(paths)];
}

const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;

/** Web or inline images embedded in markdown (local paths do not render in the app). */
export function markdownImages(text: string): { src: string; alt: string }[] {
  const images: { src: string; alt: string }[] = [];
  for (const match of text.matchAll(MARKDOWN_IMAGE)) {
    const src = match[2] ?? "";
    if (/^https?:\/\//i.test(src) || /^data:image\//i.test(src)) images.push({ src, alt: match[1]?.trim() || "Image" });
  }
  return images;
}

/** The last agent message of each turn: the answer, not the narration on the way there. */
export function finalAnswerItems(items: readonly CodexTrackedItem[]): CodexTrackedItem[] {
  const lastByTurn = new Map<string, CodexTrackedItem>();
  for (const item of items) {
    if (item.item.type === "agentMessage") lastByTurn.set(item.turnId, item);
  }
  return [...lastByTurn.values()];
}
