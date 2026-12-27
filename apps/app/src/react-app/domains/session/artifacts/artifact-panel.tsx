import { useChangeSetStore } from "../changes/change-set-store";
import { SourceImagePanel } from "../panel/source-image-panel";
import { workspaceFilePath } from "./workspace-file-path";
/** @jsxImportSource react */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, FolderOpen, X } from "lucide-react";

import type { SofiaServerClient } from "@/app/lib/sofia-server";
import { getDesktopFileIcon, openDesktopPath, revealDesktopItemInDir } from "@/app/lib/desktop";
import { isElectronRuntime } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePlatform } from "@/react-app/kernel/platform";
import { type ArtifactPanelTab, resolveArtifactPanelTarget, usePanelTabStore } from "../panel/panel-tab-store";
import { type BinaryData, type Data, type OpenTarget, type OpenTargetRange, type TextData } from "./open-target";
import { HTMLPreview, MarkdownPreview, PdfPreview, PreviewError, PreviewLoading, PreviewUnavailable, TextRangePreview } from "./preview";
import { DiffLines } from "@/components/ui/tool";

const ArtifactTextEditor = lazy(() =>
  import("./artifact-text-editor").then((module) => ({ default: module.ArtifactTextEditor })),
);
const ArtifactSpreadsheetEditor = lazy(() =>
  import("./artifact-spreadsheet-editor").then((module) => ({ default: module.ArtifactSpreadsheetEditor })),
);

const OfficePreview = lazy(() => import("./office/office-preview"));
/** Word and PowerPoint files since 2007; older ones are a different format. */
const OFFICE_FILE = /\.(?:docx|docm|dotx|pptx|pptm|potx|ppsx)$/i;

const EMPTY_TRANSCRIPT_TARGETS: OpenTarget[] = [];
const MARKDOWN_PRIMITIVE_EVAL_ARTIFACT_PATH = "artifacts/markdown-primitive-proof.md";
const MARKDOWN_PRIMITIVE_EVAL_ARTIFACT_NAME = "markdown-primitive-proof.md";

function isMarkdownPrimitiveEvalArtifact(target: OpenTarget) {
  return import.meta.env.DEV &&
    target.kind === "file" &&
    target.reason === "eval" &&
    target.value === MARKDOWN_PRIMITIVE_EVAL_ARTIFACT_PATH &&
    target.name === MARKDOWN_PRIMITIVE_EVAL_ARTIFACT_NAME;
}

type ArtifactPanelProps = {
  sessionId: string;
  tab: ArtifactPanelTab;
  client: SofiaServerClient | null;
  workspaceId: string | null;
  workspaceRoot: string;
  isRemoteWorkspace?: boolean;
  onClose: () => void;
};

type ArtifactPanelViewProps = {
  sessionId: string;
  client: SofiaServerClient;
  workspaceId: string;
  workspaceRoot: string;
  isRemoteWorkspace?: boolean;
  target: OpenTarget;
  /** Ephemeral read range / call diff carried by the click, not the file. */
  range?: OpenTargetRange;
  diff?: string;
  onClose: () => void;
};

type ArtifactQueryState =
  | (TextData & { updatedAt: number | null })
  | (BinaryData & { contentType: string | null; updatedAt: number | null });

type SaveArtifactInput = Data & { baseUpdatedAt: number | null };

function absoluteWorkspacePath(root: string, path: string) {
  const cleanRoot = root.trim().replace(/[/\\]+$/, "");
  const cleanPath = path.trim().replace(/^\.\//, "");
  if (/^(?:\/|[A-Za-z]:[/\\])/.test(cleanPath)) return cleanPath;
  
  return cleanRoot ? `${cleanRoot}/${cleanPath}` : cleanPath;
}

function isTextContent(target: OpenTarget): boolean {
  return ["markdown", "text", "sheet", "html"].includes(target.preview) && !/\.(xlsx|xls|ods)$/i.test(target.value);
}

export function ArtifactPanel({ sessionId, tab, client, workspaceId, workspaceRoot, isRemoteWorkspace = false, onClose }: ArtifactPanelProps) {
  const transcriptTargets = usePanelTabStore((state) => state.transcriptArtifactTargets[sessionId] ?? EMPTY_TRANSCRIPT_TARGETS);
  const target = resolveArtifactPanelTarget(tab, transcriptTargets);

  if (!target || !client || !workspaceId) {
    return null;
  }

  return (
    <ArtifactPanelView
      sessionId={sessionId}
      client={client}
      workspaceId={workspaceId}
      workspaceRoot={workspaceRoot}
      isRemoteWorkspace={isRemoteWorkspace}
      target={target}
      range={tab.range}
      diff={tab.diff}
      onClose={onClose}
    />
  );
}

function ArtifactPanelView({ sessionId, client, workspaceId, workspaceRoot, isRemoteWorkspace = false, target, range, diff, onClose }: ArtifactPanelViewProps) {
  const filePath = workspaceFilePath(workspaceRoot, target.value);
  const platform = usePlatform();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [showFullFile, setShowFullFile] = useState(false);
  const [draft, setDraft] = useState("");
  const lastSyncedRef = useRef<string | null>(null);
  const failedDraftRef = useRef<string | null>(null);
  const isDirectTextEdit = isTextContent(target) && target.preview === "markdown" && !isMarkdownPrimitiveEvalArtifact(target);
  const externalPath = useMemo(() => target.kind === "file" ? absoluteWorkspacePath(workspaceRoot, target.value) : target.value, [target.kind, target.value, workspaceRoot]);
  const canUseDesktopFileActions = target.kind === "file" && !isRemoteWorkspace && platform.capabilities.revealInFileManager;

  const { data: fileIcon } = useQuery<string | null>({
    queryKey: ["desktop-file-icon", externalPath] as const,
    queryFn: async () => getDesktopFileIcon(externalPath, "small"),
    enabled: canUseDesktopFileActions && isElectronRuntime(),
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
  });

  const { data, error, isError, isLoading } = useQuery<ArtifactQueryState>({
    queryKey: ["artifact-panel", workspaceId, target.id, target.updatedAt ?? null] as const,
    queryFn: async () => {
      if (target.kind === "url") {
        throw new Error("URLs open in browser tabs.");
      }
      else if (target.exists === false) {
        throw new Error("File not found in this workspace.");
      }

      if (isTextContent(target)) {
        const result = await client.readWorkspaceFile(workspaceId, filePath);

        return { kind: "text", data: result.content, updatedAt: result.updatedAt ?? null };
      }

      const result = await client.downloadWorkspaceFile(workspaceId, filePath);

      return { kind: "binary", data: result.data, contentType: result.contentType, updatedAt: target.updatedAt ?? null };
    },
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
  });

  const [binaryObjectUrl, setBinaryObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!data || data.kind !== "binary") {
      setBinaryObjectUrl(null);

      return;
    }

    const fallbackType = target.preview === "pdf" ? "application/pdf" : "application/octet-stream";
    const url = URL.createObjectURL(new Blob([data.data], { type: data.contentType ?? fallbackType }));

    setBinaryObjectUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [data, target.preview]);

  useEffect(() => {
    setEditing(false);
    setDraft("");
    setShowFullFile(false);
    lastSyncedRef.current = null;
    failedDraftRef.current = null;
  }, [target.id, workspaceId, diff]);

  useEffect(() => {
    if (data?.kind === "text" && data.data !== lastSyncedRef.current) {
      lastSyncedRef.current = data.data;
      setDraft(data.data);
    }
  }, [data]);

  const { mutate, mutateAsync, isPending: isSaving } = useMutation({
    mutationFn: async (input: SaveArtifactInput) => {
      if (target.kind !== "file") {
        throw new Error("Cannot save non-file artifact.");
      }

      if (input.kind === "text") {
        return client.writeWorkspaceFile(workspaceId, { path: filePath, content: input.data, baseUpdatedAt: input.baseUpdatedAt });
      }

      return client.writeWorkspaceBinaryFile(workspaceId, { path: filePath, data: input.data, baseUpdatedAt: input.baseUpdatedAt });
    },
    onSuccess: (result, input) => {
      queryClient.setQueryData<ArtifactQueryState>(
        ["artifact-panel", workspaceId, target.id, target.updatedAt ?? null] as const,
        input.kind === "text"
          ? { kind: "text", data: input.data, updatedAt: result.updatedAt ?? null }
          : { kind: "binary", data: input.data, contentType: data?.kind === "binary" ? data.contentType : null, updatedAt: result.updatedAt ?? null },
      );

      if (input.kind === "text") {
        lastSyncedRef.current = input.data;
        failedDraftRef.current = null;
      }
    },
    onError: (cause, input) => {
      if (input.kind === "text") {
        failedDraftRef.current = input.data;
      }

      toast.error(cause instanceof Error ? cause.message : "Could not save changes.");
    },
  });

  const download = async () => {
    if (target.kind === "url") {
      return;
    }
    
    const result = await client.downloadWorkspaceFile(workspaceId, filePath);
    const url = URL.createObjectURL(new Blob([result.data], { type: result.contentType ?? "application/octet-stream" }));
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = target.name;
    anchor.click();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openExternal = async () => {
    if (target.kind === "url") {
      window.open(target.value, "_blank", "noopener,noreferrer");

      return;
    }
    else if (!isRemoteWorkspace) {
      try {
        await openDesktopPath(externalPath);
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : "Could not open this file.");
      }

      return;
    }

    await download();
  };

  const revealExternal = async () => {
    if (target.kind !== "file" || isRemoteWorkspace) return;
    try {
      await revealDesktopItemInDir(externalPath);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not show this file in your file manager.");
    }
  };

  const isTextEditing = data?.kind === "text" && (editing || isDirectTextEdit);
  const isDirty = data?.kind === "text" && draft !== data.data;

  // Asking for a change while the file is open should show the changed file.
  const latestTurn = useChangeSetStore((state) => state.latestBySession[sessionId]);
  const shownTurn = useRef(latestTurn);
  useEffect(() => {
    if (shownTurn.current === latestTurn || isDirty || isSaving) return;
    shownTurn.current = latestTurn;
    void queryClient.invalidateQueries({ queryKey: ["artifact-panel", workspaceId, target.id] });
  }, [isDirty, isSaving, latestTurn, queryClient, target.id, workspaceId]);

  useEffect(() => {
    if (
      target.kind !== "file" ||
      data?.kind !== "text" ||
      !(editing || isDirectTextEdit) ||
      isSaving ||
      draft === data.data ||
      draft === failedDraftRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      mutate({ kind: "text", data: draft, baseUpdatedAt: data.updatedAt });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [draft, data, editing, isDirectTextEdit, isSaving, target.kind, mutate]);

  const saveSpreadsheetContent = async (payload: Data) => {
    if (target.kind !== "file") {
      return;
    }

    await mutateAsync({
      ...payload,
      baseUpdatedAt: data?.kind === payload.kind ? data.updatedAt : target.updatedAt ?? null,
    });
  };

  if(target.preview === "image" && data?.kind === "binary" && binaryObjectUrl) {
    return <SourceImagePanel key={target.id} src={binaryObjectUrl} label={target.name} onOpenExternal={canUseDesktopFileActions ? ()=>void openExternal() : undefined}/>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-dls-canvas">
      <div className="shrink-0 border-b border-border bg-dls-canvas">
        <div className="flex h-10 items-center gap-2 pe-2 ps-4">
          <div className="min-w-0 flex-1 flex items-center gap-1.5">
            {fileIcon ? (
              <img src={fileIcon} alt="" className="h-4 w-4 shrink-0 object-contain" />
            ) : null}
            <h3 className="min-w-0 truncate text-sm font-medium text-foreground">
              {target.name}
            </h3>
            <span className="shrink-0 text-xs text-muted-foreground">
              {target.exists === false ? "missing" : diff && !showFullFile ? "changes" : isTextEditing ? (isSaving || isDirty ? "Saving\u2026" : "Saved") : ""}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
          {diff && !showFullFile ? (
            <Button variant="ghost" size="sm" onClick={() => setShowFullFile(true)}>Open full file</Button>
          ) : null}
          {isTextContent(target) && data?.kind === "text" && !isDirectTextEdit && (!diff || showFullFile) ? (
            <Tooltip>
              <TooltipTrigger
                render={(
                  <Button variant="ghost" size="sm" onClick={() => setEditing((value) => !value)}>{editing ? "Done" : "Edit"}</Button>
                )}
              />
              <TooltipContent>{editing ? "Stop editing" : "Edit artifact"}</TooltipContent>
            </Tooltip>
          ) : null}
          {target.kind === "file" ? (
            <Tooltip>
              <TooltipTrigger
                render={(
                  <Button variant="ghost" size="icon-sm" onClick={() => void download()} aria-label="Download artifact">
                    <Download />
                  </Button>
                )}
              />
              <TooltipContent>Download artifact</TooltipContent>
            </Tooltip>
          ) : null}
          {canUseDesktopFileActions ? (
            <Tooltip>
              <TooltipTrigger
                render={(
                  <Button variant="ghost" size="icon-sm" onClick={() => void revealExternal()} aria-label="Show in folder">
                    <FolderOpen />
                  </Button>
                )}
              />
              <TooltipContent>Show in folder</TooltipContent>
            </Tooltip>
          ) : null}
          {target.kind === "url" || isRemoteWorkspace || canUseDesktopFileActions ? (
            <Tooltip>
              <TooltipTrigger
                render={(
                  <Button variant="ghost" size="icon-sm" onClick={() => void openExternal()} aria-label={isRemoteWorkspace ? "Download artifact" : "Open externally"}>
                    <ExternalLink />
                  </Button>
                )}
              />
              <TooltipContent>{isRemoteWorkspace ? "Download artifact" : "Open externally"}</TooltipContent>
            </Tooltip>
          ) : null}
          <Tooltip>
            <TooltipTrigger
              render={(
                <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close artifact">
                  <X />
                </Button>
              )}
            />
            <TooltipContent>Close artifact</TooltipContent>
          </Tooltip>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {diff && !showFullFile ? (
          <div className="h-full overflow-auto p-3">
            <DiffLines diff={diff} className="max-h-none" />
          </div>
        ) : isLoading || (data?.kind === "binary" && !binaryObjectUrl) ? (
          <PreviewLoading />
        ) : isError ? (
          <PreviewError message={error instanceof Error ? error.message : "Failed to load artifact" } />
        ) : data?.kind === "text" && (editing || isDirectTextEdit) ? (
          <TextEditor value={draft} language={target.preview === "markdown" ? "markdown" : "text"} filePath={target.name} onChange={setDraft} />
        ) : target.preview === "markdown" && data?.kind === "text" ? (
          <MarkdownPreview content={data.data} />
        ) : target.preview === "sheet" ? (
          <SheetEditor
            name={target.name}
            content={data ?? { kind: "binary", data: new ArrayBuffer(0) }}
            saving={isSaving}
            onSave={saveSpreadsheetContent}
          />
        ) : target.preview === "html" && data?.kind === "text" ? (
          <HTMLPreview type="text" title={target.name} content={data.data} />
        ) : target.preview === "image" && data?.kind === "binary" && binaryObjectUrl ? (
          <SourceImagePanel key={target.id} src={binaryObjectUrl} label={target.name} />
        ) : target.preview === "pdf" && data?.kind === "binary" && binaryObjectUrl ? (
          <PdfPreview url={binaryObjectUrl} title={target.name} />
        ) : data?.kind === "binary" && binaryObjectUrl && target.preview === "html" ? (
          <HTMLPreview type="binary" title={target.name} url={binaryObjectUrl} />
        ) : data?.kind === "binary" && (target.preview === "document" || target.preview === "slides") && OFFICE_FILE.test(target.value) ? (
          <Suspense fallback={<PreviewLoading />}><OfficePreview data={data.data} kind={target.preview} name={target.name} /></Suspense>
        ) : data?.kind === "text" ? (
          range ? <TextRangePreview content={data.data} path={target.name} range={range} /> : <TextEditor readOnly value={data.data} language="text" filePath={target.name} />
        ) : (
          <PreviewUnavailable />
        )}
      </div>
    </div>
  );
}

function TextEditor(props: React.ComponentProps<typeof ArtifactTextEditor>) {
  return (
    <Suspense fallback={<PreviewLoading />}>
      <ArtifactTextEditor {...props} />
    </Suspense>
  );
}

interface SheetEditorProps extends React.ComponentProps<typeof ArtifactSpreadsheetEditor> {
  
}

function SheetEditor({ className, ...props }: SheetEditorProps) {
  return (
    <Suspense fallback={<PreviewLoading />}>
      <ArtifactSpreadsheetEditor
        className={className}
        {...props}
      />
    </Suspense>
  );
}
