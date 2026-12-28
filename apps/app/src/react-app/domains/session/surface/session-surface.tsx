import { GoalStrip } from "@/react-app/domains/session/surface/goal-strip";
import { deriveSessionResources } from "../panel/session-resources";
import { useSessionResourcesStore } from "../panel/session-resources-store";
import { codexClientForSession, isVisibleCodexUserItem, useCodexSessionStore, userMessageText } from "../codex-session-store";
import { codexItemToToolPart } from "../sync/codex-item-translator";
import { stripInjectedCodexContext } from "../sync/codex-context-fragments";
import {
  captureTurnBaseline,
  finalizeTurnChangeSet,
} from "@/react-app/domains/session/changes/turn-change-tracking";
/** @jsxImportSource react */
import { useCallback, useEffect, useLayoutEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { UIMessage } from "ai";
import { useQuery } from "@tanstack/react-query";
import { useShallow } from "zustand/react/shallow";
import type { SessionStatus } from "@/app/lib/engine-types";
import { Check, FileUp, Minimize2 } from "lucide-react";
import { toast } from "@/components/ui/sonner";

import { captureAnalyticsEvent } from "@/app/lib/analytics";
import { createClient, unwrap } from "@/app/lib/engine";
import { abortSessionSafe } from "@/app/lib/engine-session";
import { stripToolImages } from "@/lib/tool-images";
import { t } from "@/i18n";
import type { ComposerSettingsSection } from "@/react-app/domains/settings/library";
import { type CloudImportedPlugin } from "@/app/cloud/import-state";
import { createDenClient, readDenSettings } from "@/app/lib/den";
import { denSettingsChangedEvent } from "@/app/lib/den-session-events";
import type {
  SofiaServerClient,
  SofiaSessionSnapshot,
} from "@/app/lib/sofia-server";
import type {
  ComposerAttachment,
  ComposerDraft,
  ComposerPart,
  McpServerEntry,
  McpStatusMap,
  ModelRef,
  PendingPermission,
  PendingQuestion,
  SkillCard,
  TodoItem,
} from "@/app/types";
import {
  publishInspectorSlice,
  recordInspectorEvent,
} from "@/app/lib/app-inspector";
import { useControlAction, type SofiaControlAction } from "@/react-app/shell/control/control-provider";
import { attemptSilentMcpReauth } from "@/react-app/domains/connections/mcp-silent-reauth";
import type {
  CloudMcpSubmissionGateState,
  CloudMcpSubmissionResult,
} from "@/react-app/domains/connections/cloud-mcp-submit-readiness";
import { ProjectComposerStrip } from "../chat/project-composer-strip";
import { StartHeading } from "../chat/start-heading";
import { StartSuggestions } from "../chat/start-suggestions";
import { useBlankTask } from "./blank-task";
import { isGeneratedSessionTitle } from "@/app/lib/session-title";
import type { NewTaskComposerContext } from "../chat/new-task-composer";
import { ReactSessionComposer } from "./composer/composer";
import { ComposerQueueAdmission } from "./composer-queue-admission";
import { useBrowserSessionDockTarget } from "./browser-session-dock";
import type { BrowserSessionDockTarget } from "@/app/lib/desktop-types";
import { getResolvedThemeMode, subscribeToTheme } from "@/app/theme";
import { useSessionModelSelection } from "./session-model-store";
import type { ProviderCatalog } from "./use-model-behavior";
import { decodeComposerMentionValue, encodeComposerMentionValue, type ComposerMentionKind } from "./composer/mention-encoding";
import { createMessageReference, serializeMessageReference, messageReferences, parseMessageReference } from "./composer/message-reference";
import { desktopBridge, openDesktopUrl } from "@/app/lib/desktop";
import { parseSlashCommandInvocation } from "./composer/slash-command";
import { connectSkillPrompt, parseConnectSkillToken } from "./composer/connect-skill-token";
import { createPastedTextChip, createPastedTextFile, resolvePastedTextPlaceholders } from "./composer/pasted-text";
import { sanitizePromptText } from "@/lib/embedded-data-urls";
import { sessionNotice, type SessionNotice as SessionNoticeModel } from "@/lib/session-warning";
import { DevProfiler } from "@/react-app/shell/dev-profiler";
import { PaperGrainGradient } from "@sofia/ui/react";
import { useShellConfig } from "@/react-app/shell/shell-config";
import { useReactRenderWatchdog } from "@/react-app/shell/react-render-watchdog";
import { SessionDebugPanel } from "./debug-panel";
import { deriveRenderedSessionMessages, resolveRenderedSessionSnapshot } from "./session-render-state";
import { useLocal } from "@/react-app/kernel/local-provider";
import { isHeicImage, normalizeImageFile } from "@/react-app/domains/session/sync/image-compression";
import { resolveAttachmentFileMetadata } from "@/react-app/domains/session/sync/attachment-file-part";
import { deriveComposerAvailability } from "@/react-app/domains/session/sync/transition-controller";
import { useSessionScrollController } from "./scroll-controller";
import { shouldFollowSentMessage, type SentMessageMark } from "./scroll-intent";
import { SessionScrollOverlay } from "./scroll-overlay";
import { SessionFindBar } from "./find-bar";
import { useSessionFindStore } from "./find-store";
import { getSessionActivityStatusLabel, useSessionActivityStore, type SessionActivityStatus } from "@/react-app/domains/session/status/session-activity-store";
import { registerApprovalSlot } from "@/react-app/domains/session/codex/approval-slot";
import { attachTask, type DraggedTask } from "@/react-app/domains/session/task-context";
import { appendToDraft, COMPOSER_DRAFT_EVENT, readComposerDraftRequest } from "@/react-app/domains/session/surface/composer/composer-draft-request";
import { PermissionApprovalPanel } from "@/react-app/domains/session/chat/permission-approval-modal";
import { SessionTopRail } from "@/react-app/domains/session/surface/session-top-rail";
import { claimNoticeSurfacing } from "@/react-app/domains/session/chat/session-notice-state";
import {
  selectLatestChangeSetForSession,
  selectTurnChangeSet,
  useChangeSetStore,
} from "@/react-app/domains/session/changes/change-set-store";
import { QuestionPanel } from "@/react-app/domains/session/modals/question-modal";
import { QueuedMessagesPanel } from "@/react-app/domains/session/modals/queued-messages-panel";
import { deriveOpenTargets, targetFromFile, selectAutoOpenTarget, type OpenTarget } from "@/react-app/domains/session/artifacts/open-target";
import { usePanelTabStore } from "@/react-app/domains/session/panel/panel-tab-store";
import { ActivityStatus } from "@/react-app/domains/session/surface/activity-status";
import { shouldSurfaceActivity } from "@/react-app/domains/session/activity";
import { useSessionActivities } from "@/react-app/domains/session/use-session-activities";
import {
  markSessionSnapshotFetchStart,
  seedSessionState,
  snapshotKey as reactSnapshotKey,
  statusKey as reactStatusKey,
  transcriptKey as reactTranscriptKey,
} from "@/react-app/domains/session/sync/session-sync";
import { resolveForkBoundaryId } from "@/react-app/domains/session/sync/transcript-reconcile";
import {
  getComposerAttachments,
  getComposerDraft,
  getComposerHistory,
  getComposerMentions,
  getComposerPasteParts,
  getComposerQueuedDrafts,
  getComposerRevertMessageId,
  flushComposerQueuePersistence,
  retryComposerQueueRecovery,
  useComposerStateStore,
} from "./composer-state-store";
import { deliveredQueuedDraftIds, resolveQueuedDelivery } from "./composer-queue-delivery";
import { MessageList } from "@/components/chat/message-list";
import { MessageListProvider, type DispatchAction } from "@/components/chat/message-list-provider";
import type {
  ChatToolReconnectAction,
  ChatToolReconnectProgress,
  ChatToolReconnectResult,
} from "@/components/tools/error-attribution";
import { useChatMcpReconnectStore } from "@/components/tools/mcp-reconnect-state";
import {
  isChatMcpReconnectScopeCurrent,
  waitForFreshMcpAuthorization,
  type ChatMcpReconnectScope,
} from "./mcp-chat-reconnect";
import { OpenTargetProvider, type OpenTargetOptions } from "@/lib/target-provider";
import type { ThreadStatus } from "@/lib/messages";
import {
  EnvironmentVariableProvider,
  type ApplyEnvironmentChangesResult,
} from "@/react-app/domains/settings/pages/environment-variable-provider";
import {
  clearCloudInventoryCache,
  CLOUD_INVENTORY_CHANGED_EVENT,
  loadSessionConnectCapabilities,
  readCachedConnectCapabilities,
  readCloudInventoryScope,
} from "@/react-app/domains/connections/cloud-inventory-cache";
import { connectPluginsForComposer, EMPTY_CONNECT_CAPABILITY_INVENTORY } from "@/react-app/domains/session/surface/connect-capability-inventory";
import { consumeComposerAutoSend } from "./composer-auto-send";
import { LowCreditNotice } from "./low-credit-notice";

const EMPTY_TRANSCRIPT: UIMessage[] = [];
const IDLE_STATUS: SessionStatus = { type: "idle" };
const DEFAULT_COMPOSER_CONTROL_TEXT = "Help me outline the next Sofia task.";
const SESSION_SURFACE_SELECTOR = "[data-session-surface-id]";
const MARKDOWN_PRIMITIVE_EVAL_TEXT = `# Markdown proof heading

This shared renderer keeps **bold proof text**, inline \`renderMarkdownHtml\`, and [Sofia link](https://sofia.ruut.chat) readable in one message.

\`\`\`ts
const pipeline = "shared markdown primitive";
console.log(pipeline);
\`\`\`

Search token: markdown-primitive-highlight.`;
/**
 * Staged so each proof frame adds visibly new content: inline math, then the
 * display equations, then the malformed-input and currency edge cases.
 */
const MARKDOWN_MATH_EVAL_STAGES = [
  `# Schrodinger proof heading

The time-independent form is $E\\psi = \\hat{H}\\psi$, and models often write the
same inline math as \\(i\\hbar \\frac{\\partial}{\\partial t}\\Psi\\) instead.`,
  `$$
\\hat{H} = -\\frac{\\hbar^2}{2m}\\nabla^2 + V(\\mathbf{r})
$$

The quadratic formula arrives as display math too:

\\[
x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}
\\]`,
  `Malformed input like $\\frac{1}{$ must not break this paragraph, and prices such
as $5 and $10 stay plain text.`,
];

type SessionError = {
  message: string;
  kind?: "model-not-found" | "generic";
  /** For model-not-found: the model that failed. */
  failedModel?: { providerID: string; modelID: string };
  /** For model-not-found: suggested replacements from the backend. */
  suggestions?: Array<{ providerID: string; modelID: string }>;
};

function createMarkdownPrimitiveEvalMessages(sessionId: string) {
  const userMessageId = `${sessionId}:eval-markdown-user`;
  const assistantMessageId = `${sessionId}:eval-markdown-assistant`;
  const messages: UIMessage[] = [
    {
      id: userMessageId,
      role: "user",
      parts: [{ type: "text", text: "Show the Markdown primitive proof message." }],
      metadata: { engine: { created: Date.now() } },
    },
    {
      id: assistantMessageId,
      role: "assistant",
      parts: [{ type: "text", text: MARKDOWN_PRIMITIVE_EVAL_TEXT }],
      metadata: { engine: { created: Date.now() + 1 } },
    },
  ];

  return { messages, assistantMessageId };
}

/**
 * Dev-only deterministic transcript covering every LaTeX delimiter the renderer
 * supports, plus the malformed-input and currency cases it must leave alone.
 */
function createMarkdownMathEvalMessages(sessionId: string, stage: number) {
  const assistantMessageId = `${sessionId}:eval-math-assistant`;
  const text = MARKDOWN_MATH_EVAL_STAGES.slice(0, Math.max(1, Math.min(stage, MARKDOWN_MATH_EVAL_STAGES.length)))
    .join("\n\n");
  const messages: UIMessage[] = [
    {
      id: `${sessionId}:eval-math-user`,
      role: "user",
      parts: [{ type: "text", text: "Show the LaTeX math proof message." }],
      metadata: { engine: { created: Date.now() } },
    },
    {
      id: assistantMessageId,
      role: "assistant",
      parts: [{ type: "text", text }],
      metadata: { engine: { created: Date.now() + 1 } },
    },
  ];

  return { messages, assistantMessageId };
}

/**
 * Dev-only deterministic transcript exercising the Paper chat rules:
 * sentence-style capability calls, aggregated tool runs, collapsed
 * thinking, linkified bare URLs with favicons, and the FILES strip.
 */
function createChatTranscriptEvalMessages(sessionId: string, userText = "Plan tomorrow around my calendar and check https://linear.app for open issues.", pastedFile = false) {
  const now = Date.now();
  const messages: UIMessage[] = [
    {
      id: `${sessionId}:eval-transcript-user`,
      role: "user",
      parts: [{
        type: "text",
        text: userText,
      }, ...(pastedFile ? [{type: "file" as const, filename: "Pasted text.txt", mediaType: "text/plain", url: "file:///workspace/.sofia/inbox/40abf0e0-f779-4350-a11e-8d5f124e8e1f-Pasted%20text.txt"}] : [])],
      metadata: { engine: { created: now } },
    },
    {
      id: `${sessionId}:eval-transcript-assistant`,
      role: "assistant",
      parts: [
        {
          type: "reasoning",
          text: "**Planning approach**\n\nCalendar first, then open issues, then draft the plan.",
          state: "done",
        },
        {
          type: "dynamic-tool",
          toolName: "sofia-cloud_execute_capability",
          toolCallId: "eval-transcript-capability",
          state: "output-available",
          input: { name: "getCapabilitiesGoogleWorkspaceCalendarEvents", body: {} },
          output: JSON.stringify({ events: 3 }),
        },
        {
          type: "dynamic-tool",
          toolName: "bash",
          toolCallId: "eval-transcript-bash-1",
          state: "output-available",
          input: { command: "git status --short", description: "Check repo state" },
          output: "",
        },
        {
          type: "dynamic-tool",
          toolName: "bash",
          toolCallId: "eval-transcript-bash-2",
          state: "output-available",
          input: { command: "pnpm typecheck", description: "Typecheck the app" },
          output: "",
        },
        {
          type: "dynamic-tool",
          toolName: "edit",
          toolCallId: "eval-transcript-edit-1",
          state: "output-available",
          input: { filePath: "/tmp/sofia-eval/plan-tomorrow.md", oldString: "", newString: "" },
          output: "",
        },
        {
          type: "dynamic-tool",
          toolName: "read",
          toolCallId: "eval-transcript-read-1",
          state: "output-available",
          input: { filePath: "/tmp/sofia-eval/meeting-notes.md" },
          output: "",
        },
        {
          type: "dynamic-tool",
          toolName: "granola_ask_about_meetings",
          toolCallId: "eval-transcript-failed",
          state: "output-error",
          input: { body: { query: "What did we decide about pricing?" } },
          errorText: "unauthorized",
        },
        {
          type: "text",
          text: "Your plan is drafted — details in [Sofia](https://sofia.ruut.chat). Search token: chat-transcript-proof.",
        },
      ],
      // `completed` makes the finished turn fold behind a real
      // "Worked for 1m 35s" line, like server-synced turns do.
      metadata: { engine: { created: now + 1, completed: now + 95_001 } },
    },
  ];

  return { messages };
}

export type SessionSurfaceProps = {
  /** Compact shell used by the native browser dock. */
  /** The shell header already shows the plan, so the composer does not. */
  planInHeader?: boolean;
  variant?: "default" | "dock" | "dock-bar";
  newTaskComposer?: NewTaskComposerContext | null;
  client: SofiaServerClient;
  environmentClient?: SofiaServerClient | null;
  workspaceId: string;
  workspaceRoot: string;
  sessionId: string;
  isControlTarget: boolean;
  engineBaseUrl: string;
  sofiaToken: string;
  /** Optional composer action-row accessory (e.g. the codex approval-mode control). */
  approvalAccessory?: ReactNode;
  developerMode: boolean;
  modelLabel: string;
  onModelClick: (sessionId?: string) => void;
  modelPickerOpen: boolean;
  modelUnavailable?: boolean;
  modelUnavailableMessage?: string | null;
  organizationModelsEmpty?: boolean;
  selectedModel: ModelRef;
  /** providerID → modelID → provider model, for per-session variant options. */
  providerCatalog?: ProviderCatalog;
  /** Den/import includes Hosted models for this org member (not just local sync). */
  sofiaModelsEntitled?: boolean;
  /** The server is waiting to reload this workspace with Hosted models. */
  sofiaModelsSyncing?: boolean;
  onRefreshOrganizationModels?: () => void | Promise<void>;
  onModelPickerOpenChange: (open: boolean) => void;
  onModelChange: (model: ModelRef, variant?: string | null) => void;
  onSendDraft: (draft: ComposerDraft, sessionId: string) => Promise<CloudMcpSubmissionResult>;
  cloudMcpSubmissionState: CloudMcpSubmissionGateState;
  onOpenConnect: () => void;
  onDraftChange: (draft: ComposerDraft) => void;
  attachmentsEnabled: boolean;
  attachmentsDisabledReason: string | null;
  modelVariantLabel: string;
  modelVariant: string | null;
  modelBehaviorOptions?: { value: string | null; label: string }[];
  onModelVariantChange: (value: string | null) => void;
  agentLabel: string;
  selectedAgent: string | null;
  listAgents: () => Promise<import("@/app/lib/engine-types").Agent[]>;
  onSelectAgent: (agent: string | null) => void;
  listCommands: () => Promise<import("@/app/types").SlashCommandOption[]>;
  recentFiles: string[];
  searchFiles: (query: string) => Promise<string[]>;
  isRemoteWorkspace: boolean;
  isSandboxWorkspace: boolean;
  todos?: TodoItem[];
  activePermission?: PendingPermission | null;
  permissionReplyBusy?: boolean;
  respondPermission?: (requestID: string, reply: "once" | "always" | "reject") => void;
  activeQuestion?: PendingQuestion | null;
  questionReplyBusy?: boolean;
  respondQuestion?: (requestID: string, answers: string[][]) => void;
  safeStringify?: (value: unknown) => string;
  onChangeModel?: (model: { providerID: string; modelID: string }) => void;
  onUploadInboxFiles?: ((files: File[], options?: { notify?: boolean }) => void | Promise<unknown>) | null;
  providerConnectedCount?: number;
  onOpenSettingsSection?: ((section: ComposerSettingsSection) => void) | undefined;
  onRevertToMessage?: (messageId: string, sessionId: string) => Promise<boolean>;
  onForkAtMessage?: (messageId: string | null, sessionId: string) => void;
  onOpenTarget?: (target: OpenTarget, options?: OpenTargetOptions, sessionId?: string) => void;
  environmentRuntimeKey?: string | null;
  onApplyEnvironmentChanges?: () => Promise<ApplyEnvironmentChangesResult>;
  /** Start a fresh conversation — offered by an advisory about a long one. */
  onStartNewChat?: () => void;
};

function messageToReadableText(message: UIMessage) {
  const header = message.role === "user" ? "You" : message.role === "assistant" ? "Sofia" : message.role;
  const body = message.parts
    .flatMap((part) => {
      if (part.type === "text") return [part.text];
      if (part.type === "reasoning") return [part.text];
      if (part.type === "file") {
        const name = part.filename?.trim() || "file";
        const url = part.url.startsWith("data:")
          ? `data:${part.mediaType || "application/octet-stream"};base64,…`
          : part.url;
        return [`[file:${name}] ${url}`];
      }
      if (part.type === "dynamic-tool") {
        if (part.state === "output-error") return [`[tool:${part.toolName}] ${stripToolImages(part.errorText)}`];
        if (part.state === "output-available") return [`[tool:${part.toolName}] ${stripToolImages(part.output)}`];
        return [`[tool:${part.toolName}] ${stripToolImages(part.input)}`];
      }
      return [];
    })
    .join("\n\n");
  return `${header}\n${body}`.trim();
}

function transcriptToText(messages: UIMessage[]) {
  return messages
    .flatMap((message) => {
      const text = messageToReadableText(message);
      return text ? [text] : [];
    })
    .join("\n\n---\n\n");
}

function isSessionSurfaceMounted(sessionId: string) {
  for (const surface of document.querySelectorAll(SESSION_SURFACE_SELECTOR)) {
    if (surface.getAttribute("data-session-surface-id") === sessionId) return true;
  }
  return false;
}

function firstMountedSessionSurfaceId() {
  return document.querySelector(SESSION_SURFACE_SELECTOR)?.getAttribute("data-session-surface-id") ?? null;
}

function resolveFindOwnerSessionId() {
  const focusedRoot = document.activeElement?.closest(SESSION_SURFACE_SELECTOR);
  const focusedSessionId = focusedRoot?.getAttribute("data-session-surface-id") ?? null;
  if (focusedSessionId) return focusedSessionId;

  const lastFocusedSessionId = useSessionFindStore.getState().lastFocusedSessionId;
  if (lastFocusedSessionId && isSessionSurfaceMounted(lastFocusedSessionId)) {
    return lastFocusedSessionId;
  }

  return firstMountedSessionSurfaceId();
}

function statusLabel(snapshot: SofiaSessionSnapshot | undefined, busy: boolean) {
  if (busy) return "Running...";
  if (snapshot?.status.type === "busy") return "Running...";
  if (snapshot?.status.type === "retry") return `Retrying: ${snapshot.status.message}`;
  return "Ready";
}

function controlTextArgument(args: unknown) {
  if (typeof args === "string") return args;
  if (args && typeof args === "object" && "text" in args) {
    const text = (args as { text?: unknown }).text;
    if (typeof text === "string") return text;
  }
  return DEFAULT_COMPOSER_CONTROL_TEXT;
}

const waitForControl = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function useSharedQueryState<T>(queryKey: readonly unknown[], fallback: T) {
  const query = useQuery<T, Error, T, readonly unknown[]>({
    queryKey,
    queryFn: async () => fallback,
    enabled: false,
  });
  return query.data ?? fallback;
}

function messageHasVisibleAssistantOutput(message: UIMessage) {
  if (message.role !== "assistant") return false;
  return message.parts.some((part) => {
    if ("text" in part && typeof part.text === "string") return part.text.trim().length > 0;
    return part.type === "dynamic-tool" || part.type === "file";
  });
}

function AssistantWaitingCard({ label = t("session.assistant_thinking") }: { label?: string }) {
  return (
    <div className="flex justify-start" role="status" aria-live="polite">
      <div className="inline-flex items-center gap-1.5 px-1 py-1 text-[12px] text-dls-secondary">
        <div style={{ width: 20, height: 20, borderRadius: "50%", overflow: "hidden" }}>
          <PaperGrainGradient
            speed={12}
            softness={0.1}
            intensity={1}
            noise={0.05}
            shape="sphere"
            colors={["#818cf8", "#fb7185", "#fbbf24", "#34d399"]}
            colorBack="#ffffff00"
            style={{ backgroundColor: "#818cf8", width: "100%", height: "100%", borderRadius: "50%" }}
          />
        </div>
        <span>{label}</span>
      </div>
    </div>
  );
}

function TodoPanel(props: { todos: TodoItem[] }) {
  const [expanded, setExpanded] = useState(false);
  const todos = props.todos.filter((todo) => todo.content.trim());
  const completedTodos = todos.filter((todo) => todo.status === "completed").length;
  const progressLabel = t("session.todo_progress_label");
  const label = expanded ? progressLabel : `${progressLabel} · ${completedTodos}/${todos.length}`;

  if (todos.length === 0) return null;

  return (
    <div className="overflow-hidden border-b border-dls-border bg-transparent">
        <button
          type="button"
          className="flex w-full items-center justify-between px-4 py-3 text-xs text-gray-9 transition-colors hover:bg-gray-2/50"
          onClick={() => setExpanded((current) => !current)}
        >
          <div className="flex items-center gap-2">
            <span className="font-medium text-gray-11">{label}</span>
          </div>
          <Minimize2 size={12} className={`text-gray-8 transition-transform ${expanded ? "" : "rotate-180"}`} />
        </button>
        {expanded ? (
          <div className="max-h-60 space-y-2.5 overflow-auto border-t border-dls-border px-4 pb-3">
            {todos.map((todo, index) => {
              const done = todo.status === "completed";
              const cancelled = todo.status === "cancelled";
              const active = todo.status === "in_progress";
              return (
                <div key={todo.id} className="flex items-start gap-2.5 pt-2.5 first:pt-2.5">
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <div
                      className={`flex size-4.5 items-center justify-center rounded-full border ${
                        done
                          ? "border-green-6 bg-green-2 text-green-11"
                          : active
                            ? "border-amber-6 bg-amber-2 text-amber-11"
                            : cancelled
                              ? "border-gray-6 bg-gray-2 text-gray-8"
                              : "border-gray-6 bg-gray-1 text-gray-8"
                      }`}
                    >
                      {done ? <Check size={10} /> : active ? <span className="size-1.5 rounded-full bg-amber-9" /> : null}
                    </div>
                  </div>
                  <div className={`flex-1 text-sm leading-relaxed ${cancelled ? "text-gray-9 line-through" : "text-gray-12"}`}>
                    <span className="mr-1.5 text-gray-9">{index + 1}.</span>
                    {todo.content}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
    </div>
  );
}

function parseSessionError(thrown: unknown): SessionError {
  const raw = thrown instanceof Error ? thrown.message : String(thrown);
  // Try to detect ProviderModelNotFoundError from the SDK error shape.
  // The error message may be a JSON string from our serializer in session-route.
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.name === "ProviderModelNotFoundError" && parsed?.data) {
      const { providerID, modelID, suggestions } = parsed.data;
      return {
        message: `Model ${providerID}/${modelID} is not available.`,
        kind: "model-not-found",
        failedModel: { providerID, modelID },
        suggestions: Array.isArray(suggestions) ? suggestions : [],
      };
    }
  } catch {
    // Not JSON — fall through to plain message
  }
  // Check if the raw string mentions model-not-found patterns
  if (/ProviderModelNotFoundError/i.test(raw) || /model.*not found/i.test(raw)) {
    return { message: raw, kind: "model-not-found" };
  }
  return { message: raw || "Failed to send prompt." };
}

function SessionErrorCard({ error, onDismiss, onChangeModel, onOpenModelPicker }: {
  error: SessionError;
  onDismiss: () => void;
  onChangeModel?: (model: { providerID: string; modelID: string }) => void;
  onOpenModelPicker?: () => void;
}) {
  return (
    <div className="mx-auto max-w-[800px] px-3 py-3 sm:px-5" data-testid="session-error-card" role="alert">
      <div className="rounded-2xl border border-red-6/30 bg-red-3/15 px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-red-11">{error.message}</div>
            {error.kind === "model-not-found" ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {error.suggestions && error.suggestions.length > 0 ? (
                  error.suggestions.map((s) => (
                    <button
                      key={`${s.providerID}/${s.modelID}`}
                      type="button"
                      className="rounded-full border border-dls-border bg-dls-surface px-3 py-1.5 text-xs font-medium text-dls-text transition-colors hover:bg-dls-hover"
                      onClick={() => {
                        onChangeModel?.(s);
                        onDismiss();
                      }}
                    >
                      Use {s.providerID}/{s.modelID}
                    </button>
                  ))
                ) : null}
                <button
                  type="button"
                  className="rounded-full border border-dls-border bg-dls-surface px-3 py-1.5 text-xs font-medium text-dls-text transition-colors hover:bg-dls-hover"
                  onClick={() => {
                    onOpenModelPicker?.();
                    onDismiss();
                  }}
                >
                  Change model
                </button>
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className="shrink-0 rounded-full p-1 text-red-10 transition-colors hover:bg-red-3 hover:text-red-11"
            onClick={onDismiss}
            aria-label="Dismiss error"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Notice that history was rewound. The engine replaces the thread's rollout in
 * place and keeps no restore point, so there is deliberately no way back: the
 * dropped turns are gone from durable history.
 */
function RevertedMessagesBanner(props: { hiddenCount: number }) {
  return (
    <div
      className="mb-3 flex items-center gap-3 rounded-2xl border border-amber-7/40 bg-amber-2/30 px-4 py-3 text-sm text-amber-11"
      data-testid="reverted-messages-banner"
      role="status"
    >
      <span className="min-w-0 flex-1 font-medium">
        {t("session.reverted_messages_hidden", { count: props.hiddenCount })}
      </span>
    </div>
  );
}

function revokeAttachmentPreview(attachment: { previewUrl?: string | undefined }) {
  if (!attachment.previewUrl) return;
  URL.revokeObjectURL(attachment.previewUrl);
}

function draftWithEditedText(draft: ComposerDraft, text: string): ComposerDraft {
  return {
    ...draft,
    text,
    resolvedText: text,
    parts: [{ type: "text", text }],
    command: undefined,
  };
}

function withoutRevertTarget(draft: ComposerDraft | null): ComposerDraft | null {
  if (!draft || !draft.revertMessageId) return draft;
  return { ...draft, revertMessageId: undefined };
}

function hiddenMessageCount(snapshot: SofiaSessionSnapshot, revertMessageId: string): number {
  const index = snapshot.messages.findIndex((message) => message.info.id === revertMessageId);
  return index < 0 ? snapshot.messages.length : snapshot.messages.length - index;
}

const NO_ECHOED_TEXTS: string[] = []

export function SessionSurface(props: SessionSurfaceProps) {
  const local = useLocal();
  const { config: shellConfig } = useShellConfig();
  const dockVariant = props.variant === "dock" || props.variant === "dock-bar";
  const showTranscript = props.variant !== "dock-bar";
  const engineWarning = useCodexSessionStore((state) => state.sessions[props.sessionId]?.warning);
  // Evaluator/continuation chatter is diagnostics, not product copy, and a
  // long-thread advisory is informational rather than an incident.
  const sessionNoticeForEngine = sessionNotice(engineWarning, props.developerMode);
  // Surface each distinct notice once per conversation. The engine re-sends the
  // long-thread advisory after every compaction and the store clears the warning
  // on the next prompt, so without this the same sentence would be re-announced
  // for the rest of the session — and a dismissal would not hold.
  const [visibleNotice, setVisibleNotice] = useState<SessionNoticeModel | null>(null);
  const noticeKey = sessionNoticeForEngine?.message ?? null;
  useEffect(() => {
    if (!noticeKey) {
      setVisibleNotice(null);
      return;
    }
    // Already said once: leave the current state alone, so a repeat neither
    // re-announces the notice nor resurrects one the user dismissed.
    if (!claimNoticeSurfacing(props.sessionId, noticeKey)) return;
    setVisibleNotice(sessionNoticeForEngine);
    // `noticeKey` is the notice's identity; the object itself changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.sessionId, noticeKey]);
  // Repository change tracking for the turn: capture the baseline when it starts
  // and read the patch from git when it ends. Tool events are only the fallback.
  const changeTurnId = useCodexSessionStore((state) => {
    const items = state.sessions[props.sessionId]?.items;
    return items && items.length > 0 ? items[items.length - 1]?.turnId ?? null : null;
  });
  const showThinking = local.prefs.showThinking;
  const findOpen = useSessionFindStore((state) => state.open);
  const findSessionId = useSessionFindStore((state) => state.sessionId);
  const findAppliedQuery = useSessionFindStore((state) => state.appliedQuery);
  const setFindLastFocused = useSessionFindStore((state) => state.setLastFocused);
  const findOwned = findOpen && findSessionId === props.sessionId;
  const findHighlightQuery = findOwned && findAppliedQuery.trim().length >= 2 ? findAppliedQuery : "";
  const sessionActivityStatus = useSessionActivityStore(
    (state) => state.statusesByWorkspaceId[props.workspaceId]?.[props.sessionId] ?? "idle",
  );
  const draft = useComposerStateStore((state) => getComposerDraft(state, props.sessionId));
  const attachments = useComposerStateStore((state) => getComposerAttachments(state, props.sessionId));
  const submittingDraftIdsRef = useRef(new Set<string>());
  const [submittingDraftIds, setSubmittingDraftIds] = useState<Set<string>>(() => new Set());
  const submittingDraft = submittingDraftIds.has(props.sessionId);
  const mentions = useComposerStateStore((state) => getComposerMentions(state, props.sessionId));
  const pasteParts = useComposerStateStore((state) => getComposerPasteParts(state, props.sessionId));
  const setComposerDraft = useComposerStateStore((state) => state.setDraft);
  const replaceComposerDraft = useComposerStateStore((state) => state.replaceDraft);
  const clearComposerRevertTarget = useComposerStateStore((state) => state.clearRevertTarget);
  const setComposerAttachments = useComposerStateStore((state) => state.setAttachments);
  const setComposerMentions = useComposerStateStore((state) => state.setMentions);
  const setComposerPasteParts = useComposerStateStore((state) => state.setPasteParts);
  const clearComposerSession = useComposerStateStore((state) => state.clearSession);
  const inputHistory = useComposerStateStore((state) => getComposerHistory(state, props.sessionId));
  const appendComposerHistory = useComposerStateStore((state) => state.appendHistory);
  // Queued follow-up drafts live in the shared composer store keyed by session
  // id. That keeps a queued message in session A from being drained into
  // session B when the route swaps the same surface component to another
  // session.
  const queuedItems = useComposerStateStore((state) => getComposerQueuedDrafts(state, props.sessionId));
  const queueHydrated = useComposerStateStore((state) => state.queueHydrated);
  const queueStorageError = useComposerStateStore((state) => state.queueStorageError);
  const canonicalQueueReady = useCodexSessionStore((state) => state.sessions[props.sessionId]?.canonicalReady === true);
  // Engine echoes only — optimistic pending messages are not proof that the
  // server received the turn, and matching those would falsely clear an
  // unconfirmed delivery.
  // Only needed while a delivery is unconfirmed; otherwise skip walking the
  // transcript on every streamed update.
  const hasUnconfirmedDelivery = queuedItems.some((item) => item.deliveryState === "outcome-unknown")
  const echoedUserTexts = useCodexSessionStore(useShallow((state) =>
    !hasUnconfirmedDelivery ? NO_ECHOED_TEXTS : (state.sessions[props.sessionId]?.items ?? []).flatMap((item) => {
      if (!isVisibleCodexUserItem(item)) return [];
      const text = stripInjectedCodexContext(userMessageText(item.item)).trim();
      return text ? [text] : [];
    }),
  ));
  const setQueuedDeliveryState = useComposerStateStore((state) => state.setQueuedDeliveryState);
  const appendQueuedDraft = useComposerStateStore((state) => state.appendQueuedDraft);
  const removeQueuedDraftFromStore = useComposerStateStore((state) => state.removeQueuedDraft);
  const updateQueuedDraftInStore = useComposerStateStore((state) => state.updateQueuedDraft);
  const reorderQueuedDrafts = useComposerStateStore((state) => state.reorderQueuedDrafts);
  const clearQueuedDrafts = useComposerStateStore((state) => state.clearQueuedDrafts);
  // Per-conversation model controls: each pane resolves its own remembered
  // model (falling back to the global default) and owns its picker open
  // state, so split panes never control each other's model picker.
  const sessionModel = useSessionModelSelection({
    sessionId: props.sessionId,
    fallbackModel: props.selectedModel,
    fallbackModelLabel: props.modelLabel,
    fallbackVariant: props.modelVariant,
    fallbackVariantLabel: props.modelVariantLabel,
    fallbackBehaviorOptions: props.modelBehaviorOptions,
    providerCatalog: props.providerCatalog,
    onFallbackVariantChange: props.onModelVariantChange,
  });
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  // Composer dictation goes through this workspace's Sofia server, which holds
  // the speech key (the same one Voice Mode uses).
  const transcribeDictation = useCallback(async (clip: { audio: string; mimeType: string }) => {
    const language = typeof navigator !== "undefined" ? navigator.language : undefined;
    const result = await props.client.transcribeVoice({ ...clip, ...(language ? { language } : {}) });
    return result.text;
  }, [props.client]);
  const handleModelPickerOpenChange = useCallback((open: boolean) => {
    setModelPickerOpen(open);
    // Preserve route side effects (cloud provider sync on open).
    props.onModelPickerOpenChange(open);
  }, [props.onModelPickerOpenChange]);
  const handleModelChange = useCallback((nextModel: ModelRef, variant?: string | null) => {
    sessionModel.setModel(nextModel, variant);
    props.onModelChange(nextModel, variant);
    setModelPickerOpen(false);
  }, [props.onModelChange, sessionModel]);
  const handleModelVariantChange = useCallback((value: string | null) => {
    sessionModel.setVariant(value);
    props.onModelVariantChange(value);
  }, [props.onModelVariantChange, sessionModel]);
  const handleOpenModelPicker = useCallback(() => {
    props.onModelClick(props.sessionId);
  }, [props.onModelClick, props.sessionId]);
  const [error, setError] = useState<SessionError | null>(null);
  const [showDelayedLoading, setShowDelayedLoading] = useState(false);
  const [awaitingAssistantBaseline, setAwaitingAssistantBaseline] = useState<number | null>(null);
  const [rendered, setRendered] = useState<{ sessionId: string; snapshot: SofiaSessionSnapshot } | null>(null);
  const [toolSkills, setToolSkills] = useState<SkillCard[]>([]);
  const [toolMcpServers, setToolMcpServers] = useState<McpServerEntry[]>([]);
  const [toolMcpStatus, setToolMcpStatus] = useState<string | null>(null);
  const [toolMcpStatuses, setToolMcpStatuses] = useState<McpStatusMap>({});
  const [toolImportedPlugins, setToolImportedPlugins] = useState<CloudImportedPlugin[]>([]);
  const skillsConnectPushRef = useRef(0);
  const mcpConnectPushRef = useRef(0);
  const pluginConnectPushRef = useRef(0);
  const [steering, setSteering] = useState(false);
  const [verifiedOpenTargets, setVerifiedOpenTargets] = useState<OpenTarget[]>([]);
  const [cloudQueueRetryVersion, setCloudQueueRetryVersion] = useState(0);
  const sending = props.cloudMcpSubmissionState.status === "sending";
  const queueAdmission = useRef(new ComposerQueueAdmission());
  const composerShellRef = useRef<HTMLDivElement>(null);
  const hydratedKeyRef = useRef<string | null>(null);
  const autoOpenedTargetRef = useRef<string | null>(null);
  const initializedAutoOpenSessionRef = useRef<string | null>(null);
  const engineClient = useMemo(
    () => createClient(props.engineBaseUrl, undefined, { token: props.sofiaToken, mode: "sofia" }),
    [props.engineBaseUrl, props.sofiaToken],
  );

  const snapshotQueryKey = useMemo(
    () => reactSnapshotKey(props.workspaceId, props.sessionId),
    [props.workspaceId, props.sessionId],
  );
  const transcriptQueryKey = useMemo(
    () => reactTranscriptKey(props.workspaceId, props.sessionId),
    [props.workspaceId, props.sessionId],
  );
  const statusQueryKey = useMemo(
    () => reactStatusKey(props.workspaceId, props.sessionId),
    [props.workspaceId, props.sessionId],
  );
  const isCodexSession = props.sessionId.startsWith("codex-");
  const snapshotQuery = useQuery<SofiaSessionSnapshot>({
    queryKey: snapshotQueryKey,
    // Sofia sessions are owned by the Sofia engine: never query engine for
    // their snapshot (engine returns 502 "request failed"). The transcript
    // and status already flow from the codex store via transcriptKey/statusKey.
    enabled: !isCodexSession,
    queryFn: async () => {
      const startedAt = Date.now();
      const item = (await props.client.getSessionSnapshot(props.workspaceId, props.sessionId, { limit: 140 })).item;
      markSessionSnapshotFetchStart(item, startedAt);
      return item;
    },
    staleTime: 500,
  });

  const currentSnapshot = snapshotQuery.data?.session.id === props.sessionId ? snapshotQuery.data : null;
  const transcriptState = useSharedQueryState<UIMessage[]>(transcriptQueryKey, EMPTY_TRANSCRIPT);
  const statusState = useSharedQueryState(statusQueryKey, currentSnapshot?.status ?? IDLE_STATUS);

  useEffect(() => {
    if (!currentSnapshot) return;
    setRendered({ sessionId: props.sessionId, snapshot: currentSnapshot });
  }, [props.sessionId, currentSnapshot]);

  useEffect(() => {
    hydratedKeyRef.current = null;
    setSteering(false);
    setError(null);
    setShowDelayedLoading(false);
    setAwaitingAssistantBaseline(null);
    // Composer draft state lives in the shared store keyed by session id, so
    // switching sessions preserves each session's own in-progress composer.
    autoOpenedTargetRef.current = null;
    initializedAutoOpenSessionRef.current = null;
    setVerifiedOpenTargets([]);
  }, [props.sessionId]);

  useEffect(() => () => {
    clearComposerRevertTarget(props.sessionId);
  }, [clearComposerRevertTarget, props.sessionId]);

  // Publish a composer inspector slice so external drivers can read draft
  // state, attachments, mentions, and sending status from the running app.
  useEffect(() => {
    const dispose = publishInspectorSlice("composer", () => ({
      workspaceId: props.workspaceId,
      sessionId: props.sessionId,
      draft,
      draftLength: draft.length,
      attachments: attachments.map((attachment) => ({
        id: attachment.id,
        name: attachment.name,
        mimeType: attachment.mimeType,
        size: attachment.size,
        kind: attachment.kind,
      })),
      mentions,
      pasteParts: pasteParts.map((part) => ({
        id: part.id,
        label: part.label,
        lines: part.lines,
      })),
      sending,
      cloudMcpSubmission: {
        status: props.cloudMcpSubmissionState.status,
        attempt: props.cloudMcpSubmissionState.attempt,
        maxAttempts: props.cloudMcpSubmissionState.maxAttempts,
        code: props.cloudMcpSubmissionState.issue?.code ?? null,
        stage: props.cloudMcpSubmissionState.issue?.stage ?? null,
      },
      error,
    }));
    return dispose;
  }, [
    attachments,
    draft,
    error,
    mentions,
    pasteParts,
    props.sessionId,
    props.workspaceId,
    props.cloudMcpSubmissionState,
    sending,
  ]);

  useEffect(() => {
    recordInspectorEvent("session.mounted", {
      workspaceId: props.workspaceId,
      sessionId: props.sessionId,
    });
  }, [props.sessionId, props.workspaceId]);

  useEffect(() => {
    if (!currentSnapshot) return;
    seedSessionState(props.workspaceId, currentSnapshot);
  }, [currentSnapshot, props.sessionId, props.workspaceId]);

  useEffect(() => {
    if (!currentSnapshot) return;
    const key = `${props.sessionId}:${currentSnapshot.session.time?.updated ?? currentSnapshot.session.time?.created ?? 0}:${currentSnapshot.messages.length}`;
    if (hydratedKeyRef.current === key) return;
    hydratedKeyRef.current = key;
    seedSessionState(props.workspaceId, currentSnapshot);
  }, [props.sessionId, currentSnapshot, props.workspaceId]);

  const snapshot = resolveRenderedSessionSnapshot({
    sessionId: props.sessionId,
    currentSnapshot,
    cachedRendered: rendered,
  });
  const revertMessageId = snapshot?.session.revert?.messageID ?? null;
  const revertedMessageCount = snapshot && revertMessageId ? hiddenMessageCount(snapshot, revertMessageId) : 0;
  const liveStatus = statusState ?? snapshot?.status ?? IDLE_STATUS;
  const preparingCloudTools = props.cloudMcpSubmissionState.status === "checking" ||
    props.cloudMcpSubmissionState.status === "repairing";
  const chatStreaming = sending || liveStatus.type === "busy" || liveStatus.type === "retry";
  // Work that outlived its turn raises the composer strip; the same predicate
  // decides whether the composer has a top accessory at all, so the two can
  // never disagree about whether the strip is mounted.
  const sessionActivities = useSessionActivities(props.sessionId);
  const showsActivityStrip = shouldSurfaceActivity(sessionActivities, chatStreaming);

  useEffect(() => {
    if (!chatStreaming) setSteering(false);
  }, [chatStreaming]);
  const status = useMemo((): ThreadStatus => {
    if (sending) {
      return "submitted";
    }

    if (liveStatus.type === "busy") {
      return "streaming";
    }

    if (liveStatus.type === "retry") {
      return "retrying";
    }

    return "ready";
  }, [liveStatus, sending]);
  const [evalMarkdownMessages, setEvalMarkdownMessages] = useState<UIMessage[]>(EMPTY_TRANSCRIPT);
  useEffect(() => {
    setEvalMarkdownMessages(EMPTY_TRANSCRIPT);
  }, [props.sessionId]);

  const baseRenderedMessages = useMemo(
    () => deriveRenderedSessionMessages({ transcriptState, snapshot }),
    [snapshot, transcriptState],
  );
  const renderedMessages = useMemo(() => {
    if (evalMarkdownMessages.length === 0) return baseRenderedMessages;

    return [...baseRenderedMessages, ...evalMarkdownMessages];
  }, [baseRenderedMessages, evalMarkdownMessages]);
  const dark = useSyncExternalStore(subscribeToTheme, getResolvedThemeMode, getResolvedThemeMode) === "dark";
  const dockTarget = useMemo<BrowserSessionDockTarget>(() => ({
    workspaceId: props.workspaceId,
    sessionId: props.sessionId,
    dark,
  }), [dark, props.sessionId, props.workspaceId]);
  useBrowserSessionDockTarget(dockTarget, props.isControlTarget);
  useEffect(() => {
    useSessionResourcesStore.getState().setSession(props.sessionId, deriveSessionResources(renderedMessages, verifiedOpenTargets));
  }, [props.sessionId, renderedMessages, verifiedOpenTargets]);
  const seedMarkdownPrimitiveControlAction = useMemo<SofiaControlAction | null>(() => {
    if (!import.meta.env.DEV) return null;

    return {
      id: "eval.markdown_primitive.seed_chat",
      label: "Seed markdown primitive chat proof",
      description: "Dev-only eval hook that renders deterministic Markdown in the active conversation.",
      sideEffect: "mutation",
      disabled: !props.sessionId,
      execute: () => {
        const seeded = createMarkdownPrimitiveEvalMessages(props.sessionId);
        setEvalMarkdownMessages(seeded.messages);
        return {
          ok: true,
          assistantMessageId: seeded.assistantMessageId,
          messageCount: seeded.messages.length,
        };
      },
    };
  }, [props.sessionId]);
  useControlAction(props.isControlTarget ? seedMarkdownPrimitiveControlAction : null);
  const seedMarkdownMathControlAction = useMemo<SofiaControlAction | null>(() => {
    if (!import.meta.env.DEV) return null;

    return {
      id: "eval.markdown_math.seed_chat",
      label: "Seed markdown math chat proof",
      description: "Dev-only eval hook that renders deterministic LaTeX math in the active conversation.",
      sideEffect: "mutation",
      disabled: !props.sessionId,
      execute: (args) => {
        const stage = typeof args === "object" && args !== null && "stage" in args && typeof args.stage === "number"
          ? args.stage
          : MARKDOWN_MATH_EVAL_STAGES.length;
        const seeded = createMarkdownMathEvalMessages(props.sessionId, stage);
        setEvalMarkdownMessages(seeded.messages);
        return {
          ok: true,
          assistantMessageId: seeded.assistantMessageId,
          messageCount: seeded.messages.length,
        };
      },
    };
  }, [props.sessionId]);
  useControlAction(props.isControlTarget ? seedMarkdownMathControlAction : null);
  const seedChatTranscriptControlAction = useMemo<SofiaControlAction | null>(() => {
    if (!import.meta.env.DEV) return null;

    return {
      id: "eval.chat_transcript.seed",
      label: "Seed chat transcript proof",
      description: "Dev-only eval hook that renders a deterministic transcript with capability calls, aggregated tools, thinking, links, and file chips.",
      sideEffect: "mutation",
      disabled: !props.sessionId,
      execute: (args) => {
        const userText = typeof args === "object" && args !== null && "userText" in args && typeof args.userText === "string" ? args.userText : undefined;
        const pastedFile = typeof args === "object" && args !== null && "pastedFile" in args && args.pastedFile === true;
        const seeded = createChatTranscriptEvalMessages(props.sessionId, userText, pastedFile);
        if (typeof args === "object" && args !== null && "collaborationFixture" in args && args.collaborationFixture === true) {
          const collaboration = codexItemToToolPart({id:"fixture-collaboration",type:"collabAgentToolCall",tool:"spawnAgent",status:"completed",prompt:"Inspect shared transcript",agentsStates:{child:{status:"running"}}},props.sessionId,"fixture-collaboration",true);
          const assistant = seeded.messages.find(message=>message.role==="assistant");
          if (collaboration && assistant) assistant.parts.splice(Math.max(0,assistant.parts.length-1),0,collaboration);
        }
        if (typeof args === "object" && args !== null && "resourcesFixture" in args && args.resourcesFixture === true) {
          const root = "resourcesRoot" in args && typeof args.resourcesRoot === "string" ? args.resourcesRoot : "/tmp/sofia-eval";
          const url = "resourcesUrl" in args && typeof args.resourcesUrl === "string" ? args.resourcesUrl : "https://example.com";
          if ("resourcesImage" in args && args.resourcesImage === true) {
            seeded.messages[0]?.parts.push({type:"file",filename:"Screenshot.png",mediaType:"image/png",url:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII="});
          }
          if ("resourcesFiles" in args && Array.isArray(args.resourcesFiles)) {
            for(const filename of args.resourcesFiles){
              if(typeof filename!=="string" || filename.includes("/") || filename.includes("\\"))continue;
              seeded.messages[0]?.parts.push({type:"file",filename,mediaType:"application/octet-stream",url:`file://${root}/${encodeURIComponent(filename)}`});
            }
          }
          if ("resourcesOutputs" in args && Array.isArray(args.resourcesOutputs)) {
            for(const filename of args.resourcesOutputs){
              if(typeof filename!=="string" || filename.includes("/") || filename.includes("\\"))continue;
              seeded.messages.find(message=>message.role==="assistant")?.parts.push({type:"dynamic-tool",toolName:"write",toolCallId:`fixture-write-${filename}`,state:"output-available",input:{filePath:`${root}/${filename}`,content:"Generated output"},output:"Written"});
            }
          }
          if ("resourcesSubagents" in args && args.resourcesSubagents === true) {
            seeded.messages.find(message=>message.role==="assistant")?.parts.push({type:"dynamic-tool",toolName:"task",toolCallId:"fixture-task",state:"output-available",input:{description:"Inspect source",prompt:"Inspect actual source inputs",subagent_type:"research"},output:"Source inspection complete"});
            const store=useCodexSessionStore.getState();
            if(!store.sessions[props.sessionId])store.upsertSession({id:props.sessionId,threadId:"fixture-parent",title:"Fixture",workspaceId:props.workspaceId,created:new Date().toISOString(),turnId:null,status:"idle"});
            store.upsertItem(props.sessionId,{id:"fixture-collab",type:"collabAgentToolCall",turnId:"fixture-turn",item:{type:"collabAgentToolCall",prompt:"Research references",agentsStates:{"fixture-child-working":{status:"running",message:"Checking references"},"fixture-child-done":{status:"completed",message:"References checked"}}},text:"",thinking:"",output:"",status:"done"});
          }
          for (const message of seeded.messages) {
            if (message.role !== "assistant") continue;
            message.parts = message.parts.map(part => {
              if (part.type !== "dynamic-tool") return part;
              const input: unknown = part.input;
              if (!input || typeof input !== "object" || !("filePath" in input) || typeof input.filePath !== "string") return part;
              return {...part,input:{...input,filePath:`${root}/${input.filePath.split("/").pop()}`}};
            });
            message.parts.push(...[1,2,3].map(index => ({type:"source-url" as const,sourceId:`fixture:${index}`,title:`Reference ${index}`,url:`${url}/reference-${index}`})));
          }
        }
        if(typeof args === "object" && args!==null && "scrollFixture" in args && args.scrollFixture===true){
          const start="scrollStart" in args && typeof args.scrollStart==="number" ? args.scrollStart : 0;
          const count="scrollCount" in args && typeof args.scrollCount==="number" ? Math.min(200,Math.max(0,args.scrollCount)) : 60;
          seeded.messages=Array.from({length:count},(_,index)=>{
            const ordinal=start+index;
            return {id:`scroll-fixture-${ordinal}`,role:ordinal%2===0?"user":"assistant",parts:[{type:"text",text:`Scroll message ${ordinal}\n\n${"Stable reading content. ".repeat(12)}`}]};
          });
        }
        if (typeof args === "object" && args !== null && "answerOnly" in args && args.answerOnly === true) {
          for (const message of seeded.messages) {
            if (message.role === "assistant") message.parts = [{ type: "text", text: "A completed answer without recorded tool or thinking details." }];
          }
        }
        setEvalMarkdownMessages(seeded.messages);
        return { ok: true, messageCount: seeded.messages.length };
      },
    };
  }, [props.sessionId]);
  useControlAction(props.isControlTarget ? seedChatTranscriptControlAction : null);
  const openTargets = useMemo(() => {
    const targets=deriveOpenTargets(renderedMessages);
    const seen=new Set(targets.map(target=>target.id));
    for (const source of deriveSessionResources(renderedMessages).sources) {
      if (source.kind!=="file" || !source.value || /^(?:data|blob|https?):/.test(source.value)) continue;
      const target=targetFromFile(source.value,95,"source");
      if (target && !seen.has(target.id)) {targets.push({...target,name:source.label});seen.add(target.id);}
    }
    return targets;
  }, [renderedMessages]);
  const openTargetsFingerprint = useMemo(
    () => openTargets.map((target) => `${target.kind}:${target.value}:${target.confidence}`).join("|"),
    [openTargets],
  );
  const autoOpenTarget = selectAutoOpenTarget(verifiedOpenTargets);
  const pendingSessionLoad = !snapshot && snapshotQuery.isLoading && renderedMessages.length === 0;
  const assistantOutputAfterAwaitStart = useMemo(() => {
    if (awaitingAssistantBaseline === null) return false;
    return renderedMessages
      .slice(awaitingAssistantBaseline)
      .some(messageHasVisibleAssistantOutput);
  }, [awaitingAssistantBaseline, renderedMessages]);
  const showAssistantWaitState = awaitingAssistantBaseline !== null && !assistantOutputAfterAwaitStart;
  const showAssistantRespondingState = awaitingAssistantBaseline !== null && assistantOutputAfterAwaitStart && chatStreaming;
  const effectiveActivityStatus: SessionActivityStatus = sessionActivityStatus !== "idle"
    ? sessionActivityStatus
    : showAssistantWaitState
      ? "thinking"
      : showAssistantRespondingState
        ? "responding"
        : "idle";
  useReactRenderWatchdog("SessionSurface", {
    sessionId: props.sessionId,
    workspaceId: props.workspaceId,
    messageCount: renderedMessages.length,
    liveStatus: liveStatus.type,
    sending,
    pendingSessionLoad,
    showAssistantWaitState,
    showAssistantRespondingState,
    hasSnapshot: Boolean(snapshot),
  });

  useEffect(() => {
    if (!autoOpenTarget || chatStreaming) return;
    if (autoOpenedTargetRef.current === autoOpenTarget.id) return;
    autoOpenedTargetRef.current = autoOpenTarget.id;
    props.onOpenTarget?.(autoOpenTarget, { auto: true }, props.sessionId);
  }, [autoOpenTarget, chatStreaming, props.onOpenTarget, props.sessionId]);

  useEffect(() => {
    let cancelled = false;
    function initializeAutoOpenState(targets: OpenTarget[]) {
      if (initializedAutoOpenSessionRef.current === props.sessionId) return;
      initializedAutoOpenSessionRef.current = props.sessionId;
      autoOpenedTargetRef.current = selectAutoOpenTarget(targets)?.id ?? null;
    }

    async function verifyTargets() {
      if (!openTargets.length) {
        initializeAutoOpenState([]);
        setVerifiedOpenTargets([]);
        return;
      }
      try {
        const response = await props.client.resolveArtifacts(props.workspaceId, openTargets);
        if (!cancelled) {
          const nextTargets = response.items as OpenTarget[];
          initializeAutoOpenState(nextTargets);
          setVerifiedOpenTargets(nextTargets);
        }
      } catch {
        if (!cancelled) {
          const nextTargets = openTargets.map((target) => ({ ...target, exists: target.kind === "url" }));
          initializeAutoOpenState(nextTargets);
          setVerifiedOpenTargets(nextTargets);
        }
      }
    }
    void verifyTargets();
    return () => { cancelled = true; };
  }, [chatStreaming, openTargetsFingerprint, props.client, props.sessionId, props.workspaceId]);

  useEffect(() => {
    usePanelTabStore.getState().syncTranscriptArtifacts(props.sessionId, verifiedOpenTargets);
  }, [props.sessionId, verifiedOpenTargets]);

  useEffect(() => {
    if (!pendingSessionLoad) {
      setShowDelayedLoading(false);
      return;
    }
    const id = window.setTimeout(() => setShowDelayedLoading(true), 2000);
    return () => window.clearTimeout(id);
  }, [pendingSessionLoad]);

  useEffect(() => {
    if (awaitingAssistantBaseline === null) return;
    if (assistantOutputAfterAwaitStart) {
      return;
    }
    if (sending || liveStatus.type !== "idle" || renderedMessages.length <= awaitingAssistantBaseline) return;
    const id = window.setTimeout(() => {
      setAwaitingAssistantBaseline(null);
    }, 1200);
    return () => window.clearTimeout(id);
  }, [assistantOutputAfterAwaitStart, awaitingAssistantBaseline, liveStatus.type, renderedMessages.length, sending]);

  const { model, disabled: composerDisabled } = deriveComposerAvailability({
    intendedSessionId: props.sessionId,
    renderedSessionId: renderedMessages.length > 0 || snapshot ? props.sessionId : null,
    hasSnapshot: Boolean(snapshot) || renderedMessages.length > 0,
    isFetching: snapshotQuery.isFetching,
    snapshotError: snapshotQuery.isError,
    // Delivery failures are shown in the transcript; they must never fail the
    // session transition, which would disable the composer.
    deliveryError: Boolean(error),
    modelUnavailable: Boolean(props.modelUnavailable),
  });

  const buildDraft = useCallback((text: string, nextAttachments: ComposerAttachment[]): ComposerDraft => {
    const parts: ComposerPart[] = text.split(/(\[(?:File|Folder|Repository): "(?:[^"\\]|\\.)*"\]|\[attachment [^\]]+\]|\[pasted text [^\]]+\]|\[connect-skill [^\]]+\]|\[skill [^\]]+\]|@[^\s@]+)/).flatMap((segment) => {
      if (!segment) return [] as ComposerDraft["parts"];
      const reference = parseMessageReference(segment, props.workspaceId);
      if (reference) return reference.kind === "file" ? [{ type: "file", path: reference.path, label: reference.label } satisfies ComposerPart] : [];
      const attachmentMatch = segment.match(/^\[attachment (.+)\]$/);
      if (attachmentMatch) {
        const context = nextAttachments.find((attachment) => attachment.id === attachmentMatch[1])?.annotationContext;
        return context ? [{ type: "text", text: context } satisfies ComposerDraft["parts"][number]] : [] as ComposerDraft["parts"];
      }
      const pasteMatch = segment.match(/^\[pasted text (.+)\]$/);
      if (pasteMatch) {
        const target = pasteParts.find((item) => item.label === pasteMatch[1]);
        if (target) {
          return [{ type: "paste", id: target.id, label: target.label, text: target.text, lines: target.lines } satisfies ComposerDraft["parts"][number]];
        }
      }
      const connectSkill = parseConnectSkillToken(segment);
      if (connectSkill) {
        return [{ type: "text", text: connectSkillPrompt(connectSkill) } satisfies ComposerDraft["parts"][number]];
      }
      const skillMatch = segment.match(/^\[skill (.+)\]$/);
      if (skillMatch?.[1]) {
        return [{ type: "skill", name: skillMatch[1] } satisfies ComposerDraft["parts"][number]];
      }
      if (segment.startsWith("@")) {
        const value = decodeComposerMentionValue(segment.slice(1));
        const kind = mentions[value];
        if (kind === "agent") return [{ type: "agent", name: value } satisfies ComposerDraft["parts"][number]];
        if (kind === "file") return value.endsWith("/") ? [] : [{ type: "file", path: value, label: value } satisfies ComposerDraft["parts"][number]];
        if (kind === "app") return [{ type: "app", name: value } satisfies ComposerDraft["parts"][number]];
      }
      return [{ type: "text", text: segment } satisfies ComposerDraft["parts"][number]];
    });
    // Expand paste placeholders in resolvedText so the model receives
    // the actual pasted content instead of "[pasted text <label>]".
    let resolved = resolvePastedTextPlaceholders(text, pasteParts);
    // Never let encoded binary ride the prompt as text.
    resolved = sanitizePromptText(resolved);
    resolved = resolved.replace(/\[attachment ([^\]]+)\]/g, (_match, id: string) =>
      nextAttachments.find((attachment) => attachment.id === id)?.annotationContext ?? "");
    resolved = resolved.replace(/\[connect-skill [^\]]+\]/g, (match) => {
      const token = parseConnectSkillToken(match);
      return token ? connectSkillPrompt(token) : match;
    });
    resolved = resolved.replace(/\[skill ([^\]]+)\]/g, (_match, name: string) => `the \"${name}\" skill`);
    for (const value of Object.keys(mentions)) {
      const label = mentions[value] === "file"
        ? serializeMessageReference(createMessageReference(value, props.workspaceId, props.workspaceRoot))
        : `@${value}`;
      resolved = resolved.replaceAll(`@${encodeComposerMentionValue(value)}`, label);
    }
    const slashCommand = parseSlashCommandInvocation(resolved);
    return {
      mode: "prompt",
      parts,
      attachments: nextAttachments,
      references: messageReferences(resolved, props.workspaceId),
      text,
      resolvedText: resolved,
      command: slashCommand ?? undefined,
      revertMessageId: getComposerRevertMessageId(useComposerStateStore.getState(), props.sessionId) ?? undefined,
    };
  }, [mentions, pasteParts, props.sessionId, props.workspaceId, props.workspaceRoot]);

  const handleComposerDraftChange = useCallback((value: string) => {
    setComposerDraft(props.sessionId, value);
    const idsInDraft = new Set(
      [...value.matchAll(/\[attachment ([^\]]+)\]/g)].map((match) => match[1]).filter((id): id is string => Boolean(id)),
    );
    const retained = attachments.filter((attachment) => idsInDraft.has(attachment.id));
    if (retained.length === attachments.length) return;
    for (const attachment of attachments) {
      if (!idsInDraft.has(attachment.id)) revokeAttachmentPreview(attachment);
    }
    setComposerAttachments(props.sessionId, retained);
  }, [attachments, props.sessionId, setComposerAttachments, setComposerDraft]);

  const handleCopyTranscript = async () => {
    try {
      await navigator.clipboard.writeText(transcriptToText(renderedMessages));
    } catch (nextError) {
      setError({ message: nextError instanceof Error ? nextError.message : "Failed to copy transcript." });
    }
  };

  // Core sender shared by initial send and steered follow-ups. Sofia
  // accepts follow-up user turns mid-run (steering) — the running loop picks
  // up the new message — so this is safe to call while the agent is busy.
  const sendDraft = useCallback(async (nextDraft: ComposerDraft) => {
    setError(null);
    try {
      const result = await props.onSendDraft(nextDraft, props.sessionId);
      if (result.outcome === "blocked" || result.outcome === "cancelled" || result.outcome === "queued") return result;
      // Only report a run after the pre-send gate released the exact queued
      // submission and the route accepted or sent it.
      appendComposerHistory(props.sessionId, nextDraft.text);
      useSessionActivityStore.getState().setRunStatus(props.workspaceId, props.sessionId, { type: "busy" });
      setAwaitingAssistantBaseline(renderedMessages.length);
      return result;
    } catch (nextError) {
      const parsed = parseSessionError(nextError);
      captureAnalyticsEvent("task_send_failed", {});
      setError(parsed);
      useSessionActivityStore.getState().setError(props.workspaceId, props.sessionId, parsed.message);
      setAwaitingAssistantBaseline(null);
      throw nextError;
    }
  }, [appendComposerHistory, props.onSendDraft, props.sessionId, props.workspaceId, renderedMessages.length]);

  const clearComposer = useCallback(() => {
    clearComposerSession(props.sessionId);
    props.onDraftChange(buildDraft("", []));
  }, [buildDraft, clearComposerSession, props.onDraftChange, props.sessionId]);

  // Initial send (agent idle) and explicit "Steer" follow-up (agent busy)
  // share the same immediate path.
  const handleSend = useCallback(async () => {
    const sessionId = props.sessionId;
    if (submittingDraftIdsRef.current.has(sessionId)) return;
    const originalDraft = draft;
    const text = originalDraft.trim();
    if (!text && attachments.length === 0) return;
    const nextDraft = buildDraft(text, attachments);
    submittingDraftIdsRef.current.add(sessionId);
    setSubmittingDraftIds((current) => new Set(current).add(sessionId));
    const sentAttachments = attachments;
    const originalState = useComposerStateStore.getState().sessions[props.sessionId];
    // Claim the draft synchronously so a second click cannot send it again.
    // The empty composer is also ready for the user's next message immediately.
    clearComposer();
    const restoreDraft = () => {
      if (!originalState) return;
      const store = useComposerStateStore.getState();
      const current = getComposerDraft(store, props.sessionId);
      store.replaceDraft(props.sessionId, current ? `${originalDraft}\n${current}` : originalDraft, originalState.revertMessageId);
      store.setAttachments(props.sessionId, [...originalState.attachments, ...getComposerAttachments(store, props.sessionId)]);
      store.setMentions(props.sessionId, { ...originalState.mentions, ...getComposerMentions(store, props.sessionId) });
      store.setPasteParts(props.sessionId, [...originalState.pasteParts, ...getComposerPasteParts(store, props.sessionId)]);
    };
    try {
      const result = await sendDraft(nextDraft);
      if (result.outcome === "blocked" || result.outcome === "cancelled") {
        restoreDraft();
        return;
      }
      if (result.outcome !== "queued") sentAttachments.forEach(revokeAttachmentPreview);
    } catch {
      restoreDraft();
    } finally {
      submittingDraftIdsRef.current.delete(sessionId);
      setSubmittingDraftIds((current) => {
        const next = new Set(current);
        next.delete(sessionId);
        return next;
      });
    }
  }, [attachments, buildDraft, clearComposer, draft, props.sessionId, sendDraft]);

  /** Carry on after a refused payment, without touching what is being typed. */
  const handleResumeTask = useCallback(() => {
    void sendDraft(buildDraft("Continue from where you stopped.", [])).catch(() => undefined);
  }, [buildDraft, sendDraft]);

  // One-step run from the empty-state hero: the route seeds this session's
  // draft and marks it for auto-send. Fire the same send path as the send
  // button once the composer is usable; if these conditions never hold
  // (e.g. no usable model), the mark is never consumed and the seeded
  // draft stays for manual sending.
  useEffect(() => {
    if (model.transitionState !== "idle") return;
    if (chatStreaming) return;
    if (props.modelUnavailable) return;
    if (!draft.trim()) return;
    if (!consumeComposerAutoSend(props.sessionId)) return;
    void handleSend();
  }, [chatStreaming, draft, handleSend, model.transitionState, props.modelUnavailable, props.sessionId]);

  const handleSteer = useCallback(async () => {
    if (submittingDraftIdsRef.current.has(props.sessionId)) return;
    setSteering(true);
    try {
      await handleSend();
    } finally {
      setSteering(false);
    }
  }, [handleSend, props.sessionId]);

  const handleRetryCloudSubmission = useCallback(() => {
    if (draft.trim() || attachments.length > 0) {
      void handleSend();
      return;
    }
    queueAdmission.current.retry(props.sessionId);
    setCloudQueueRetryVersion((version) => version + 1);
  }, [attachments.length, draft, handleSend]);

  // Queue: hold the draft locally and clear the composer. The drain effect
  // sends it once the session reports idle.
  const handleQueue = useCallback(() => {
    const text = draft.trim();
    if (!text && attachments.length === 0) return;
    const queuedDraft = withoutRevertTarget(buildDraft(text, attachments));
    if (!queuedDraft) return;
    appendQueuedDraft(props.sessionId, queuedDraft);
    clearComposer();
  }, [appendQueuedDraft, attachments, buildDraft, clearComposer, draft, props.sessionId]);

  const removeQueuedDraft = useCallback((id: string) => {
    const target = queuedItems.find((item) => item.id === id);
    const resolution = resolveQueuedDelivery(target?.deliveryState, "delete");
    removeQueuedDraftFromStore(props.sessionId, id);
    target?.draft.attachments.forEach(revokeAttachmentPreview);
    // Deleting an unconfirmed delivery is how the user abandons it. Release
    // the admission block left by its failed send so the rest can drain again.
    if (resolution.releaseAdmission) queueAdmission.current.retry(props.sessionId);
  }, [props.sessionId, queuedItems, removeQueuedDraftFromStore]);

  const editQueuedDraft = useCallback((id: string, text: string) => {
    const target = queuedItems.find((item) => item.id === id);
    if (!target) return;
    updateQueuedDraftInStore(props.sessionId, id, draftWithEditedText(target.draft, text));
  }, [props.sessionId, queuedItems, updateQueuedDraftInStore]);

  // Promote a queued follow-up to an immediate send (steer-style), instead of
  // waiting for the idle drain. Guarded against the drain effect so the same
  // draft cannot be delivered twice.
  const [sendingQueued, setSendingQueued] = useState(false);
  const sendingQueuedRef = useRef(false);
  const sendQueuedDraftNow = useCallback(async (id: string) => {
    if (queueAdmission.current.isSending(props.sessionId) || sendingQueuedRef.current) return;
    const item = queuedItems.find((queued) => queued.id === id);
    const target = withoutRevertTarget(item?.draft ?? null);
    if (!item || !target || item.deliveryState === "sending" || !queueHydrated) return;
    sendingQueuedRef.current = true;
    setSendingQueued(true);
    setQueuedDeliveryState(props.sessionId, id, "sending");
    let dispatched = false;
    try {
      await flushComposerQueuePersistence();
      dispatched = true;
      const result = await sendDraft(target);
      if (result.outcome === "blocked" || result.outcome === "cancelled") {
        setQueuedDeliveryState(props.sessionId, id, "ready");
        return;
      }
      const resolution = resolveQueuedDelivery(item.deliveryState, "sent");
      if (resolution.removeItem) removeQueuedDraftFromStore(props.sessionId, id);
      // A successful explicit retry clears the admission block the earlier
      // failed drain left behind, so the remaining ready items can follow.
      if (resolution.releaseAdmission) queueAdmission.current.retry(props.sessionId);
      await flushComposerQueuePersistence();
      if (result.outcome !== "queued") target.attachments.forEach(revokeAttachmentPreview);
    } catch {
      setQueuedDeliveryState(props.sessionId, id, dispatched ? "outcome-unknown" : "ready");
    } finally {
      sendingQueuedRef.current = false;
      setSendingQueued(false);
    }
  }, [
    props.sessionId,
    queuedItems,
    removeQueuedDraftFromStore,
    sendDraft,
    sendingQueued,
    setQueuedDeliveryState,
    queueHydrated,
  ]);

  // A queued send can fail after it was dispatched, leaving the item marked
  // outcome-unknown even though the engine already echoed the turn. The echo
  // is the proof that the delivery landed: drop the item and release admission
  // instead of leaving an uncertain row to block the queue forever.
  const deliveredQueueIds = useMemo(
    () => deliveredQueuedDraftIds(queuedItems, echoedUserTexts),
    [echoedUserTexts, queuedItems],
  );
  useEffect(() => {
    if (deliveredQueueIds.length === 0) return;
    let releaseAdmission = false;
    for (const id of deliveredQueueIds) {
      const item = queuedItems.find((queued) => queued.id === id);
      const resolution = resolveQueuedDelivery(item?.deliveryState, "echo");
      if (!resolution.removeItem) continue;
      item?.draft.attachments.forEach(revokeAttachmentPreview);
      removeQueuedDraftFromStore(props.sessionId, id);
      releaseAdmission = releaseAdmission || resolution.releaseAdmission;
    }
    if (releaseAdmission) queueAdmission.current.retry(props.sessionId);
    void flushComposerQueuePersistence().catch(() => undefined);
  }, [deliveredQueueIds, props.sessionId, queuedItems, removeQueuedDraftFromStore]);

  const handleAbort = useCallback(async () => {
    if (!chatStreaming) return;
    setError(null);
    // Stop means stop: drop queued follow-ups before aborting, otherwise the
    // queue-drain effect below re-prompts the agent the moment the abort
    // lands and the session reports idle (#2014).
    queuedItems.forEach((item) => item.draft.attachments.forEach(revokeAttachmentPreview));
    clearQueuedDrafts(props.sessionId);
    // The prompt was sent through a directory-scoped client (session-route
    // passes the workspace root), so the abort must target the same scope —
    // without it the server resolves the default project, finds no live run,
    // and answers `200: false` while the stream keeps going (#2014).
    const aborted = await abortSessionSafe(
      engineClient,
      props.sessionId,
      props.workspaceRoot.trim() || undefined,
      {
        source: "composer.stop",
        initiator: "user",
        reason: "stop active session run",
      },
    );
    if (!aborted) {
      setError({ message: t("session.stop_failed") });
      return;
    }
    captureAnalyticsEvent("task_run_stopped", {});
    await snapshotQuery.refetch();
  }, [chatStreaming, clearQueuedDrafts, engineClient, props.sessionId, props.workspaceRoot, queuedItems, snapshotQuery.refetch]);

  const handleDismissError = useCallback(() => {
    setError(null);
    useSessionActivityStore.getState().clearError(props.workspaceId, props.sessionId);
  }, [props.sessionId, props.workspaceId]);

  // Drain one queued follow-up each time the session goes idle, so prompts
  // run as separate turns instead of one merged message. The busy-wait is
  // grounded in the engine's own run status (liveStatus), not chatStreaming:
  // the client-side `sending` pulse would release the wait before the engine
  // actually went busy and the next idle render could steer the following
  // item into the still-starting turn.
  useEffect(() => {
    if (liveStatus.type !== "idle") {
      queueAdmission.current.observeRun(props.sessionId);
    }
  }, [liveStatus.type, props.sessionId]);

  useEffect(() => {
    if (sendingQueued || !queueAdmission.current.canSend(props.sessionId)) return;
    if (!queueHydrated || queueStorageError) return;
    if (queuedItems.length === 0) return;
    if (chatStreaming || liveStatus.type !== "idle") return;
    const nextItem = queuedItems[0];
    if (!nextItem) return;
    if (nextItem.deliveryState && nextItem.deliveryState !== "ready") return;
    if (nextItem.recovered && isCodexSession && !canonicalQueueReady) return;
    const nextDraft = withoutRevertTarget(nextItem.draft);
    if (!nextDraft) return;
    if (!queueAdmission.current.begin(props.sessionId)) return;
    setQueuedDeliveryState(props.sessionId, nextItem.id, "sending");
    // Arm the busy-wait BEFORE the send can resolve: the engine's busy status
    // can render before the send promise's continuation runs, and arming late
    // would erase that observation — the next idle would then never drain the
    // following item. Failure paths below disarm so retries stay possible.

    void (async () => {
      let dispatched = false;
      try {
        await flushComposerQueuePersistence();
        dispatched = true;
        const result = await sendDraft(nextDraft);
        if (result.outcome === "blocked") {
          queueAdmission.current.defer(props.sessionId);
          setQueuedDeliveryState(props.sessionId, nextItem.id, "ready");
        } else if (result.outcome === "cancelled") {
          queueAdmission.current.defer(props.sessionId);
          setQueuedDeliveryState(props.sessionId, nextItem.id, "ready");
        } else {
          removeQueuedDraftFromStore(props.sessionId, nextItem.id);
          await flushComposerQueuePersistence();
          if (result.outcome !== "queued") nextDraft.attachments.forEach(revokeAttachmentPreview);
        }
      } catch {
        queueAdmission.current.defer(props.sessionId);
        setQueuedDeliveryState(props.sessionId, nextItem.id, dispatched ? "outcome-unknown" : "ready");
      } finally {
        queueAdmission.current.settle(props.sessionId);
        // An entire fast turn can finish before the request settles. Re-run
        // admission after releasing the lock even if no new status arrives.
        setCloudQueueRetryVersion((version) => version + 1);
      }
    })();
  }, [canonicalQueueReady, chatStreaming, cloudQueueRetryVersion, isCodexSession, liveStatus.type, props.sessionId, queueHydrated, queueStorageError, queuedItems, removeQueuedDraftFromStore, sendDraft, sendingQueued, setQueuedDeliveryState]);

  useEffect(() => {
    if (props.cloudMcpSubmissionState.status !== "failed") {
      queueAdmission.current.retry(props.sessionId);
    }
  }, [props.cloudMcpSubmissionState.status, props.sessionId]);

  useEffect(() => {
    props.onDraftChange(buildDraft(draft, attachments));
  }, [attachments, buildDraft, draft, props.onDraftChange]);

  const handleAttachFiles = (files: File[]) => {
    if (!props.attachmentsEnabled) {
      toast.warning(props.attachmentsDisabledReason ?? "Attachments are unavailable.");
      return;
    }
    // Any file type and size is accepted: model-readable formats become file
    // parts, everything else is copied into the workspace so the model reads
    // it with tools (see modelFacingAttachmentMime in attachment-file-part.ts).
    // Oversized files are rejected by the upload endpoint or provider with
    // their own errors instead of an opinionated composer cap.
    if (!files.length) return;
    const next = files.map((file) => {
      const metadata = resolveAttachmentFileMetadata(file);
      return {
        id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        name: file.name,
        mimeType: metadata.mime,
        size: file.size,
        kind: metadata.kind,
        file,
        previewUrl: metadata.kind === "image" && !isHeicImage(file) ? URL.createObjectURL(file) : undefined,
      };
    });
    setComposerAttachments(props.sessionId, [...attachments, ...next]);
    for (const attachment of next) {
      if (!isHeicImage(attachment.file)) continue;
      void normalizeImageFile(attachment.file).then((file) => {
        const current = getComposerAttachments(useComposerStateStore.getState(), props.sessionId);
        if (!current.some((item) => item.id === attachment.id)) return;
        const previewUrl = URL.createObjectURL(file);
        setComposerAttachments(props.sessionId, current.map((item) => item.id === attachment.id
          ? { ...item, file, mimeType: file.type, size: file.size, previewUrl } : item));
      }).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "This image could not be decoded."));
    }
    // Inline attachment chips live in the draft as Lexical tokens (same
    // pattern as pasted-text chips), so they sit in the text flow.
    setComposerDraft(
      props.sessionId,
      `${draft}${next.map((attachment) => `[attachment ${attachment.id}]`).join("")}${next.some((attachment) => attachment.kind === "image") ? "\n" : ""}`,
    );
  };

  const [fileDragActive, setFileDragActive] = useState(false);
  const hasDraggedFiles = (event: React.DragEvent) => Array.from(event.dataTransfer.types).includes("Files");

  const handleRemoveAttachment = (id: string) => {
    const target = attachments.find((item) => item.id === id);
    if (target?.previewUrl) {
      URL.revokeObjectURL(target.previewUrl);
    }
    setComposerAttachments(props.sessionId, attachments.filter((item) => item.id !== id));
    setComposerDraft(props.sessionId, draft.replaceAll(`[attachment ${id}]`, ""));
  };

  const handleAddChat = (task: DraggedTask) => {
    setComposerDraft(props.sessionId, draft.replace(/@([^\s@]*)$/, ""));
    void attachTask(props.client, task, props.sessionId)
      .catch((error: unknown) => toast.error("Couldn’t add that chat", { description: error instanceof Error ? error.message : undefined }));
  };

  const handleInsertMention = (kind: ComposerMentionKind, value: string) => {
    // @agent mentions switch the session agent instead of inserting an agent
    // part. Agent parts are treated as *subagent* (task tool) calls by the
    // engine, which silently fails for primary agents and left every reply
    // coming from the default agent (#2101).
    if (kind === "agent") {
      setComposerDraft(props.sessionId, draft.replace(/@([^\s@]*)$/, ""));
      props.onSelectAgent(value);
      toast.success(t("composer.agent_selected", { agent: value }));
      return;
    }
    const token = kind === "file" ? serializeMessageReference(createMessageReference(value, props.workspaceId, props.workspaceRoot)) : `@${encodeComposerMentionValue(value)}`;
    setComposerDraft(props.sessionId, draft.replace(/@([^\s@]*)$/, `${token} `));
    setComposerMentions(props.sessionId, { ...mentions, [value]: kind });
    // Pre-flight Computer Use permissions when an app is mentioned so missing
    // Accessibility / Screen Recording grants surface before send, not as a
    // mid-task failure. Only ever runs on macOS desktop (apps aren't offered
    // elsewhere); errors are silently ignored.
    if (kind === "app") {
      void (async () => {
        try {
          const status = (await desktopBridge.checkComputerUsePermissions()) as { ok?: boolean };
          if (status.ok === true) return;
          toast.warning(t("composer.computer_use_permissions_missing", { app: value }), {
            action: {
              label: t("composer.computer_use_permissions_setup"),
              onClick: () => void desktopBridge.openComputerUsePermissionSetup(),
            },
          });
        } catch {
          // Desktop bridge unavailable — nothing to pre-flight.
        }
      })();
    }
  };

  const handlePasteText = (text: string) => {
    const pasted = createPastedTextChip(text);
    setComposerPasteParts(props.sessionId, [...pasteParts, pasted]);
    setComposerDraft(props.sessionId, `${draft}[pasted text ${pasted.label}]`);
    if (pasted.inline) return;
    // Too big to inline. The chip still shows what was pasted, but the content
    // reaches the model as a file it can read instead of burning the context
    // window (see resolvePastedTextPlaceholders).
    const file = createPastedTextFile(pasted);
    const attachment: ComposerAttachment = {
      id: `att-${pasted.id}`,
      name: file.name,
      mimeType: file.type,
      size: file.size,
      kind: "file",
      file,
    };
    setComposerAttachments(props.sessionId, [...attachments, attachment]);
  };

  const handleExpandPastedText = (id: string) => {
    const part = pasteParts.find((item) => item.id === id);
    if (!part) return;
    setComposerDraft(props.sessionId, draft.replace(`[pasted text ${part.label}]`, part.text));
    setComposerPasteParts(props.sessionId, pasteParts.filter((item) => item.id !== id));
  };

  const handleRemovePastedText = (id: string) => {
    const target = pasteParts.find((item) => item.id === id);
    if (!target) return;
    setComposerDraft(props.sessionId, draft.replace(`[pasted text ${target.label}]`, ""));
    setComposerPasteParts(props.sessionId, pasteParts.filter((item) => item.id !== id));
  };

  const handleUnsupportedFileLinks = (links: string[]) => {
    if (!links.length) return;
    setComposerDraft(props.sessionId, `${draft}${draft && !draft.endsWith("\n") ? "\n" : ""}${links.join("\n")}`);
  };

  const typeComposerText = useCallback(async (text: string, revertMessageId?: string | null) => {
    window.dispatchEvent(new Event("sofia:focusPrompt"));
    replaceComposerDraft(props.sessionId, text, revertMessageId);
    await waitForControl(40);
  }, [props.sessionId, replaceComposerDraft]);

  useEffect(() => {
    const handleBrowserAnnotation = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail?.text !== "string" || event.detail.sessionId !== props.sessionId) return;
      const image = typeof event.detail.image === "string" ? event.detail.image : null;
      const appendToCurrentDraft = (value: string) => {
        const current = getComposerDraft(useComposerStateStore.getState(), props.sessionId);
        setComposerDraft(props.sessionId, `${current}${current && !current.endsWith("\n") ? "\n" : ""}${value}`);
      };
      if (image?.startsWith("data:image/")) {
        void fetch(image).then((response) => response.blob()).then((blob) => {
          const id = `annotation-${crypto.randomUUID()}`;
          const attachment: ComposerAttachment = {
            id,
            name: "1 annotation",
            mimeType: blob.type || "image/png",
            size: blob.size,
            kind: "image",
            file: new File([blob], `${id}.png`, { type: blob.type || "image/png" }),
            previewUrl: image,
            annotationContext: event.detail.text,
          };
          const current = getComposerAttachments(useComposerStateStore.getState(), props.sessionId);
          setComposerAttachments(props.sessionId, [...current, attachment]);
          appendToCurrentDraft(`[attachment ${attachment.id}]`);
        }).catch(() => appendToCurrentDraft(event.detail.text));
      } else {
        appendToCurrentDraft(event.detail.text);
      }
      window.dispatchEvent(new Event("sofia:focusPrompt"));
    };
    window.addEventListener("sofia:browser-annotation", handleBrowserAnnotation);
    return () => window.removeEventListener("sofia:browser-annotation", handleBrowserAnnotation);
  }, [props.sessionId, setComposerAttachments, setComposerDraft]);

  useEffect(() => {
    const handleVoiceTranscript = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (!detail || typeof detail !== "object" || Array.isArray(detail) || !("text" in detail) || typeof detail.text !== "string") return;
      const text = detail.text;
      void typeComposerText(text);
      props.onDraftChange(buildDraft(text, attachments));
      recordInspectorEvent("voice.transcript.applied", {
        workspaceId: props.workspaceId,
        sessionId: props.sessionId,
        length: text.length,
      });
    };
    window.addEventListener("sofia:voice-transcript", handleVoiceTranscript);
    return () => window.removeEventListener("sofia:voice-transcript", handleVoiceTranscript);
  }, [attachments, buildDraft, props.onDraftChange, props.sessionId, props.workspaceId, typeComposerText]);

  const composerSetTextControlAction = useMemo<SofiaControlAction>(() => ({
    id: "composer.set_text",
    label: "Type into the composer",
    description: "Replace the current session draft and type the supplied text visibly.",
    effects: { data: "none", ui: "focus", external: false },
    sideEffect: "none",
    requiresArgs: true,
    args: [{ name: "text", type: "string", required: true, description: "Prompt text to place in the composer." }],
    previewArgs: { text: DEFAULT_COMPOSER_CONTROL_TEXT },
    targetRef: composerShellRef,
    execute: async (args, helpers) => {
      const text = controlTextArgument(args);
      helpers.setNarration(`Typing ${text.length.toLocaleString()} characters into the composer…`);
      await typeComposerText(text);
      props.onDraftChange(buildDraft(text, attachments));
      return { draftLength: text.length };
    },
  }), [attachments, buildDraft, props.onDraftChange, typeComposerText]);
  useControlAction(props.isControlTarget ? composerSetTextControlAction : null);

  const composerSendControlAction = useMemo<SofiaControlAction>(() => ({
    id: "composer.send",
    label: "Send the composer prompt",
    description: "Send the currently visible composer draft to the active session.",
    sideEffect: "mutation",
    disabled: props.modelUnavailable || (!draft.trim() && attachments.length === 0) || model.transitionState !== "idle",
    targetRef: composerShellRef,
    execute: async () => {
      await handleSend();
      return true;
    },
  }), [attachments.length, draft, handleSend, model.transitionState, props.modelUnavailable]);
  useControlAction(props.isControlTarget ? composerSendControlAction : null);

  const composerStopControlAction = useMemo<SofiaControlAction>(() => ({
    id: "composer.stop",
    label: "Stop the current run",
    description: "Stop the current streaming session run.",
    sideEffect: "mutation",
    disabled: !chatStreaming,
    targetRef: composerShellRef,
    execute: async () => {
      await handleAbort();
      return true;
    },
  }), [chatStreaming, handleAbort]);
  useControlAction(props.isControlTarget ? composerStopControlAction : null);

  const listSkills = async (): Promise<SkillCard[]> => {
    const pushId = ++skillsConnectPushRef.current;
    // Paint cached Connect inventory instantly; the fresh fan-out lands live.
    const scope = readCloudInventoryScope();
    const cachedConnect = (scope ? readCachedConnectCapabilities(scope) : null) ?? EMPTY_CONNECT_CAPABILITY_INVENTORY;
    const connectPromise = loadSessionConnectCapabilities();
    const response = await props.client.listSkills(props.workspaceId, { includeGlobal: true });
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
      setToolSkills([...localSkills, ...connect.skills]);
    });
    const next = [...localSkills, ...cachedConnect.skills];
    setToolSkills(next);
    return next;
  };

  const listMcp = async (): Promise<{ servers: McpServerEntry[]; statuses: McpStatusMap; status: string | null }> => {
    const pushId = ++mcpConnectPushRef.current;
    const scope = readCloudInventoryScope();
    const cachedConnect = (scope ? readCachedConnectCapabilities(scope) : null) ?? EMPTY_CONNECT_CAPABILITY_INVENTORY;
    const connectPromise = loadSessionConnectCapabilities();
    const localMcpPromise = props.client.listMcp(props.workspaceId);
    const directory = props.workspaceRoot.trim();
    const localStatusesPromise: Promise<McpStatusMap> = directory
      ? (async () => {
        try {
          return unwrap(await engineClient.mcp.status({ directory })) as McpStatusMap;
        } catch {
          return {};
        }
      })()
      : Promise.resolve({});
    const [response, localStatuses] = await Promise.all([localMcpPromise, localStatusesPromise]);
    const localServers = (response.items ?? []).map((entry) => ({
      name: entry.name,
      config: entry.config as McpServerEntry["config"],
      source: entry.source,
      origin: entry.name === "sofia-cloud" ? "sofia-connect" : "local",
    } satisfies McpServerEntry));

    void connectPromise.then((connect) => {
      if (mcpConnectPushRef.current !== pushId) return;
      const freshServers = [...localServers, ...connect.mcpServers];
      const freshStatuses = { ...connect.mcpStatuses, ...localStatuses };
      const freshStatus = freshServers.length ? null : "No MCP servers loaded.";
      setToolMcpServers(freshServers);
      setToolMcpStatuses(freshStatuses);
      setToolMcpStatus(freshStatus);

      // Quiet self-heal: remote OAuth connectors whose access token expired
      // show "Sign in needed" even though the stored refresh token still
      // works. `mcp.connect` retries the refresh grant on a fresh transport
      // without ever opening a browser; on success the badge flips live.
      if (directory && localServers.length) {
        void attemptSilentMcpReauth({
          client: engineClient,
          directory,
          servers: localServers,
          statuses: localStatuses,
        })
          .then(async (attempted) => {
            if (!attempted) return;
            const healed = unwrap(await engineClient.mcp.status({ directory })) as McpStatusMap;
            if (mcpConnectPushRef.current !== pushId) return;
            setToolMcpStatuses({ ...connect.mcpStatuses, ...healed });
          })
          .catch(() => {
            // Best-effort; the manual Sign in path is unaffected.
          });
      }
    });

    const servers = [...localServers, ...cachedConnect.mcpServers];
    const statuses = { ...cachedConnect.mcpStatuses, ...localStatuses };
    const status = servers.length ? null : "No MCP servers loaded.";
    setToolMcpServers(servers);
    setToolMcpStatuses(statuses);
    setToolMcpStatus(status);

    return { servers, statuses, status };
  };

  const listImportedPlugins = async (): Promise<CloudImportedPlugin[]> => {
    const pushId = ++pluginConnectPushRef.current;
    const scope = readCloudInventoryScope();
    const cachedConnect = (scope ? readCachedConnectCapabilities(scope) : null) ?? EMPTY_CONNECT_CAPABILITY_INVENTORY;
    const connectPromise = loadSessionConnectCapabilities();
    void connectPromise.then((connect) => {
      if (pluginConnectPushRef.current !== pushId) return;
      setToolImportedPlugins(connectPluginsForComposer(connect.plugins));
    });
    const plugins = connectPluginsForComposer(cachedConnect.plugins);
    setToolImportedPlugins(plugins);
    return plugins;
  };

  const handleUploadInboxFiles = async (files: File[]) => {
    const input = files.filter(Boolean);
    if (!input.length) return;
    try {
      const results = await Promise.all(input.map((file) => props.client.uploadInbox(props.workspaceId, file)));
      return results;
    } catch (nextError) {
      toast.warning(nextError instanceof Error ? nextError.message : "Shared folder upload failed");
      throw nextError;
    }
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  // Marker at the very end of the transcript: its visibility, not a distance
  // threshold, says whether the tail is on screen.
  const tailSentinelRef = useRef<HTMLDivElement>(null);
  const lastTouchYRef = useRef<number | null>(null);
  const sessionScroll = useSessionScrollController({
    selectedSessionId: props.sessionId,
    renderedMessages,
    isLoading: pendingSessionLoad,
    containerRef: scrollRef,
    contentRef,
    tailSentinelRef,
  });

  // Sending is the reader's own move to the tail: a task scrolled up to read
  // history still shows the message just sent and follows the reply.
  const userMessages = useMemo(() => {
    const ids = renderedMessages.flatMap((message) => (message.role === "user" ? [message.id] : []));
    return { latestId: ids.at(-1) ?? null, count: ids.length };
  }, [renderedMessages]);
  const sentFromRef = useRef<SentMessageMark | null>(null);
  useEffect(() => {
    const next = { sessionId: props.sessionId, ...userMessages };
    if (shouldFollowSentMessage(sentFromRef.current, next)) sessionScroll.jumpToLatest("smooth");
    sentFromRef.current = next;
  }, [props.sessionId, sessionScroll.jumpToLatest, userMessages]);

  // The find bar moves the user off the tail itself, so record it as
  // navigation rather than letting the resulting scroll event look like a
  // user scroll.
  const handleFindBeforeJump = useCallback(() => {
    sessionScroll.markNavigatedAway();
  }, [sessionScroll.markNavigatedAway]);

  const handleFindSurfaceInteraction = useCallback(() => {
    setFindLastFocused(props.sessionId);
  }, [props.sessionId, setFindLastFocused]);

  const handleFindShortcut = useEffectEvent((event: KeyboardEvent) => {
    const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
    const mod = isMac ? event.metaKey : event.ctrlKey;
    if (!mod || event.shiftKey || event.altKey || event.key?.toLowerCase() !== "f") return;

    event.preventDefault();
    if (resolveFindOwnerSessionId() === props.sessionId) {
      useSessionFindStore.getState().openFind({ sessionId: props.sessionId });
    }
  });

  useEffect(() => {
    const handler = (event: KeyboardEvent) => handleFindShortcut(event);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    const state = useSessionFindStore.getState();
    if (state.open && state.sessionId && state.sessionId !== props.sessionId && !isSessionSurfaceMounted(state.sessionId)) {
      state.closeFind();
    }
  }, [props.sessionId]);

  const sessionIdRef = useRef(props.sessionId);
  useEffect(() => {
    sessionIdRef.current = props.sessionId;
  }, [props.sessionId]);
  useEffect(() => () => {
    const state = useSessionFindStore.getState();
    if (state.sessionId === sessionIdRef.current) {
      state.closeFind();
    }
  }, []);

  const handleMessageListDispatchAction = useCallback((action: DispatchAction) => {
    if (action.target === "settings" && action.action === "open") {
      props.onOpenSettingsSection?.(action.section);
    }
  }, [props.onOpenSettingsSection]);

  const handleMessageListSetPrompt = useCallback((prompt: string) => {
    void typeComposerText(prompt);
  }, [typeComposerText]);

  useEffect(() => {
    const resetReconnectState = () => {
      useChatMcpReconnectStore.getState().reset();
      clearCloudInventoryCache();
      setToolSkills((current) => current.filter((skill) => skill.origin !== "sofia-connect"));
      setToolMcpServers((current) => current.filter((server) => server.origin !== "sofia-connect"));
      setToolMcpStatuses((current) => Object.fromEntries(
        Object.entries(current).filter(([key]) => !key.startsWith("sofia-connect:")),
      ));
    };
    const refreshImportedPlugins = () => {
      void listImportedPlugins();
    };
    window.addEventListener(denSettingsChangedEvent, resetReconnectState);
    window.addEventListener(CLOUD_INVENTORY_CHANGED_EVENT, refreshImportedPlugins);
    return () => {
      window.removeEventListener(denSettingsChangedEvent, resetReconnectState);
      window.removeEventListener(CLOUD_INVENTORY_CHANGED_EVENT, refreshImportedPlugins);
    };
  }, []);

  const handleMcpReconnect = useCallback(async (
    action: ChatToolReconnectAction,
    onProgress: (progress: ChatToolReconnectProgress) => void,
  ): Promise<ChatToolReconnectResult> => {
    const settings = readDenSettings();
    const token = settings.authToken?.trim() ?? "";
    const organizationId = settings.activeOrgId?.trim() ?? "";
    if (!token || !organizationId) {
      props.onOpenConnect();
      throw new Error("Sign in to Organization cloud, then try reconnecting again.");
    }

    const scope: ChatMcpReconnectScope = {
      baseUrl: settings.baseUrl,
      token,
      organizationId,
    };
    const currentScope = (): ChatMcpReconnectScope => {
      const current = readDenSettings();
      return {
        baseUrl: current.baseUrl,
        token: current.authToken?.trim() ?? "",
        organizationId: current.activeOrgId?.trim() ?? "",
      };
    };
    try {
      const denClient = createDenClient({ baseUrl: settings.baseUrl, token });
      const connections = await denClient.listMcpConnections(organizationId, "usable");
      const connection = connections.find((entry) => entry.id === action.connectionId);
      if (!connection || connection.authType !== "oauth" || connection.credentialMode !== "per_member") {
        throw new Error(`${action.connectionName} is no longer available as your reconnectable account.`);
      }

      recordInspectorEvent("mcp.chat_reconnect.started", {
        workspaceId: props.workspaceId,
        sessionId: props.sessionId,
        connectionId: action.connectionId,
      });
      onProgress({ phase: "opening" });
      const result = await denClient.startMcpConnectionConnect(organizationId, action.connectionId);
      if (result.status === "connected") {
        recordInspectorEvent("mcp.chat_reconnect.completed", {
          workspaceId: props.workspaceId,
          sessionId: props.sessionId,
          connectionId: action.connectionId,
          completion: "already_connected",
        });
        return "connected";
      }
      if (!result.authorizeUrl) throw new Error(`Could not start ${action.connectionName} authorization.`);

      await openDesktopUrl(result.authorizeUrl);
      onProgress({ phase: "authorization_opened", authorizeUrl: result.authorizeUrl });
      await waitForFreshMcpAuthorization({
        connectionId: action.connectionId,
        connectionName: action.connectionName,
        previousConnectedAt: connection.connectedAt,
        listConnections: () => denClient.listMcpConnections(organizationId, "usable"),
        isScopeCurrent: () => isChatMcpReconnectScopeCurrent(scope, currentScope()),
      });
      recordInspectorEvent("mcp.chat_reconnect.completed", {
        workspaceId: props.workspaceId,
        sessionId: props.sessionId,
        connectionId: action.connectionId,
        completion: "fresh_authorization",
      });
      return "connected";
    } catch (error) {
      recordInspectorEvent("mcp.chat_reconnect.failed", {
        workspaceId: props.workspaceId,
        sessionId: props.sessionId,
        connectionId: action.connectionId,
        errorType: error instanceof Error ? error.name : "unknown",
      });
      throw error;
    }
  }, [props.onOpenConnect, props.sessionId, props.workspaceId]);

  const handleMcpReopenAuthorization = useCallback(async (
    action: ChatToolReconnectAction,
    authorizeUrl: string,
  ) => {
    await openDesktopUrl(authorizeUrl);
    recordInspectorEvent("mcp.chat_reconnect.authorization_reopened", {
      workspaceId: props.workspaceId,
      sessionId: props.sessionId,
      connectionId: action.connectionId,
    });
  }, [props.sessionId, props.workspaceId]);

  const handleMcpRetry = useCallback(async (action: ChatToolReconnectAction) => {
    const prompt = `The ${action.connectionName} connection is restored. Search for the capability again and retry the previous request. Before repeating any write action, confirm it did not already complete.`;
    await typeComposerText(prompt);
    props.onDraftChange(buildDraft(prompt, attachments));
    recordInspectorEvent("mcp.chat_reconnect.retry_drafted", {
      workspaceId: props.workspaceId,
      sessionId: props.sessionId,
      connectionId: action.connectionId,
    });
  }, [attachments, buildDraft, props.onDraftChange, props.sessionId, props.workspaceId, typeComposerText]);

  useEffect(() => {
    const handle = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (!detail || typeof detail !== "object" || !("sessionId" in detail) || detail.sessionId !== props.sessionId || !("action" in detail)) return;
      if (detail.action === "attach") {
        const root=Array.from(document.querySelectorAll<HTMLElement>("[data-session-surface-id]")).find(element=>element.dataset.sessionSurfaceId===props.sessionId);
        root?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
      } else if (detail.action === "create") {
        const text=draft.trim() ? `${draft}\nCreate a file or site: ` : "Create a file or site: ";
        void typeComposerText(text);
        props.onDraftChange(buildDraft(text, attachments));
      }
    };
    window.addEventListener("sofia:session-resources:action",handle);
    return ()=>window.removeEventListener("sofia:session-resources:action",handle);
  },[props.sessionId,props.onDraftChange,draft,attachments,buildDraft,typeComposerText]);
  useEffect(() => {
    const handle = (event: Event) => {
      const request = readComposerDraftRequest(event);
      if (!request || request.sessionId !== props.sessionId) return;
      if (request.send) {
        event.preventDefault();
        // Its own message: whatever the user is typing stays where it is.
        void sendDraft(buildDraft(request.text, []));
        return;
      }
      const text = appendToDraft(draft, request.text);
      void typeComposerText(text);
      props.onDraftChange(buildDraft(text, attachments));
    };
    window.addEventListener(COMPOSER_DRAFT_EVENT, handle);
    return () => window.removeEventListener(COMPOSER_DRAFT_EVENT, handle);
  }, [attachments, buildDraft, draft, props.onDraftChange, props.sessionId, sendDraft, typeComposerText]);
  const approvalSlotRef = useRef<HTMLDivElement | null>(null);
  const showsPlanInComposer = !props.planInHeader && (props.todos ?? []).some((todo) => todo.content.trim());
  useLayoutEffect(() => {
    if (!approvalSlotRef.current) return;
    return registerApprovalSlot(props.sessionId, approvalSlotRef.current, props.isControlTarget);
  }, [props.isControlTarget, props.sessionId]);
  const handleRevertToUserMessage = useCallback((messageId: string) => {
    void props.onRevertToMessage?.(messageId, props.sessionId);
  }, [props.onRevertToMessage, props.sessionId]);

  const handleForkAtMessage = useCallback((messageId: string) => {
    // Sofia's fork copies messages strictly before the given id, so pass
    // the next real message to make the branch include the clicked message.
    props.onForkAtMessage?.(resolveForkBoundaryId(renderedMessages, messageId), props.sessionId);
  }, [props.onForkAtMessage, props.sessionId, renderedMessages]);

  const handleEditUserMessage = useCallback((messageId: string, text: string) => {
    // Preserve the boundary with the draft; the destructive revert is deferred
    // until the replacement prompt is actually sent.
    void typeComposerText(text, messageId);
  }, [typeComposerText]);

  const sessionScrollTopControlAction = useMemo<SofiaControlAction>(() => ({
    id: "session.scroll_top",
    label: "Go to the top of the session",
    description: "Scroll the visible session transcript to the first messages.",
    effects: { data: "none", ui: "focus", external: false },
    sideEffect: "none",
    execute: () => {
      const container = scrollRef.current;
      if (!container) return { ok: false, error: "Session transcript is not mounted" };
      container.scrollTo({ top: 0, behavior: "smooth" });
      return { ok: true, position: "top" };
    },
  }), []);
  useControlAction(props.isControlTarget ? sessionScrollTopControlAction : null);

  const sessionScrollBottomControlAction = useMemo<SofiaControlAction>(() => ({
    id: "session.scroll_bottom",
    label: "Go to the bottom of the session",
    description: "Scroll the visible session transcript to the newest messages and composer area.",
    effects: { data: "none", ui: "focus", external: false },
    sideEffect: "none",
    execute: () => {
      sessionScroll.jumpToLatest("smooth");
      return { ok: true, position: "bottom" };
    },
  }), [sessionScroll.jumpToLatest]);
  useControlAction(props.isControlTarget ? sessionScrollBottomControlAction : null);

  const sessionLatestMessageControlAction = useMemo<SofiaControlAction>(() => ({
    id: "session.latest_message",
    label: "Read the latest session message",
    description: "Return the latest visible message in the current session transcript.",
    kind: "query",
    effects: { data: "read", ui: "none", external: false },
    sideEffect: "none",
    execute: () => {
      const message = renderedMessages[renderedMessages.length - 1];
      if (!message) return { ok: false, error: "No messages are visible in this session" };
      return {
        ok: true,
        sessionId: props.sessionId,
        index: renderedMessages.length - 1,
        role: message.role,
        text: messageToReadableText(message),
      };
    },
  }), [props.sessionId, renderedMessages]);
  useControlAction(props.isControlTarget ? sessionLatestMessageControlAction : null);

  const sessionReadTranscriptControlAction = useMemo<SofiaControlAction>(() => ({
    id: "session.read_transcript",
    label: "Read the current session transcript",
    description: "Return the last messages from the current session transcript as readable text, including the session ID, title, and message count.",
    kind: "query",
    effects: { data: "read", ui: "none", external: false },
    sideEffect: "none",
    args: [{ name: "count", type: "number", required: false, description: "Number of recent messages to return, from 1 to 30. Defaults to 10." }],
    execute: (args) => {
      const count = typeof args === "object" && args !== null && "count" in args && typeof (args as { count?: unknown }).count === "number"
        ? Math.min(Math.max(1, (args as { count: number }).count), 30)
        : 10;
      const total = renderedMessages.length;
      const slice = renderedMessages.slice(-count);
      if (!slice.length) return { ok: false, error: "No messages in this session" };
      return {
        ok: true,
        sessionId: props.sessionId,
        messageCount: total,
        returned: slice.length,
        messages: slice.map((message, index) => ({
          index: total - slice.length + index,
          role: message.role,
          text: messageToReadableText(message),
        })),
      };
    },
  }), [props.sessionId, renderedMessages]);
  useControlAction(props.isControlTarget ? sessionReadTranscriptControlAction : null);

  // Before the first message the composer sits in the middle, with what to do
  // next under it. A named task is never blank: its history is still loading.
  const untitled = useCodexSessionStore((state) => {
    const title = state.sessions[props.sessionId]?.session.title;
    return title !== undefined && isGeneratedSessionTitle(title);
  });
  // The task list, and then this task's history, may still be on their way.
  const historyLoading = useCodexSessionStore((state) => {
    if (!props.sessionId.startsWith("codex-")) return false;
    const entry = state.sessions[props.sessionId];
    return !entry || (!entry.canonicalReady && entry.items.length === 0 && !entry.warning && !isGeneratedSessionTitle(entry.session.title));
  }) && renderedMessages.length === 0 && effectiveActivityStatus === "idle" && !error;
  const blank = !dockVariant && untitled && Boolean(snapshot) && renderedMessages.length === 0 && effectiveActivityStatus === "idle" && !error;
  useEffect(() => {
    if (!blank) return;
    useBlankTask.setState({ sessionId: props.sessionId });
    return () => { if (useBlankTask.getState().sessionId === props.sessionId) useBlankTask.setState({ sessionId: null }); };
  }, [blank, props.sessionId]);

  /** What was typed here follows the user into the project they pick. */
  const carryDraftToNewTask = () => {
    props.newTaskComposer?.onDraftChange?.(draft);
    props.newTaskComposer?.onAttachmentsChange?.(attachments);
    props.newTaskComposer?.onMentionsChange?.(mentions);
    props.newTaskComposer?.onPastedTextChange?.(pasteParts);
  };

  return (
    <DevProfiler id="SessionSurface">
    <div
      data-session-surface-id={props.sessionId}
      data-session-surface-variant={props.variant ?? "default"}
      onPointerDownCapture={handleFindSurfaceInteraction}
      onFocusCapture={handleFindSurfaceInteraction}
      onDragEnter={(event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        setFileDragActive(true);
      }}
      onDragOver={(event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        if (!fileDragActive) setFileDragActive(true);
      }}
      onDragLeave={(event) => {
        const nextTarget = event.relatedTarget;
        if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
        setFileDragActive(false);
      }}
      onDrop={(event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        setFileDragActive(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length) handleAttachFiles(files);
      }}
      className="relative flex h-full min-h-0 flex-col"
    >
      {fileDragActive ? (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center rounded-[inherit] bg-dls-canvas/35 backdrop-blur-[2px]" role="status">
          <div className="absolute inset-3 rounded-2xl ring-2 ring-inset ring-dls-accent/55" />
          <div className="relative flex min-w-60 flex-col items-center rounded-2xl border border-dls-border bg-dls-canvas/95 px-8 py-6 text-center shadow-xl">
            <div className="mb-3 flex size-11 items-center justify-center rounded-xl bg-dls-hover text-dls-accent">
              <FileUp className="size-5" aria-hidden="true" />
            </div>
            <div className="text-sm font-semibold text-dls-text">Drop to add files</div>
            <div className="mt-1 text-xs text-dls-secondary">Attach them to your next message</div>
          </div>
        </div>
      ) : null}
      {model.transitionState === "switching" && showDelayedLoading ? (
        <div className="flex justify-center px-6 pt-4">
          <div className="rounded-full border border-dls-border bg-dls-hover/80 px-3 py-1 text-xs text-dls-secondary">
            {model.renderSource === "cache" ? "Switching session from cache..." : "Switching session..."}
          </div>
        </div>
      ) : null}

      {showTranscript ? (
        <SessionTopRail
          notice={visibleNotice}
          {...(visibleNotice ? { onDismiss: () => setVisibleNotice(null) } : {})}
          {...(props.onStartNewChat ? { onStartNewChat: props.onStartNewChat } : {})}
        />
      ) : null}
      <div className={blank ? "relative min-h-0 flex-[3]" : showTranscript ? "relative min-h-0 flex-1" : "hidden"}>
        <div
          ref={scrollRef}
          data-session-scroll=""
          onWheel={(event) => {
            if (event.defaultPrevented || event.ctrlKey || event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
            // Wheel down moves toward the tail; wheel up moves away from it.
            sessionScroll.markScrollGesture({ type: "wheel", direction: event.deltaY < 0 ? "up" : "down" });
          }}
          onTouchStart={(event) => {
            lastTouchYRef.current = event.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(event) => {
            const nextY = event.touches[0]?.clientY ?? null;
            const previousY = lastTouchYRef.current;
            lastTouchYRef.current = nextY;
            if (nextY === null || previousY === null || nextY === previousY) return;
            // A finger dragging down reveals older content ("up" in scroll terms);
            // dragging up moves toward the tail.
            sessionScroll.markScrollGesture({ type: "touch", direction: nextY > previousY ? "up" : "down" });
          }}
          onPointerDown={(event) => {
            if (event.target !== event.currentTarget) return;
            sessionScroll.markScrollGesture({ type: "pointer" });
          }}
          onKeyDown={sessionScroll.handleKeyDown}
          onScroll={sessionScroll.handleScroll}
          // Extra top padding while the find bar is open so it never covers
          // the first message (short transcripts cannot scroll it clear).
          className={`absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-y-contain touch-pan-y pb-4 ${dockVariant ? "px-2.5 sm:px-3" : "px-3 sm:px-5"} ${findOwned ? "pt-16" : dockVariant ? "pt-2.5" : "pt-4"}`}
        >
          {/* Chat column: tighter than the composer (800px) so messages
               keep a comfortable reading width and don't feel "too big". */}
          <div ref={contentRef} className="mx-auto w-full max-w-[720px]">
            {revertMessageId ? (
              <RevertedMessagesBanner hiddenCount={revertedMessageCount} />
            ) : null}
            {error && snapshot && snapshot.messages.length > 0 ? (
              <SessionErrorCard
                error={error}
                onDismiss={handleDismissError}
                onChangeModel={handleModelChange}
                onOpenModelPicker={handleOpenModelPicker}
              />
            ) : null}
            {historyLoading || (showDelayedLoading && pendingSessionLoad) ? (
              <div role="status" className="flex animate-in items-center justify-center gap-2 py-24 text-[13px] text-studio-muted fade-in fill-mode-both delay-300">
                <span className="sofia-orbit" aria-hidden="true" />
                Opening task…
              </div>
            ) : (snapshotQuery.isError || error) && !snapshot && renderedMessages.length === 0 ? (
              <div className="px-6 py-8">
                {error ? (
                  <SessionErrorCard
                    error={error}
                    onDismiss={handleDismissError}
                    onChangeModel={handleModelChange}
                    onOpenModelPicker={handleOpenModelPicker}
                  />
                ) : (
                  <div className="mx-auto max-w-xl rounded-3xl border border-red-6/40 bg-red-3/20 px-6 py-5 text-sm text-red-11">
                    {snapshotQuery.error instanceof Error ? snapshotQuery.error.message : "Failed to load session."}
                  </div>
                )}
              </div>
            ) : renderedMessages.length === 0 && effectiveActivityStatus !== "idle" ? (
              <div className="px-6 py-12">
                <AssistantWaitingCard label={getSessionActivityStatusLabel(effectiveActivityStatus)} />
              </div>
            ) : renderedMessages.length === 0 && snapshot && snapshot.messages.length === 0 && error ? (
              <SessionErrorCard
                error={error}
                onDismiss={handleDismissError}
                onChangeModel={handleModelChange}
                onOpenModelPicker={handleOpenModelPicker}
              />
            ) : (
              <DevProfiler id="MessageList">
                <OpenTargetProvider
                  openTargets={verifiedOpenTargets}
                  onOpenTarget={props.onOpenTarget}
                >
                  <EnvironmentVariableProvider
                    client={props.isRemoteWorkspace ? null : props.environmentClient ?? props.client}
                    runtimeKey={props.environmentRuntimeKey}
                    onApplyChanges={props.onApplyEnvironmentChanges}
                  >
                    <MessageListProvider
                      workspaceId={props.workspaceId}
                      workspaceRoot={props.workspaceRoot}
                      mediaClient={props.client}
                      sessionId={props.sessionId}
                      showThinking={showThinking}
                      highlightQuery={findHighlightQuery}
                      developerMode={props.developerMode}
                      displaySuggestions={shellConfig.starterCards}
                      providerConnectedCount={props.providerConnectedCount ?? 0}
                      dispatchAction={handleMessageListDispatchAction}
                      setPrompt={handleMessageListSetPrompt}
                      onRevertToUserMessage={handleRevertToUserMessage}
                      onForkAtMessage={handleForkAtMessage}
                      onEditUserMessage={handleEditUserMessage}
                      onMcpReconnect={handleMcpReconnect}
                      onMcpReopenAuthorization={handleMcpReopenAuthorization}
                      onMcpRetry={handleMcpRetry}
                      onOpenModelPicker={handleOpenModelPicker}
                      onResumeTask={handleResumeTask}
                    >
                      <MessageList
                        messages={renderedMessages}
                        status={status}
                        retryStatus={liveStatus.type === "retry" ? liveStatus : null}
                      />
                    </MessageListProvider>
                  </EnvironmentVariableProvider>
                </OpenTargetProvider>
              </DevProfiler>
            )}
            {/* End-of-transcript marker: observed, never rendered. */}
            <div ref={tailSentinelRef} data-tail-sentinel aria-hidden="true" className="h-px w-full" />
          </div>
        </div>
        <SessionScrollOverlay
          sessionId={props.sessionId}
          isStreaming={chatStreaming}
          onJumpToLatest={sessionScroll.jumpToLatest}
          onJumpToStartOfMessage={sessionScroll.jumpToStartOfMessage}
        />
        <SessionFindBar
          sessionId={props.sessionId}
          scrollRef={scrollRef}
          onBeforeJump={handleFindBeforeJump}
        />
      </div>

      {blank ? <div className="px-3 sm:px-5"><StartHeading className="mx-auto max-w-[672px] pb-3" /></div> : null}
      <div ref={composerShellRef} data-computer-preview-obstacle className={dockVariant ? "shrink-0" : "shrink-0 px-0 pb-2 pt-2"}>
        {(props.providerConnectedCount ?? 0) === 0 ? (
          <button
            type="button"
            className="mx-3 mb-2 flex w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg border border-amber-7/40 bg-amber-2/30 px-3 py-2 text-left text-xs text-amber-11 transition-colors hover:bg-amber-3/40"
            onClick={() => props.onOpenSettingsSection?.("providers")}
          >
            <span className="font-medium">No AI model connected.</span>
            <span className="text-amber-11/70">Add a provider to run tasks.</span>
          </button>
        ) : null}
        <LowCreditNotice providerId={sessionModel.selectedModel.providerID} />
        <DevProfiler id="SessionComposer">
        {props.cloudMcpSubmissionState.status === "failed" ? (
          <div
            className="mx-3 mb-2 flex items-center gap-3 rounded-xl border border-red-7/40 bg-red-2/40 px-3 py-2 text-xs text-red-11"
            data-testid="cloud-mcp-submission-failure"
          >
            <span className="min-w-0 flex-1">
              {[
                props.cloudMcpSubmissionState.issue?.message ?? "Connected service tools could not be prepared.",
                props.cloudMcpSubmissionState.issue?.recommendedAction,
              ].filter(Boolean).join(" ")}
            </span>
            {props.cloudMcpSubmissionState.issue?.retryable !== false ? (
              <button type="button" className="font-medium hover:underline" onClick={handleRetryCloudSubmission}>
                Retry
              </button>
            ) : null}
            <button type="button" className="font-medium hover:underline" onClick={props.onOpenConnect}>
              Open Connect
            </button>
          </div>
        ) : null}
        <ReactSessionComposer
          compact={dockVariant}
          draft={draft}
          mentions={mentions}
          onDraftChange={handleComposerDraftChange}
        onSend={handleSend}
        onSteer={handleSteer}
        onQueue={handleQueue}
        onStop={handleAbort}
        busy={chatStreaming}
        steering={steering}
        submissionPreparing={preparingCloudTools || submittingDraft}
        submissionLabel={submittingDraft ? "Sending message…" : undefined}
        queuedCount={queuedItems.length}
        disabled={composerDisabled}
        modelUnavailable={Boolean(props.modelUnavailable)}
        modelUnavailableMessage={props.modelUnavailableMessage}
        organizationModelsEmpty={props.organizationModelsEmpty}
        statusLabel={statusLabel(snapshot ?? undefined, chatStreaming)}
        modelPickerOpen={modelPickerOpen}
        selectedModel={sessionModel.selectedModel}
        sofiaModelsEntitled={props.sofiaModelsEntitled}
        sofiaModelsSyncing={props.sofiaModelsSyncing}
        onRefreshOrganizationModels={props.onRefreshOrganizationModels}
        onModelPickerOpenChange={handleModelPickerOpenChange}
        onModelChange={handleModelChange}
        sessionId={props.sessionId}
        attachments={attachments}
        onAttachFiles={handleAttachFiles}
        onRemoveAttachment={handleRemoveAttachment}
        attachmentsEnabled={props.attachmentsEnabled}
        attachmentsDisabledReason={props.attachmentsDisabledReason}
        modelVariantLabel={sessionModel.modelVariantLabel}
        modelVariant={sessionModel.modelVariant}
        modelBehaviorOptions={sessionModel.modelBehaviorOptions}
        onModelVariantChange={handleModelVariantChange}
        onTranscribeAudio={transcribeDictation}
        agentLabel={props.agentLabel}
        selectedAgent={props.selectedAgent}
        listAgents={props.listAgents}
        onSelectAgent={props.onSelectAgent}
        listCommands={props.listCommands}
        listSkills={listSkills}
        skills={toolSkills}
        listMcp={listMcp}
        mcpServers={toolMcpServers}
        mcpStatus={toolMcpStatus}
        mcpStatuses={toolMcpStatuses}
        listImportedPlugins={listImportedPlugins}
        importedPlugins={toolImportedPlugins}
        onOpenSettingsSection={props.onOpenSettingsSection}
        recentFiles={props.recentFiles}
        searchFiles={props.searchFiles}
        onInsertMention={handleInsertMention}
        workspaceId={props.workspaceId}
        onAddChat={handleAddChat}
        inputHistory={inputHistory}
        onPasteText={handlePasteText}
        onUnsupportedFileLinks={handleUnsupportedFileLinks}
        pastedText={pasteParts}
        onExpandPastedText={handleExpandPastedText}
        onRemovePastedText={handleRemovePastedText}
        isRemoteWorkspace={props.isRemoteWorkspace}
          isSandboxWorkspace={props.isSandboxWorkspace}
          onUploadInboxFiles={props.onUploadInboxFiles ?? handleUploadInboxFiles}
          compactTopSpacing={Boolean(props.activeQuestion || showsPlanInComposer || props.activePermission || queuedItems.length > 0 || showsActivityStrip)}
          approvalAccessory={props.approvalAccessory}
          aboveComposer={
            queuedItems.length > 0 || queueStorageError ? (
              <QueuedMessagesPanel
                items={queuedItems}
                onRemove={removeQueuedDraft}
                onSendNow={(id) => void sendQueuedDraftNow(id)}
                onReorder={(ids) => reorderQueuedDrafts(props.sessionId, ids)}
                onEdit={editQueuedDraft}
                sending={sendingQueued}
                storageError={queueStorageError}
                onRetryStorage={() => void retryComposerQueueRecovery()}
              />
            ) : null
          }
          topAccessory={
            <>
              <div ref={approvalSlotRef} />
              <GoalStrip sessionId={props.sessionId} />
              {showsActivityStrip || props.activeQuestion || showsPlanInComposer || props.activePermission ? (
              <div>
                {showsActivityStrip ? <ActivityStatus sessionId={props.sessionId} turnActive={chatStreaming} /> : null}
                {props.activeQuestion ? (
                  <QuestionPanel
                    questions={props.activeQuestion.questions}
                    busy={props.questionReplyBusy ?? false}
                    onReply={(answers) => {
                      if (props.activeQuestion) {
                        props.respondQuestion?.(props.activeQuestion.id, answers);
                      }
                    }}
                  />
                ) : showsPlanInComposer ? (
                  <TodoPanel todos={props.todos ?? []} />
                ) : null}
                {props.activePermission ? (
                  <PermissionApprovalPanel
                    permission={props.activePermission}
                    busy={props.permissionReplyBusy}
                    respondPermission={props.respondPermission}
                    safeStringify={props.safeStringify}
                  />
                ) : null}
              </div>
              ) : null}
            </>
          }
        />
        </DevProfiler>
      </div>
      {blank ? (
        <div className="min-h-0 flex-[5] overflow-y-auto px-3 pb-6 sm:px-5">
          <div className="mx-auto flex max-w-[672px] flex-col gap-6">
            {props.newTaskComposer ? <ProjectComposerStrip sessionId={props.sessionId} context={{
              ...props.newTaskComposer,
              onSelectProject: (id) => { carryDraftToNewTask(); props.newTaskComposer?.onSelectProject?.(id); },
              onAddProject: props.newTaskComposer.onAddProject ? () => { carryDraftToNewTask(); props.newTaskComposer?.onAddProject?.(); } : undefined,
            }} /> : null}
            {shellConfig.starterCards ? (
              <StartSuggestions
                client={props.client}
                workspaceId={props.workspaceId}
                currentSessionId={props.sessionId}
                onPrompt={handleMessageListSetPrompt}
                onOpenTask={props.newTaskComposer?.onOpenTask}
                onOpenExtensions={props.onOpenSettingsSection ? () => props.onOpenSettingsSection?.("mcps") : undefined}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      {/* Error display moved inline into the session conversation area */}
      {props.developerMode ? <SessionDebugPanel model={model} snapshot={snapshot} /> : null}
    </div>
    </DevProfiler>
  );
}
