/** @jsxImportSource react */
import * as React from "react";
import { ChevronRight, FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "@/components/ui/hover-card";
import { RecordedDiffPreview } from "./recorded-diff-preview";
import { cn } from "@/lib/utils";
import {
  type ChangeStatus,
  changeSetByRepository,
  changeSetTitle,
  changeSetTotals,
  fileChangeLabel,
  fileChangeNote,
  isAttributed,
  type FileChange,
  type TurnChangeSet,
} from "./turn-change-set";

const DEFAULT_VISIBLE_FILES = 3;

/**
 * The transcript's result card: a compact summary of an immutable ChangeSet.
 *
 * Deliberately not a diff. The summary lives here; depth belongs in Review. A
 * giant inline diff overwhelms the conversation, and (more importantly) this
 * card must keep addressing *this turn's* patch by id — never "whatever is in
 * the working tree right now".
 */
export function TurnChangeSetCard({
  changeSet,
  onReview,
  onReviewFile,
  onUndo,
  onOpenFile,
  maxVisibleFiles = DEFAULT_VISIBLE_FILES,
}: {
  changeSet: TurnChangeSet;
  onReview?: (changeSetId: string) => void;
  /** Open the review pane on a specific file (a row click). */
  onReviewFile?: (path: string) => void;
  onUndo?: (changeSetId: string) => void;
  /** Opens the file (preview/editor) — the job the old FILES chips did. */
  onOpenFile?: (path: string) => void;
  maxVisibleFiles?: number;
}) {
  const repositories = changeSetByRepository(changeSet);
  const totals = changeSetTotals(changeSet);
  // Significance order across the whole change set; with more than one
  // repository each row says which one it belongs to, so two repositories that
  // both contain `src/index.ts` can never be read as one file.
  // Kept as (repository, file) pairs rather than a path-keyed map: two
  // repositories can both contain `src/index.ts`, and keying by path labelled
  // both rows with whichever repository happened to be last.
  const entries = repositories.flatMap((repository) =>
    repository.files.map((file) => ({ repositoryId: repository.repositoryId, root: repository.root, file })),
  );
  const showRepository = repositories.length > 1;
  // A degraded read (no baseline captured) still has counts, but they are the
  // repository's, not this turn's. Only an attributed set may print them or
  // offer Review — anything else would claim work the turn may not have done.
  const attributed = isAttributed(changeSet);
  const trusted = totals.countsKnown && attributed;
  const hasTextualChange = trusted && (totals.additions > 0 || totals.deletions > 0);
  // Zero counts alone do not mean binary: a new text file outside git has none either.
  const binaryOnly = trusted && !hasTextualChange && entries.every(({ file }) => file.status === "binary");
  const visible = entries.slice(0, maxVisibleFiles);
  const hidden = entries.length - visible.length;

  if (entries.length === 0) return null;

  return (
    <div
      data-turn-changeset={changeSet.id}
      data-changeset-source={changeSet.source}
      className="my-2 w-full overflow-hidden rounded-[10px] border border-border"
    >
      <div className="flex items-center gap-1 py-1 pe-1 ps-3">
        <div className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-2.5">
          <div className="truncate text-[13px] font-medium text-foreground">{changeSetTitle(changeSet)}</div>
          {hasTextualChange ? (
            <div className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
              {totals.additions > 0 ? <span className="text-studio-success">+{totals.additions}</span> : null}
              {totals.deletions > 0 ? <span className="text-studio-danger">−{totals.deletions}</span> : null}
            </div>
          ) : binaryOnly ? (
            // A repository-backed set whose only changes are binary has counts,
            // but "+0 −0" would read exactly like nothing happened.
            <div data-changeset-binary-only className="text-xs text-studio-faint">
              Binary changes only
            </div>
          ) : !attributed ? (
            // No baseline was captured, so this is the repository's current
            // state, not the turn's delta. Say so rather than implying the
            // numbers are Sofia's work.
            <div data-changeset-unattributed className="text-xs text-studio-faint">
              Current working-tree changes shown. Turn attribution unavailable.
            </div>
          ) : (
            // Absent counts must not read as "no changes": a hint-sourced set
            // knows which files were touched and nothing about their size.
            <div data-changeset-unmeasured className="text-xs text-studio-faint">
              Change details weren&rsquo;t recorded for this turn.
            </div>
          )}
        </div>
        {onUndo ? (
          <Button variant="ghost" size="sm" onClick={() => onUndo(changeSet.id)}>
            Undo
          </Button>
        ) : null}
        {/* Only a repository-backed set can be reviewed. A hint-sourced set is a
            touched-file list, and a Review button that opens an empty pane is a
            dead end. */}
        {onReview && trusted && changeSet.source === "git" ? (
          <Button variant="ghost" size="sm" onClick={() => onReview(changeSet.id)}>
            Review
          </Button>
        ) : null}
      </div>
      <div className="border-t border-border/70">
        {visible.map(({ repositoryId, root, file }) => (
          <FileChangeRow
            key={`${repositoryId}:${file.oldPath ?? ""}:${file.path}`}
            file={file}
            root={root}
            showCounts={trusted && hasTextualChange}
            onOpenFile={onOpenFile}
            onReviewFile={onReviewFile && trusted && changeSet.source === "git" ? () => onReviewFile(file.path) : undefined}
            repository={showRepository ? repositoryId : undefined}
            showTurnAttribution={attributed}
          />
        ))}
      </div>
      {hidden > 0 ? (
        <Collapsible>
          <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-1 border-t border-border/70 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:text-foreground">
            Show {hidden} more
            <ChevronRight aria-hidden="true" className="size-3 transition-transform group-data-panel-open:rotate-90" />
          </CollapsibleTrigger>
          <CollapsibleContent className="border-t border-border/70">
            {entries.slice(maxVisibleFiles).map(({ repositoryId, root, file }) => (
              <FileChangeRow
                key={`${repositoryId}:${file.oldPath ?? ""}:${file.path}`}
                file={file}
                root={root}
                showCounts={trusted && hasTextualChange}
                onOpenFile={onOpenFile}
                onReviewFile={onReviewFile && trusted && changeSet.source === "git" ? () => onReviewFile(file.path) : undefined}
                repository={showRepository ? repositoryId : undefined}
                showTurnAttribution={attributed}
              />
            ))}
          </CollapsibleContent>
        </Collapsible>
      ) : null}
    </div>
  );
}

/** `+` added, `−` removed, `→` renamed, `▣` binary; a plain edit gets a file icon. */
function statusMarker(status: ChangeStatus): string {
  if (status === "added") return "+";
  if (status === "deleted") return "−";
  if (status === "renamed") return "→";
  return "▣";
}

function FileChangeRow({
  file,
  root,
  showCounts,
  onOpenFile,
  onReviewFile,
  repository,
  showTurnAttribution,
}: {
  file: FileChange;
  root?: string;
  showCounts: boolean;
  onOpenFile?: (path: string) => void;
  onReviewFile?: () => void;
  /** Shown only when the turn touched more than one repository. */
  repository?: string;
  /**
   * False when the whole set is unattributed. The set-level note already says
   * the changes are not known to be Sofia's, so a per-row "Not from Sofia" would
   * overstate what is actually known.
   */
  showTurnAttribution: boolean;
}) {
  const note = fileChangeNote(file);
  const label = file.status === "renamed" ? fileChangeLabel(file) : root && file.path.startsWith(root.replace(/\/$/, "") + "/") ? file.path.slice(root.replace(/\/$/, "").length + 1) : file.path;
  return (
    <HoverCard>
    <HoverCardTrigger delay={800} render={<div data-file-change={file.path} className="flex min-h-7 items-center gap-2.5 px-3" />}>
      <span
        aria-hidden="true"
        className={cn(
          "flex w-3.5 shrink-0 items-center justify-center font-mono text-xs",
          file.status === "added" && "text-studio-success",
          file.status === "deleted" && "text-studio-danger",
          file.status === "renamed" && "text-amber-11",
          (file.status === "modified" || file.status === "binary") && "text-muted-foreground/70",
        )}
      >
        {file.status === "modified" ? <FileText className="size-3.5" /> : statusMarker(file.status)}
      </span>
      {onReviewFile || onOpenFile ? (
        <button
          type="button"
          onClick={() => (onReviewFile ? onReviewFile() : onOpenFile?.(file.path))}
          title={file.path}
          className="min-w-0 flex-1 cursor-pointer truncate text-left font-mono text-xs text-foreground/90 transition-colors hover:text-foreground"
        >
          {label}
        </button>
      ) : (
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground/90" title={file.path}>
          {repository ? <span className="text-muted-foreground/60">{repository}/</span> : null}
          {label}
        </span>
      )}
      {note ? <span className="shrink-0 text-xs text-studio-faint">{note}</span> : null}
      {showCounts ? (
        <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
          {file.additions ? <span className="text-studio-success">+{file.additions}</span> : null}
          {file.deletions ? <span className="text-studio-danger">−{file.deletions}</span> : null}
        </span>
      ) : null}
      {showTurnAttribution && !file.attributedToTurn ? (
        // Pre-existing work the turn did not make: never part of Undo.
        <span className={cn("shrink-0 text-xs text-studio-faint")}>Not from Sofia</span>
      ) : null}
    </HoverCardTrigger>
    {file.recordedPatch ? <HoverCardContent className="w-[min(48rem,90vw)] overflow-hidden rounded-xl border border-border bg-popover p-0 shadow-2xl" align="center" side="top" sideOffset={0}>
      <RecordedDiffPreview patch={file.recordedPatch} path={label} additions={file.additions} deletions={file.deletions} />
    </HoverCardContent> : null}
    </HoverCard>
  );
}
