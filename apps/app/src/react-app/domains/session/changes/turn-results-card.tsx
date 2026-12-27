/** @jsxImportSource react */
import { useState, type ComponentProps } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FolderOpen, Share } from "lucide-react";

import { getDesktopFileThumbnail, openDesktopPath, revealDesktopItemInDir, shareDesktopFile } from "@/app/lib/desktop";
import { isElectronRuntime, isMacPlatform } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { usePlatform } from "@/react-app/kernel/platform";
import { ArtifactIcon } from "../artifacts/artifact-icon";
import { targetFromFile } from "../artifacts/open-target";
import { TurnChangeSetCard } from "./turn-change-set-card";
import { resultsTitle, splitTurnResults, type ResultFile } from "./turn-results";

const SHOWN = 4;

/** What a finished turn left behind: files to open, then any other changes. */
export function TurnOutcome({ changeSet, onOpenFile, onUndo, ...card }: ComponentProps<typeof TurnChangeSetCard>) {
  const { results, changes } = splitTurnResults(changeSet);
  return (
    <>
      {results.length > 0 ? (
        <TurnResults files={results} onOpen={onOpenFile} onUndo={!changes && onUndo ? () => onUndo(changeSet.id) : undefined} />
      ) : null}
      {changes ? <TurnChangeSetCard {...card} changeSet={changes} onOpenFile={onOpenFile} onUndo={onUndo} /> : null}
    </>
  );
}

function TurnResults({ files, onOpen, onUndo }: { files: ResultFile[]; onOpen?: (path: string) => void; onUndo?: () => void }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? files : files.slice(0, SHOWN);
  return (
    <section data-turn-results="" aria-label={resultsTitle(files)} className="my-2 w-full">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="text-[13px] font-medium text-foreground">{resultsTitle(files)}</h3>
        {onUndo ? <Button variant="ghost" size="sm" onClick={onUndo}>Undo</Button> : null}
      </div>
      <ul className={cn("mt-1 grid gap-2.5", files.length > 1 && "sm:grid-cols-2")}>
        {shown.map((file) => <ResultTile key={file.path} file={file} onOpen={onOpen} />)}
      </ul>
      {files.length > SHOWN ? (
        <Button variant="ghost" size="sm" className="mt-1" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer" : `Show ${files.length - SHOWN} more`}
        </Button>
      ) : null}
    </section>
  );
}

function ResultTile({ file, onOpen }: { file: ResultFile; onOpen?: (path: string) => void }) {
  const platform = usePlatform();
  // A file on another computer has no app here to open it.
  const local = isElectronRuntime() && platform.capabilities.revealInFileManager;
  const { data: thumbnail } = useQuery({
    queryKey: ["file-thumbnail", file.path],
    queryFn: () => getDesktopFileThumbnail(file.path, 640),
    enabled: local,
    staleTime: 10_000,
  });
  const run = (action: () => Promise<unknown>, failure: string) => {
    action().catch((error) => toast.error(error instanceof Error ? error.message : failure));
  };
  return (
    <li data-result-file={file.name} className="group/result overflow-hidden rounded-[10px] border border-border bg-card">
      <button
        type="button"
        onClick={() => onOpen?.(file.path)}
        aria-label={`Preview ${file.name}`}
        className="block aspect-[16/10] w-full cursor-pointer overflow-hidden border-b border-border bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60"
      >
        {thumbnail
          ? <img src={thumbnail} alt="" className="size-full object-cover object-top" />
          : <span className="flex size-full items-center justify-center"><ArtifactIcon type={targetFromFile(file.path, 90, "result")?.preview ?? "external"} className="size-8" /></span>}
      </button>
      <div className="truncate px-3 pt-2 text-[13px] font-medium text-foreground" title={file.path}>{file.name}</div>
      <div className="flex min-h-8 items-center pb-1 pe-1.5 ps-3">
        <div className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{file.kind}{file.updated ? " · updated" : ""}</div>
        {local ? (
          <>
            {isMacPlatform() ? (
              <TileAction label="Share" onClick={() => run(async () => {
                if (!await shareDesktopFile(file.path)) throw new Error("This file is no longer there.");
              }, "Could not share this file.")}><Share /></TileAction>
            ) : null}
            <TileAction label="Show in folder" onClick={() => run(() => revealDesktopItemInDir(file.path), "Could not show this file.")}><FolderOpen /></TileAction>
            <TileAction label="Open in its app" onClick={() => run(() => openDesktopPath(file.path), "Could not open this file.")}><ExternalLink /></TileAction>
          </>
        ) : null}
      </div>
    </li>
  );
}

function TileAction({ label, ...props }: { label: string } & ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} {...props} />} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
