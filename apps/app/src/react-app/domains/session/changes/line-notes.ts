export type LineNote = { path: string; side: "old" | "new"; line: number; code: string; text: string };

export const lineNoteKey = (note: Pick<LineNote, "path" | "side" | "line">) => `${note.path}:${note.side}:${note.line}`;

/** Notes as one message, each pinned to its file, line and code. */
export function lineNotesAsPrompt(notes: readonly LineNote[]): string {
  const sorted = [...notes].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  return [
    "Please address these notes on the changes:",
    ...sorted.map((note) => {
      const where = `${note.path}:${note.line}${note.side === "old" ? " (removed line)" : ""}`;
      const code = note.code.trim();
      return `- ${where}${code ? ` \`${code.replaceAll("`", "'")}\`` : ""}\n  ${note.text.trim().replaceAll("\n", "\n  ")}`;
    }),
  ].join("\n");
}
