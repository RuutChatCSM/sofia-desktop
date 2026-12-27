/** @jsxImportSource react */
/**
 * Side-by-side rows.
 *
 * A hunk arrives as a flat, ordered run of context/deletes/adds. Code is wide, so
 * the default desktop view pairs the old and new sides: context appears on both,
 * a run of deletions is paired row-by-row with the additions that replaced it,
 * and an unbalanced run leaves blank cells rather than shifting the columns.
 */
export type SplitDiffRow = {
  key: string;
  old?: DiffLine;
  new?: DiffLine;
};

export function toSplitDiffRows(lines: readonly DiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line) break;
    if (line.type === "context") {
      rows.push({ key: `context-${line.oldLine}-${line.newLine}`, old: line, new: line });
      index += 1;
      continue;
    }

    const deletes: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (index < lines.length && lines[index]?.type === "delete") {
      deletes.push(lines[index] as DiffLine);
      index += 1;
    }
    while (index < lines.length && lines[index]?.type === "add") {
      adds.push(lines[index] as DiffLine);
      index += 1;
    }

    const height = Math.max(deletes.length, adds.length);
    for (let row = 0; row < height; row += 1) {
      const removed = deletes[row];
      const added = adds[row];
      rows.push({
        key: `change-${removed?.oldLine ?? "x"}-${added?.newLine ?? "x"}`,
        ...(removed ? { old: removed } : {}),
        ...(added ? { new: added } : {}),
      });
    }
  }

  return rows;
}

import * as React from "react";
import { FilePlus2, FileMinus2, FileSymlink, FilePenLine, ImageIcon, FolderOpen, Columns2, ChevronDown, Plus, Undo2, WrapText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { lineNoteKey, type LineNote } from "./line-notes";
import {
  highlightCode,
  hunkSideText,
  type HighlightedLine,
} from "./diff-highlight";
import {
  changeSetByRepository,
  type RepositoryFiles,
  changeSetTitle,
  changeSetTotals,
  fileChangeLabel,
  fileChangeNote,
  isAttributed,
  type ChangeStatus,
  type DiffHunk,
  type DiffLine,
  type FileChange,
  type TurnChangeSet,
} from "./turn-change-set";

/**
 * Which slice of the repository is being reviewed.
 *
 *   last-turn — the immutable patch of one turn (agent review)
 *   unstaged  — normal working-tree management
 *   staged    — what a commit would record
 *
 * A turn's patch is addressed by its change set id, never re-read from the
 * working tree, so selecting an old turn can never show newer changes.
 */
export type ReviewScope = "last-turn" | "unstaged" | "staged";

export const REVIEW_SCOPES: Array<{ id: ReviewScope; label: string }> = [
  { id: "last-turn", label: "Last turn" },
  { id: "unstaged", label: "Unstaged" },
  { id: "staged", label: "Staged" },
];

export type ReviewPaneProps = {
  scope: ReviewScope;
  onScopeChange: (scope: ReviewScope) => void;
  /** The turn's immutable patch, for the last-turn scope. */
  changeSet?: TurnChangeSet | null;
  /** A repository observation, for the unstaged/staged scopes. */
  repositoryFiles?: FileChange[] | null;
  loading?: boolean;
  onOpenFile?: (path: string) => void;
  /** File to select when the pane opens (from a card row click). */
  initialPath?: string;
  /** Take back one file of the turn, leaving the rest. */
  onUndoFile?: (path: string) => void;
  /** Sends the notes left on lines to Sofia. Lines take notes only when set. */
  onSendNotes?: (notes: LineNote[]) => void;
  /** Next steps for these changes: second opinion, commit, pull request. */
  actions?: React.ReactNode;
};

type LineNotes = {
  byLine: ReadonlyMap<string, LineNote>;
  editing: LineNote | null;
  edit: (note: LineNote | null) => void;
  save: (note: LineNote) => void;
  send: (notes: LineNote[]) => void;
  remove: (note: LineNote) => void;
};

const LineNotesContext = React.createContext<LineNotes | null>(null);
const FilePathContext = React.createContext("");

/** Below this width two columns of code are too narrow to read. */
const SPLIT_MIN_WIDTH = 720;

export function ReviewPane({
  scope,
  onScopeChange,
  changeSet,
  repositoryFiles,
  loading = false,
  onOpenFile,
  initialPath,
  onUndoFile,
  onSendNotes,
  actions,
}: ReviewPaneProps) {
  // Grouped by repository: a multi-repository change set keeps two files called
  // `src/index.ts` apart, and the headings appear only when there is more than one.
  const groups = React.useMemo(
    () =>
      scope === "last-turn"
        ? changeSet
          ? changeSetByRepository(changeSet)
          : []
        : ([{ repositoryId: "", root: "", files: repositoryFiles ?? [] }] satisfies RepositoryFiles[]),
    [changeSet, repositoryFiles, scope],
  );
  const [showFiles, setShowFiles] = React.useState(false);
  const [filter, setFilter] = React.useState("");
  // Follows the pane's width until the reader picks a layout.
  const [measuredSplit, setMeasuredSplit] = React.useState(true);
  const [chosenSplit, setChosenSplit] = React.useState<boolean | null>(null);
  const split = chosenSplit ?? measuredSplit;
  const [wrap, setWrap] = React.useState(true);
  const paneRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const measure = () => { if (pane.clientWidth > 0) setMeasuredSplit(pane.clientWidth >= SPLIT_MIN_WIDTH); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);
  const [notes, setNotes] = React.useState<ReadonlyMap<string, LineNote>>(() => new Map());
  const [editing, setEditing] = React.useState<LineNote | null>(null);
  const lineNotes = React.useMemo<LineNotes | null>(() => onSendNotes ? {
    byLine: notes,
    editing,
    edit: setEditing,
    save: (note) => {
      setNotes((current) => new Map(current).set(lineNoteKey(note), note));
      setEditing(null);
    },
    send: (sent) => {
      onSendNotes(sent);
      setNotes((current) => {
        const next = new Map(current);
        for (const note of sent) next.delete(lineNoteKey(note));
        return next;
      });
    },
    remove: (note) => {
      setNotes((current) => {
        const next = new Map(current);
        next.delete(lineNoteKey(note));
        return next;
      });
      setEditing(null);
    },
  } : null, [editing, notes, onSendNotes]);
  const files = React.useMemo(() => groups.flatMap((group) => group.files), [groups]);
  const [selectedPath, setSelectedPath] = React.useState<string | null>(initialPath ?? null);

  // Opening the pane from a file row selects that file; a later row click on the
  // same open tab moves the selection instead of reopening anything.
  React.useEffect(() => {
    if (initialPath) setSelectedPath(initialPath);
  }, [initialPath]);

  // Every file is on the page; the first ones are open until the page would get
  // long. What the user opens or closes wins over that.
  const [toggled, setToggled] = React.useState<ReadonlyMap<string, boolean>>(() => new Map());
  const openByDefault = React.useMemo(() => {
    const open = new Set<string>();
    let lines = 0;
    for (const group of groups) {
      for (const file of group.files) {
        if (lines > MAX_OPEN_LINES) return open;
        lines += (file.hunks ?? []).reduce((total, hunk) => total + hunk.lines.length, 0);
        open.add(fileKey(group.repositoryId, file));
      }
    }
    return open;
  }, [groups]);
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!selectedPath) return;
    const target = [...(scrollerRef.current?.querySelectorAll<HTMLElement>("[data-review-diff]") ?? [])].find((element) => element.dataset.reviewDiff === selectedPath);
    target?.scrollIntoView({ block: "start" });
  }, [selectedPath, files]);

  const turnTotals = changeSet && scope === "last-turn" ? changeSetTotals(changeSet) : null;
  // Live scopes compute their own aggregate: Unstaged/Staged were showing a file
  // count with no sense of magnitude.
  const liveTotals = React.useMemo(
    () =>
      files.reduce(
        (sum, file) => ({ additions: sum.additions + file.additions, deletions: sum.deletions + file.deletions }),
        { additions: 0, deletions: 0 },
      ),
    [files],
  );
  const totals = turnTotals ?? { ...liveTotals, files: files.length, countsKnown: files.length > 0 };
  // A turn sourced from tool hints knows which files were touched and nothing
  // about their size; "+0 −0" would be a lie.
  // An unattributed set is the repository's current state, not the turn's delta,
  // so its counts must not be printed under "Last turn".
  const turnAttributed = changeSet ? isAttributed(changeSet) : true;
  const showCounts = scope === "last-turn" ? Boolean(totals?.countsKnown) && turnAttributed : true;

  return (
    <LineNotesContext.Provider value={lineNotes}>
    <div ref={paneRef} data-review-pane={scope} className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 px-3 py-2">
        <select aria-label="Review scope" value={scope} className="h-7 rounded-md bg-muted px-2 text-[13px]" onChange={(event) => {
          const option = REVIEW_SCOPES.find((item) => item.id === event.target.value);
          if (option) onScopeChange(option.id);
        }}>{REVIEW_SCOPES.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
        <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
          {scope === "last-turn" && changeSet
            ? turnAttributed
              ? changeSetTitle(changeSet)
              : "Working-tree changes"
            : `${files.length} files`}
          {showCounts ? (
            <>
              {" "}
              <span className="text-studio-success">+{totals.additions}</span>{" "}
              <span className="text-studio-danger">−{totals.deletions}</span>
            </>
          ) : null}
        </span>
        <div className="flex items-center gap-1 [&_svg]:size-3.5 [&_svg]:stroke-[1.5]">
          <button type="button" aria-label="Toggle split diff" aria-pressed={split} className="flex size-7 items-center justify-center rounded-md text-studio-muted hover:bg-muted hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground" onClick={() => setChosenSplit(!split)}><Columns2 /></button>
          <button type="button" aria-label="Wrap diff lines" aria-pressed={wrap} className="flex size-7 items-center justify-center rounded-md text-studio-muted hover:bg-muted hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground" onClick={() => setWrap(!wrap)}><WrapText /></button>
          <button type="button" aria-label="Toggle changed files" aria-pressed={showFiles} className="flex size-7 items-center justify-center rounded-md text-studio-muted hover:bg-muted hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground" onClick={() => setShowFiles(!showFiles)}><FolderOpen /></button>
        </div>
      </div>

      {loading ? (
        <div className="px-3 py-6 text-[12px] text-muted-foreground">Reading the working tree…</div>
      ) : files.length === 0 ? (
        <div className="px-3 py-6 text-[12px] text-muted-foreground">No changes in this scope.</div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {showFiles ? <div data-review-files className="order-2 w-60 max-w-[40%] shrink-0 overflow-y-auto border-l border-border/70 py-1">
            <div className="p-2"><input aria-label="Filter changed files" placeholder="Filter files…" value={filter} onChange={(event) => setFilter(event.target.value)} className="w-full rounded-md border border-border bg-transparent px-2 py-1 text-xs" /></div>
            {groups.filter((group) => group.files.length > 0).map((group) => (
              <div key={group.repositoryId || "workspace"}>
                {groups.length > 1 ? (
                  <div
                    data-review-repository={group.repositoryId}
                    className="px-3 pb-1 pt-2 text-[10px] uppercase tracking-wide text-muted-foreground/60"
                  >
                    {group.repositoryId} · {group.files.length} files
                  </div>
                ) : null}
                {group.files.filter((file) => file.path.toLowerCase().includes(filter.toLowerCase())).map((file) => (
              <button
                key={`${group.repositoryId}:${file.oldPath ?? ""}:${file.path}`}
                type="button"
                data-review-file={file.path}
                onClick={() => {
                  setToggled((current) => new Map(current).set(fileKey(group.repositoryId, file), true));
                  // Again after a scroll away: the same choice still means "take me there".
                  setSelectedPath(null);
                  requestAnimationFrame(() => setSelectedPath(file.path));
                }}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] transition-colors",
                  selectedPath === file.path ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/50",
                )}
              >
                <StatusIcon status={file.status} />
                <span className="min-w-0 flex-1 truncate font-mono" title={file.path}>
                  {fileChangeLabel(file)}
                </span>
                {turnAttributed && !file.attributedToTurn ? (
                  <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground/70">not Sofia</span>
                ) : null}
                {showCounts ? (
                  <span className="shrink-0 tabular-nums">
                    <span className="text-studio-success">+{file.additions}</span>{" "}
                    <span className="text-studio-danger">−{file.deletions}</span>
                  </span>
                ) : null}
              </button>
                ))}
              </div>
            ))}
          </div> : null}
          <div ref={scrollerRef} className="min-w-0 flex-1 overflow-y-auto">
            {groups.flatMap((group) => group.files.map((file) => {
              const key = fileKey(group.repositoryId, file);
              const open = toggled.get(key) ?? (file.path === initialPath || openByDefault.has(key));
              return (
                <DiffView
                  key={key}
                  file={file}
                  repository={groups.length > 1 ? group.repositoryId : undefined}
                  open={open}
                  onToggle={() => setToggled((current) => new Map(current).set(key, !open))}
                  onOpenFile={onOpenFile}
                  onUndoFile={turnAttributed && groups.length === 1 && file.attributedToTurn && file.status !== "renamed" ? onUndoFile : undefined}
                  counted={showCounts}
                  split={split}
                  wrap={wrap}
                />
              );
            }))}
          </div>
        </div>
      )}
      {lineNotes && notes.size > 1 ? (
        <div className="flex h-10 shrink-0 items-center gap-1 border-t border-border pe-2 ps-3 text-[13px]">
          <span className="flex-1 text-studio-muted">{notes.size} notes ready</span>
          <Button variant="ghost" size="sm" className="text-studio-muted" onClick={() => setNotes(new Map())}>Discard</Button>
          <Button size="sm" onClick={() => lineNotes.send([...notes.values()])}>Send {notes.size} notes</Button>
        </div>
      ) : null}
      {actions ? <div className="shrink-0 border-t border-border p-2">{actions}</div> : null}
    </div>
    </LineNotesContext.Provider>
  );
}

/** Diff lines shown open before the remaining files start folded. */
const MAX_OPEN_LINES = 800;

function fileKey(repositoryId: string, file: FileChange): string {
  return `${repositoryId}:${file.oldPath ?? ""}:${file.path}`;
}

type HunkHighlight = { old: HighlightedLine[]; new: HighlightedLine[] };

function DiffView({
  file,
  repository,
  open,
  onToggle,
  onOpenFile,
  onUndoFile,
  counted,
  split,
  wrap,
}: {
  file: FileChange;
  /** Named only when more than one repository is shown. */
  repository?: string;
  open: boolean;
  onToggle: () => void;
  onOpenFile?: (path: string) => void;
  onUndoFile?: (path: string) => void;
  /** False when the source could not read the repository for this turn. */
  counted: boolean;
  split: boolean;
  wrap: boolean;
}) {
  const note = fileChangeNote(file);
  const hunks = file.hunks ?? [];
  const name = file.path.split("/").pop() ?? file.path;
  const directory = file.path.slice(0, file.path.length - name.length);
  const [highlighted, setHighlighted] = React.useState<HunkHighlight[] | null>(null);

  // Highlight the frozen hunks, not a re-read of the repository. Until the
  // tokens resolve the rows render as plain text, so the diff is never wrong —
  // only uncoloured.
  React.useEffect(() => {
    if (!open || hunks.length === 0) {
      setHighlighted(null);
      return;
    }
    let cancelled = false;
    setHighlighted(null);
    void (async () => {
      const next = await Promise.all(
        hunks.map(async (hunk) => ({
          old: await highlightCode(hunkSideText(hunk, "old"), file.path),
          new: await highlightCode(hunkSideText(hunk, "new"), file.path),
        })),
      );
      if (!cancelled) setHighlighted(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [file, hunks, open]);

  return (
    <FilePathContext.Provider value={file.path}>
    <section data-review-diff={file.path} className="border-b border-border">
      <div className="group/file sticky top-0 z-10 flex h-[34px] items-center gap-2 bg-studio-panel pe-1.5 ps-3">
        <button
          type="button"
          aria-expanded={open}
          title={file.path}
          onClick={onToggle}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-start font-mono text-xs outline-none focus-visible:underline"
        >
          <ChevronDown aria-hidden="true" className={cn("size-3 shrink-0 text-studio-faint transition-transform", !open && "-rotate-90")} />
          <span className="min-w-0 truncate text-studio-muted">
            {repository ? `${repository}/` : ""}{directory}<span className="font-medium text-foreground">{name}</span>
          </span>
          {counted ? (
            <span className="shrink-0 font-sans tabular-nums">
              {file.additions > 0 ? <span className="text-studio-success">+{file.additions}</span> : null}
              {file.deletions > 0 ? <span className="ms-1 text-studio-danger">−{file.deletions}</span> : null}
            </span>
          ) : null}
        </button>
        {onOpenFile ? (
          <Button variant="ghost" size="xs" className="text-studio-muted opacity-0 transition-opacity focus-visible:opacity-100 group-hover/file:opacity-100 pointer-coarse:opacity-100" onClick={() => onOpenFile(file.path)}>Open</Button>
        ) : null}
        {onUndoFile ? (
          <Button variant="ghost" size="icon-xs" className="text-studio-muted" aria-label={`Undo changes in ${name}`} title="Undo this file" onClick={() => onUndoFile(file.path)}><Undo2 /></Button>
        ) : null}
      </div>
      {!open ? null : hunks.length === 0 ? (
        <div className="px-3 pb-3 ps-8 text-xs text-studio-faint">
          {note
            ?? (counted
              ? "No textual diff available for this file."
              : "Diff unavailable: this turn was not read from the repository, so only the files Sofia touched are known.")}
        </div>
      ) : (
        <div data-review-hunks className="overflow-x-auto pb-2 font-mono text-xs leading-5">
          {hunks.map((hunk, index) => (
            <div key={`${hunk.header}-${index}`} data-hunk={hunk.header} className="min-w-0">
              <UnchangedGap hunks={hunks} index={index} />
              <HunkRows hunk={hunk} highlight={highlighted?.[index]} split={split} wrap={wrap} />
            </div>
          ))}
        </div>
      )}
    </section>
    </FilePathContext.Provider>
  );
}

/**
 * The rows of one hunk. Token lines are consumed in row order for each side, so
 * a highlighted line always sits beside the line it came from.
 */
function HunkRows({ hunk, highlight, split, wrap }: { hunk: DiffHunk; highlight?: HunkHighlight; split: boolean; wrap: boolean }) {
  if (!split) {
    let oldCursor = 0;
    let newCursor = 0;
    return <>{hunk.lines.map((line, index) => {
      const side = line.type === "delete" ? "old" : "new";
      const tokens = side === "old" ? highlight?.old[oldCursor] : highlight?.new[newCursor];
      if (line.type !== "add") oldCursor += 1;
      if (line.type !== "delete") newCursor += 1;
      return (
        <React.Fragment key={index}>
          <DiffSide line={line} side={side} tokens={tokens} wrap={wrap} />
          <LineNoteRow line={line} side={side} />
        </React.Fragment>
      );
    })}</>;
  }
  return <SplitHunkRows hunk={hunk} highlight={highlight} wrap={wrap} />;
}

function SplitHunkRows({ hunk, highlight, wrap }: { hunk: DiffHunk; highlight?: HunkHighlight; wrap: boolean }) {
  const rows = React.useMemo(() => toSplitDiffRows(hunk.lines), [hunk.lines]);
  let oldCursor = 0;
  let newCursor = 0;

  return (
    <>
      {rows.map((row) => {
        const oldTokens = row.old ? highlight?.old[oldCursor] : undefined;
        const newTokens = row.new ? highlight?.new[newCursor] : undefined;
        if (row.old) oldCursor += 1;
        if (row.new) newCursor += 1;
        return (
          <React.Fragment key={row.key}>
          <div data-diff-row className="grid grid-cols-2">
            <DiffSide line={row.old} side="old" tokens={oldTokens} wrap={wrap} />
            <DiffSide line={row.new} side="new" tokens={newTokens} wrap={wrap} />
          </div>
          {row.old?.type === "delete" ? <LineNoteRow line={row.old} side="old" /> : null}
          <LineNoteRow line={row.new} side="new" />
          </React.Fragment>
        );
      })}
    </>
  );
}

/** The note on one line: being written, or saved and waiting to be sent. */
function LineNoteRow({ line, side }: { line?: DiffLine; side: "old" | "new" }) {
  const notes = React.useContext(LineNotesContext);
  const path = React.useContext(FilePathContext);
  const number = side === "old" ? line?.oldLine : line?.newLine;
  if (!notes || !line || !number) return null;
  const key = lineNoteKey({ path, side, line: number });
  const saved = notes.byLine.get(key);
  if (notes.editing && lineNoteKey(notes.editing) === key) return <LineNoteEditor note={notes.editing} saved={Boolean(saved)} notes={notes} />;
  if (!saved) return null;
  return (
    <div data-line-note="" className="mx-3 my-1.5 ms-9 rounded-[9px] border border-studio-line-strong bg-studio-input py-1.5 pe-1.5 ps-3 font-sans text-[13px] text-foreground">
      <div className="whitespace-pre-wrap wrap-anywhere">{saved.text}</div>
      <div className="flex items-center gap-1">
        <span className="flex-1 text-xs text-studio-faint">Line {saved.line}</span>
        <Button variant="ghost" size="xs" onClick={() => notes.remove(saved)}>Delete</Button>
        <Button variant="ghost" size="xs" onClick={() => notes.edit(saved)}>Edit</Button>
        <Button variant="outline" size="xs" onClick={() => notes.send([saved])}>Send note</Button>
      </div>
    </div>
  );
}

function LineNoteEditor({ note, saved, notes }: { note: LineNote; saved: boolean; notes: LineNotes }) {
  const [text, setText] = React.useState(note.text);
  const save = () => {
    if (text.trim()) notes.save({ ...note, text: text.trim() });
  };
  return (
    <div data-line-note-editor="" className="mx-3 my-1.5 ms-9 rounded-[9px] border border-studio-line-strong bg-studio-input p-1.5 font-sans">
      <textarea
        autoFocus
        rows={2}
        value={text}
        aria-label={`Note on line ${note.line}`}
        placeholder="What should change here?"
        className="block w-full resize-none bg-transparent px-1.5 py-0.5 text-[13px] text-foreground outline-none placeholder:text-studio-faint"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            notes.edit(null);
          }
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            save();
          }
        }}
      />
      <div className="flex items-center justify-end gap-1">
        <Button variant="ghost" size="xs" onClick={() => notes.edit(null)}>Cancel</Button>
        <Button size="xs" disabled={!text.trim()} onClick={save}>{saved ? "Save" : "Add note"}</Button>
      </div>
    </div>
  );
}

/** One side of a side-by-side row: line number, marker, text, colour by type. */
function DiffSide({
  line,
  side,
  tokens,
  wrap,
}: {
  line?: DiffLine;
  side: "old" | "new";
  tokens?: HighlightedLine;
  wrap: boolean;
}) {
  const notes = React.useContext(LineNotesContext);
  const path = React.useContext(FilePathContext);
  if (!line) {
    return <div data-diff-blank={side} className="grid grid-cols-[2.5rem_1fr] bg-muted/20" />;
  }
  const removed = line.type === "delete";
  const added = line.type === "add";
  const number = side === "old" ? line.oldLine : line.newLine;
  return (
    <div
      data-diff-side={side}
      data-diff-line={line.type}
      className={cn(
        "group/line grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)]",
        wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre overflow-x-auto",
        added && "bg-studio-added text-foreground",
        removed && "bg-studio-removed text-foreground",
        !added && !removed && "text-muted-foreground",
      )}
    >
      <span className="relative select-none px-2 text-right tabular-nums text-studio-faint">
        {number ?? ""}
        {notes && number ? (
          <button
            type="button"
            aria-label={`Add a note on line ${number}`}
            className="absolute inset-y-0 right-0 flex w-5 items-center justify-center rounded-sm bg-studio-accent text-studio-on-action opacity-0 focus-visible:opacity-100 group-hover/line:opacity-100"
            onClick={() => notes.edit(notes.byLine.get(lineNoteKey({ path, side, line: number })) ?? { path, side, line: number, code: line.text, text: "" })}
          >
            <Plus aria-hidden="true" className="size-3" />
          </button>
        ) : null}
      </span>
      <span className="px-2">
        <span className={cn("inline-block w-3.5 select-none", added && "text-studio-success", removed && "text-studio-danger")}>{added ? "+" : removed ? "-" : ""}</span>
        {tokens && tokens.length > 0
          ? tokens.map((token, index) => (
              <span key={index} style={token.color ? { color: token.color } : undefined}>
                {token.text}
              </span>
            ))
          : line.text}
      </span>
    </div>
  );
}

/** The stretch of file between two hunks, summarised rather than printed. */
/** Where a hunk sits: how much was skipped, and the function it is inside. */
function UnchangedGap({ hunks, index }: { hunks: readonly DiffHunk[]; index: number }) {
  const previous = hunks[index - 1];
  const hunk = hunks[index];
  if (!hunk) return null;
  const gap = previous ? hunk.oldStart - (previous.oldStart + previous.oldLines) : hunk.oldStart - 1;
  if (gap <= 1) return null;
  const context = hunk.header.replace(/^@@.*?@@\s*/, "");
  return (
    <div
      data-diff-gap
      className="bg-muted/40 px-3 text-xs leading-6 text-studio-faint"
    >
      {gap} unchanged lines
      {context ? <span className="ms-2 opacity-70">{context}</span> : null}
    </div>
  );
}

function StatusIcon({ status }: { status: ChangeStatus }) {
  const className = "size-3.5 shrink-0 text-muted-foreground";
  if (status === "added") return <FilePlus2 aria-hidden="true" className={className} />;
  if (status === "deleted") return <FileMinus2 aria-hidden="true" className={className} />;
  if (status === "renamed") return <FileSymlink aria-hidden="true" className={className} />;
  if (status === "binary") return <ImageIcon aria-hidden="true" className={className} />;
  return <FilePenLine aria-hidden="true" className={className} />;
}
