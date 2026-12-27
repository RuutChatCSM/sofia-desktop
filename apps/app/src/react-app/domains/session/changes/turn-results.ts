import { changeSetFiles, type FileChange, type TurnChangeSet } from "./turn-change-set";

/** One finished file, by where it is on this computer. */
export type ResultFile = { path: string; name: string; kind: string; updated: boolean };

// Always the point of the work, whatever else changed with them.
const DOCUMENTS: Record<string, string> = {
  docx: "Word document", docm: "Word document", doc: "Word document", rtf: "Document", odt: "Document", pages: "Pages document",
  xlsx: "Spreadsheet", xlsm: "Spreadsheet", xls: "Spreadsheet", ods: "Spreadsheet", numbers: "Numbers spreadsheet",
  pptx: "Slides", ppt: "Slides", odp: "Slides", key: "Keynote slides", pdf: "PDF", epub: "Book",
};
// The point of the work only when no code changed beside them.
const MEDIA: Record<string, string> = {
  csv: "Spreadsheet", tsv: "Spreadsheet", md: "Document", txt: "Text", html: "Web page",
  png: "Image", jpg: "Image", jpeg: "Image", gif: "Image", webp: "Image", svg: "Image",
  mp4: "Video", mov: "Video", webm: "Video", mp3: "Audio", wav: "Audio", m4a: "Audio", ics: "Calendar event",
};
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|erb|go|rs|java|kt|swift|m|c|cc|cpp|h|hpp|cs|php|sh|zsh|sql|css|scss|less|json|ya?ml|toml|lock|gradle|ex|exs|dart|tf|xml|ipynb)$/i;
const CODE_NAMES = /(?:^|\/)(?:Dockerfile|Makefile|Gemfile|README(?:\.\w+)?|CHANGELOG(?:\.\w+)?|LICENSE|\.[^/]+)$/;

/** A single page of HTML is a result; its styles and scripts are how it was made. */
const extension = (path: string) => /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";

/**
 * Split what a turn left behind into finished files, shown as things to open,
 * and everything else, which stays a list of changes.
 */
export function splitTurnResults(changeSet: TurnChangeSet): { results: ResultFile[]; changes: TurnChangeSet | null } {
  const files = changeSetFiles(changeSet);
  const hasCode = files.some((file) => CODE.test(file.path) || CODE_NAMES.test(file.path));
  const kindOf = (file: FileChange) => {
    if (file.status === "deleted" || !file.attributedToTurn) return undefined;
    const kind = extension(file.path);
    return DOCUMENTS[kind] ?? (hasCode ? undefined : MEDIA[kind]);
  };
  const results: ResultFile[] = [];
  const repositories = changeSet.repositories.map((repository) => ({
    ...repository,
    files: repository.files.filter((file) => {
      const kind = kindOf(file);
      if (!kind) return true;
      const absolute = /^(?:\/|[A-Za-z]:[/\\])/.test(file.path) || !repository.root;
      results.push({
        path: absolute ? file.path : `${repository.root.replace(/[/\\]+$/, "")}/${file.path}`,
        name: file.path.split("/").pop() ?? file.path, kind, updated: file.status === "modified" || file.status === "renamed",
      });
      return false;
    }),
  }));
  // What people open and send comes before the data behind it.
  const rank = (file: ResultFile) => extension(file.path) in DOCUMENTS ? 0 : 1;
  results.sort((left, right) => rank(left) - rank(right));
  return { results, changes: repositories.some((repository) => repository.files.length > 0) ? { ...changeSet, repositories } : null };
}

export function resultsTitle(results: readonly ResultFile[]): string {
  if (results.length === 1) return results[0]?.updated ? "Your file is updated" : "Your file is ready";
  return results.every((file) => file.updated) ? `${results.length} files updated` : `${results.length} files ready`;
}
