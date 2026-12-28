/** @jsxImportSource react */
import { TASK_MODES, TaskModeSelector } from "./task-mode-selector";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Agent } from "@/app/lib/engine-types";
import { AppWindowMac, ArrowLeft, ArrowUp, Bot, Box, Brain, Check, ChevronDown, ChevronRight, FileText, FolderOpen, LoaderCircle, MessageSquare, Minimize2, Package, Paperclip, Plug, Plus, RefreshCw, Settings, Shield, Square, SquareTerminal, Terminal, Zap } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import type { CloudImportedPlugin, CloudImportedPluginFile } from "@/app/cloud/import-state";
import type { ComposerAttachment, McpServerEntry, McpStatus, McpStatusMap, ModelOption, ModelRef, SkillCard, SlashCommandOption } from "@/app/types";
import { t } from "@/i18n";
import {
  composerConfigureSectionForMenu,
  isLibraryCommand,
  slugifyLibraryItemName,
  type ComposerSettingsSection,
} from "@/react-app/domains/settings/library";
import { ModelSelect } from "@/components/model-select";
import { ThinkingControl } from "@/components/thinking-control";
import { ContextMeter } from "../context-meter";
import { DictationButton } from "./dictation-button";
import type { DictationClip } from "./use-voice-dictation";
import { ComposerMenu, ComposerMenuRows } from "./composer-menu";
import { fileLabel, shortGroup, visibleMenuItems, type ComposerMenuItem, type ComposerMenuPage } from "./composer-menu-items";
import { sendToTask } from "./composer-draft-request";
import { useCodexSessionStore } from "../../codex-session-store";
import { NEW_TASK_SCOPE, taskModeFor, useTaskModeStore } from "../../task-mode";
import type { DraggedTask } from "../../task-context";
import { canRunInTerminal, requestTerminal } from "../../terminal/terminal-request";
import { LexicalPromptEditor, syncAttachmentChipStatus, type LexicalPromptEditorHandle } from "./editor";
import { listRunningAppsForMention } from "./app-mentions";
import type { ComposerMentionKind } from "./mention-encoding";
import {
  connectSkillSlashCommandOptions,
  getSlashCommandQuery,
  skillMenuSlashCommandName,
  skillSlashCommandName,
  type ComposerSlashCommandOption,
} from "./slash-command";
import { encodeConnectSkillToken } from "./connect-skill-token";
import { largePasteAttachment, type PastedTextChip } from "./pasted-text";
import { classifyClipboard } from "./clipboard-payload";
import { resolveSubmitAction } from "./submit-action";
import { useFollowUpPreference } from "./follow-up-preference";
import { loadSessionConnectCapabilities } from "@/react-app/domains/connections/cloud-inventory-cache";
import { useOrgMcpConnections } from "@/react-app/domains/connections/use-org-mcp-connections";
import {
  composerConnectionSignIn,
  mergeComposerConnectionInventory,
} from "./composer-connections";

type MentionItem = {
  id: string;
  kind: ComposerMentionKind;
  value: string;
  label: string;
};

type ToolMenuSection = "home" | "agents" | "commands" | "skills" | "connections" | "plugins" | `plugin:${string}`;

type ComposerProps = {
  draft: string;
  mentions: Record<string, ComposerMentionKind>;
  onDraftChange: (value: string) => void;
  /** Turns a recorded clip into text; the mic button appears only when this is set. */
  onTranscribeAudio?: (clip: DictationClip) => Promise<string>;
  onSend: () => void | Promise<void>;
  onSteer: () => void | Promise<void>;
  onQueue: () => void | Promise<void>;
  onStop: () => void | Promise<void>;
  busy: boolean;
  steering: boolean;
  submissionPreparing: boolean;
  submissionLabel?: string;
  queuedCount: number;
  disabled: boolean;
  modelUnavailable?: boolean;
  modelUnavailableMessage?: string | null;
  organizationModelsEmpty?: boolean;
  statusLabel: string;
  modelPickerOpen: boolean;
  selectedModel: ModelRef;
  modelOptions?: readonly ModelOption[];
  /** When set, the full model picker opened from here targets this session. */
  sessionId?: string;
  sofiaModelsEntitled?: boolean;
  sofiaModelsSyncing?: boolean;
  onRefreshOrganizationModels?: () => void | Promise<void>;
  onModelPickerOpenChange: (open: boolean) => void;
  onModelChange: (model: ModelRef, variant?: string | null) => void;
  attachments: ComposerAttachment[];
  onAttachFiles: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  attachmentsEnabled: boolean;
  /** True while the draft's attachments are being compressed/uploaded during a send; chips show a spinner overlay. */
  attachmentsUploading?: boolean;
  attachmentsDisabledReason: string | null;
  modelVariantLabel: string;
  modelVariant: string | null;
  modelBehaviorOptions?: { value: string | null; label: string; description?: string }[];
  onModelVariantChange: (value: string | null) => void;
  agentLabel: string;
  selectedAgent: string | null;
  listAgents: () => Promise<Agent[]>;
  onSelectAgent: (agent: string | null) => void;
  listCommands: () => Promise<SlashCommandOption[]>;
  listSkills?: () => Promise<SkillCard[]>;
  skills?: SkillCard[];
  listMcp?: () => Promise<{ servers: McpServerEntry[]; statuses: McpStatusMap; status: string | null }>;
  mcpServers?: McpServerEntry[];
  mcpStatus?: string | null;
  mcpStatuses?: McpStatusMap;
  listImportedPlugins?: () => Promise<CloudImportedPlugin[]>;
  importedPlugins?: CloudImportedPlugin[];
  onOpenSettingsSection?: (section: ComposerSettingsSection) => void;
  recentFiles: string[];
  searchFiles: (query: string) => Promise<string[]>;
  onInsertMention: (kind: ComposerMentionKind, value: string) => void;
  /** Whose other chats "@" can add to this message, and how. */
  workspaceId?: string | null;
  onAddChat?: (task: DraggedTask) => void;
  /** Sent-prompt history (oldest first) recalled with ArrowUp/ArrowDown (#2012). */
  inputHistory?: string[];
  onPasteText: (text: string) => void;
  onUnsupportedFileLinks: (links: string[]) => void;
  pastedText: PastedTextChip[];
  onExpandPastedText: (id: string) => void;
  onRemovePastedText: (id: string) => void;
  isRemoteWorkspace: boolean;
  isSandboxWorkspace: boolean;
  onUploadInboxFiles?: ((files: File[]) => void | Promise<unknown>) | null;
  draftScopeKey?: string;
  compactTopSpacing?: boolean;
  /** Tighter chrome for the native browser dock. */
  compact?: boolean;
  /** Render inline in a page (new-task hero): no sticky dock chrome or inner max-width, aligning with sibling content. */
  flush?: boolean;
  /** Rendered immediately above the composer panel (e.g. the pending/queued
   * follow-up row), aligned to the composer width. */
  aboveComposer?: ReactNode;
  topAccessory?: ReactNode;
  /** Rendered in the action row (next to the model select/send) — e.g. the
   * codex approval-mode control. */
  approvalAccessory?: ReactNode;
  /** What Sofia left running in this task. */
  runningAccessory?: ReactNode;
};

const FLUSH_PROMPT_EVENT = "sofia:flushPromptDraft";
const FOCUS_PROMPT_EVENT = "sofia:focusPrompt";
const DEFAULT_AGENT_NAME = "sofia";
/** The "@…" being typed, which whatever is picked takes the place of. */
const TRAILING_MENTION = /@([^\s@]*)$/;
/** Built-in commands the menu already offers as a row. A project's own "plan" still shows. */
function hasMenuRow(command: SlashCommandOption) {
  return command.name === "compact" || (command.name === "plan" && command.description === "Explore an approach before making changes");
}

function isNonDefaultAgent(agent: Agent) {
  return agent.name !== DEFAULT_AGENT_NAME;
}

function isImageAttachment(attachment: ComposerAttachment) {
  return attachment.kind === "image" || attachment.mimeType.startsWith("image/");
}

function isLocalCapability(origin: SkillCard["origin"] | McpServerEntry["origin"]) {
  return origin !== "sofia-connect";
}

function formatPluginObjectType(type: string) {
  const normalized = type.trim().toLowerCase();
  if (!normalized) return "File";
  if (normalized === "mcp") return "MCP";
  return `${normalized.charAt(0).toUpperCase()}${normalized.slice(1)}`;
}

function isToolMenuPluginsSection(section: ToolMenuSection) {
  return section === "plugins" || section.startsWith("plugin:");
}

function mcpEntryStatus(entry: McpServerEntry, statuses: McpStatusMap | undefined) {
  if (!statuses) return undefined;
  if (entry.id && statuses[entry.id]) return statuses[entry.id];
  return statuses[entry.name];
}

function toolMenuMcpStatusLabel(status: McpStatus | undefined) {
  if (!status) return null;
  switch (status.status) {
    case "connected":
      return t("mcp.friendly_status_ready");
    case "disabled":
      return t("mcp.friendly_status_paused");
    case "needs_auth":
      return t("mcp.friendly_status_needs_signin");
    case "reconnect_required":
      return t("mcp.friendly_status_reconnect_required");
    case "failed":
    case "needs_client_registration":
      return t("mcp.friendly_status_issue");
  }
}

type ToolMenuLayout = {
  left: number;
  bottom: number;
  width: number;
  maxHeight: number;
};

function measureToolMenuLayout(trigger: HTMLElement): ToolMenuLayout {
  const rect = trigger.getBoundingClientRect();
  const gap = 12;
  const width = Math.min(window.innerWidth - 32, 360);
  const header = trigger.closest("main")?.querySelector("header");
  const headerBottom = header instanceof HTMLElement ? header.getBoundingClientRect().bottom : 0;
  const ceiling = Math.max(headerBottom, 8);
  const maxHeight = Math.max(180, Math.min(400, rect.top - gap - ceiling));
  const left = Math.min(Math.max(16, rect.left), Math.max(16, window.innerWidth - width - 16));
  const bottom = window.innerHeight - rect.top + gap;
  return { left, bottom, width, maxHeight };
}

function pluginSlashCommandName(file: CloudImportedPluginFile) {
  const path = file.path.trim();
  if (file.objectType === "command") {
    const command = path.match(/^\.sofia\/(?:command|commands)\/(.+)\.md$/i)?.[1];
    return command?.trim() || null;
  }
  if (file.objectType === "skill") {
    const skill = path.match(/^\.sofia\/(?:skill|skills)\/(?:[^/]+\/)?([^/]+)\/SKILL\.md$/i)?.[1];
    return skill?.trim() || null;
  }
  return null;
}

export function ReactSessionComposer(props: ComposerProps) {
  let fileInput: HTMLInputElement | undefined;
  const orgMcp = useOrgMcpConnections();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [refreshingOrganizationModels, setRefreshingOrganizationModels] = useState(false);
  const [commands, setCommands] = useState<SlashCommandOption[]>([]);
  const [commandsLoading, setCommandsLoading] = useState(false);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [skills, setSkills] = useState<SkillCard[]>(props.skills ?? []);
  const [importedPlugins, setImportedPlugins] = useState<CloudImportedPlugin[]>(props.importedPlugins ?? []);
  const [pluginsLoading, setPluginsLoading] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [toolMenuOpen, setToolMenuOpen] = useState(false);
  const [toolMenuLayout, setToolMenuLayout] = useState<ToolMenuLayout | null>(null);
  const [toolMenuSection, setToolMenuSection] = useState<ToolMenuSection>("home");
  const [mentionItems, setMentionItems] = useState<MentionItem[]>([]);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [mentionError, setMentionError] = useState<string | null>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuPage, setMenuPage] = useState<ComposerMenuPage | null>(null);
  const commandsCacheRef = useRef<SlashCommandOption[] | null>(null);
  const commandsRequestRef = useRef<Promise<SlashCommandOption[]> | null>(null);
  const skillsRequestRef = useRef<Promise<SkillCard[]> | null>(null);
  const commandsLoadVersionRef = useRef(0);
  const listCommandsRef = useRef(props.listCommands);
  const listSkillsRef = useRef(props.listSkills);
  const listImportedPluginsRef = useRef(props.listImportedPlugins);
  const listMcpRef = useRef(props.listMcp);
  const toolMenuLoadRef = useRef({
    openId: 0,
    commands: false,
    skills: false,
    plugins: false,
    mcps: false,
  });
  const [commandsLoaded, setCommandsLoaded] = useState(false);
  const [skillsLoaded, setSkillsLoaded] = useState(Boolean(props.skills?.length));
  const [pluginsLoaded, setPluginsLoaded] = useState(Boolean(props.importedPlugins?.length));
  const [mcpLoaded, setMcpLoaded] = useState(Boolean(props.mcpServers?.length));
  const [mcpLoading, setMcpLoading] = useState(false);
  const [agentMenuIndex, setAgentMenuIndex] = useState(0);
  const agentItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const toolMenuRef = useRef<HTMLDivElement | null>(null);
  const toolMenuPanelRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (toolMenuOpen && toolMenuLayout) toolMenuPanelRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [toolMenuOpen, toolMenuSection, Boolean(toolMenuLayout)]);

  const editorRef = useRef<LexicalPromptEditorHandle | null>(null);
  const agentMenuRef = useRef<HTMLDivElement | null>(null);
  // IME composition guard: while an IME composition is active, we must not
  // treat Enter as a submit. Three signals keep this reliable across WebKit,
  // Chrome, and Safari: event.isComposing, event.keyCode === 229, and the
  // compositionstart/compositionend events below.
  const imeComposingRef = useRef(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const draftRef = useRef(props.draft);
  useEffect(() => {
    draftRef.current = props.draft;
  }, [props.draft]);

  // Follow-up message UX (only relevant while the agent is busy):
  // - Enter uses the persisted follow-up behavior (steer by default).
  // - Cmd/Ctrl+Shift+Enter uses the opposite behavior for one message.
  // - Escape arms a "Hit Escape again to stop the agent" prompt for 3s;
  //   a second Escape within that window stops the agent.
  const [escapeArmed, setEscapeArmed] = useState(false);
  const followUpMode = useFollowUpPreference((state) => state.mode);
  const escapeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const disarmEscape = useCallback(() => {
    if (escapeTimerRef.current) {
      clearTimeout(escapeTimerRef.current);
      escapeTimerRef.current = null;
    }
    setEscapeArmed(false);
  }, []);

  // Reset the escape-to-stop prompt whenever the agent stops being busy.
  useEffect(() => {
    if (!props.busy) disarmEscape();
  }, [props.busy, disarmEscape]);

  useEffect(() => {
    if (props.steering && props.modelPickerOpen) {
      props.onModelPickerOpenChange(false);
    }
  }, [props.modelPickerOpen, props.onModelPickerOpenChange, props.steering]);

  const handleRefreshOrganizationModels = useCallback(async () => {
    if (!props.onRefreshOrganizationModels || refreshingOrganizationModels) return;

    setRefreshingOrganizationModels(true);
    try {
      await props.onRefreshOrganizationModels();
    } catch {
      toast.error(t("models.refresh_organization_models_failed"));
    } finally {
      setRefreshingOrganizationModels(false);
    }
  }, [props.onRefreshOrganizationModels, refreshingOrganizationModels]);

  // Input history recall (#2012): ArrowUp on an empty composer recalls the
  // previous sent prompt; repeated ArrowUp/ArrowDown walk the history.
  // Editing the recalled text exits recall mode, and ArrowDown past the
  // newest entry restores whatever was typed before recall started.
  const historyPosRef = useRef<number | null>(null);
  const historyExpectedRef = useRef<string | null>(null);
  const historyStashRef = useRef("");

  useEffect(() => {
    if (historyPosRef.current === null) return;
    if (props.draft !== historyExpectedRef.current) {
      historyPosRef.current = null;
      historyExpectedRef.current = null;
    }
  }, [props.draft]);

  useEffect(() => () => {
    if (escapeTimerRef.current) clearTimeout(escapeTimerRef.current);
  }, []);

  // Editor submit (Enter). While idle this sends normally; while busy
  // Enter uses the preference; Cmd/Ctrl+Shift+Enter uses its opposite.
  const handleEditorSubmit = useCallback((options: { queue: boolean }) => {
    const hasContent = props.draft.trim().length > 0 || props.attachments.length > 0;
    if (!hasContent) return;
    if (props.disabled || props.submissionPreparing || props.attachmentsUploading) return;
    const action = resolveSubmitAction({ busy: props.busy, modifier: options.queue, mode: followUpMode });
    if (action === "queue") {
      void props.onQueue();
      return;
    }
    if (action === "steer") {
      void props.onSteer();
      return;
    }
    void props.onSend();
  }, [props.busy, props.draft, props.attachments, props.onSend, props.onSteer, props.onQueue, props.disabled, props.submissionPreparing, props.attachmentsUploading, followUpMode]);

  const slashCommandQuery = getSlashCommandQuery(props.draft);
  const slashOpenNext = slashCommandQuery !== null;
  const slashQuery = slashCommandQuery ?? "";
  const mentionMatch = props.draft.match(/(?:^|\s)@([^\s@]*)$/);
  const mentionOpenNext = Boolean(mentionMatch);
  const mentionQuery = mentionMatch?.[1] ?? "";
  const nonDefaultAgents = useMemo(() => agents.filter(isNonDefaultAgent), [agents]);
  const showAgentPicker = props.selectedAgent !== null;

  useEffect(() => {
    setSlashOpen(slashOpenNext);
    setMenuIndex(0);
    if (!slashOpenNext) setMenuPage(null);
  }, [slashOpenNext, slashQuery]);

  useEffect(() => {
    setMentionOpen(mentionOpenNext);
    setMenuIndex(0);
    if (!mentionOpenNext) setMenuPage(null);
  }, [mentionOpenNext, mentionQuery]);

  useEffect(() => {
    if (!agentMenuOpen && !(toolMenuOpen && toolMenuSection === "agents")) return;
    void props.listAgents().then(setAgents).catch(() => setAgents([]));
  }, [agentMenuOpen, toolMenuOpen, toolMenuSection, props.listAgents]);

  useEffect(() => {
    if (!showAgentPicker) setAgentMenuOpen(false);
  }, [showAgentPicker]);

  useEffect(() => {
    let cancelled = false;
    void props.listAgents().then((next) => {
      if (!cancelled) setAgents(next);
    }).catch(() => {
      if (!cancelled) setAgents([]);
    });
    return () => {
      cancelled = true;
    };
  }, [props.listAgents]);

  useEffect(() => {
    setSkills(props.skills ?? []);
  }, [props.skills]);

  useEffect(() => {
    setImportedPlugins(props.importedPlugins ?? []);
  }, [props.importedPlugins]);

  useEffect(() => {
    listCommandsRef.current = props.listCommands;
  }, [props.listCommands]);

  useEffect(() => {
    listSkillsRef.current = props.listSkills;
  }, [props.listSkills]);

  useEffect(() => {
    listImportedPluginsRef.current = props.listImportedPlugins;
  }, [props.listImportedPlugins]);

  useEffect(() => {
    listMcpRef.current = props.listMcp;
  }, [props.listMcp]);

  useEffect(() => {
    setAgentMenuIndex(0);
  }, [agentMenuOpen]);

  useEffect(() => {
    const target = agentItemRefs.current[agentMenuIndex];
    target?.scrollIntoView({ block: "nearest" });
  }, [agentMenuIndex, agentMenuOpen]);

  useEffect(() => {
    commandsLoadVersionRef.current += 1;
    commandsCacheRef.current = null;
    commandsRequestRef.current = null;
  }, [props.listCommands]);

  const loadCommands = useCallback(() => {
    if (commandsCacheRef.current !== null) {
      return Promise.resolve(commandsCacheRef.current);
    }
    if (commandsRequestRef.current) {
      return commandsRequestRef.current;
    }
    const version = commandsLoadVersionRef.current;
    const request = listCommandsRef.current().then((next) => {
      if (commandsLoadVersionRef.current === version) {
        commandsCacheRef.current = next;
      }
      return next;
    }).finally(() => {
      if (commandsLoadVersionRef.current === version) {
        commandsRequestRef.current = null;
      }
    });
    commandsRequestRef.current = request;
    return request;
  }, []);

  const loadSkills = useCallback(() => {
    if (skillsRequestRef.current) return skillsRequestRef.current;
    const listSkills = listSkillsRef.current;
    if (!listSkills) return Promise.resolve([]);
    const request = listSkills().finally(() => {
      if (skillsRequestRef.current === request) skillsRequestRef.current = null;
    });
    skillsRequestRef.current = request;
    return request;
  }, []);

  useEffect(() => {
    if (!toolMenuOpen) return;
    toolMenuLoadRef.current = {
      openId: toolMenuLoadRef.current.openId + 1,
      commands: false,
      skills: false,
      plugins: false,
      mcps: false,
    };
    setCommandsLoaded(false);
    setSkillsLoaded(Boolean(props.skills?.length));
    setPluginsLoaded(Boolean(props.importedPlugins?.length));
    setMcpLoaded(Boolean(props.mcpServers?.length));
  }, [toolMenuOpen]);

  useEffect(() => {
    if (!slashOpen && !mentionOpen && !toolMenuOpen) return;
    const openId = toolMenuLoadRef.current.openId;
    if (toolMenuOpen && toolMenuLoadRef.current.commands) return;
    if (toolMenuOpen) toolMenuLoadRef.current.commands = true;
    let cancelled = false;
    const cached = commandsCacheRef.current;
    if (cached !== null) {
      setCommands(cached);
      setCommandsLoading(false);
      if (toolMenuOpen && toolMenuLoadRef.current.openId === openId) setCommandsLoaded(true);
      return () => {
        cancelled = true;
      };
    }
    setCommandsLoading(true);
    void loadCommands()
      .then((next) => {
        if (!cancelled) {
          setCommands(next);
          if (toolMenuOpen && toolMenuLoadRef.current.openId === openId) setCommandsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCommands([]);
          if (toolMenuOpen && toolMenuLoadRef.current.openId === openId) setCommandsLoaded(true);
        }
      })
      .finally(() => {
        if (!cancelled) setCommandsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mentionOpen, slashOpen, toolMenuOpen, loadCommands]);

  useEffect(() => {
    if (!mentionOpen) return;
    let cancelled = false;
    setMentionLoading(true);
    setMentionError(null);
    void Promise.allSettled([props.listAgents(), props.searchFiles(mentionQuery), listRunningAppsForMention()]).then(([agentResult, fileResult, appResult]) => {
      if (cancelled) return;
      const agentList = agentResult.status === "fulfilled" ? agentResult.value : [];
      const files = fileResult.status === "fulfilled" ? fileResult.value : [];
      const apps = appResult.status === "fulfilled" ? appResult.value : [];
      if (fileResult.status === "rejected") setMentionError("Could not search this workspace. Try again.");
      setMentionLoading(false);
      const recent = props.recentFiles.slice(0, 8);
      const next: MentionItem[] = [
        ...recent.map((file) => ({ id: `file:${file}`, kind: "file" as const, value: file, label: file })),
        ...files.filter((file) => !recent.includes(file)).map((file) => ({ id: `file:${file}`, kind: "file" as const, value: file, label: file })),
        ...agentList.map((agent) => ({ id: `agent:${agent.name}`, kind: "agent" as const, value: agent.name, label: agent.name })),
        // Running macOS apps (Computer Use targets). Listed after recent files
        // so an empty "@" stays file-first; fuzzy search surfaces them as the
        // user types (e.g. "@mus" → Music).
        ...apps.map((appName) => ({ id: `app:${appName}`, kind: "app" as const, value: appName, label: appName })),
      ];
      setMentionItems(next);
    });
    return () => {
      cancelled = true;
    };
  }, [mentionOpen, mentionQuery, props.listAgents, props.recentFiles, props.searchFiles]);

  useEffect(() => {
    if (!toolMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (toolMenuRef.current?.contains(target)) return;
      if (toolMenuPanelRef.current?.contains(target)) return;
      setToolMenuOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [toolMenuOpen]);

  useLayoutEffect(() => {
    if (!toolMenuOpen) {
      setToolMenuLayout(null);
      return;
    }
    const trigger = toolMenuRef.current;
    if (!trigger) return;
    const update = () => {
      setToolMenuLayout(measureToolMenuLayout(trigger));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [toolMenuOpen]);

  useEffect(() => {
    if (!agentMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (agentMenuRef.current?.contains(target)) return;
      setAgentMenuOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [agentMenuOpen]);

  useEffect(() => {
    if (!toolMenuOpen) return;
    const openId = toolMenuLoadRef.current.openId;
    const listImportedPlugins = listImportedPluginsRef.current;
    if (listImportedPlugins && !toolMenuLoadRef.current.plugins) {
      let cancelled = false;
      toolMenuLoadRef.current.plugins = true;
      setPluginsLoading(true);
      void listImportedPlugins()
        .then((next) => {
          if (!cancelled && toolMenuLoadRef.current.openId === openId) {
            setImportedPlugins(next);
            setPluginsLoaded(true);
          }
        })
        .catch(() => {
          if (!cancelled && toolMenuLoadRef.current.openId === openId) {
            setImportedPlugins([]);
            setPluginsLoaded(true);
          }
        })
        .finally(() => {
          if (!cancelled && toolMenuLoadRef.current.openId === openId) setPluginsLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
    return undefined;
  }, [toolMenuOpen]);

  useEffect(() => {
    if (!toolMenuOpen) return;
    const openId = toolMenuLoadRef.current.openId;
    const listMcp = listMcpRef.current;
    if (listMcp && !toolMenuLoadRef.current.mcps) {
      let cancelled = false;
      toolMenuLoadRef.current.mcps = true;
      setMcpLoading(true);
      void listMcp()
        .then(() => {
          if (!cancelled && toolMenuLoadRef.current.openId === openId) setMcpLoaded(true);
        })
        .catch(() => {
          if (!cancelled && toolMenuLoadRef.current.openId === openId) setMcpLoaded(true);
        })
        .finally(() => {
          if (!cancelled && toolMenuLoadRef.current.openId === openId) setMcpLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
    if (!listMcp) setMcpLoaded(true);
    return undefined;
  }, [toolMenuOpen]);

  useEffect(() => {
    if (!toolMenuOpen) return;
    void orgMcp.refresh();
  }, [orgMcp.refresh, toolMenuOpen]);

  const connectingId = orgMcp.connectingId;
  const connectingIdRef = useRef(connectingId);
  useEffect(() => {
    const previous = connectingIdRef.current;
    connectingIdRef.current = connectingId;
    if (!previous || connectingId) return;
    void listMcpRef.current?.();
    void loadSessionConnectCapabilities();
  }, [connectingId]);

  useEffect(() => {
    if (!toolMenuOpen || !orgMcp.error) return;
    toast.warning(orgMcp.error);
  }, [orgMcp.error, toolMenuOpen]);

  useEffect(() => {
    if (!slashOpen && !mentionOpen && !toolMenuOpen) return;
    const openId = toolMenuLoadRef.current.openId;
    if ((slashOpen || mentionOpen || toolMenuSection === "skills") && (!toolMenuOpen || !toolMenuLoadRef.current.skills)) {
      let cancelled = false;
      if (toolMenuOpen) toolMenuLoadRef.current.skills = true;
      setSkillsLoading(true);
      void loadSkills()
        .then((next) => {
          if (!cancelled && (!toolMenuOpen || toolMenuLoadRef.current.openId === openId)) {
            setSkills(next);
            setSkillsLoaded(true);
          }
        })
        .catch(() => {
          if (!cancelled && (!toolMenuOpen || toolMenuLoadRef.current.openId === openId)) {
            setSkills([]);
            setSkillsLoaded(true);
          }
        })
        .finally(() => {
          if (!cancelled && (!toolMenuOpen || toolMenuLoadRef.current.openId === openId)) setSkillsLoading(false);
        });
      return () => {
        cancelled = true;
        if (toolMenuOpen && toolMenuLoadRef.current.openId === openId) {
          toolMenuLoadRef.current.skills = false;
        }
      };
    }
    return undefined;
  }, [loadSkills, mentionOpen, slashOpen, toolMenuOpen, toolMenuSection]);

  const slashItems = useMemo<ComposerSlashCommandOption[]>(
    () => [...commands, ...connectSkillSlashCommandOptions(skills)],
    [commands, skills],
  );
  const pastedTextTokens = useMemo(
    () => props.pastedText.map((item) => ({ label: item.label, lines: item.lines, text: item.text })),
    [props.pastedText],
  );

  const handleExpandPastedText = useCallback((label: string) => {
    const target = props.pastedText.find((item) => item.label === label);
    if (!target) return;
    props.onExpandPastedText(target.id);
  }, [props.onExpandPastedText, props.pastedText]);

  const activeMenu = slashOpen ? "slash" : mentionOpen ? "mention" : null;
  const toolCommandItems = commands.filter(isLibraryCommand);
  const toolSkillItems = commands.filter((command) => command.source === "skill");
  const localCommandSkillNames = new Set(toolSkillItems.map((command) => command.name));
  const skillMenuItems: SkillCard[] = [
    ...toolSkillItems.map((command) => ({
      name: command.name,
      path: `command://${command.id}`,
      description: command.description,
      origin: "local" as const,
    })),
    ...skills.filter((skill) =>
      skill.origin === "sofia-connect" || !localCommandSkillNames.has(skill.name)
    ),
  ];
  const connectionInventory = useMemo(
    () => mergeComposerConnectionInventory({
      mcpServers: props.mcpServers ?? [],
      mcpStatuses: props.mcpStatuses,
      orgConnections: orgMcp.connections,
    }),
    [orgMcp.connections, props.mcpServers, props.mcpStatuses],
  );
  const activePlugin = toolMenuSection.startsWith("plugin:")
    ? importedPlugins.find((plugin) => `plugin:${plugin.pluginId}` === toolMenuSection) ?? null
    : null;
  const canSend = props.draft.trim().length > 0 || props.attachments.length > 0;

  const renderConnectionRows = () => {
    const servers = connectionInventory.servers;
    if (servers.length === 0) {
      return (
        <div className="px-3 py-2 text-xs text-gray-10">
          {(!mcpLoaded && mcpLoading) || (orgMcp.loading && !orgMcp.loaded)
            ? t("composer.loading_commands")
            : t("composer.no_connections_mcps")}
        </div>
      );
    }
    return (
      <div className="grid gap-1">
        {servers.map((server) => {
          const status = mcpEntryStatus(server, connectionInventory.statuses);
          const statusLabel = toolMenuMcpStatusLabel(status);
          const connection = orgMcp.connections.find((entry) => entry.id === server.orgMcpConnectionId);
          const signIn = composerConnectionSignIn({ server, status, connection });
          const connecting = Boolean(signIn && orgMcp.connectingId === signIn.connectionId);
          const source = [server.marketplaceName, server.pluginName].filter(Boolean).join(" · ");
          return (
            <div
              key={server.id ?? server.name}
              className="flex w-full items-start gap-3 rounded-[16px] px-3 py-2.5 text-gray-11"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 truncate text-xs font-semibold text-gray-11">{server.name}</div>
                  {signIn ? (
                    <button
                      type="button"
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-12 px-2 py-0.5 text-[10px] font-medium text-gray-1 transition-colors hover:bg-gray-11 disabled:opacity-60"
                      disabled={connecting}
                      onClick={() => {
                        void orgMcp.connect(signIn.connectionId, { forceFreshAuthorization: signIn.reconnect });
                      }}
                    >
                      {connecting ? <LoaderCircle size={10} className="animate-spin" /> : null}
                      {signIn.reconnect ? t("mcp.org_connection_reconnect_action") : t("mcp.org_connection_connect_action")}
                    </button>
                  ) : statusLabel ? (
                    <span className="shrink-0 rounded-full bg-gray-3 px-2 py-0.5 text-[10px] font-medium text-gray-11">
                      {statusLabel}
                    </span>
                  ) : isLocalCapability(server.origin) ? (
                    <span className="shrink-0 rounded-full bg-gray-3 px-2 py-0.5 text-[10px] font-medium text-gray-11">
                      {t("composer.source_local")}
                    </span>
                  ) : null}
                </div>
                {source ? <div className="truncate text-[10px] text-gray-9">{source}</div> : null}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  useEffect(() => {
    if (!toolMenuSection.startsWith("plugin:")) return;
    if (activePlugin || !pluginsLoaded) return;
    setToolMenuSection("plugins");
  }, [activePlugin, pluginsLoaded, toolMenuSection]);

  const applyCommandSelection = (command: ComposerSlashCommandOption, options?: { replaceSkillDraft?: boolean }) => {
    if (command.skill) {
      applySkillSelection(command.skill, options);
      return;
    }
    if (command.source === "skill") {
      applySkillSelection(command.name, options);
      return;
    }
    props.onDraftChange(`/${command.name} `);
    setSlashOpen(false);
    setToolMenuOpen(false);
  };

  const applySkillSelection = (input: string | SkillCard, options?: { replaceSkillDraft?: boolean; replaceMention?: boolean }) => {
    const skill = typeof input === "string"
      ? { name: input, path: "", origin: "local" as const }
      : input;
    const connected = skill.origin === "sofia-connect";
    const name = connected ? skillSlashCommandName(skill) : skill.name;
    const connectToken = connected ? encodeConnectSkillToken({
      slug: name,
      name: skill.name,
      marketplace: skill.marketplaceName ?? "assigned",
      capability: skill.connectCapabilityName ?? skill.name,
    }) : undefined;
    const token = connectToken ?? `[skill ${name}]`;
    const editor = editorRef.current;
    if (options?.replaceSkillDraft) {
      props.onDraftChange(`${token} `);
    } else if (options?.replaceMention) {
      props.onDraftChange(props.draft.replace(TRAILING_MENTION, `${token} `));
    } else if (editor) {
      editor.insertSkillAtSelection(name, connectToken);
    } else {
      const separator = props.draft.length > 0 && !/\s$/.test(props.draft) ? " " : "";
      props.onDraftChange(`${props.draft}${separator}${token} `);
    }
    setSlashOpen(false);
    setMentionOpen(false);
    setToolMenuOpen(false);
  };

  const applyPluginFileSelection = (file: CloudImportedPluginFile) => {
    if (file.skillOrigin === "sofia-connect") {
      applySkillSelection({
        name: file.skillName ?? file.title,
        path: file.path,
        origin: "sofia-connect",
        marketplaceName: file.marketplaceName,
        pluginName: file.pluginName,
        connectCapabilityName: file.connectCapabilityName,
      });
      return;
    }
    if (file.objectType === "command") {
      applyCommandSelection({
        id: `plugin:${file.configObjectId}`,
        name: slugifyLibraryItemName(file.title, "command"),
        source: "command",
      });
      return;
    }
    if (file.objectType === "mcp" || file.objectType === "agent") return;
    const commandName = pluginSlashCommandName(file);
    if (commandName) {
      if (file.objectType === "skill") applySkillSelection(commandName);
      else applyCommandSelection({
        id: `plugin:${file.configObjectId}`,
        name: commandName,
        source: "command",
      });
      return;
    }
    props.onInsertMention("file", file.path);
    setToolMenuOpen(false);
  };

  const applyAgentSelection = (name: string | null) => {
    props.onSelectAgent(name);
    setAgentMenuOpen(false);
    setToolMenuOpen(false);
  };

  const openToolMenuSettings = () => {
    props.onOpenSettingsSection?.(composerConfigureSectionForMenu(toolMenuSection));
  };

  // Everything "/" offers: how Sofia works, then what to do, then what it knows.
  const slashMenuItems = (): ComposerMenuItem[] => {
    const scope = props.sessionId || NEW_TASK_SCOPE;
    const mode = taskModeFor(scope);
    const clear = () => props.onDraftChange("");
    const openTools = (section: ToolMenuSection) => { clear(); setToolMenuSection(section); setToolMenuOpen(true); };
    const levels = props.modelBehaviorOptions ?? [];
    const permissions = rootRef.current?.querySelector<HTMLButtonElement>("[data-approval-mode]");
    // Both controls already name what is chosen; the menu repeats them, so it can never disagree.
    const model = rootRef.current?.querySelector('[aria-label="Change model"]')?.textContent;
    const items: ComposerMenuItem[] = [];
    if (!props.steering) {
      if (!props.compact) for (const entry of TASK_MODES) items.push({
        id: `mode:${entry.mode}`, group: "Mode", title: entry.title, detail: entry.description.replace(/\.$/, ""), icon: entry.icon, keywords: "mode", checked: entry.mode === mode,
        run: () => { useTaskModeStore.getState().setMode(scope, entry.mode); clear(); },
      });
      items.push({ id: "model", group: "Settings", title: "Model", ...(model ? { value: model } : {}), icon: Box, keywords: "provider switch", run: () => { clear(); props.onModelPickerOpenChange(true); } });
      if (levels.length > 1) items.push({
        id: "thinking", group: "Settings", title: "Thinking", value: props.modelVariantLabel, icon: Brain, keywords: "reasoning effort",
        page: { title: "Thinking", items: levels.map((level) => ({
          id: `thinking:${level.value ?? "default"}`, group: "Thinking", title: level.label, ...(level.description ? { detail: level.description } : {}), icon: Brain, checked: level.value === props.modelVariant,
          run: () => { props.onModelVariantChange(level.value); clear(); },
        })) },
      });
    }
    if (permissions) items.push({ id: "permissions", group: "Settings", title: "Permissions", value: permissions.title, icon: Shield, keywords: "approval access", run: () => { clear(); permissions.click(); } });
    const agentsToPick = agents.filter(isNonDefaultAgent);
    if (agentsToPick.length > 0) items.push({
      id: "agent", group: "Settings", title: "Agent", value: props.agentLabel, icon: Bot,
      page: { title: "Agent", items: [
        { id: "agent:default", group: "Agent", title: t("composer.default_agent"), icon: Bot, checked: !props.selectedAgent, run: () => { applyAgentSelection(null); clear(); } },
        ...agentsToPick.map((agent) => ({ id: `agent:${agent.name}`, group: "Agent", title: agent.name, ...(agent.description ? { detail: agent.description } : {}), icon: Bot, checked: props.selectedAgent === agent.name, run: () => { applyAgentSelection(agent.name); clear(); } })),
      ] },
    });
    items.push({ id: "connections", group: "Settings", title: "Connections", detail: "MCP servers and their status", icon: Plug, keywords: "mcp tools", run: () => openTools("connections") });
    items.push({ id: "plugins", group: "Settings", title: "Plugins", detail: "What this project has installed", icon: Package, keywords: "extensions", run: () => openTools("plugins") });

    const { sessionId } = props;
    // Nothing to compact before the first message, or while a turn is running.
    if (sessionId && !props.busy && useCodexSessionStore.getState().sessions[sessionId]?.items.length) items.push({
      id: "compact", group: "Actions", title: "Compact chat", detail: "Summarize it to free up context", icon: Minimize2, keywords: "summarize context",
      run: () => { clear(); sendToTask(sessionId, "/compact"); },
    });
    if (sessionId && canRunInTerminal()) items.push({ id: "terminal", group: "Actions", title: "New terminal", detail: "In this project’s folder", icon: SquareTerminal, keywords: "shell console", run: () => { clear(); requestTerminal({ type: "new" }); } });
    for (const command of commands) {
      if (hasMenuRow(command) || command.source === "skill") continue;
      items.push({ id: `command:${command.id}`, group: "Actions", title: `/${command.name}`, ...(command.description ? { detail: command.description } : {}), icon: command.source === "mcp" ? Plug : Terminal, run: () => applyCommandSelection(command) });
    }
    return [...items, ...shortGroup(skillRows({ replaceSkillDraft: true }), 5, { title: "All skills", icon: Zap })];
  };

  const skillRows = (options: { replaceSkillDraft?: boolean; replaceMention?: boolean }): ComposerMenuItem[] => skillMenuItems.map((skill) => ({
    id: `skill:${skill.origin ?? "local"}:${skill.path || skill.name}`,
    group: "Skills",
    title: skillMenuSlashCommandName(skill),
    ...(skill.description ? { detail: skill.description } : {}),
    icon: Zap,
    run: () => applySkillSelection(skill, options),
  }));

  // Everything "@" can bring into the message.
  const mentionMenuItems = (): ComposerMenuItem[] => {
    const withoutMention = () => props.draft.replace(TRAILING_MENTION, "");
    const add = (item: MentionItem) => () => { props.onInsertMention(item.kind, item.value); setMentionOpen(false); };
    const rows = (kind: ComposerMentionKind) => mentionItems.filter((item) => item.kind === kind);
    const files = rows("file").map((item): ComposerMenuItem => {
      const folder = /[\\/]$/.test(item.value);
      return { id: item.id, group: "Files", ...fileLabel(item.label), keywords: item.label, icon: folder ? FolderOpen : FileText, run: add(item) };
    });
    const { onAddChat, workspaceId } = props;
    const chats = onAddChat && workspaceId ? Object.values(useCodexSessionStore.getState().sessions)
      .map(({ session }) => session)
      .filter((session) => session.workspaceId === workspaceId && session.id !== props.sessionId && !session.archived && !session.parentSessionId && session.title && session.title !== "New session")
      .sort((a, b) => (Date.parse(b.updated ?? b.created) || 0) - (Date.parse(a.updated ?? a.created) || 0))
      .map((session): ComposerMenuItem => ({
        id: `chat:${session.id}`, group: "Chats", title: session.title, icon: MessageSquare,
        run: () => { setMentionOpen(false); onAddChat({ sessionId: session.id, workspaceId, title: session.title }); },
      })) : [];
    return [
      ...(props.attachmentsEnabled ? [{ id: "upload", group: "Add", title: "Upload files", detail: "From this computer", icon: Paperclip, keywords: "attach image", run: () => { props.onDraftChange(withoutMention()); fileInput?.click(); } }] : []),
      ...shortGroup(files, 6, { title: "More files", icon: FolderOpen }),
      ...shortGroup(chats, 4, { title: "All chats", icon: MessageSquare }),
      ...shortGroup(skillRows({ replaceMention: true }), 3, { title: "All skills", icon: Zap }),
      ...rows("agent").map((item): ComposerMenuItem => ({ id: item.id, group: "Agents", title: item.label, detail: "Hand this chat to it", icon: Bot, run: add(item) })),
      ...shortGroup(rows("app").map((item): ComposerMenuItem => ({ id: item.id, group: "Apps on this Mac", title: item.label, icon: AppWindowMac, run: add(item) })), 4, { title: "All open apps", icon: AppWindowMac }),
    ];
  };

  const menuQuery = activeMenu === "slash" ? slashQuery : mentionQuery;
  const activeItems = activeMenu
    ? visibleMenuItems(menuPage?.items ?? (activeMenu === "slash" ? slashMenuItems() : mentionMenuItems()), menuQuery)
    : [];
  const activeIndex = Math.max(0, Math.min(menuIndex, activeItems.length - 1));

  const acceptMenuItem = (item: ComposerMenuItem) => {
    if (!("page" in item)) return item.run();
    setMenuPage(item.page);
    setMenuIndex(Math.max(0, item.page.items.findIndex((entry) => entry.checked)));
    // The page has its own search, starting empty.
    if (menuQuery) props.onDraftChange(activeMenu === "slash" ? "/" : props.draft.replace(TRAILING_MENTION, "@"));
  };
  const leaveMenuPage = () => { setMenuPage(null); setMenuIndex(0); };

  // Listen for cross-app focus + draft flush events. The Solid shell uses
  // these from deep-link handlers, the command palette, and the browser
  // pagehide/beforeunload cycle so no in-flight draft is lost.
  useEffect(() => {
    const handleFocus = () => {
      const root = rootRef.current;
      if (!root) return;
      const editable = root.querySelector<HTMLElement>("[contenteditable='true']");
      editable?.focus();
    };
    const handleFlush = () => {
      // onDraftChange always runs synchronously on every keystroke, so this
      // listener is effectively a hook for the shell to signal "we're about
      // to unmount, commit any debounced state". Re-fire with the current
      // draft so downstream stores can checkpoint it.
      props.onDraftChange(draftRef.current);
    };
    window.addEventListener(FOCUS_PROMPT_EVENT, handleFocus);
    window.addEventListener(FLUSH_PROMPT_EVENT, handleFlush);
    window.addEventListener("beforeunload", handleFlush);
    window.addEventListener("pagehide", handleFlush);
    return () => {
      window.removeEventListener(FOCUS_PROMPT_EVENT, handleFocus);
      window.removeEventListener(FLUSH_PROMPT_EVENT, handleFlush);
      window.removeEventListener("beforeunload", handleFlush);
      window.removeEventListener("pagehide", handleFlush);
    };
  }, [props.onDraftChange]);

  const handleKeyDownCapture: React.KeyboardEventHandler<HTMLDivElement> = (event) => {
    // IME composition guard — block Enter while IME is mid-character.
    const imeActive =
      imeComposingRef.current ||
      (event.nativeEvent as KeyboardEvent).isComposing === true ||
      event.keyCode === 229;
    if (event.defaultPrevented || ((event.key === "Enter" || event.key === "Escape") && imeActive)) {
      return;
    }
    // Escape-to-stop while the agent is busy. Only when no menu is open so
    // Escape can still close menus. First press arms a confirmation prompt
    // for 3s; a second Escape within that window stops the agent.
    const anyMenuOpen = agentMenuOpen || toolMenuOpen || Boolean(activeMenu);
    if (event.key === "Escape" && props.busy && !anyMenuOpen) {
      event.preventDefault();
      if (escapeArmed) {
        disarmEscape();
        void props.onStop();
      } else {
        setEscapeArmed(true);
        if (escapeTimerRef.current) clearTimeout(escapeTimerRef.current);
        escapeTimerRef.current = setTimeout(() => {
          setEscapeArmed(false);
          escapeTimerRef.current = null;
        }, 3000);
      }
      return;
    }
    if (agentMenuOpen) {
      const total = nonDefaultAgents.length + 1;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setAgentMenuIndex((current) => (current + 1) % total);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setAgentMenuIndex((current) => (current - 1 + total) % total);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        const selected = agentMenuIndex === 0 ? null : nonDefaultAgents[agentMenuIndex - 1]?.name ?? null;
        props.onSelectAgent(selected);
        setAgentMenuOpen(false);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setAgentMenuOpen(false);
        return;
      }
    }

    if (toolMenuOpen && event.key === "Escape") {
      event.preventDefault();
      setToolMenuOpen(false);
      return;
    }

    // Input history recall (#2012). Only when no menu is consuming the
    // arrow keys and IME composition is not active.
    if (
      (event.key === "ArrowUp" || event.key === "ArrowDown") &&
      !imeActive &&
      !agentMenuOpen &&
      !toolMenuOpen &&
      (!activeMenu || !activeItems.length)
    ) {
      const history = props.inputHistory ?? [];
      const position = historyPosRef.current;
      if (event.key === "ArrowUp") {
        const startRecall = position === null && props.draft.trim() === "" && history.length > 0;
        const continueRecall = position !== null && position > 0;
        if (startRecall || continueRecall) {
          const nextPos = position === null ? history.length - 1 : position - 1;
          if (position === null) historyStashRef.current = props.draft;
          historyPosRef.current = nextPos;
          historyExpectedRef.current = history[nextPos];
          event.preventDefault();
          props.onDraftChange(history[nextPos]);
          return;
        }
      } else if (position !== null) {
        event.preventDefault();
        const nextPos = position + 1;
        if (nextPos >= history.length) {
          historyPosRef.current = null;
          historyExpectedRef.current = null;
          props.onDraftChange(historyStashRef.current);
        } else {
          historyPosRef.current = nextPos;
          historyExpectedRef.current = history[nextPos];
          props.onDraftChange(history[nextPos]);
        }
        return;
      }
    }

    if (!activeMenu) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (menuPage) return leaveMenuPage();
      setSlashOpen(false);
      setMentionOpen(false);
      return;
    }
    if (!activeItems.length) return;
    if (event.key === "ArrowRight" && activeItems[activeIndex] && "page" in activeItems[activeIndex]) {
      event.preventDefault();
      acceptMenuItem(activeItems[activeIndex]);
      return;
    }
    if (event.key === "ArrowLeft" && menuPage) {
      event.preventDefault();
      leaveMenuPage();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setMenuIndex((activeIndex + 1) % activeItems.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setMenuIndex((activeIndex - 1 + activeItems.length) % activeItems.length);
      return;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      acceptMenuItem(activeItems[activeIndex]!);
      return;
    }
  };

  // Attachment chips are raw Lexical token DOM, so their uploading overlay is
  // synced by attribute whenever the uploading flag or the chip set changes.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    syncAttachmentChipStatus(root, props.attachmentsUploading ? "uploading" : "ready");
  }, [props.attachmentsUploading, props.attachments]);

  const addAttachments = async (inputFiles: File[]) => {
    if (!inputFiles.length) return;
    if (!props.attachmentsEnabled) {
      toast.warning(props.attachmentsDisabledReason ?? t("composer.attachments_unavailable"));
      return;
    }

    // No client-side size cap: oversized files are rejected upstream (upload
    // endpoint or provider) with their own errors instead of a composer rule.
    // Oversized images are compressed at send time (see image-compression.ts)
    // so the chip appears instantly instead of blocking on canvas work here.
    props.onAttachFiles(inputFiles);
  };

  const menuEmpty = activeMenu === "slash"
    ? (!commandsLoaded && commandsLoading) || skillsLoading ? t("composer.loading_commands") : t("composer.no_commands")
    : mentionLoading ? "Finding files…" : "Nothing matches. Try a different name.";

  return (
    <div
      ref={rootRef}
      className={props.compact
        ? `relative ${toolMenuOpen ? "z-50" : "z-10"} px-2 py-0`
        : props.flush ? `relative ${toolMenuOpen ? "z-50" : "z-20"}` : `sticky bottom-0 ${toolMenuOpen ? "z-50" : "z-20"} px-4 pb-[max(0.5rem,calc(env(safe-area-inset-bottom)+var(--keyboard-inset,0px)))] max-lg:px-3 lg:px-8 ${props.compactTopSpacing ? "pt-0" : "pt-1"}`}
      style={{ contain: "layout style" }}
      onKeyDownCapture={handleKeyDownCapture}
      onCompositionStart={() => {
        imeComposingRef.current = true;
      }}
      onCompositionEnd={() => {
        imeComposingRef.current = false;
      }}
    >
      <div className={props.compact || props.flush ? "" : "max-w-[672px] mx-auto sofia-composer-dock"}>
        {props.aboveComposer ? (
          <div className="sofia-composer-queue relative mx-3 -mb-3 rounded-t-xl border border-dls-border bg-dls-surface-muted pb-3 max-sm:mx-2">
            {props.aboveComposer}
          </div>
        ) : null}
        {/* Main composer panel */}
        <div
          data-composer-compact={props.compact ? "" : undefined}
          className={`sofia-composer-panel relative overflow-visible rounded-xl border border-studio-line-strong bg-studio-input transition-colors`}
        >
          {props.topAccessory ? <div className="relative z-10">{props.topAccessory}</div> : null}

          {activeMenu ? (
            <ComposerMenu label={activeMenu === "slash" ? "Commands" : "Files and context"}>
              {activeMenu === "mention" && mentionError ? <div role="alert" className="px-2.5 py-2 text-xs text-red-10">{mentionError}</div> : null}
              <ComposerMenuRows
                items={activeItems}
                active={activeIndex}
                query={menuQuery}
                page={menuPage?.title ?? null}
                empty={menuEmpty}
                onActive={setMenuIndex}
                onAccept={acceptMenuItem}
                onBack={leaveMenuPage}
              />
            </ComposerMenu>
          ) : null}

          {/*
            The pasted-text chip used to render twice — once inline inside
            the Lexical editor (via ComposerPastedTextNode) and again as a
            separate rail here above the composer. Keep only the inline
            chip; its pill already shows label + line count, and the user
            removes it with backspace like any other inline token.
          */}

          <div className={props.compact ? "px-3 pt-1.5 pb-0.5" : "@container/composer px-1.5 pt-2.5 pb-1.5"}>
            {/* Editor */}
            <LexicalPromptEditor
              ref={editorRef}
              compact={props.compact}
              value={props.draft}
              mentions={props.mentions}
              pastedText={pastedTextTokens}
              attachments={props.attachments.map((attachment) => ({
                id: attachment.id,
                name: attachment.name,
                kind: isImageAttachment(attachment) ? "image" : "file",
                previewUrl: attachment.previewUrl,
              }))}
              disabled={props.disabled}
              placeholder={props.busy ? "Add a follow-up while Sofia works…" : "Ask Sofia…"}
              onChange={props.onDraftChange}
              onSubmit={handleEditorSubmit}
              onExpandPastedText={handleExpandPastedText}
              onRemoveAttachment={props.onRemoveAttachment}
              onPasteText={props.onPasteText}
              onPaste={(event) => {
                // Paste policy — classify the clipboard *before* the editor
                // sees anything, because a clipboard image can arrive as an
                // item, as files, as an <img src="data:image/…">, or as a bare
                // data: URI in text/plain. If any of those falls through, the
                // bytes land in the prompt as text.
                // 1. Images/files -> the attachment pipeline (never text).
                // 2. Explicit text/uri-list (drag from Finder / browser) -> links.
                // 3. Plain text -> DO NOTHING; Lexical's PlainTextPlugin handles
                //    it natively so newlines render correctly and nothing is
                //    silently dropped.
                const payload = classifyClipboard(event.clipboardData);
                if (payload.type === "image" || payload.type === "files") {
                  event.preventDefault();
                  event.stopPropagation();
                  void addAttachments(payload.files);
                  return;
                }

                if (payload.type === "uris") {
                  event.preventDefault();
                  event.stopPropagation();
                  props.onUnsupportedFileLinks(payload.uris);
                  return;
                }

                const text = payload.type === "text" ? payload.text : "";

                const markdown = event.clipboardData.types.includes("text/markdown")
                  ? event.clipboardData.getData("text/markdown") : undefined;
                const attachment = largePasteAttachment({
                  text, markdown, attachmentsEnabled: props.attachmentsEnabled, disabled: props.disabled,
                });
                if (attachment) {
                  event.preventDefault();
                  event.stopPropagation();
                  void addAttachments([attachment]);
                  return;
                }

                // Plain text paste display is owned by PasteChipPlugin inside
                // the Lexical editor: text collapses when it would exceed the
                // editor's current width and maximum height, unless the whole
                // string is a standalone HTTP(S) URL. Text that fits, or is
                // expanded from a chip, renders like normal text. Do NOT
                // duplicate that here.

                if (
                  text.trim() &&
                  (props.isRemoteWorkspace || props.isSandboxWorkspace) &&
                  /file:\/\/|(^|\s)\/(Users|home|var|etc|opt|tmp|private|Volumes|Applications)\//.test(text)
                ) {
                  const attachedFiles = props.attachments.map((attachment) => attachment.file);
                  toast.warning(t("composer.remote_worker_paste_warning"), {
                    action:
                      props.onUploadInboxFiles && attachedFiles.length > 0
                        ? {
                            label: t("composer.upload_to_shared_folder"),
                            onClick: () => void props.onUploadInboxFiles?.(attachedFiles),
                          }
                        : undefined,
                  });
                  // Intentionally no preventDefault — the notice is advisory,
                  // the paste still goes through the editor.
                }
              }}
            />

            {/* Action row — tools, attachments, model, and send stay on one line */}
            <div data-composer-action-row="" className={props.compact ? "mt-1 flex items-center gap-1" : "mt-2 flex items-center gap-0.5"}>
              <div className="flex min-w-0 flex-1 items-center gap-0.5">
                <input
                  ref={(element) => {
                    fileInput = element ?? undefined;
                  }}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    if (files.length) void addAttachments(files);
                    event.currentTarget.value = "";
                  }}
                />
                <div
                  ref={toolMenuRef}
                  className="relative"
                  onMouseDown={(event) => {
                    const target = event.target;
                    if (target instanceof Element && target.closest("button")) event.preventDefault();
                  }}
                >
                  <button
                    type="button"
                    className={`inline-flex h-7 max-h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${toolMenuOpen ? "bg-gray-3 text-gray-12" : "text-gray-10 hover:bg-gray-3"}`}
                    onClick={() => {
                      setMentionOpen(false);
                      setMentionItems([]);
                      setSlashOpen(false);
                      setToolMenuSection("home");
                      setToolMenuOpen((value) => !value);
                    }}
                    aria-expanded={toolMenuOpen}
                    aria-haspopup="dialog"
                    title={t("composer.tools_label")}
                  >
                    <Plus size={16} />
                  </button>
                  {toolMenuOpen && toolMenuLayout
                    ? createPortal(
                    <div
                      ref={toolMenuPanelRef}
                      role="dialog"
                      aria-label={t("composer.tools_label")}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setToolMenuOpen(false);
                          toolMenuRef.current?.querySelector("button")?.focus();
                          return;
                        }
                        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
                        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
                        if (!buttons.length) return;
                        event.preventDefault();
                        const index = buttons.findIndex((button) => button === document.activeElement);
                        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
                        buttons[next]?.focus();
                      }}
                      className="fixed z-[200] flex overflow-hidden rounded-xl border border-dls-border bg-dls-surface shadow-lg"
                      style={{
                        left: toolMenuLayout.left,
                        bottom: toolMenuLayout.bottom,
                        width: toolMenuLayout.width,
                        maxHeight: toolMenuLayout.maxHeight,
                      }}
                    >
                      <div className="flex min-h-0 min-w-0 w-full flex-col">
                        {toolMenuSection === "home" ? <div className="flex flex-col overflow-y-auto p-1.5">
                          <button type="button" className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-gray-11 hover:bg-gray-3" onClick={() => { setToolMenuOpen(false); props.onDraftChange(`${props.draft}${props.draft && !/\s$/.test(props.draft) ? " " : ""}@`); requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>("[contenteditable='true']")?.focus()); }}>
                            <FileText size={15} />Files and folders
                          </button>
                          <button type="button" disabled={!props.attachmentsEnabled} title={props.attachmentsDisabledReason ?? undefined} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-gray-11 hover:bg-gray-3 disabled:opacity-50" onClick={() => { setToolMenuOpen(false); fileInput?.click(); }}>
                            <Paperclip size={15} />Upload files
                          </button>
                          <div className="my-1 border-t border-dls-border" />
                          {([
                            ["agents", t("composer.agents_label")],
                            ["commands", t("dashboard.commands")],
                            ["skills", t("dashboard.skills")],
                            ["connections", t("composer.connections_mcps_label")],
                            ["plugins", t("extensions.filter_plugins")],
                          ] as const).map(([section, label]) => {
                            return (
                            <button
                              key={section}
                              type="button"
                              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm text-gray-11 transition-colors hover:bg-gray-3"
                              onClick={() => setToolMenuSection(section)}
                            >
                              <span className="truncate">{label}</span>
                              <ChevronRight size={14} className="shrink-0 text-gray-9" />
                            </button>
                            );
                          })}
                        </div> : <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">
                          <div className="flex shrink-0 items-center justify-between border-b border-dls-border p-1.5">
                            <button type="button" className="inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-gray-11 hover:bg-gray-3" onClick={() => setToolMenuSection(toolMenuSection.startsWith("plugin:") ? "plugins" : "home")}>
                              <ArrowLeft size={14} />Back
                            </button>
                            <button
                              type="button"
                              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-gray-11 transition-colors hover:bg-gray-3"
                              onClick={() => {
                                setToolMenuOpen(false);
                                openToolMenuSettings();
                              }}
                            >
                              <Settings size={12} />
                              {t("composer.configure")}
                            </button>
                          </div>
                          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                          {toolMenuSection === "agents" ? (
                            <div className="grid gap-1">
                              <button
                                type="button"
                                className={`flex w-full items-start gap-3 rounded-md px-3 py-2 text-left transition-colors hover:bg-gray-2/70 ${props.selectedAgent === null ? "bg-gray-2 text-gray-12" : "text-gray-11"}`}
                                onClick={() => applyAgentSelection(null)}
                              >
                                <Zap size={14} className="mt-0.5 shrink-0 text-gray-9" />
                                <div className="min-w-0 flex-1 truncate text-xs font-semibold">{t("composer.default_agent")}</div>
                                {props.selectedAgent === null ? <Check size={14} className="mt-0.5 shrink-0 text-gray-10" /> : null}
                              </button>
                              {nonDefaultAgents.map((agent) => {
                                const active = props.selectedAgent === agent.name;
                                return (
                                  <button
                                    key={agent.name}
                                    type="button"
                                    className={`flex w-full items-start gap-3 rounded-md px-3 py-2 text-left transition-colors hover:bg-gray-2/70 ${active ? "bg-gray-2 text-gray-12" : "text-gray-11"}`}
                                    onClick={() => applyAgentSelection(agent.name)}
                                  >
                                    <Zap size={14} className="mt-0.5 shrink-0 text-gray-9" />
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-xs font-semibold">{agent.name.charAt(0).toUpperCase() + agent.name.slice(1)}</div>
                                      {agent.description ? <div className="truncate text-xs text-gray-10">{agent.description}</div> : null}
                                    </div>
                                    {active ? <Check size={14} className="mt-0.5 shrink-0 text-gray-10" /> : null}
                                  </button>
                                );
                              })}
                            </div>
                          ) : null}
                          {toolMenuSection === "commands" ? (
                            toolCommandItems.length > 0 ? (
                              <div className="grid gap-1">
                                {toolCommandItems.map((command) => (
                                  <button
                                    key={command.id}
                                    type="button"
                                    className="flex w-full items-start gap-3 rounded-md px-3 py-2 text-left text-gray-11 transition-colors hover:bg-gray-2/70"
                                    onClick={() => applyCommandSelection(command)}
                                  >
                                    <Terminal size={14} className="mt-0.5 shrink-0 text-gray-9" />
                                    <div className="min-w-0">
                                      <div className="truncate text-xs font-semibold text-gray-11">/{command.name}</div>
                                      {command.description ? <div className="truncate text-xs text-gray-10">{command.description}</div> : null}
                                    </div>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="px-3 py-2 text-xs text-gray-10">
                                {!commandsLoaded && commandsLoading ? t("composer.loading_commands") : t("composer.no_commands")}
                              </div>
                            )
                          ) : null}
                          {toolMenuSection === "skills" ? (
                            skillMenuItems.length > 0 ? (
                              <div className="grid gap-1">
                                {skillMenuItems.map((skill) => (
                                  <button
                                    key={`${skill.origin ?? "local"}:${skill.path || skill.name}`}
                                    type="button"
                                    className="flex min-w-0 w-full items-start gap-3 rounded-md px-3 py-2 text-left text-gray-11 transition-colors hover:bg-gray-2/70"
                                    onClick={() => applySkillSelection(skill)}
                                  >
                                    <Zap size={14} className="mt-0.5 shrink-0 text-gray-9" />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-3">
                                        <div className="min-w-0 flex-1 truncate text-xs font-semibold text-gray-11">
                                          /{skillMenuSlashCommandName(skill)}
                                        </div>
                                        {isLocalCapability(skill.origin) ? (
                                          <span className="shrink-0 rounded-full bg-gray-3 px-2 py-0.5 text-[10px] font-medium text-gray-11">
                                            {t("composer.source_local")}
                                          </span>
                                        ) : null}
                                      </div>
                                      {skill.description ? <div className="truncate text-xs text-gray-10">{skill.description}</div> : null}
                                      {skill.origin === "sofia-connect" ? (
                                        <div className="truncate text-[10px] text-gray-9">
                                          {[skill.marketplaceName, skill.pluginName].filter(Boolean).join(" · ")}
                                        </div>
                                      ) : null}
                                    </div>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="px-3 py-2 text-xs text-gray-10">
                                {(!skillsLoaded && skillsLoading) || (!commandsLoaded && commandsLoading) ? t("composer.loading_commands") : t("context_panel.no_skills")}
                              </div>
                            )
                          ) : null}
                          {toolMenuSection === "connections" ? renderConnectionRows() : null}
                          {toolMenuSection === "plugins" ? (
                            importedPlugins.length > 0 ? (
                              <div className="grid gap-1">
                                {importedPlugins.map((plugin) => (
                                  <button
                                    key={plugin.pluginId}
                                    type="button"
                                    className="flex w-full items-start gap-3 rounded-md px-3 py-2 text-left text-gray-11 transition-colors hover:bg-gray-2/70"
                                    onClick={() => setToolMenuSection(`plugin:${plugin.pluginId}`)}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-xs font-semibold text-gray-11">{plugin.name}</div>
                                      {plugin.description ? (
                                        <div className="truncate text-xs text-gray-10">{plugin.description}</div>
                                      ) : null}
                                    </div>
                                    <ChevronRight size={14} className="mt-0.5 shrink-0 text-gray-9" />
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="px-3 py-2 text-xs text-gray-10">
                                {!pluginsLoaded && pluginsLoading ? t("composer.loading_commands") : t("composer.no_plugins")}
                              </div>
                            )
                          ) : null}
                          {activePlugin ? (
                            activePlugin.files.length > 0 ? (
                              <div className="grid gap-1">
                                {activePlugin.files.map((file) => (
                                  <button
                                    key={`${file.configObjectId}:${file.path}`}
                                    type="button"
                                    className="flex w-full items-start gap-3 rounded-md px-3 py-2 text-left text-gray-11 transition-colors hover:bg-gray-2/70"
                                    onClick={() => applyPluginFileSelection(file)}
                                  >
                                    <FileText size={14} className="mt-0.5 shrink-0 text-gray-9" />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-3">
                                        <div className="truncate text-xs font-semibold text-gray-11">{file.title}</div>
                                        <span className="shrink-0 rounded-full bg-gray-3 px-2 py-0.5 text-[10px] font-medium text-gray-11">
                                          {formatPluginObjectType(file.objectType)}
                                        </span>
                                      </div>
                                    </div>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="px-3 py-2 text-xs text-gray-10">{t("composer.no_plugin_files")}</div>
                            )
                          ) : toolMenuSection.startsWith("plugin:") ? (
                            <div className="px-3 py-2 text-xs text-gray-10">
                              {!pluginsLoaded && pluginsLoading ? t("composer.loading_commands") : t("composer.plugin_files_unavailable")}
                            </div>
                          ) : null}
                          </div>
                        </div>}
                      </div>
                    </div>,
                    document.body,
                  ) : null}
                </div>
                {/* Agent picker (#2101/#1971). Only shown once a non-default
                    agent is selected. Switching back to Default agent lives in
                    this menu and in the + tools menu. */}
                <div ref={agentMenuRef} className={showAgentPicker ? "relative" : "hidden"}>
                  <button
                    type="button"
                    className="flex h-7 max-h-7 items-center gap-1 rounded-md px-1.5 text-[13px] font-medium text-gray-10 transition-colors hover:bg-gray-3 hover:text-gray-12"
                    onClick={() => setAgentMenuOpen((value) => !value)}
                    disabled={props.busy}
                    aria-expanded={agentMenuOpen}
                    title={t("composer.agent_label")}
                  >
                    <span className="max-w-[140px] truncate">{props.agentLabel}</span>
                    <ChevronDown size={13} />
                  </button>
                  {agentMenuOpen ? (
                    <div className="absolute left-0 bottom-full z-40 mb-2 w-64 overflow-hidden rounded-[18px] border border-dls-border bg-dls-surface shadow-[var(--dls-shell-shadow)]">
                      <div className="border-b border-dls-border px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-gray-10">
                        {t("composer.agent_label")}
                      </div>
                      <div
                        role="presentation"
                        className="max-h-64 space-y-1 overflow-y-auto p-2"
                        onMouseDown={(event) => event.preventDefault()}
                      >
                        <button
                          ref={(element) => {
                            agentItemRefs.current[0] = element;
                          }}
                          type="button"
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors ${!props.selectedAgent || agentMenuIndex === 0 ? "bg-gray-2 text-gray-12" : "text-gray-11 hover:bg-gray-2/70"}`}
                          onMouseEnter={() => setAgentMenuIndex(0)}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            applyAgentSelection(null);
                          }}
                        >
                          <span>{t("composer.default_agent")}</span>
                          {!props.selectedAgent ? <Check size={14} className="text-gray-10" /> : null}
                        </button>
                        {nonDefaultAgents.map((agent, index) => {
                          const active = props.selectedAgent === agent.name;
                          return (
                            <button
                              key={agent.name}
                              ref={(element) => {
                                agentItemRefs.current[index + 1] = element;
                              }}
                              type="button"
                              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors ${active || agentMenuIndex === index + 1 ? "bg-gray-2 text-gray-12" : "text-gray-11 hover:bg-gray-2/70"}`}
                              onMouseEnter={() => setAgentMenuIndex(index + 1)}
                              onMouseDown={(event) => {
                                event.preventDefault();
                                applyAgentSelection(agent.name);
                              }}
                            >
                              <span className="truncate">{agent.name.charAt(0).toUpperCase() + agent.name.slice(1)}</span>
                              {active ? <Check size={14} className="text-gray-10" /> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>

                {props.compact ? null : <TaskModeSelector sessionId={props.sessionId} disabled={props.steering} />}
                {props.approvalAccessory ? <div className="shrink-0">{props.approvalAccessory}</div> : null}
                {props.runningAccessory}
                <div className="ml-auto flex min-w-0 items-center">
                  <ModelSelect
                    open={props.modelPickerOpen}
                    value={props.selectedModel}
                    hideValue={props.organizationModelsEmpty}
                    onOpenChange={props.onModelPickerOpenChange}
                    onChange={(model, variant) => {
                      if (!props.steering) props.onModelChange(model, variant);
                    }}
                    disabled={props.steering}
                    sessionId={props.sessionId}
                    sofiaModelsEntitled={props.sofiaModelsEntitled}
                    sofiaModelsSyncing={props.sofiaModelsSyncing}
                    fallbackOptions={props.modelOptions}
                    behaviorValue={props.modelVariant}
                    behaviorLabel={props.modelVariantLabel}
                    behaviorOptions={props.modelBehaviorOptions}
                    onBehaviorChange={(value) => {
                      if (!props.steering) props.onModelVariantChange(value);
                    }}
                  />
                  <ThinkingControl
                    value={props.modelVariant}
                    options={props.modelBehaviorOptions}
                    disabled={props.steering}
                    compact={props.compact}
                    onChange={(value) => {
                      if (!props.steering) props.onModelVariantChange(value);
                    }}
                  />
                  {props.sessionId ? <ContextMeter sessionId={props.sessionId} /> : null}
                </div>
                {props.modelUnavailable ? props.onRefreshOrganizationModels ? (
                  <button
                    type="button"
                    className="inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-red-5 bg-red-2 px-2.5 text-[11px] font-medium text-red-11 transition-colors hover:border-red-6 hover:bg-red-3 disabled:cursor-wait disabled:opacity-70 sm:max-w-80"
                    onClick={() => void handleRefreshOrganizationModels()}
                    disabled={refreshingOrganizationModels}
                    title={t("models.refresh_organization_models")}
                  >
                    <span className="min-w-0 truncate">
                      {props.modelUnavailableMessage ?? t("models.model_unavailable_short")}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1">
                      <RefreshCw size={11} className={refreshingOrganizationModels ? "animate-spin" : ""} />
                      {refreshingOrganizationModels ? t("models.refreshing_organization_models") : t("models.retry_organization_models")}
                    </span>
                  </button>
                ) : (
                  <span className="max-w-[20rem] truncate text-xs font-medium text-red-10">
                    {props.modelUnavailableMessage ?? t("models.model_unavailable_short")}
                  </span>
                ) : null}

              </div>

              {/*
                Action area: one circular control.
                - Idle: send arrow.
                - Busy: stop icon in that same slot (Enter uses the preference;
                  Cmd/Ctrl+Shift+Enter uses the opposite behavior).
              */}
              <div className="ml-auto flex shrink-0 items-center gap-1">
                {props.onTranscribeAudio ? (
                  <DictationButton
                    transcribe={props.onTranscribeAudio}
                    compact={props.compact}
                    disabled={props.disabled}
                    onText={(text) => {
                      // Dictated words join the draft like typed ones: after a
                      // space, never glued to the previous word.
                      const current = draftRef.current;
                      const separator = current.length > 0 && !/\s$/.test(current) ? " " : "";
                      props.onDraftChange(`${current}${separator}${text}`);
                    }}
                  />
                ) : null}
                {props.busy ? (
                  <>
                    {canSend ? (
                      <button
                        type="button"
                        aria-label={followUpMode === "queue" ? "Queue follow-up" : "Steer current task"}
                        disabled={props.disabled || props.submissionPreparing || props.attachmentsUploading}
                        onClick={() => handleEditorSubmit({ queue: false })}
                        title={`${followUpMode === "queue" ? "Send when Sofia finishes" : "Send now, while Sofia works"} (Enter). ${followUpMode === "queue" ? "Send now" : "Send when it finishes"}: Cmd/Ctrl+Shift+Enter`}
                        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--dls-accent)] text-[var(--dls-accent-fg)] transition-colors hover:bg-[var(--dls-accent-hover)] disabled:opacity-50"
                      >
                        <ArrowUp size={15} aria-hidden="true" />
                      </button>
                    ) : null}
                  </>
                ) : null}
                {props.busy && escapeArmed ? (
                  <span className="self-center pr-1 text-[12px] font-medium text-gray-10 max-lg:hidden">
                    {t("composer.escape_to_stop")}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={
                    props.busy
                      ? props.onStop
                      : !canSend || props.submissionPreparing || props.attachmentsUploading
                        ? undefined
                        : props.onSend
                  }
                  disabled={
                    props.disabled
                    || (!props.busy && (!canSend || props.submissionPreparing || props.attachmentsUploading))
                  }
                  aria-label={
                    props.busy
                      ? t("composer.stop")
                      : props.submissionPreparing
                        ? props.submissionLabel ?? "Preparing connected service tools…"
                        : t("composer.run_task")
                  }
                  className={`inline-flex h-7 max-h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
                    props.busy
                      ? "bg-[var(--dls-accent)] text-[var(--dls-accent-fg)] hover:bg-[var(--dls-accent-hover)]"
                      : !canSend || props.disabled || props.submissionPreparing
                        ? "bg-gray-4 text-gray-10"
                        : "bg-[var(--dls-accent)] text-[var(--dls-accent-fg)] hover:bg-[var(--dls-accent-hover)]"
                  }`}
                  title={
                    props.busy
                      ? t("composer.stop")
                      : props.submissionPreparing
                        ? props.submissionLabel ?? "Preparing connected service tools…"
                        : t("composer.run_task")
                  }
                >
                  {props.busy ? (
                    <Square size={12} fill="currentColor" />
                  ) : props.submissionPreparing ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <ArrowUp size={15} />
                  )}
                  <span className="sr-only">
                    {props.busy
                      ? t("composer.stop")
                      : props.submissionPreparing
                        ? props.submissionLabel ?? "Preparing connected service tools…"
                        : t("composer.run_task")}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
