/** @jsxImportSource react */
import { useRef, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { taskAttachment, type DraggedTask } from "@/react-app/domains/session/task-context";
import { ProjectComposerStrip } from "./project-composer-strip";
import type { Agent } from "@/app/lib/engine-types";

import type { CloudImportedPlugin } from "@/app/cloud/import-state";
import { createDenClient, readDenSettings } from "@/app/lib/den";
import type { SofiaServerClient } from "@/app/lib/sofia-server";
import type { ComposerAttachment, McpServerEntry, McpStatusMap, ModelOption, ModelRef, SkillCard, SlashCommandOption } from "@/app/types";
import { t } from "@/i18n";
import type { ComposerSettingsSection } from "@/react-app/domains/settings/library";
import { ReactSessionComposer } from "@/react-app/domains/session/surface/composer/composer";
import { encodeComposerMentionValue, type ComposerMentionKind } from "@/react-app/domains/session/surface/composer/mention-encoding";
import { createMessageReference, serializeMessageReference } from "@/react-app/domains/session/surface/composer/message-reference";
import {
  createPastedTextChip,
  createPastedTextFile,
  resolvePastedTextPlaceholders,
  type PastedTextChip,
} from "@/react-app/domains/session/surface/composer/pasted-text";
import {
  loadSessionConnectCapabilities,
  readCachedConnectCapabilities,
  readCloudInventoryScope,
} from "@/react-app/domains/connections/cloud-inventory-cache";
import { connectPluginsForComposer, EMPTY_CONNECT_CAPABILITY_INVENTORY } from "@/react-app/domains/session/surface/connect-capability-inventory";
import { resolveAttachmentFileMetadata } from "@/react-app/domains/session/sync/attachment-file-part";

/**
 * Workspace-scoped wiring for the new-task composer. Everything here is
 * route-level state (default model prefs, selected agent, workspace client),
 * so choices made before the session exists carry into the session that the
 * hero creates.
 */
export type NewTaskComposerContext = {
  client: SofiaServerClient | null;
  workspaceId: string | null;
  workspaceRoot?: string;
  projects?: readonly { id: string; name: string; path: string }[];
  onSelectProject?: (id: string) => void;
  /** Pick a folder to work in that is not a project yet. */
  onAddProject?: () => void;
  onOpenTask?: (sessionId: string) => void;
  mentions?: Record<string, ComposerMentionKind>;
  onMentionsChange?: React.Dispatch<React.SetStateAction<Record<string, ComposerMentionKind>>>;
  pastedText?: PastedTextChip[];
  onPastedTextChange?: React.Dispatch<React.SetStateAction<PastedTextChip[]>>;
  draft?: string;
  onDraftChange?: (value: string) => void;
  attachments?: ComposerAttachment[];
  onAttachmentsChange?: React.Dispatch<React.SetStateAction<ComposerAttachment[]>>;
  selectedModel: ModelRef;
  modelOptions?: readonly ModelOption[];
  modelUnavailable?: boolean;
  modelUnavailableMessage?: string | null;
  organizationModelsEmpty?: boolean;
  onRefreshOrganizationModels?: () => void | Promise<void>;
  modelPickerOpen: boolean;
  onModelPickerOpenChange: (open: boolean) => void;
  onModelChange: (model: ModelRef, variant?: string | null) => void;
  sofiaModelsEntitled?: boolean;
  sofiaModelsSyncing?: boolean;
  modelVariantLabel: string;
  modelVariant: string | null;
  modelBehaviorOptions?: { value: string | null; label: string }[];
  onModelVariantChange: (value: string | null) => void;
  agentLabel: string;
  selectedAgent: string | null;
  listAgents: () => Promise<Agent[]>;
  onSelectAgent: (agent: string | null) => void;
  listCommands: () => Promise<SlashCommandOption[]>;
  searchFiles: (query: string) => Promise<string[]>;
  isRemoteWorkspace: boolean;
  isSandboxWorkspace: boolean;
  onOpenSettingsSection?: (section: ComposerSettingsSection) => void;
};

export type NewTaskComposerProps = {
  draft: string;
  onDraftChange: (value: string) => void;
  /** Called with a non-empty draft and in-memory attachments; the caller creates the session (and workspace if needed). */
  onRunTask: (resolvedDraft: string, attachments: ComposerAttachment[]) => void;
  /** Disable submission while a default workspace is being prepared. */
  busy: boolean;
  context: NewTaskComposerContext | null;
};

const noop = () => {};
const emptyAgents = async (): Promise<Agent[]> => [];
const emptyCommands = async (): Promise<SlashCommandOption[]> => [];
const emptyFiles = async (): Promise<string[]> => [];
const FALLBACK_MODEL: ModelRef = { providerID: "", modelID: "" };

/**
 * The real session composer, reused for the "What do you need done?" empty
 * state. The draft (including skill/mention tokens) is seeded into the
 * created session's composer, so pills typed here survive the handoff.
 * Attachments are collected before the session exists and seeded into the
 * created session, where the normal send path uploads them into the workspace.
 */
export function NewTaskComposer(props: NewTaskComposerProps) {
  const [localMentions, setLocalMentions] = useState<Record<string, ComposerMentionKind>>({});
  const mentions = props.context?.mentions ?? localMentions;
  const setMentions = props.context?.onMentionsChange ?? setLocalMentions;
  const [localAttachments, setLocalAttachments] = useState<ComposerAttachment[]>([]);
  const attachments = props.context?.attachments ?? localAttachments;
  const setAttachments = props.context?.onAttachmentsChange ?? setLocalAttachments;
  const [skills, setSkills] = useState<SkillCard[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerEntry[]>([]);
  const [mcpStatuses, setMcpStatuses] = useState<McpStatusMap>({});
  const [mcpStatus, setMcpStatus] = useState<string | null>(null);
  const [importedPlugins, setImportedPlugins] = useState<CloudImportedPlugin[]>([]);
  const [localPastedText, setLocalPastedText] = useState<PastedTextChip[]>([]);
  const pastedText = props.context?.pastedText ?? localPastedText;
  const setPastedText = props.context?.onPastedTextChange ?? setLocalPastedText;
  const draftRef = useRef(props.draft);
  draftRef.current = props.draft;
  const skillsConnectPushRef = useRef(0);
  const mcpConnectPushRef = useRef(0);
  const pluginConnectPushRef = useRef(0);
  const context = props.context;
  const workspaceClient = context?.client ?? null;
  const workspaceId = context?.workspaceId ?? null;

  const listSkills = workspaceClient && workspaceId
    ? async (): Promise<SkillCard[]> => {
        const pushId = ++skillsConnectPushRef.current;
        // Paint cached Connect inventory instantly; the fresh fan-out lands live.
        const scope = readCloudInventoryScope();
        const cachedConnect = (scope ? readCachedConnectCapabilities(scope) : null) ?? EMPTY_CONNECT_CAPABILITY_INVENTORY;
        const connectPromise = loadSessionConnectCapabilities();
        const response = await workspaceClient.listSkills(workspaceId, { includeGlobal: true });
        const localSkills = (response.items ?? []).map((skill) => ({
          name: skill.name,
          path: skill.path,
          description: skill.description,
          trigger: skill.trigger,
          scope: skill.scope,
          origin: "local",
        } satisfies SkillCard));
        void connectPromise.then((connect) => {
          if (skillsConnectPushRef.current !== pushId) return;
          setSkills([...localSkills, ...connect.skills]);
        });
        const next = [...localSkills, ...cachedConnect.skills];
        setSkills(next);
        return next;
      }
    : undefined;

  const listMcp = workspaceClient && workspaceId
    ? async (): Promise<{ servers: McpServerEntry[]; statuses: McpStatusMap; status: string | null }> => {
        const pushId = ++mcpConnectPushRef.current;
        const scope = readCloudInventoryScope();
        const cachedConnect = (scope ? readCachedConnectCapabilities(scope) : null) ?? EMPTY_CONNECT_CAPABILITY_INVENTORY;
        const connectPromise = loadSessionConnectCapabilities();
        const response = await workspaceClient.listMcp(workspaceId);
        const localServers = (response.items ?? []).map((entry) => ({
          name: entry.name,
          config: entry.config as McpServerEntry["config"],
          source: entry.source,
          origin: entry.name === "sofia-cloud" ? "sofia-connect" : "local",
        } satisfies McpServerEntry));
        void connectPromise.then((connect) => {
          if (mcpConnectPushRef.current !== pushId) return;
          const freshServers = [...localServers, ...connect.mcpServers];
          const freshStatus = freshServers.length ? null : "No MCP servers loaded.";
          setMcpServers(freshServers);
          setMcpStatuses(connect.mcpStatuses);
          setMcpStatus(freshStatus);
        });
        const servers = [...localServers, ...cachedConnect.mcpServers];
        const statuses = cachedConnect.mcpStatuses;
        const status = servers.length ? null : "No MCP servers loaded.";
        setMcpServers(servers);
        setMcpStatuses(statuses);
        setMcpStatus(status);
        return { servers, statuses, status };
      }
    : undefined;

  const listImportedPlugins = async (): Promise<CloudImportedPlugin[]> => {
    const pushId = ++pluginConnectPushRef.current;
    const scope = readCloudInventoryScope();
    const cachedConnect = (scope ? readCachedConnectCapabilities(scope) : null) ?? EMPTY_CONNECT_CAPABILITY_INVENTORY;
    const connectPromise = loadSessionConnectCapabilities();
    void connectPromise.then((connect) => {
      if (pluginConnectPushRef.current !== pushId) return;
      setImportedPlugins(connectPluginsForComposer(connect.plugins));
    });
    const plugins = connectPluginsForComposer(cachedConnect.plugins);
    setImportedPlugins(plugins);
    return plugins;
  };

  const handleAddChat = (task: DraggedTask) => {
    if (!workspaceClient) return;
    const rest = props.draft.replace(/@([^\s@]*)$/, "");
    props.onDraftChange(rest);
    void taskAttachment(workspaceClient, task).then((attachment) => {
      setAttachments((current) => [...current.filter((entry) => entry.id !== attachment.id), attachment]);
      // Read again: more may have been typed while the chat was fetched.
      const marker = `[attachment ${attachment.id}]`;
      if (!draftRef.current.includes(marker)) props.onDraftChange(`${draftRef.current}${marker}`);
    }).catch((error: unknown) => toast.error("Couldn’t add that chat", { description: error instanceof Error ? error.message : undefined }));
  };

  const handleInsertMention = (kind: ComposerMentionKind, value: string) => {
    // @agent mentions switch the pending task's agent instead of inserting a
    // mention token (mirrors the session composer, #2101).
    if (kind === "agent") {
      props.onDraftChange(props.draft.replace(/@([^\s@]*)$/, ""));
      context?.onSelectAgent(value);
      return;
    }
    const token = kind === "file" ? serializeMessageReference(createMessageReference(value, workspaceId ?? "", context?.workspaceRoot)) : `@${encodeComposerMentionValue(value)}`;
    props.onDraftChange(props.draft.replace(/@([^\s@]*)$/, `${token} `));
    setMentions((previous) => ({ ...previous, [value]: kind }));
  };

  const handlePasteText = (text: string) => {
    const pasted = createPastedTextChip(text);
    setPastedText((current) => [...current, pasted]);
    props.onDraftChange(`${props.draft}[pasted text ${pasted.label}]`);
    if (pasted.inline) return;
    // Too big to inline: the chip stays, and the content reaches the model as a
    // file it can read rather than as an enormous inline blob.
    const file = createPastedTextFile(pasted);
    setAttachments((current) => [
      ...current,
      {
        id: `att-${pasted.id}`,
        name: file.name,
        mimeType: file.type,
        size: file.size,
        kind: "file",
        file,
      },
    ]);
  };

  const handleExpandPastedText = (id: string) => {
    const pasted = pastedText.find((item) => item.id === id);
    if (!pasted) return;
    props.onDraftChange(props.draft.replace(`[pasted text ${pasted.label}]`, pasted.text));
    setPastedText((current) => current.filter((item) => item.id !== id));
  };

  const handleRemovePastedText = (id: string) => {
    const pasted = pastedText.find((item) => item.id === id);
    if (!pasted) return;
    props.onDraftChange(props.draft.replace(`[pasted text ${pasted.label}]`, ""));
    setPastedText((current) => current.filter((item) => item.id !== id));
  };

  const handleDraftChange = (value: string) => {
    props.onDraftChange(value);
    const idsInDraft = new Set(
      [...value.matchAll(/\[attachment ([^\]]+)\]/g)].map((match) => match[1]).filter((id): id is string => Boolean(id)),
    );
    setAttachments((current) => {
      const retained = current.filter((attachment) => idsInDraft.has(attachment.id));
      if (retained.length === current.length) return current;
      for (const attachment of current) {
        if (!idsInDraft.has(attachment.id)) revokeAttachmentPreview(attachment);
      }
      return retained;
    });
  };

  const handleAttachFiles = (files: File[]) => {
    if (!files.length) return;
    const next: ComposerAttachment[] = files.map((file) => {
      const metadata = resolveAttachmentFileMetadata(file);
      return {
        id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        name: file.name,
        mimeType: metadata.mime,
        size: file.size,
        kind: metadata.kind,
        file,
        previewUrl: metadata.kind === "image" ? URL.createObjectURL(file) : undefined,
      };
    });
    setAttachments((current) => [...current, ...next]);
    props.onDraftChange(`${props.draft}${next.map((attachment) => `[attachment ${attachment.id}]`).join("")}`);
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((current) => {
      const target = current.find((item) => item.id === id);
      if (target) revokeAttachmentPreview(target);
      return current.filter((item) => item.id !== id);
    });
    props.onDraftChange(props.draft.replaceAll(`[attachment ${id}]`, ""));
  };

  const handleRunTask = () => {
    props.onRunTask(resolvePastedTextPlaceholders(props.draft, pastedText), attachments);
  };

  const handleUnsupportedFileLinks = (links: string[]) => {
    if (!links.length) return;
    props.onDraftChange(`${props.draft}${props.draft && !props.draft.endsWith("\n") ? "\n" : ""}${links.join("\n")}`);
  };

  return (
    <div className="w-full">
    <ReactSessionComposer
      draft={props.draft}
      mentions={mentions}
      onDraftChange={handleDraftChange}
      onTranscribeAudio={workspaceClient
        ? async (clip) => (await workspaceClient.transcribeVoice({
            ...clip,
            ...(typeof navigator !== "undefined" && navigator.language ? { language: navigator.language } : {}),
          })).text
        : undefined}
      onSend={handleRunTask}
      onSteer={noop}
      onQueue={noop}
      onStop={noop}
      busy={false}
      steering={false}
      submissionPreparing={props.busy}
      queuedCount={0}
      disabled={Boolean(context?.modelUnavailable)}
      modelUnavailable={context?.modelUnavailable}
      modelUnavailableMessage={context?.modelUnavailableMessage}
      organizationModelsEmpty={context?.organizationModelsEmpty}
      statusLabel=""
      modelPickerOpen={context?.modelPickerOpen ?? false}
      selectedModel={context?.selectedModel ?? FALLBACK_MODEL}
      modelOptions={context?.modelOptions}
      sofiaModelsEntitled={context?.sofiaModelsEntitled}
      sofiaModelsSyncing={context?.sofiaModelsSyncing}
      onRefreshOrganizationModels={context?.onRefreshOrganizationModels}
      onModelPickerOpenChange={context?.onModelPickerOpenChange ?? noop}
      onModelChange={context?.onModelChange ?? noop}
      attachments={attachments}
      attachmentsUploading={props.busy && attachments.length > 0}
      onAttachFiles={handleAttachFiles}
      onRemoveAttachment={handleRemoveAttachment}
      attachmentsEnabled
      attachmentsDisabledReason={null}
      modelVariantLabel={context?.modelVariantLabel ?? ""}
      modelVariant={context?.modelVariant ?? null}
      modelBehaviorOptions={context?.modelBehaviorOptions}
      onModelVariantChange={context?.onModelVariantChange ?? noop}
      agentLabel={context?.agentLabel ?? t("session.default_agent")}
      selectedAgent={context?.selectedAgent ?? null}
      listAgents={context?.listAgents ?? emptyAgents}
      onSelectAgent={context?.onSelectAgent ?? noop}
      listCommands={context?.listCommands ?? emptyCommands}
      listSkills={listSkills}
      skills={skills}
      listMcp={listMcp}
      mcpServers={mcpServers}
      mcpStatus={mcpStatus}
      mcpStatuses={mcpStatuses}
      listImportedPlugins={listImportedPlugins}
      importedPlugins={importedPlugins}
      onOpenSettingsSection={context?.onOpenSettingsSection}
      recentFiles={[]}
      searchFiles={context?.searchFiles ?? emptyFiles}
      onInsertMention={handleInsertMention}
      workspaceId={workspaceId}
      onAddChat={workspaceClient ? handleAddChat : undefined}
      onPasteText={handlePasteText}
      onUnsupportedFileLinks={handleUnsupportedFileLinks}
      pastedText={pastedText}
      onExpandPastedText={handleExpandPastedText}
      onRemovePastedText={handleRemovePastedText}
      isRemoteWorkspace={context?.isRemoteWorkspace ?? false}
      isSandboxWorkspace={context?.isSandboxWorkspace ?? false}
      onUploadInboxFiles={null}
      // The hero owns its own page padding, so the composer must fill the hero column and line up with the suggestion cards.
      flush
      draftScopeKey="new-task"
    />
      {context ? <ProjectComposerStrip context={context} className="mt-2" /> : null}
    </div>
  );
}

function revokeAttachmentPreview(attachment: { previewUrl?: string | undefined }) {
  if (!attachment.previewUrl) return;
  URL.revokeObjectURL(attachment.previewUrl);
}
