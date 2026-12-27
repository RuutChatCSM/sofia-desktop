import { SessionResourcesPanel } from "../panel/session-resources-panel";
import { useSessionSummaryPreferences } from "../panel/session-summary-preferences";
/** @jsxImportSource react */
import type { CSSProperties } from "react";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePanelRef } from "react-resizable-panels";
import { Cloud, Columns2, FileText, Globe, ListFilter, Mic2, MoreHorizontal, PanelRight, SquareTerminal, TextSearch, Zap } from "lucide-react";

import { resolveExtensionIconSrc } from "@/react-app/design-system/extension-icon-src";
import { t } from "../../../../i18n";
import { SOFIA_EXTENSION_CATALOG } from "../../../../app/constants";
import { buildDenAuthUrl, readDenBootstrapConfig } from "../../../../app/lib/den";
import { markDesktopSignInInitiated } from "../../../../app/lib/den-sign-in-intent";
import { type SofiaServerClient, type SofiaServerStatus } from "../../../../app/lib/sofia-server";
import { getDisplaySessionTitle } from "../../../../app/lib/session-title";
import type { BootPhase } from "../../../../app/lib/startup-boot";
import { openDesktopPath, revealDesktopItemInDir, type WorkspaceInfo } from "../../../../app/lib/desktop";
import type {
  ComposerAttachment,
  PendingPermission,
  PendingQuestion,
  ProviderListItem,
  TodoItem,
  WorkspaceConnectionState,
  WorkspaceSessionGroup,
} from "../../../../app/types";
import type { ShareWorkspaceModalProps } from "../../workspace/types";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ConfirmModal } from "../../../design-system/modals/confirm-modal";
import { usePlatform } from "../../../kernel/platform";
import { useDenAuth } from "../../cloud/den-auth-provider";
import ProviderAuthModal, { type ProviderAuthModalProps } from "../../connections/provider-auth/provider-auth-modal";
import { RenameSessionModal } from "../modals/rename-session-modal";
import { AppSidebar } from "../sidebar/app-sidebar";
import { useSessionManagementStore } from "../sidebar/session-management-store";
import { SessionSurface, type SessionSurfaceProps } from "../surface/session-surface";
import { useSessionFindStore } from "../surface/find-store";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { ShareWorkspaceModal } from "../../workspace/share-workspace-modal";
import { SessionEmptyHero } from "./session-empty-hero";
import { REVEAL_PANEL_EVENT } from "../panel/agent-view";
import { TaskDropZones } from "./task-drop-zones";
import { useBlankTask } from "../surface/blank-task";
import type { NewTaskComposerContext } from "./new-task-composer";
import type { SessionCloudMcpMaintenanceState } from "../../connections/use-session-mcp-maintenance";
import { OwDotTicker } from "../../../shell/dot-ticker";
import { useReactRenderWatchdog } from "../../../shell/react-render-watchdog";
import { useShellConfig } from "../../../shell/shell-config";
import { type SidePanelItem, useUiStateStore } from "../../../shell/ui-state-store";
import type { SessionNumberShortcutsState } from "../../../shell/session-number-shortcuts";
import { useBootOverlayVisible } from "../../../shell/boot-state";

import { isElectronRuntime } from "../../../../app/utils";
import { isCollectibleArtifactTarget, isLocalhostBrowserTarget, isOpenableFileTarget, type OpenTarget } from "../artifacts/open-target";
import type { OpenTargetOptions } from "@/lib/target-provider";
import { VoicePanel } from "../voice/voice-panel";
import { SidePanel } from "../panel/side-panel";
import { getSidePanelSessionKey } from "../panel/side-panel-session";
import { TerminalPane } from "../terminal/terminal-pane";
import { openTerminal, runInTerminal, useTerminalStore, type TerminalPlacement } from "../terminal/terminal-store";
import { TERMINAL_EVENT, type TerminalRequest } from "../terminal/terminal-request";
import { SplitPaneHeader } from "./split-pane-header";
import { todoKey } from "../sync/session-sync";
import { useQueryCacheState } from "@/react-app/infra/query-cache-state";
import { useActivePanelTab, usePanelTabStore, useSessionPanelState } from "../panel/panel-tab-store";
import { useBrowserTabSync } from "../panel/use-side-panel-tabs";
import { DEFAULT_BROWSER_DOCKED_WIDTH, browserFactMatchesScope, dispatchBrowserPresentation, pickAgentBrowserScope, useBrowserPresentationStore } from "../panel/browser-presentation";
import { useBrowserSessionDockBackToChat, useBrowserSessionDockOpenSidebar } from "../surface/browser-session-dock";
import { useSessionActivityStore } from "../status/session-activity-store";
import { BrowserPeek } from "../panel/browser-peek";
import { ComputerPeek } from "../panel/computer-peek";
import { useWorkspaceShellLayout } from "../../../shell/workspace-shell-layout";
import { useControlAction, type SofiaControlAction } from "../../../shell/control/control-provider";
import { getExtensionId, isSofiaExtensionEnabled, SOFIA_EXTENSION_STATE_CHANGED } from "../../settings/extension-state";
import { cn } from "@/lib/utils";
import {
  canNavigateSelectedConversationHistory,
  createConversationTabHistory,
  navigateConversationTabHistory,
  syncConversationTabHistory,
  type ConversationTabHistory,
  type ConversationHistoryDirection,
} from "./conversation-tab-history";
import { TaskBranch } from "./task-branch";
import { TaskPullRequest } from "../pull-requests";
import { PlanProgress } from "@/react-app/domains/session/chat/plan-progress";
import { useWorkbenchStore, type WorkbenchSessionTab } from "./workbench-store";

const STARTUP_SKELETON_ROWS = [
  { id: "intro", titleWidth: "42%", bodyWidth: "88%" },
  { id: "middle", titleWidth: "56%", bodyWidth: "88%" },
  { id: "final", titleWidth: "36%", bodyWidth: "74%" },
];
const GLOBAL_VOICE_SIDE_PANEL_KEY = "__sofia_voice__";
const EMPTY_TRANSCRIPT_TARGETS: OpenTarget[] = [];
const EMPTY_SESSION_TABS: WorkbenchSessionTab[] = [];

export type OpenSessionTab = WorkbenchSessionTab;

type PendingConversationHistoryNavigation = {
  history: ConversationTabHistory;
  fromWorkspaceId: string;
  fromSessionId: string | null;
  targetSessionId: string;
  targetSplitSessionId: string | null;
};

/** Live status the route feeds into the sidebar footer account menu. */
type StatusBarOverrides = {
  loading: boolean;
  showSettingsButton: boolean;
  reloadBusy: boolean;
  reloadError: string | null;
  sofiaConnectState: SessionCloudMcpMaintenanceState;
};

export type SessionPageHistoryControls = {
  canUndo: boolean;
  canRedo: boolean;
  busyAction: "undo" | "redo" | null;
  onUndo: () => void | Promise<void>;
  onRedo: () => void | Promise<void>;
};

export type SessionPageSidebarProps = {
  workspaceSessionGroups: WorkspaceSessionGroup[];
  selectedWorkspaceId: string;
  selectedSessionId: string | null;
  developerMode: boolean;
  sessionStatusById: Record<string, string>;
  connectingWorkspaceId: string | null;
  workspaceConnectionStateById: Record<string, WorkspaceConnectionState>;
  newTaskDisabled: boolean;
  sidebarHydratedFromCache: boolean;
  startupPhase: BootPhase;
  onSelectWorkspace: (workspaceId: string) => Promise<boolean> | boolean | void;
  onOpenSession: (workspaceId: string, sessionId: string) => void;
  onPrefetchSession?: (workspaceId: string, sessionId: string) => void;
  onCreateTaskInWorkspace: (workspaceId: string, groupId?: string) => void;
  onCreateTaskWithPrompt?: (workspaceId: string, prompt: string, attachments?: ComposerAttachment[]) => void;
  onOpenRenameWorkspace: (workspaceId: string) => void;
  onShareWorkspace: (workspaceId: string) => void;
  onRevealWorkspace: (workspaceId: string) => void;
  onRecoverWorkspace: (workspaceId: string) => Promise<boolean> | boolean | void;
  onTestWorkspaceConnection: (workspaceId: string) => Promise<boolean> | boolean | void;
  onEditWorkspaceConnection: (workspaceId: string) => void;
  onForgetWorkspace: (workspaceId: string) => void;
  onOpenCreateWorkspace: () => void;
  automationsActive?: boolean;
  automationsNeedAttention?: boolean;
  onOpenAutomations?: () => void;
  /** Opens the cross-session message search dialog (Cmd/Ctrl+Shift+F). */
  onOpenSessionSearch?: () => void;
  onReorderWorkspaces?: (workspaceIds: string[]) => void;
};

export type SessionPageSurfaceProps = Omit<
  SessionSurfaceProps,
  "client" | "workspaceId" | "sessionId" | "engineBaseUrl" | "sofiaToken" | "isControlTarget"
>;

/**
 * Sofia engine surface handed down from the session route when the selected
 * engine is codex. When present, codex sessions replace engine sessions in
 * the sidebar and surface.
 */
export type SessionPageCodexEngine = {
  enabled: boolean;
  sessions: import("@/app/lib/codex-session").CodexSession[];
  streaming: boolean;
  error: string | null;
  config: import("@/app/lib/codex-session").CodexEngineConfigWire | null;
  createSession: (input: { title?: string; prompt?: string; cwd?: string; model?: string; providerId?: string }) => Promise<import("@/app/lib/codex-session").CodexSession>;
  prompt: (sessionId: string, text: string, selection?: { model?: string; providerId?: string }, images?: string[]) => Promise<import("@/app/lib/codex-session").CodexSession>;
  abort: (sessionId: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
};

export type SessionPageProps = {
  sessionNumberShortcuts: SessionNumberShortcutsState;
  selectedSessionId: string | null;
  selectedWorkspaceId: string;
  selectedWorkspaceDisplay: {
    id?: string;
    name?: string;
    displayName?: string;
    workspaceType?: WorkspaceInfo["workspaceType"];
  };
  selectedWorkspaceRoot: string;
  selectedWorkspaceError?: string | null;
  runtimeWorkspaceId: string | null;
  /**
   * Pre-built Sofia SDK base URL for the selected workspace's owning
   * server. The parent route resolves this through `resolveWorkspaceEndpoint`
   * so we never compose `<baseUrl>/workspace/<id>/engine` here.
   */
  engineBaseUrl?: string | null;
  workspaces: WorkspaceInfo[];
  clientConnected: boolean;
  sofiaServerStatus: SofiaServerStatus;
  sofiaServerClient: SofiaServerClient | null;
  environmentClient?: SofiaServerClient | null;
  sofiaServerToken?: string | null;
  developerMode: boolean;
  /** When the selected engine is codex, codex sessions replace engine sessions. */
  codexEngine?: SessionPageCodexEngine | null;
  busyHint: string | null;
  startupPhase: BootPhase;
  providerConnectedIds: string[];
  hasUsableModel?: boolean;
  providers?: ProviderListItem[];
  mcpConnectedCount: number;
  onSendFeedback: () => void;
  onOpenSettings: () => void;
  onOpenExtensions: () => void;
  sidebar: SessionPageSidebarProps;
  surface?: SessionPageSurfaceProps | null;
  history?: SessionPageHistoryControls | null;
  todos: TodoItem[];
  sessionLoadingById: (sessionId: string | null) => boolean;
  shareWorkspaceModal?: ShareWorkspaceModalProps | null;
  providerAuthModal?: ProviderAuthModalProps | null;
  activePermission?: PendingPermission | null;
  permissionReplyBusy?: boolean;
  respondPermission?: (requestID: string, reply: "once" | "always" | "reject") => void;
  safeStringify?: (value: unknown) => string;
  activeQuestion?: PendingQuestion | null;
  questionReplyBusy?: boolean;
  respondQuestion?: (requestID: string, answers: string[][]) => void;
  statusBar?: Partial<StatusBarOverrides>;
  notFoundMessage?: string | null;
  mainContentTakeover?: React.ReactNode;
  mainContentTitle?: string;
  extensionsActive?: boolean;
  onOpenProviderAuth?: () => void;
  /** Chat-first: create a default workspace and start a task from the empty-state composer. */
  onChatFirstTask?: (prompt: string, attachments?: ComposerAttachment[]) => void;
  chatFirstBusy?: boolean;
  /** Workspace-scoped wiring for the empty-state hero's full composer. */
  newTaskComposer?: NewTaskComposerContext | null;
  onRenameSession?: (sessionId: string, title: string) => Promise<void> | void;
  onDeleteSession?: (sessionId: string) => Promise<void> | void;
  onArchiveSession?: (sessionId: string, archived: boolean) => Promise<void> | void;
  onAccessibleTargetsChange?: (targets: OpenTarget[]) => void;
  /** Settings content rendered inside the right pane when the settings rail icon is active. */
  settingsSlot?: React.ReactNode;
  /** Workspace-scoped first-class surface rendered in place of the conversation. */
  primarySlot?: React.ReactNode;
  primaryTitle?: string;
  onSessionTabsChange?: (tabs: OpenSessionTab[]) => void;
};

function sessionTitleForId(groups: WorkspaceSessionGroup[], id: string | null | undefined) {
  if (!id) return "";
  const sessionsById = new Map(groups.flatMap((group) => group.sessions.map((session) => [session.id, session] as const)));
  const match = sessionsById.get(id);
  return match ? getDisplaySessionTitle(match.title) : "";
}

function isTrackableAccessibleTarget(target: OpenTarget) {
  return isOpenableFileTarget(target) || isLocalhostBrowserTarget(target);
}

function absoluteWorkspacePath(root: string | null | undefined, value: string) {
  const target = value.trim();
  if (!target) return "";
  if (/^file:\/\//i.test(target)) {
    try {
      const pathname = new URL(target).pathname;
      return /^\/[a-zA-Z]:/.test(pathname) ? pathname.slice(1) : pathname;
    } catch {
      return target.replace(/^file:\/\//i, "");
    }
  }
  if (target.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(target)) return target;
  const cleanRoot = root?.trim().replace(/[/\\]+$/, "") ?? "";
  const cleanTarget = target.replace(/^[.][\\/]/, "");
  return cleanRoot ? `${cleanRoot}/${cleanTarget}` : cleanTarget;
}

function hiddenAccessibleTargetsStorageKey(workspaceId: string | null | undefined, sessionId: string | null | undefined) {
  if (!workspaceId || !sessionId) return null;
  return `sofia.session.hiddenAccessibleTargets.v1:${workspaceId}:${sessionId}`;
}

function readHiddenAccessibleTargetIds(workspaceId: string | null | undefined, sessionId: string | null | undefined): Set<string> {
  const key = hiddenAccessibleTargetsStorageKey(workspaceId, sessionId);
  if (!key || typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === "string" && id.trim().length > 0));
  } catch {
    return new Set();
  }
}

function writeHiddenAccessibleTargetIds(workspaceId: string | null | undefined, sessionId: string | null | undefined, ids: Set<string>) {
  const key = hiddenAccessibleTargetsStorageKey(workspaceId, sessionId);
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore storage failures
  }
}

function controlObjectArg(args: unknown) {
  return args && typeof args === "object" && !Array.isArray(args) ? args : null;
}

function controlStringArg(args: unknown, key: string) {
  const object = controlObjectArg(args);
  const value = object ? Reflect.get(object, key) : null;
  return typeof value === "string" ? value.trim() : "";
}

function controlBooleanArg(args: unknown, key: string) {
  const object = controlObjectArg(args);
  const value = object ? Reflect.get(object, key) : null;
  return value === true || value === "true";
}

/**
 * The built-in browser's ownership key: one session, not one workspace.
 *
 * Two sessions in the same project must never share browser tabs, and a tab the
 * agent opens for session B must not surface while the user is looking at
 * session A. The key is therefore the session id — which the engine hands back
 * with every UI command — falling back to the workspace only for the rare
 * session-less surface.
 */
function browserScopeKey(workspaceId: string, sessionId: string | null) {
  const session = sessionId?.trim();
  return session ? `session:${session}` : `workspace:${workspaceId}`;
}

const WORKSPACE_PANEL_FRAME = "border border-studio-line bg-studio-panel";

const EMPTY_TODOS: TodoItem[] = [];

function HeaderButton({ label, hint = label, pressed, badge = 0, onClick, children }: {
  label: string;
  hint?: string;
  pressed: boolean;
  badge?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn("relative hidden text-studio-muted hover:text-foreground lg:inline-flex [&_svg]:size-4 [&_svg]:stroke-[1.6]", pressed && "bg-muted text-foreground")}
            aria-label={label}
            aria-pressed={pressed}
            onClick={onClick}
          >
            {children}
            {badge > 0 ? <span aria-hidden="true" className="absolute end-0.5 top-0.5 size-1.5 rounded-full bg-studio-accent" /> : null}
          </Button>
        }
      />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

export function SessionPage(props: SessionPageProps) {
  const { config: shellConfig } = useShellConfig();
  const platform = usePlatform();
  const denAuth = useDenAuth();
  const isMobile = useIsMobile();
  const bootOverlayVisible = useBootOverlayVisible();
  const sidebarOpen = useUiStateStore((state) => state.sidebarOpen);
  const setSidebarOpen = useUiStateStore((state) => state.setSidebarOpen);
  const sidePanelSessionKey = getSidePanelSessionKey(props.selectedSessionId);
  const sessionSidePanel = useUiStateStore((state) => (
    state.sidePanelState[sidePanelSessionKey] ?? null
  ));
  const voiceSidePanelOpen = useUiStateStore((state) => state.sidePanelState[GLOBAL_VOICE_SIDE_PANEL_KEY] === "voice");
  const setSidePanelState = useUiStateStore((state) => state.setSidePanelState);
  const toggleSidePanelState = useUiStateStore((state) => state.toggleSidePanelState);
  const openTab = usePanelTabStore((state) => state.openTab);
  const closeTab = usePanelTabStore((state) => state.closeTab);
  const selectTab = usePanelTabStore((state) => state.selectTab);
  const transcriptTargets = usePanelTabStore((state) => (
    props.selectedSessionId ? state.transcriptArtifactTargets[props.selectedSessionId] ?? EMPTY_TRANSCRIPT_TARGETS : EMPTY_TRANSCRIPT_TARGETS
  ));
  useBrowserTabSync(sidePanelSessionKey, props.selectedWorkspaceId);
  const sessionPanelState = useSessionPanelState(sidePanelSessionKey);
  const activePanelTab = useActivePanelTab(sidePanelSessionKey);
  const [hiddenTargetRevision, setHiddenTargetRevision] = useState(0);
  const [, setExtensionStateVersion] = useState(0);
  const hiddenAccessibleTargetIds = useMemo(
    () => readHiddenAccessibleTargetIds(props.selectedWorkspaceId, props.selectedSessionId),
    [props.selectedSessionId, props.selectedWorkspaceId, hiddenTargetRevision],
  );
  const accessibleTargets = useMemo(
    () => transcriptTargets.filter((target) => isTrackableAccessibleTarget(target) && !hiddenAccessibleTargetIds.has(target.id)),
    [hiddenAccessibleTargetIds, transcriptTargets],
  );
  const artifactFileTargets = useMemo(() => accessibleTargets.filter(isCollectibleArtifactTarget), [accessibleTargets]);
  const artifactTargetCount = artifactFileTargets.length;
  const hasArtifactTargets = artifactTargetCount > 0;
  const hasBrowserTabs = sessionPanelState.tabs.some((tab) => tab.type === "browser");
  const browserDockedWidth = useBrowserPresentationStore((state) => state.state.preferences.dockedWidth);
  const peekBrowserTab = activePanelTab?.type === "browser" ? activePanelTab : null;
  const computerUseRunStartedAt = useSessionActivityStore((state) => {
    if (!props.selectedSessionId) return null;
    const records = Object.values(state.recordsByWorkspaceId).flatMap((workspace) => Object.entries(workspace));
    const active = records.filter(([, record]) => record.runActive);
    if (active.length > 1 || (active.length === 1 && active[0]?.[0] !== props.selectedSessionId)) return null;
    return state.recordsByWorkspaceId[props.selectedWorkspaceId]?.[props.selectedSessionId]?.previewRunStartedAt ?? null;
  });
  const computerPreviewCompletedAt = useSessionActivityStore((state) => props.selectedSessionId ? state.recordsByWorkspaceId[props.selectedWorkspaceId]?.[props.selectedSessionId]?.previewCompletedAt ?? null : null);
  const computerPreviewActive = useSessionActivityStore((state) => props.selectedSessionId ? state.recordsByWorkspaceId[props.selectedWorkspaceId]?.[props.selectedSessionId]?.runActive ?? false : false);
  // Expansion belongs to the shared panel shell, preserving the split width
  // and the active tab across Browser, Review, Files and artifacts.
  const sidePanelExpanded = useUiStateStore((state) => state.sidePanelExpandedState[sidePanelSessionKey] ?? false);
  const updateSidePanelExpanded = useUiStateStore((state) => state.setSidePanelExpanded);
  const setSidePanelExpanded = useCallback((expanded: boolean) => {
    updateSidePanelExpanded(sidePanelSessionKey, expanded);
  }, [sidePanelSessionKey, updateSidePanelExpanded]);
  const browserScope = browserScopeKey(props.selectedWorkspaceId, props.selectedSessionId);
  const browserPresentationMode = useBrowserPresentationStore((state) => state.scopeId === browserScope
    ? state.state.runtime.mode
    : state.sessions[browserScope]?.mode ?? (sessionSidePanel === "panel" && hasBrowserTabs
      ? (sidePanelExpanded ? "expanded" : "docked") : "hidden"));
  const panelExpanded = sidePanelExpanded || browserPresentationMode === "expanded";
  const toggleSidePanelExpanded = useCallback(() => {
    if (panelExpanded) {
      setSidePanelExpanded(false);
      if (browserPresentationMode === "expanded") dispatchBrowserPresentation({ type: "user-restore-browser" });
    } else {
      setSidePanelExpanded(true);
    }
  }, [panelExpanded, browserPresentationMode, setSidePanelExpanded]);
  // The native dock sits over the page, so "Back to chat" is judged here where
  // the expanded panel is owned, not inside the session transcript.
  useBrowserSessionDockBackToChat(() => {
    if (panelExpanded) toggleSidePanelExpanded();
    else dispatchBrowserPresentation({ type: "user-restore-browser" });
  });
  useBrowserSessionDockOpenSidebar(() => {
    if (browserPresentationMode === "expanded") dispatchBrowserPresentation({ type: "user-dock-browser" });
  });
  const activeSidePanel = voiceSidePanelOpen ? "voice" : sessionSidePanel;
  const sidePanelOpen = activeSidePanel !== null;
  const panelRailActive = activeSidePanel === "panel";
  const voiceRailActive = activeSidePanel === "voice";
  const voiceExtension = useMemo(
    () => SOFIA_EXTENSION_CATALOG.find((entry) => getExtensionId(entry) === "sofia-voice") ?? null,
    [],
  );
  const voiceExtensionEnabled = voiceExtension ? isSofiaExtensionEnabled(voiceExtension) : false;
  const showCloudSignIn = shellConfig.cloudSignin && !denAuth.isSignedIn && denAuth.status !== "checking";
  const openCloudSignIn = useCallback(() => {
    const baseUrl = readDenBootstrapConfig().baseUrl;
    markDesktopSignInInitiated();
    // Label stays "Sign in"; opens the sign-up tab so new users aren't defaulted into sign-in.
    platform.openLink(buildDenAuthUrl(baseUrl, "sign-up"));
  }, [platform]);

  useReactRenderWatchdog("SessionPage", {
    selectedSessionId: props.selectedSessionId,
    selectedWorkspaceId: props.selectedWorkspaceId,
    clientConnected: props.clientConnected,
    startupPhase: props.startupPhase,
    hasSurface: Boolean(props.surface),
    workspaceCount: props.workspaces.length,
  });

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [sessionActionId, setSessionActionId] = useState<string | null>(null);
  const workbenchWorkspaceId = useWorkbenchStore((state) => state.workspaceId);
  const workbenchTabs = useWorkbenchStore((state) => state.tabs);
  const workbenchSplitSessionId = useWorkbenchStore((state) => state.splitSessionId);
  const focusedWorkbenchPane = useWorkbenchStore((state) => state.focusedPane);
  const activeWorkbenchPane = isMobile ? "primary" : focusedWorkbenchPane;
  const syncWorkbench = useWorkbenchStore((state) => state.sync);
  const openWorkbenchTab = useWorkbenchStore((state) => state.openTab);
  const setWorkbenchSplit = useWorkbenchStore((state) => state.setSplit);
  const focusWorkbenchPane = useWorkbenchStore((state) => state.focusPane);
  const sessionTabs = workbenchWorkspaceId === props.selectedWorkspaceId ? workbenchTabs : EMPTY_SESSION_TABS;
  const splitSessionId = workbenchWorkspaceId === props.selectedWorkspaceId ? workbenchSplitSessionId : null;
  const [conversationHistory, setConversationHistory] = useState(() => (
    createConversationTabHistory(props.selectedWorkspaceId, props.selectedSessionId)
  ));
  const [pendingConversationHistoryNavigation, setPendingConversationHistoryNavigation] = useState<PendingConversationHistoryNavigation | null>(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [createGroupLabel, setCreateGroupLabel] = useState("");
  const [createGroupWorkspaceId, setCreateGroupWorkspaceId] = useState<string | null>(null);
  const browserPanelRef = usePanelRef();

  const setCurrentSidePanel = useCallback((panel: SidePanelItem | null) => {
    setSidePanelState(GLOBAL_VOICE_SIDE_PANEL_KEY, panel === "voice" ? "voice" : null);
    if (panel === "voice") return;
    setSidePanelState(sidePanelSessionKey, panel);
  }, [setSidePanelState, sidePanelSessionKey]);

  const toggleCurrentSidePanel = useCallback((panel: SidePanelItem) => {
    if (panel === "voice") {
      toggleSidePanelState(GLOBAL_VOICE_SIDE_PANEL_KEY, "voice");
      return;
    }
    setSidePanelState(GLOBAL_VOICE_SIDE_PANEL_KEY, null);
    if (panel === "panel" && sessionSidePanel === "panel") dispatchBrowserPresentation({ type: "user-hide-peek" });
    toggleSidePanelState(sidePanelSessionKey, panel);
  }, [setSidePanelState, sidePanelSessionKey, sessionSidePanel, toggleSidePanelState]);

  // Electron reports facts: a real page reached a tab, or every tab is gone.
  // It never says "open the panel" — presentation policy decides what the user
  // sees, and a dismissed preview therefore stays dismissed.
  useEffect(() => {
    if (!isElectronRuntime()) return;
    const browser = (window as Window).__SOFIA_ELECTRON__?.browser;
    if (!browser) return;
    const unsubOpen = browser.onBrowserTabActivated?.((event) => {
      // Only browser activity in the session on screen may drive the preview.
      // A tab a background session owns must not pop a Peek over this one, even
      // though the agent keeps driving it off screen.
      if (!browserFactMatchesScope(event?.scopeId, presentedScopeRef.current)) return;
      dispatchBrowserPresentation({ type: "agent-browser-started" });
    });
    const unsubPresentation = browser.onPresentationRequested?.((mode) => {
      if (mode === "peek") dispatchBrowserPresentation({ type: "user-show-peek" });
      else if (mode === "docked") dispatchBrowserPresentation({ type: "user-dock-browser" });
      else if (mode === "expanded") dispatchBrowserPresentation({ type: "user-expand-browser" });
      else dispatchBrowserPresentation({ type: "user-hide-peek" });
    });
    const unsubClose = browser.onBrowserTabsClosed?.(() => {
      dispatchBrowserPresentation({ type: "last-browser-tab-closed" });
    });
    return () => { unsubOpen?.(); unsubClose?.(); unsubPresentation?.(); };
  }, []);

  const sessionSidePanelRef = useRef(sessionSidePanel);
  sessionSidePanelRef.current = sessionSidePanel;

  // Restore this session's presentation before native tabs synchronize. A
  // different session must never inherit the previous one's Peek or layout.
  // The main process keys its tab registry by the same scope.
  const presentedScopeRef = useRef(browserScopeKey(props.selectedWorkspaceId, props.selectedSessionId));
  useLayoutEffect(() => {
    const scope = browserScopeKey(props.selectedWorkspaceId, props.selectedSessionId);
    useBrowserPresentationStore.getState().activateScope(scope,
      sessionSidePanel === "panel" && hasBrowserTabs ? (sidePanelExpanded ? "expanded" : "docked") : "hidden");
    if (presentedScopeRef.current === scope) return;
    presentedScopeRef.current = scope;
    if (isElectronRuntime()) {
      const browser = window.__SOFIA_ELECTRON__?.browser;
      void browser?.hide?.();
      void browser?.setScope?.(scope);
    }
  }, [props.selectedSessionId, props.selectedWorkspaceId]);

  // A raw CDP browser command (`tabs.open`, `new_page`) carries no session, so
  // the main process infers it from who is actually running. Publish the
  // working session — the one on screen when that is the session working,
  // otherwise the single working session — never a session that is merely on
  // screen. The key is a stable string so streaming tokens do not re-render.
  const activeAgentScopesKey = useSessionActivityStore((state) => {
    const scopes: string[] = [];
    for (const [workspaceId, sessions] of Object.entries(state.recordsByWorkspaceId)) {
      for (const [sessionId, record] of Object.entries(sessions)) {
        if (record?.runActive) scopes.push(`${workspaceId}\u0000${sessionId}`);
      }
    }
    scopes.sort();
    return scopes.join("\u0001");
  });
  useEffect(() => {
    if (!isElectronRuntime()) return;
    const activeScopes = activeAgentScopesKey
      ? activeAgentScopesKey.split("\u0001").map((entry) => {
          const [workspaceId, sessionId] = entry.split("\u0000");
          return browserScopeKey(workspaceId, sessionId);
        })
      : [];
    void window.__SOFIA_ELECTRON__?.browser?.setAgentScope?.(
      pickAgentBrowserScope(presentedScopeRef.current, activeScopes),
    );
  }, [activeAgentScopesKey, props.selectedSessionId, props.selectedWorkspaceId]);

  // Presentation is policy; the docked side panel is only one of its outcomes.
  // Driven by mode *changes* only, so closing the docked panel by hand is never
  // fought by the policy that opened it.
  useEffect(() => {
    if (browserPresentationMode === "docked" || browserPresentationMode === "expanded") {
      setCurrentSidePanel("panel");
      return;
    }
    if (peekBrowserTab && sessionSidePanelRef.current === "panel") setCurrentSidePanel(null);
  }, [browserPresentationMode, setCurrentSidePanel, peekBrowserTab?.id]);

  useEffect(() => {
    if (browserPresentationMode === "peek") setSidePanelExpanded(false);
  }, [browserPresentationMode, setSidePanelExpanded]);

  // The main process mirrors the mode so a Peek can render a desktop viewport
  // without ever rewriting the tab's own viewport.
  useEffect(() => {
    if (!isElectronRuntime()) return;
    void (window as Window).__SOFIA_ELECTRON__?.browser?.setPresentation?.(panelExpanded && panelRailActive ? "expanded" : browserPresentationMode);
  }, [browserPresentationMode, panelExpanded, panelRailActive]);
  const {
    leftSidebarResizing,
    leftSidebarWidth,
    rightSidebarExpandedWidth: browserPanelWidth,
    setRightSidebarExpandedWidth: setBrowserPanelWidth,
    startLeftSidebarResize,
  } = useWorkspaceShellLayout({
    expandedRightWidth: DEFAULT_BROWSER_DOCKED_WIDTH,
    minRightWidth: 320,
  });
  const [browserPanelDefaultWidth, setBrowserPanelDefaultWidth] = useState(browserPanelWidth);
  const browserPanelDragRef = useRef(false);
  const browserPanelGroupRef = useRef<HTMLDivElement>(null);
  /** The last width this effect asked the panel for. See the sizing effect. */
  const browserPanelAppliedTargetRef = useRef<number | null>(null);
  const [browserPanelAvailableWidth, setBrowserPanelAvailableWidth] = useState(0);
  const [browserFullViewBounds, setBrowserFullViewBounds] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const summaryVisible = useSessionSummaryPreferences((state) => state.visible);
  const toggleSummary = useSessionSummaryPreferences((state) => state.toggle);
  // Nothing to sum up before the first message.
  const blankTask=useBlankTask((state)=>state.sessionId);
  const showSessionSummary=summaryVisible && blankTask!==props.selectedSessionId && Boolean(props.selectedSessionId) && !sidePanelOpen && !isMobile && browserPanelAvailableWidth>=1100;
  // Expanded sizes the browser against the available workspace width.
  useEffect(() => {
    const group = browserPanelGroupRef.current;
    if (!group) return;
    const measure = () => {
      const rect = group.getBoundingClientRect();
      const width = Math.round(rect.width);
      setBrowserPanelAvailableWidth((previous) => previous === width ? previous : width);
      const bounds = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      setBrowserFullViewBounds((previous) =>
        previous.left === bounds.left && previous.top === bounds.top && previous.width === bounds.width && previous.height === bounds.height
          ? previous : bounds);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, []);
  const sidebarProviderStyle: CSSProperties & Record<"--sidebar-width", string> = {
    "--sidebar-width": `${leftSidebarWidth}px`,
  };
  useEffect(() => {
    if (sidePanelOpen) return;
    setBrowserPanelDefaultWidth(browserPanelWidth);
  }, [sidePanelOpen, browserPanelWidth]);
  useEffect(() => {
    props.onAccessibleTargetsChange?.(accessibleTargets);
  }, [accessibleTargets, props.onAccessibleTargetsChange]);
  const commitBrowserPanelWidth = useCallback(() => {
    // A layout callback can fire for a panel whose layout the group has already
    // dropped — the rail is opening or closing, so the panel is mid-mount or
    // mid-removal — and `getSize()` throws "Layout not found for Panel" rather
    // than reporting nothing. A throw here unmounted the whole app: expanding
    // the browser blanked the window.
    let sizeInPixels: number;
    try {
      sizeInPixels = browserPanelRef.current?.getSize().inPixels ?? 0;
    } catch {
      return;
    }
    if (!sizeInPixels) return;
    const width = Math.round(sizeInPixels);
    // Committing the width the panel already has would rewrite its own
    // `defaultSize` and resize it again, so a layout that merely rounds
    // differently must never become a state change.
    if (width === browserPanelWidth) return;
    setBrowserPanelWidth(width);
    // Docked width is durable user intent: it is what Restore returns to.
    dispatchBrowserPresentation({ type: "preference-docked-width", value: width });
  }, [browserPanelRef, browserPanelWidth, setBrowserPanelWidth]);
  useEffect(() => {
    const finishDrag = () => {
      if (!browserPanelDragRef.current) return;
      browserPanelDragRef.current = false;
      // Let the resizable group finish its pointer-up layout before reading it.
      window.requestAnimationFrame(commitBrowserPanelWidth);
    };
    const cancelDrag = () => { browserPanelDragRef.current = false; };
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", cancelDrag);
    return () => {
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", cancelDrag);
    };
  }, [commitBrowserPanelWidth]);

  // Docked and expanded are the same panel at two widths; the mode picks one.
  // The panel is also the host for artifacts and other destinations, so the
  // policy only sizes it while the browser is what the panel is showing.
  const browserOwnsPanel = panelRailActive && (browserPresentationMode === "docked" || panelExpanded);
  const halfPanelWidth = browserPanelAvailableWidth > 0
    ? Math.round(browserPanelAvailableWidth / 2)
    : DEFAULT_BROWSER_DOCKED_WIDTH;
  const panelOpeningWidth = browserPanelDefaultWidth === DEFAULT_BROWSER_DOCKED_WIDTH
    ? halfPanelWidth
    : browserPanelDefaultWidth;
  const browserPanelTargetWidth = !browserOwnsPanel || panelExpanded
    ? null
    : browserDockedWidth === DEFAULT_BROWSER_DOCKED_WIDTH
        ? halfPanelWidth
        : browserDockedWidth;
  useEffect(() => {
    if (isMobile || browserPanelTargetWidth === null || !sidePanelOpen) {
      browserPanelAppliedTargetRef.current = null;
      return;
    }
    const panel = browserPanelRef.current;
    if (!panel) return;
    const target = Math.round(browserPanelTargetWidth);
    // Apply each target once. A resize is not idempotent: it changes the layout,
    // the layout change is measured back as a new width, and the two chase each
    // other until React stops the loop with "Maximum update depth exceeded" —
    // which blanked the window. Comparing against the last *applied* target
    // instead of the measured size lets the group settle.
    if (browserPanelAppliedTargetRef.current === target) return;
    browserPanelAppliedTargetRef.current = target;
    // Docked and expanded are the same panel at two widths, and switching
    // between them remounts the split surface — so this can run while the group
    // has no layout for the panel it has just mounted. `getSize()` throws
    // "Layout not found for Panel" rather than reporting nothing, and a throw in
    // this effect unmounted the whole app: expanding the browser blanked the
    // window. Wait for the layout instead of reading it blindly, but not
    // forever — a panel that never registers keeps the size it mounted with.
    let attempts = 0;
    let frame = 0;
    const applyTargetWidth = () => {
      let currentPx: number;
      try {
        currentPx = panel.getSize().inPixels;
      } catch {
        frame = attempts++ < 60 ? window.requestAnimationFrame(applyTargetWidth) : 0;
        return;
      }
      frame = 0;
      if (Math.abs(currentPx - target) < 1) return;
      panel.resize(`${target}px`);
    };
    applyTargetWidth();
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
    };
  }, [browserPanelTargetWidth, browserPanelRef, isMobile, sidePanelOpen]);
  const browserUrlForTarget = useCallback((target: OpenTarget) => {
    if (/^wss?:\/\//i.test(target.value)) return target.value.replace(/^ws:/i, "http:").replace(/^wss:/i, "https:");
    return target.value;
  }, []);
  const downloadOpenTarget = useCallback(async (target: OpenTarget) => {
    if (target.kind !== "file" || !props.sofiaServerClient || !props.runtimeWorkspaceId) {
      return;
    }

    const result = await props.sofiaServerClient.downloadWorkspaceFile(props.runtimeWorkspaceId, target.value);
    const url = URL.createObjectURL(new Blob([result.data], { type: result.contentType ?? "application/octet-stream" }));
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = target.name;
    anchor.click();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [props.sofiaServerClient, props.runtimeWorkspaceId]);
  const openTarget = useCallback((target: OpenTarget, options?: OpenTargetOptions, sourceSessionId?: string) => {
    if (target.kind === "url" || target.preview === "browser") {
      const url = browserUrlForTarget(target);
      if (isElectronRuntime()) {
        dispatchBrowserPresentation({ type: "user-dock-browser" });
        void window.__SOFIA_ELECTRON__?.browser?.createTab?.(url);
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
      return;
    }
    if (options?.external && target.kind === "file" && props.selectedWorkspaceDisplay.workspaceType !== "remote") {
      const path = absoluteWorkspacePath(props.selectedWorkspaceRoot, target.value);
      if (path && isElectronRuntime()) {
        void (async () => {
          try {
            if (options.reveal) {
              await revealDesktopItemInDir(path);
            } else {
              await openDesktopPath(path);
            }
          } catch {
            await revealDesktopItemInDir(path).catch(() => undefined);
          }
        })();
      }
      return;
    }

    if (!isCollectibleArtifactTarget(target)) {
      if (isOpenableFileTarget(target)) {
        if (props.selectedWorkspaceDisplay.workspaceType === "remote") {
          void downloadOpenTarget(target).catch(() => undefined);
        } else if (isElectronRuntime()) {
          void openDesktopPath(absoluteWorkspacePath(props.selectedWorkspaceRoot, target.value)).catch(() => undefined);
        }
      }
      return;
    }

    const sessionId = sourceSessionId ?? props.selectedSessionId;
    if (!sessionId) return;
    if (options?.auto && activePanelTab?.id === target.id) return;
    openTab(sessionId, {
      id: target.id,
      type: "artifact",
      label: target.name,
      preview: target.preview,
      ...(target.kind === "file" ? { target: { kind: "file", value: target.value } } : {}),
      ...(target.range ? { range: target.range } : {}),
      ...(target.diff ? { diff: target.diff } : {}),
    });
    setCurrentSidePanel("panel");
  }, [activePanelTab?.id, browserUrlForTarget, downloadOpenTarget, openTab, props.selectedSessionId, props.selectedWorkspaceDisplay.workspaceType, props.selectedWorkspaceRoot, setCurrentSidePanel]);
  const closeRightPane = useCallback(() => {
    dispatchBrowserPresentation({ type: "user-hide-peek" });
    setSidePanelExpanded(false);
    setCurrentSidePanel(null);
  }, [setCurrentSidePanel, setSidePanelExpanded]);
  const openGeneralSidePanel = useCallback(() => {
    setCurrentSidePanel("panel");
  }, [setCurrentSidePanel]);
  useEffect(() => {
    const reveal = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.sessionId === props.selectedSessionId) openGeneralSidePanel();
    };
    window.addEventListener(REVEAL_PANEL_EVENT, reveal);
    return () => window.removeEventListener(REVEAL_PANEL_EVENT, reveal);
  }, [openGeneralSidePanel, props.selectedSessionId]);
  /** Closing the docked browser is a presentation action, not a tab close. */
  const closeBrowserPane = useCallback(() => {
    dispatchBrowserPresentation({ type: "user-hide-peek" });
    closeRightPane();
  }, [closeRightPane]);
  const openBrowserRailPane = useCallback(() => {
    const tab = sessionPanelState.tabs.find((tab) => tab.type === "browser" && tab.id === sessionPanelState.activeTabId)
      ?? sessionPanelState.tabs.find((tab) => tab.type === "browser");
    if (tab) selectTab(sidePanelSessionKey, tab.id);
    else void window.__SOFIA_ELECTRON__?.browser?.createTab?.("about:blank");
    dispatchBrowserPresentation({ type: "user-open-browser" });
    // An explicit user open must also reopen a manually closed pane when the
    // policy already says docked and its mode-change effect will not run.
    setCurrentSidePanel("panel");
  }, [sessionPanelState, selectTab, sidePanelSessionKey, setCurrentSidePanel]);

  const openBrowserUrlControlAction = useMemo<SofiaControlAction>(() => ({
    id: "browser.open_url",
    label: "Open URL in built-in browser",
    description: "Create or select an Sofia built-in browser tab, navigate it to a URL, and return the CDP handle for browser automation.",
    sideEffect: "navigation",
    requiresArgs: true,
    args: [
      { name: "url", type: "string", required: true, description: "The website URL to open." },
      { name: "provider", type: "string", description: "Browser provider. Use builtin or auto. External is reserved for future support." },
      { name: "newTab", type: "boolean", description: "Force a fresh tab. Default false: the built-in browser navigates the tab it is already driving, so repeated calls do not pile up tabs." },
    ],
    previewArgs: { url: "https://example.com", provider: "builtin" },
    disabled: !isElectronRuntime(),
    execute: async (args, helpers) => {
      const url = controlStringArg(args, "url");
      if (!url) return { ok: false, error: "Missing URL." };
      const provider = controlStringArg(args, "provider") || "builtin";
      if (provider !== "auto" && provider !== "builtin") {
        return { ok: false, error: `Browser provider is not available yet: ${provider}` };
      }
      const newTab = controlBooleanArg(args, "newTab");
      // Attribute the tab to the session that invoked the agent, not to the
      // session the user happens to be viewing. A background agent's browsing
      // must never surface in, or be reused by, an unrelated session. Fall back
      // to the presented session only for direct invocations that carry no
      // engine context.
      const invokingSessionId = helpers.context?.sessionId?.trim();
      const scopeId = invokingSessionId
        ? browserScopeKey(helpers.context?.workspaceId ?? "", invokingSessionId)
        : presentedScopeRef.current;
      return window.__SOFIA_ELECTRON__?.browser?.openUrl?.(url, provider, { newTab, scopeId });
    },
  }), [setCurrentSidePanel]);
  useControlAction(openBrowserUrlControlAction);
  const setBrowserProxyControlAction = useMemo<SofiaControlAction>(() => ({
    id: "browser.set_proxy",
    label: "Set built-in browser proxy",
    description: "Route all built-in browser traffic through an HTTP/SOCKS proxy (e.g. to browse from another location). Applies to every built-in browser tab until cleared. Pass an empty proxy to restore system network settings.",
    sideEffect: "mutation",
    args: [
      { name: "proxy", type: "string", description: "Proxy URL like http://user:pass@host:8080 or socks5://host:1080, env:NAME to use the SOFIA_BROWSER_PROXY_NAME environment variable, or empty to clear." },
    ],
    previewArgs: { proxy: "env:DE" },
    disabled: !isElectronRuntime(),
    execute: async (args) => {
      const proxy = controlStringArg(args, "proxy") || "";
      const setProxy = window.__SOFIA_ELECTRON__?.browser?.setProxy;
      if (!setProxy) return { ok: false, error: "Built-in browser is not available." };
      return setProxy(proxy);
    },
  }), []);
  useControlAction(setBrowserProxyControlAction);
  const openArtifactRailPane = useCallback(() => {
    if (!hasArtifactTargets) {
      setCurrentSidePanel("panel");
      return;
    }
    if (!props.selectedSessionId) return;
    const activeTab = sessionPanelState.tabs.find((tab) => tab.id === sessionPanelState.activeTabId);
    const artifactTargetIds = new Set(artifactFileTargets.map((target) => target.id));
    const currentArtifactTab = activeTab?.type === "artifact" && artifactTargetIds.has(activeTab.id) ? activeTab : null;
    const artifactTab = sessionPanelState.tabs.find((tab) => (
      tab.type === "artifact" && artifactTargetIds.has(tab.id)
    ));
    const firstArtifact = artifactFileTargets[0];
    const tabToSelect = currentArtifactTab?.id ?? artifactTab?.id ?? firstArtifact?.id ?? null;

    for (const target of artifactFileTargets) {
      if (sessionPanelState.tabs.some((tab) => tab.id === target.id)) continue;
      openTab(props.selectedSessionId, {
        id: target.id,
        type: "artifact",
        label: target.name,
        preview: target.preview,
        ...(target.kind === "file" ? { target: { kind: "file", value: target.value } } : {}),
      });
    }

    if (tabToSelect) {
      selectTab(props.selectedSessionId, tabToSelect);
    }

    if (panelRailActive && activeTab?.type === "artifact") {
      toggleCurrentSidePanel("panel");
      return;
    }
    if (!panelRailActive) {
    }
    if (!panelRailActive) {
      toggleCurrentSidePanel("panel");
    }
  }, [artifactFileTargets, hasArtifactTargets, openTab, panelRailActive, props.selectedSessionId, selectTab, sessionPanelState, setCurrentSidePanel, toggleCurrentSidePanel]);
  // A review tab is opened from the transcript's change card, and the rail owns
  // visibility — without this the tab lands in a hidden panel and "Review" looks
  // like it did nothing.
  useEffect(() => {
    if (panelRailActive) return;
    const active = sessionPanelState.tabs.find((tab) => tab.id === sessionPanelState.activeTabId);
    if (active?.type !== "changes") return;
    toggleCurrentSidePanel("panel");
  }, [panelRailActive, sessionPanelState.activeTabId, sessionPanelState.tabs, toggleCurrentSidePanel]);
  const openVoiceRailPane = useCallback(() => {
    toggleCurrentSidePanel("voice");
  }, [toggleCurrentSidePanel]);
  const removeAccessibleTarget = useCallback((target: OpenTarget) => {
    const nextHiddenIds = new Set(hiddenAccessibleTargetIds);
    nextHiddenIds.add(target.id);
    writeHiddenAccessibleTargetIds(props.selectedWorkspaceId, props.selectedSessionId, nextHiddenIds);
    setHiddenTargetRevision((value) => value + 1);
    if (props.selectedSessionId) {
      closeTab(props.selectedSessionId, target.id);
    }
  }, [closeTab, hiddenAccessibleTargetIds, props.selectedSessionId, props.selectedWorkspaceId]);
  useEffect(() => {
    const open = (event: Event) => {
      const requested = (event as CustomEvent<OpenTarget>).detail;
      const target = accessibleTargets.find((item) => item.id === requested?.id || item.value === requested?.value) ?? (
        requested?.kind && requested?.value ? requested : null
      );
      if (target) openTarget(target);
    };
    const hide = (event: Event) => {
      const requested = (event as CustomEvent<OpenTarget>).detail;
      const target = accessibleTargets.find((item) => item.id === requested?.id || item.value === requested?.value);
      if (target) removeAccessibleTarget(target);
    };
    window.addEventListener("sofia-open-accessible-target", open);
    window.addEventListener("sofia-hide-accessible-target", hide);
    return () => {
      window.removeEventListener("sofia-open-accessible-target", open);
      window.removeEventListener("sofia-hide-accessible-target", hide);
    };
  }, [accessibleTargets, openTarget, removeAccessibleTarget]);
  useEffect(() => {
    const handler = () => setCurrentSidePanel(null);
    window.addEventListener("sofia-close-right-pane", handler);
    return () => window.removeEventListener("sofia-close-right-pane", handler);
  }, [setCurrentSidePanel]);
  useEffect(() => {
    const refresh = () => setExtensionStateVersion((value) => value + 1);
    window.addEventListener(SOFIA_EXTENSION_STATE_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(SOFIA_EXTENSION_STATE_CHANGED, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  useEffect(() => {
    if (activeSidePanel === "voice" && !voiceExtensionEnabled) {
      setCurrentSidePanel(null);
    }
  }, [activeSidePanel, setCurrentSidePanel, voiceExtensionEnabled]);

  const openVoicePanelControlAction = useMemo<SofiaControlAction | null>(() => (
    voiceExtensionEnabled ? {
      id: "voice.panel.open",
      label: "Open Voice Mode",
      description: "Open the sticky Voice Mode right-side panel.",
      effects: { data: "none", ui: "layout", external: false },
      sideEffect: "none",
      execute: () => {
        setCurrentSidePanel("voice");
        return { open: true };
      },
    } : null
  ), [setCurrentSidePanel, voiceExtensionEnabled]);
  useControlAction(openVoicePanelControlAction);

  const closeVoicePanelControlAction = useMemo<SofiaControlAction | null>(() => (
    voiceExtensionEnabled && activeSidePanel === "voice" ? {
      id: "voice.panel.close",
      label: "Close Voice Mode",
      description: "Close the Voice Mode right-side panel.",
      effects: { data: "none", ui: "layout", external: false },
      sideEffect: "none",
      execute: () => {
        setCurrentSidePanel(null);
        return { open: false };
      },
    } : null
  ), [activeSidePanel, setCurrentSidePanel, voiceExtensionEnabled]);
  useControlAction(closeVoicePanelControlAction);
  const [showDelayedSessionLoadingState, setShowDelayedSessionLoadingState] = useState(false);

  const selectedSessionTitle = useMemo(
    () => sessionTitleForId(props.sidebar.workspaceSessionGroups, props.selectedSessionId),
    [props.selectedSessionId, props.sidebar.workspaceSessionGroups],
  );
  const workspaceName =
    props.selectedWorkspaceDisplay.displayName?.trim() ||
    props.selectedWorkspaceDisplay.name?.trim() ||
    t("session.workspace_fallback");
  useEffect(() => {
    if (pendingConversationHistoryNavigation) {
      if (
        pendingConversationHistoryNavigation.history.workspaceId === props.selectedWorkspaceId &&
        pendingConversationHistoryNavigation.targetSessionId === props.selectedSessionId
      ) {
        setConversationHistory(pendingConversationHistoryNavigation.history);
        // Restore the split layout recorded at this history step.
        const targetSplit = pendingConversationHistoryNavigation.targetSplitSessionId;
        if (targetSplit) {
          openWorkbenchTab({
            workspaceId: props.selectedWorkspaceId,
            sessionId: targetSplit,
            title: sessionTitleForId(props.sidebar.workspaceSessionGroups, targetSplit),
          });
        }
        setWorkbenchSplit(targetSplit);
        setPendingConversationHistoryNavigation(null);
        return;
      }
      if (
        pendingConversationHistoryNavigation.fromWorkspaceId === props.selectedWorkspaceId &&
        pendingConversationHistoryNavigation.fromSessionId === props.selectedSessionId
      ) {
        return;
      }
      setPendingConversationHistoryNavigation(null);
    }

    setConversationHistory((current) => syncConversationTabHistory(
      current,
      props.selectedWorkspaceId,
      props.selectedSessionId,
      splitSessionId,
    ));
  }, [
    openWorkbenchTab,
    pendingConversationHistoryNavigation,
    props.selectedSessionId,
    props.selectedWorkspaceId,
    props.sidebar.workspaceSessionGroups,
    setWorkbenchSplit,
    splitSessionId,
  ]);
  useEffect(() => {
    if (!pendingConversationHistoryNavigation) return undefined;
    const id = window.setTimeout(() => {
      setPendingConversationHistoryNavigation((current) => current === pendingConversationHistoryNavigation ? null : current);
    }, 5000);
    return () => window.clearTimeout(id);
  }, [pendingConversationHistoryNavigation]);
  useEffect(() => {
    const workspaceGroup = props.sidebar.workspaceSessionGroups.find(
      (group) => group.workspace.id === props.selectedWorkspaceId,
    );
    syncWorkbench({
      workspaceId: props.selectedWorkspaceId,
      workspaceTitle: workspaceName,
      primarySessionId: props.selectedSessionId,
      sessionsKnown: workspaceGroup?.status === "ready",
      sessions: (workspaceGroup?.sessions ?? []).map((session) => ({
        workspaceId: props.selectedWorkspaceId,
        sessionId: session.id,
        title: getDisplaySessionTitle(session.title),
      })),
    });
  }, [
    props.selectedSessionId,
    props.selectedWorkspaceId,
    props.sidebar.workspaceSessionGroups,
    syncWorkbench,
    workspaceName,
  ]);
  useEffect(() => {
    props.onSessionTabsChange?.(sessionTabs);
  }, [sessionTabs, props.onSessionTabsChange]);
  const sessionActionTitle = useMemo(
    () => sessionTitleForId(props.sidebar.workspaceSessionGroups, sessionActionId),
    [props.sidebar.workspaceSessionGroups, sessionActionId],
  );
  const providerCount = props.hasUsableModel ? 1 : props.providerConnectedIds.length;
  const messageCountVisible = props.selectedSessionId ? 1 : 0;
  const hasMainContentTakeover = Boolean(props.mainContentTakeover);
  const showWorkspaceSetupEmptyState = props.workspaces.length === 0 && !props.selectedSessionId;
  const showStartupSkeleton =
    !bootOverlayVisible &&
    !props.primarySlot &&
    !hasMainContentTakeover &&
    !props.selectedSessionId &&
    !props.clientConnected &&
    props.startupPhase !== "sessionIndexReady" &&
    props.startupPhase !== "firstSessionReady" &&
    props.startupPhase !== "ready";
  // Derive the main-pane error from the same data the sidebar uses so the two
  // panes can never disagree. We check (in priority order):
  // 1. selectedWorkspaceError (errorsByWorkspaceId[selectedWorkspaceId])
  // 2. workspaceConnectionStateById[selectedWorkspaceId].message (covers test/recover paths)
  // 3. group.error from workspaceSessionGroups (the same source the sidebar reads)
  const selectedWorkspaceConnectionMessage = (() => {
    const state = props.sidebar.workspaceConnectionStateById[props.selectedWorkspaceId];
    if (state?.status === "error") return state.message?.trim() ?? "";
    return "";
  })();
  const selectedWorkspaceGroupError = (() => {
    const group = props.sidebar.workspaceSessionGroups.find(
      (item) => item.workspace.id === props.selectedWorkspaceId,
    );
    return group?.error?.trim() ?? "";
  })();
  const selectedWorkspaceErrorMessage =
    props.selectedWorkspaceError?.trim() ||
    selectedWorkspaceConnectionMessage ||
    selectedWorkspaceGroupError ||
    "";
  const showSelectedWorkspaceError = Boolean(selectedWorkspaceErrorMessage);
  const selectedWorkspaceErrorTitle =
    props.selectedWorkspaceDisplay.workspaceType === "remote"
      ? "Remote workspace unavailable"
      : "Engine unavailable";

  const reactSessionBaseUrl = props.engineBaseUrl?.trim() ?? "";
  const reactSessionToken =
    props.sofiaServerToken?.trim() ||
    props.sofiaServerClient?.token?.trim() ||
    "";
  const canRenderReactSurface = Boolean(
    props.selectedSessionId &&
      props.runtimeWorkspaceId &&
      props.sofiaServerClient &&
      reactSessionBaseUrl &&
      reactSessionToken &&
      props.surface,
  );
  const canRenderSplitSurface = Boolean(!isMobile && canRenderReactSurface && splitSessionId && splitSessionId !== props.selectedSessionId);
  // Route-level refreshes must only gate the very first paint of a session.
  // Once the surface can mount it owns its own data stream, so replacing a
  // rendered chat with a loading pane (and leaving it there when a refresh
  // hangs) is never correct.
  const showSessionLoadingState =
    !bootOverlayVisible &&
    !props.primarySlot &&
    Boolean(props.selectedSessionId) &&
    props.sessionLoadingById(props.selectedSessionId) &&
    !hasMainContentTakeover &&
    !showWorkspaceSetupEmptyState &&
    !canRenderReactSurface;
  const selectedWorkspaceIsRemote = props.workspaces.some(
    (workspace) => workspace.id === props.selectedWorkspaceId && workspace.workspaceType === "remote",
  );
  const findButtonSessionId = props.selectedSessionId;
  const canGoBackInConversationHistory = !pendingConversationHistoryNavigation && canNavigateSelectedConversationHistory(
    conversationHistory,
    props.selectedWorkspaceId,
    props.selectedSessionId,
    "back",
  );
  const canGoForwardInConversationHistory = !pendingConversationHistoryNavigation && canNavigateSelectedConversationHistory(
    conversationHistory,
    props.selectedWorkspaceId,
    props.selectedSessionId,
    "forward",
  );

  const openSessionTab = useCallback((workspaceId: string, sessionId: string) => {
    openWorkbenchTab({
      workspaceId,
      sessionId,
      title: sessionTitleForId(props.sidebar.workspaceSessionGroups, sessionId),
    });
    focusWorkbenchPane("primary");
    props.sidebar.onOpenSession(workspaceId, sessionId);
  }, [focusWorkbenchPane, openWorkbenchTab, props.sidebar]);

  const focusedSessionId = canRenderSplitSurface && activeWorkbenchPane === "secondary" ? splitSessionId : props.selectedSessionId;
  const splitTodos = useQueryCacheState<TodoItem[]>(
    useMemo(() => splitSessionId ? todoKey(props.selectedWorkspaceId, splitSessionId) : null, [props.selectedWorkspaceId, splitSessionId]),
    EMPTY_TODOS,
  );
  /** Tasks of this project not already on screen, open tabs first. */
  const splitChoices = useMemo(() => {
    const sessions = props.sidebar.workspaceSessionGroups.find((group) => group.workspace.id === props.selectedWorkspaceId)?.sessions ?? [];
    const open = new Set(sessionTabs.map((tab) => tab.sessionId));
    return sessions
      .filter((session) => session.id !== props.selectedSessionId && session.id !== splitSessionId && !session.parentID)
      .sort((left, right) => Number(open.has(right.id)) - Number(open.has(left.id)))
      .slice(0, 30)
      .map((session) => ({ id: session.id, title: sessionTitleForId(props.sidebar.workspaceSessionGroups, session.id) }));
  }, [props.selectedSessionId, props.selectedWorkspaceId, props.sidebar.workspaceSessionGroups, sessionTabs, splitSessionId]);
  const openInSplit = useCallback((sessionId: string) => {
    openWorkbenchTab({ workspaceId: props.selectedWorkspaceId, sessionId, title: sessionTitleForId(props.sidebar.workspaceSessionGroups, sessionId) });
    setWorkbenchSplit(sessionId);
    // Two chats and a side panel only fit a wide window; the panel is one click away.
    if (window.innerWidth < 1500) setCurrentSidePanel(null);
  }, [openWorkbenchTab, props.selectedWorkspaceId, props.sidebar.workspaceSessionGroups, setCurrentSidePanel, setWorkbenchSplit]);
  const toggleSplit = () => {
    if (canRenderSplitSurface) setWorkbenchSplit(null);
    else if (splitChoices[0]) openInSplit(splitChoices[0].id);
  };
  const openOutputsPane = () => {
    if (!props.selectedSessionId) return;
    const id = `summary:${props.selectedSessionId}`;
    openTab(props.selectedSessionId, { id, type: "start", label: "Outputs and Sources" });
    selectTab(props.selectedSessionId, id);
    setCurrentSidePanel("panel");
  };

  // One terminal pane, in the side panel or under the chat as the user prefers.
  const terminalWorkspaceId = props.runtimeWorkspaceId ?? props.selectedWorkspaceId;
  const terminalPlacement = useTerminalStore((state) => state.placement);
  const terminalBottomOpen = useTerminalStore((state) => state.bottomOpen);
  const terminalAtBottom = terminalPlacement === "bottom" && terminalBottomOpen && !isMobile && Boolean(terminalWorkspaceId);
  const terminalInPanel = panelRailActive && activePanelTab?.type === "terminal";
  const terminalVisible = terminalPlacement === "bottom" ? terminalAtBottom : terminalInPanel;
  const terminalTabId = `terminal:${sidePanelSessionKey}`;
  const showTerminal = (placement: TerminalPlacement) => {
    if (placement === "bottom") {
      useTerminalStore.getState().setBottomOpen(true);
      return;
    }
    openTab(sidePanelSessionKey, { id: terminalTabId, type: "terminal", label: "Terminal" });
    selectTab(sidePanelSessionKey, terminalTabId);
    setCurrentSidePanel("panel");
  };
  const toggleTerminal = () => {
    if (!terminalVisible) showTerminal(terminalPlacement);
    else if (terminalPlacement === "bottom") useTerminalStore.getState().setBottomOpen(false);
    else closeRightPane();
  };
  const moveTerminal = (placement: TerminalPlacement) => {
    useTerminalStore.getState().setPlacement(placement);
    if (placement === "bottom") {
      usePanelTabStore.getState().closeTab(sidePanelSessionKey, terminalTabId);
      if (sessionPanelState.tabs.length <= 1) closeRightPane();
    } else {
      useTerminalStore.getState().setBottomOpen(false);
    }
    showTerminal(placement);
  };
  const handleTerminalRequest = useEffectEvent((event: Event) => {
    if (!(event instanceof CustomEvent) || !terminalWorkspaceId || !platform.capabilities.terminal) return;
    const request = event.detail as TerminalRequest;
    if (request.type === "toggle") {
      toggleTerminal();
      return;
    }
    const project = { workspaceId: terminalWorkspaceId, cwd: props.selectedWorkspaceRoot };
    if (!selectedWorkspaceIsRemote) {
      if (request.type === "run") void runInTerminal({ ...project, command: request.command });
      else openTerminal(project);
    }
    if (!terminalVisible) showTerminal(terminalPlacement);
  });
  const handleSplitShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "\\" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || isMobile) return;
    // Ctrl-\\ quits a program in a terminal.
    if (event.ctrlKey && event.target instanceof Element && event.target.closest("[data-terminal-screen]")) return;
    event.preventDefault();
    toggleSplit();
  });
  useEffect(() => {
    window.addEventListener(TERMINAL_EVENT, handleTerminalRequest);
    window.addEventListener("keydown", handleSplitShortcut);
    return () => {
      window.removeEventListener(TERMINAL_EVENT, handleTerminalRequest);
      window.removeEventListener("keydown", handleSplitShortcut);
    };
  }, []);

  const focusWorkbenchSessionControlAction = useMemo<SofiaControlAction>(() => ({
    id: "workbench.session.focus",
    label: "Focus an open session",
    description: "Focus a session already visible in either split-screen pane, or reuse its existing tab without opening a duplicate.",
    effects: { data: "none", ui: "navigate", external: false },
    sideEffect: "navigation",
    requiresArgs: true,
    args: [{
      name: "sessionId",
      type: "string",
      required: true,
      description: "Session id from the Sofia context resources or conversation tabs.",
    }],
    execute: (args) => {
      if (!args || typeof args !== "object" || !("sessionId" in args) || typeof args.sessionId !== "string") {
        return { ok: false, error: "sessionId is required" };
      }
      const sessionId = args.sessionId.trim();
      if (!sessionId) return { ok: false, error: "sessionId is required" };
      if (sessionId === props.selectedSessionId) {
        focusWorkbenchPane("primary");
        return { ok: true, sessionId, reused: "primary-pane" };
      }
      if (sessionId === splitSessionId) {
        focusWorkbenchPane("secondary");
        return { ok: true, sessionId, reused: "secondary-pane" };
      }
      const tab = sessionTabs.find((entry) => entry.sessionId === sessionId);
      if (tab) {
        focusWorkbenchPane("primary");
        props.sidebar.onOpenSession(tab.workspaceId, tab.sessionId);
        return { ok: true, sessionId, reused: "tab" };
      }
      const workspace = props.sidebar.workspaceSessionGroups.find((group) => (
        group.sessions.some((session) => session.id === sessionId)
      ));
      if (!workspace) return { ok: false, error: `Session is unavailable: ${sessionId}` };
      openSessionTab(workspace.workspace.id, sessionId);
      return { ok: true, sessionId, reused: "new-tab" };
    },
  }), [
    focusWorkbenchPane,
    openSessionTab,
    props.selectedSessionId,
    props.sidebar,
    sessionTabs,
    splitSessionId,
  ]);
  useControlAction(focusWorkbenchSessionControlAction);

  const navigateConversationHistory = useCallback((direction: ConversationHistoryDirection) => {
    if (!canNavigateSelectedConversationHistory(
      conversationHistory,
      props.selectedWorkspaceId,
      props.selectedSessionId,
      direction,
    )) return;
    const next = navigateConversationTabHistory(conversationHistory, direction);
    if (!next.entry) return;
    setPendingConversationHistoryNavigation({
      history: next.history,
      fromWorkspaceId: props.selectedWorkspaceId,
      fromSessionId: props.selectedSessionId,
      targetSessionId: next.entry.sessionId,
      targetSplitSessionId: next.entry.splitSessionId,
    });
    props.sidebar.onOpenSession(next.history.workspaceId, next.entry.sessionId);
  }, [conversationHistory, props.selectedSessionId, props.selectedWorkspaceId, props.sidebar]);

  useEffect(() => {
    if (!showSessionLoadingState) {
      setShowDelayedSessionLoadingState(false);
      return;
    }
    const id = window.setTimeout(() => {
      setShowDelayedSessionLoadingState(true);
    }, 1000);
    return () => window.clearTimeout(id);
  }, [showSessionLoadingState]);

  useEffect(() => {
    setRenameOpen(false);
    setDeleteOpen(false);
    setRenameBusy(false);
    setDeleteBusy(false);
    setSessionActionId(null);
  }, [props.selectedSessionId]);

  const openRenameModal = (sessionId: string) => {
    if (!props.onRenameSession) return;
    setSessionActionId(sessionId);
    setRenameTitle(sessionTitleForId(props.sidebar.workspaceSessionGroups, sessionId));
    setRenameOpen(true);
  };

  const submitRename = async () => {
    const sessionId = sessionActionId;
    const nextTitle = renameTitle.trim();
    if (!sessionId || !props.onRenameSession || !nextTitle || nextTitle === sessionActionTitle.trim()) return;
    setRenameBusy(true);
    try {
      await props.onRenameSession(sessionId, nextTitle);
      setRenameOpen(false);
    } finally {
      setRenameBusy(false);
    }
  };

  const confirmDelete = async () => {
    const sessionId = sessionActionId;
    if (!sessionId || !props.onDeleteSession) return;
    setDeleteBusy(true);
    try {
      await props.onDeleteSession(sessionId);
      setDeleteOpen(false);
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div 
    className="flex h-full min-h-0 flex-col studio-shell text-dls-text max-lg:pt-[env(safe-area-inset-top)]"
    >
      <SidebarProvider
        open={sidebarOpen}
        onOpenChange={setSidebarOpen}
        className={cn(
          "relative min-h-0 flex-1 mac:bg-transparent",
          leftSidebarResizing &&
            "**:data-[slot=sidebar-container]:transition-none **:data-[slot=sidebar-gap]:transition-none",
          !shellConfig.sidebar && "**:data-[slot=sidebar-container]:hidden **:data-[slot=sidebar-gap]:hidden",
        )}
        style={sidebarProviderStyle}
      >
        <AppSidebar
          sessionNumberShortcuts={props.sessionNumberShortcuts}
          workspaceSessionGroups={props.sidebar.workspaceSessionGroups}
          selectedWorkspaceId={props.sidebar.selectedWorkspaceId}
          developerMode={props.sidebar.developerMode}
          selectedSessionId={focusedSessionId ?? props.sidebar.selectedSessionId}
          showSessionActions={Boolean(props.onRenameSession || props.onDeleteSession || props.onArchiveSession)}
          sessionStatusById={props.sidebar.sessionStatusById}
          connectingWorkspaceId={props.sidebar.connectingWorkspaceId}
          workspaceConnectionStateById={props.sidebar.workspaceConnectionStateById}
          newTaskDisabled={props.sidebar.newTaskDisabled}
          onSelectWorkspace={props.sidebar.onSelectWorkspace}
          onOpenSession={openSessionTab}
          onPrefetchSession={props.sidebar.onPrefetchSession}
          onCreateTaskInWorkspace={props.sidebar.onCreateTaskInWorkspace}
          onOpenRenameSession={props.onRenameSession ? openRenameModal : undefined}
          onOpenDeleteSession={props.onDeleteSession ? (sessionId) => {
            setSessionActionId(sessionId);
            setDeleteOpen(true);
          } : undefined}
          onArchiveSession={props.onArchiveSession ? (sessionId, archived) => {
            void props.onArchiveSession?.(sessionId, archived);
          } : undefined}
          onOpenCreateGroupModal={(workspaceId) => {
            setCreateGroupWorkspaceId(workspaceId);
            setCreateGroupLabel("");
            setCreateGroupOpen(true);
          }}
          onOpenRenameWorkspace={props.sidebar.onOpenRenameWorkspace}
          onShareWorkspace={props.sidebar.onShareWorkspace}
          onRevealWorkspace={props.sidebar.onRevealWorkspace}
          onRecoverWorkspace={props.sidebar.onRecoverWorkspace}
          onTestWorkspaceConnection={props.sidebar.onTestWorkspaceConnection}
          onEditWorkspaceConnection={props.sidebar.onEditWorkspaceConnection}
          onForgetWorkspace={props.sidebar.onForgetWorkspace}
          onOpenCreateWorkspace={props.sidebar.onOpenCreateWorkspace}
          onOpenSessionSearch={props.sidebar.onOpenSessionSearch}
          automationsActive={props.sidebar.automationsActive}
          automationsNeedAttention={props.sidebar.automationsNeedAttention}
          onOpenAutomations={props.sidebar.onOpenAutomations}
          conversationHistory={{
            canGoBack: canGoBackInConversationHistory,
            canGoForward: canGoForwardInConversationHistory,
            onNavigate: navigateConversationHistory,
          }}
          onReorderWorkspaces={props.sidebar.onReorderWorkspaces}
          onStartResize={startLeftSidebarResize}
          onOpenAccountSettings={props.onOpenSettings}
          onOpenExtensions={props.onOpenExtensions}
          extensionsActive={props.extensionsActive}
          status={{
            clientConnected: props.clientConnected,
            sofiaServerStatus: props.sofiaServerStatus,
            developerMode: props.developerMode,
            showConnectionStatus: Boolean(props.selectedWorkspaceId),
            providerConnectedIds: props.providerConnectedIds,
            mcpConnectedCount: props.mcpConnectedCount,
            loading: props.statusBar?.loading ?? false,
            showSettingsButton: props.statusBar?.showSettingsButton,
            reloadBusy: props.statusBar?.reloadBusy,
            reloadError: props.statusBar?.reloadError,
            sofiaConnectState: props.statusBar?.sofiaConnectState,
            onSendFeedback: props.onSendFeedback,
          }}
        />
        <SidebarInset className="min-h-0 overflow-hidden bg-transparent mac:[&_header]:transition-[padding-left] mac:[&_header]:duration-200 mac:[&_header]:ease-linear mac:peer-data-[state=collapsed]:[&_header]:pl-34 mac:max-md:[&_header]:pl-34"
        >
          <div className="flex min-h-0 flex-1 max-lg:p-0 lg:py-1.5 lg:pl-0">
          <ResizablePanelGroup
            elementRef={browserPanelGroupRef}
            orientation="horizontal"
            className="min-h-0 flex-1 max-lg:rounded-none lg:rounded-[11px]"
          >
            <ResizablePanel minSize={isMobile ? "0px" : canRenderSplitSurface ? "641px" : "360px"} className="min-w-0">
              <main className={cn("relative flex h-full min-w-0 flex-col overflow-hidden max-lg:rounded-none max-lg:border-0", WORKSPACE_PANEL_FRAME, sidePanelOpen && !isMobile ? "lg:rounded-l-[11px]" : "lg:rounded-[11px]")}>
          <header className="sofia-task-header z-10 flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border px-3 max-lg:h-12 lg:pl-[18px] lg:pr-2 mac:titlebar-drag @container/titlebar">
            <div className="flex min-w-0 items-center gap-3">
              {shellConfig.sidebar ? <SidebarTrigger className="mac:hidden" /> : null}
              <h1 className="truncate text-[13px] font-medium text-dls-text">
                {props.primaryTitle
                  ? props.primaryTitle
                  : props.mainContentTitle
                  ? props.mainContentTitle
                  : showWorkspaceSetupEmptyState
                  ? t("session.create_or_connect_workspace")
                  : canRenderSplitSurface
                  ? props.selectedWorkspaceDisplay.displayName || props.selectedWorkspaceDisplay.name || t("session_management.split_view")
                  : selectedSessionTitle || t("session.default_title")}
              </h1>
              {props.selectedSessionId && !props.primarySlot && !hasMainContentTakeover && !canRenderSplitSurface ? <><TaskBranch key={props.selectedSessionId} sessionId={props.selectedSessionId} /><TaskPullRequest sessionId={props.selectedSessionId} /></> : null}
              {props.busyHint ? (
                <span className="hidden text-[12px] text-dls-secondary lg:inline">
                  {props.busyHint}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-0.5 text-gray-10 mac:titlebar-no-drag">
              {props.selectedSessionId && !props.primarySlot && !hasMainContentTakeover && !canRenderSplitSurface ? (
                <PlanProgress sessionId={props.selectedSessionId} todos={props.todos ?? []} />
              ) : null}
              {showCloudSignIn ? (
                <Button variant="ghost" size="sm" className="hidden text-studio-muted lg:inline-flex" onClick={openCloudSignIn} title={t("den.signin_title")} aria-label={t("den.signin_title")}>
                  <Cloud className="size-3.5" />
                  <span>{t("den.signin_button")}</span>
                </Button>
              ) : null}
              {isElectronRuntime() ? (
                <HeaderButton label="Browser" pressed={panelRailActive && hasBrowserTabs} onClick={openBrowserRailPane}><Globe /></HeaderButton>
              ) : null}
              {platform.capabilities.terminal && terminalWorkspaceId ? (
                <HeaderButton label="Terminal" hint="Terminal (⌘J)" pressed={terminalVisible} onClick={() => toggleTerminal()}><SquareTerminal /></HeaderButton>
              ) : null}
              <HeaderButton
                label={sidePanelOpen ? "Close side panel" : "Open side panel"}
                pressed={sidePanelOpen}
                badge={sidePanelOpen ? 0 : artifactTargetCount}
                onClick={() => { if (sidePanelOpen) closeRightPane(); else openGeneralSidePanel(); }}
              ><PanelRight /></HeaderButton>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="text-studio-muted" aria-label="More actions"><MoreHorizontal className="size-4" /></Button>} />
                <DropdownMenuContent align="end" className="w-60">
                  {!props.primarySlot && findButtonSessionId && !hasMainContentTakeover ? (
                    <DropdownMenuItem aria-label="Find in conversation" onClick={() => useSessionFindStore.getState().openFind({ sessionId: findButtonSessionId })}>
                      <TextSearch className="size-4" />
                      Find in conversation
                      <span className="ms-auto text-xs text-studio-faint">⌘F</span>
                    </DropdownMenuItem>
                  ) : null}
                  {!isMobile && canRenderReactSurface && (canRenderSplitSurface || splitChoices.length > 0) ? (
                    <DropdownMenuItem onClick={toggleSplit}>
                      <Columns2 className="size-4" />
                      {t(canRenderSplitSurface ? "session_management.close_split_view" : "session_management.split_view")}
                      <span className="ms-auto text-xs text-studio-faint">⌘\</span>
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  {props.selectedSessionId ? (
                    <DropdownMenuItem aria-label="Outputs and Sources" onClick={openOutputsPane}>
                      <PanelRight className="size-4" />
                      Outputs and Sources
                    </DropdownMenuItem>
                  ) : null}
                  {props.selectedSessionId && !hasMainContentTakeover ? (
                    <DropdownMenuItem className="max-lg:hidden" onClick={toggleSummary}>
                      <ListFilter className="size-4" />
                      {summaryVisible ? "Hide summary beside chat" : "Show summary beside chat"}
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem aria-label={`Artifacts (${artifactTargetCount})`} onClick={openArtifactRailPane}>
                    <FileText className="size-4" />
                    Artifacts{artifactTargetCount > 0 ? ` (${artifactTargetCount})` : ""}
                  </DropdownMenuItem>
                  {voiceExtensionEnabled ? (
                    <DropdownMenuItem aria-label="Voice Mode" onClick={openVoiceRailPane}>
                      <Mic2 className="size-4" />
                      Voice Mode
                    </DropdownMenuItem>
                  ) : null}
                  {showCloudSignIn ? (
                    <DropdownMenuItem className="lg:hidden" onClick={openCloudSignIn}>
                      <Cloud className="size-4" />
                      {t("den.signin_button")}
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1 overflow-hidden">
            <ResizablePanel minSize="180px" className="min-h-0">
            <div className="relative h-full min-w-0 overflow-hidden bg-dls-canvas">
              {props.primarySlot ? (
                <div className="h-full overflow-y-auto" data-workspace-primary-slot>
                  {props.primarySlot}
                </div>
              ) : null}
              {hasMainContentTakeover ? props.mainContentTakeover : null}
              {showStartupSkeleton ? (
                <div className="px-6 py-14" role="status" aria-live="polite">
                  <div className="mx-auto max-w-2xl space-y-6">
                    <div className="space-y-2">
                      <div className="h-4 w-32 animate-pulse rounded-full bg-dls-hover/80" />
                      <div className="h-3 w-64 animate-pulse rounded-full bg-dls-hover/60" />
                    </div>
                    <div className="space-y-3">
                      {STARTUP_SKELETON_ROWS.map((row) => (
                        <div key={row.id} className="rounded-2xl border border-dls-border bg-dls-hover/40 p-4">
                          <div
                            className="mb-3 h-3 animate-pulse rounded-full bg-dls-hover/80"
                            style={{ width: row.titleWidth }}
                          />
                          <div className="space-y-2">
                            <div className="h-2.5 animate-pulse rounded-full bg-dls-hover/70" />
                            <div
                              className="h-2.5 animate-pulse rounded-full bg-dls-hover/60"
                              style={{ width: row.bodyWidth }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {!hasMainContentTakeover && showDelayedSessionLoadingState ? (
                selectedWorkspaceIsRemote ? (
                  // Cloud workers sync over the network all the time; the full
                  // loading pane reads as "something is wrong". Keep it to a
                  // quiet text shimmer.
                  <div className="px-6 py-16 text-center" role="status" aria-live="polite">
                    <span className="ow-text-shimmer text-[12px] leading-5">
                      {t("session.loading_detail")}
                    </span>
                  </div>
                ) : (
                  <div className="px-6 py-16">
                    <div
                      className="mx-auto flex max-w-[320px] flex-col items-center gap-3 text-center"
                      role="status"
                      aria-live="polite"
                    >
                      <OwDotTicker size="md" />
                      <div className="text-[12px] leading-5 text-dls-secondary">
                        {t("session.loading_detail")}
                      </div>
                    </div>
                  </div>
                )
              ) : null}

              {!props.primarySlot && !hasMainContentTakeover && !showDelayedSessionLoadingState && canRenderReactSurface ? (
                <div className="flex h-full min-h-0 flex-col">
                  <ResizablePanelGroup
                    orientation="horizontal"
                    className="min-h-0 flex-1"
                  >
                    <ResizablePanel
                      id="workbench-primary"
                      minSize={isMobile ? "0px" : "320px"}
                      className="min-h-0 min-w-0"
                      data-workbench-pane="primary"
                      data-workbench-pane-focused={activeWorkbenchPane === "primary" ? "true" : undefined}
                      onPointerDown={() => focusWorkbenchPane("primary")}
                      onFocusCapture={() => focusWorkbenchPane("primary")}
                    >
                      <div className="flex h-full min-h-0 flex-col">
                      {canRenderSplitSurface ? (
                        <SplitPaneHeader
                          sessionId={props.selectedSessionId!}
                          title={selectedSessionTitle || t("session.default_title")}
                          focused={activeWorkbenchPane === "primary"}
                          choices={splitChoices}
                          onChoose={(sessionId) => openSessionTab(props.selectedWorkspaceId, sessionId)}
                          onMaximize={() => setWorkbenchSplit(null)}
                          onClose={() => { const other = splitSessionId!; setWorkbenchSplit(null); openSessionTab(props.selectedWorkspaceId, other); }}
                        />
                      ) : null}
                      <div className="flex min-h-0 flex-1">
                      <div className="relative min-w-0 flex-1">
                      <SessionSurface
                        // Spread `surface` first so the explicit per-workspace
                        // routing props below CAN'T be silently overridden by
                        // anything that leaks into `surface`. SessionSurface's
                        // server target (client/workspaceId/sessionId/engineBaseUrl/sofiaToken)
                        // must come from the resolved workspace endpoint passed by
                        // SessionRoute, not from anything in `surface`.
                        {...props.surface!}
                        newTaskComposer={props.newTaskComposer}
                        client={props.sofiaServerClient!}
                        environmentClient={props.environmentClient}
                        workspaceId={props.runtimeWorkspaceId!}
                        sessionId={props.selectedSessionId!}
                        isControlTarget={activeWorkbenchPane === "primary"}
                        engineBaseUrl={reactSessionBaseUrl}
                        sofiaToken={reactSessionToken}
                        todos={props.todos}
                        planInHeader={!canRenderSplitSurface}
                        activePermission={props.activePermission}
                        permissionReplyBusy={props.permissionReplyBusy}
                        respondPermission={props.respondPermission}
                        activeQuestion={props.activeQuestion}
                        questionReplyBusy={props.questionReplyBusy}
                        respondQuestion={props.respondQuestion}
                        safeStringify={props.safeStringify}
                        onOpenTarget={openTarget}
                        onStartNewChat={() => props.sidebar.onCreateTaskInWorkspace(props.runtimeWorkspaceId!)}
                      />
                      <TaskDropZones
                        client={props.sofiaServerClient!}
                        sessionId={props.selectedSessionId!}
                        workspaceId={props.selectedWorkspaceId}
                        onOpenBeside={isMobile || canRenderSplitSurface ? undefined : openInSplit}
                      />
                      </div>
                      {showSessionSummary && !canRenderSplitSurface ? <aside data-floating-session-summary="" className="max-h-full w-[340px] shrink-0 self-start overflow-y-auto">
                        <SessionResourcesPanel key={props.selectedSessionId} sessionId={props.selectedSessionId!}
                          onOpenFile={(path)=>{openTab(props.selectedSessionId!,{id:`workspace-files:${props.selectedSessionId}`,type:'files',label:'Files',path});setCurrentSidePanel('panel');}}
                          onOpenUrl={(url)=>openTarget({id:`url:${url}`,kind:'url',value:url,name:url,preview:'browser',confidence:1,reason:'source'})}
                          onReveal={openGeneralSidePanel} />
                      </aside>:null}
                      </div>
                      </div>
                    </ResizablePanel>
                    {canRenderSplitSurface ? (
                      <>
                        <ResizableHandle />
                        <ResizablePanel
                          id="workbench-secondary"
                          minSize="320px"
                          className="min-h-0 min-w-0"
                          data-workbench-pane="secondary"
                          data-workbench-pane-focused={activeWorkbenchPane === "secondary" ? "true" : undefined}
                          onPointerDown={() => focusWorkbenchPane("secondary")}
                          onFocusCapture={() => focusWorkbenchPane("secondary")}
                        >
                          <div className="flex h-full min-h-0 flex-col">
                          <SplitPaneHeader
                            sessionId={splitSessionId!}
                            title={sessionTitleForId(props.sidebar.workspaceSessionGroups, splitSessionId!)}
                            focused={activeWorkbenchPane === "secondary"}
                            choices={splitChoices}
                            onChoose={openInSplit}
                            onMaximize={() => { const own = splitSessionId!; setWorkbenchSplit(null); openSessionTab(props.selectedWorkspaceId, own); }}
                            onClose={() => setWorkbenchSplit(null)}
                          />
                          <div className="relative min-h-0 flex-1">
                          <SessionSurface
                            key={splitSessionId!}
                            {...props.surface!}
                            client={props.sofiaServerClient!}
                            environmentClient={props.environmentClient}
                            workspaceId={props.runtimeWorkspaceId!}
                            sessionId={splitSessionId!}
                            isControlTarget={activeWorkbenchPane === "secondary"}
                            engineBaseUrl={reactSessionBaseUrl}
                            sofiaToken={reactSessionToken}
                            todos={splitTodos}
                            // One side panel serves both halves, so what either opens shows up in it.
                            onOpenTarget={(target, options) => openTarget(target, options, props.selectedSessionId ?? undefined)}
                          />
                          <TaskDropZones client={props.sofiaServerClient!} sessionId={splitSessionId!} workspaceId={props.selectedWorkspaceId} />
                          </div>
                          </div>
                        </ResizablePanel>
                      </>
                    ) : null}
                  </ResizablePanelGroup>
                </div>
              ) : null}

              {!props.primarySlot && !hasMainContentTakeover && !showDelayedSessionLoadingState && !canRenderReactSurface && !showStartupSkeleton ? (
                <div className={`mx-auto max-w-[800px] px-6 ${showWorkspaceSetupEmptyState ? "pt-20" : "pt-10"}`}>
                  {props.notFoundMessage ? (
                    <div className="px-6 py-16 text-center">
                      <div className="mx-auto max-w-md rounded-2xl border border-dls-border bg-dls-card px-5 py-6 shadow-[var(--dls-card-shadow)]">
                        <h3 className="text-base font-medium text-dls-text">Workspace or session not found</h3>
                        <p className="mt-2 text-sm leading-6 text-dls-secondary">{props.notFoundMessage}</p>
                      </div>
                    </div>
                  ) : showWorkspaceSetupEmptyState ? (
                    // Chat-first: no workspace yet — the composer creates a
                    // default chat workspace instead of asking where to put it.
                    <SessionEmptyHero
                      providerCount={providerCount}
                      busy={props.chatFirstBusy}
                      onRunTask={(prompt, attachments) => props.onChatFirstTask?.(prompt, attachments)}
                      onOpenProviderAuth={props.onOpenProviderAuth}
                      composer={props.newTaskComposer}
                    />
                  ) : showSelectedWorkspaceError ? (
                    <div className="px-6 py-16">
                      <div className="mx-auto max-w-lg rounded-2xl border border-red-7/35 bg-red-1/40 p-5 text-left shadow-[var(--dls-card-shadow)]">
                        <div className="text-sm font-medium text-red-11">{selectedWorkspaceErrorTitle}</div>
                        <p className="mt-2 whitespace-pre-wrap wrap-anywhere text-sm leading-6 text-red-11/90">
                          {selectedWorkspaceErrorMessage}
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => props.sidebar.onCreateTaskInWorkspace(props.selectedWorkspaceId)}
                          >
                            Retry
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void Promise.resolve(props.sidebar.onTestWorkspaceConnection(props.selectedWorkspaceId))}
                          >
                            {t("workspace_list.test_connection")}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => props.sidebar.onEditWorkspaceConnection(props.selectedWorkspaceId)}
                          >
                            {t("workspace_list.edit_connection")}
                          </Button>
                          {props.sidebar.workspaceConnectionStateById[props.selectedWorkspaceId]?.status === "error" ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void Promise.resolve(props.sidebar.onRecoverWorkspace(props.selectedWorkspaceId))}
                            >
                              {t("workspace_list.recover")}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : props.selectedSessionId ? (
                    <div className="px-6 py-16 text-center text-sm text-dls-secondary">
                      {t("session.loading_detail")}
                    </div>
                  ) : (
                    <div className="flex flex-1 items-center justify-center py-16">
                      <SessionEmptyHero
                        providerCount={providerCount}
                        onRunTask={(prompt, attachments) =>
                          props.sidebar.onCreateTaskWithPrompt?.(props.selectedWorkspaceId, prompt, attachments)
                        }
                        onOpenProviderAuth={props.onOpenProviderAuth}
                        composer={props.newTaskComposer}
                      />
                    </div>
                  )}
                </div>
              ) : null}
            </div>
            </ResizablePanel>
            {terminalAtBottom ? (
              <>
                <ResizableHandle />
                <ResizablePanel defaultSize="280px" minSize="160px" maxSize="55%" className="min-h-0">
                  <TerminalPane
                    key={terminalWorkspaceId}
                    workspaceId={terminalWorkspaceId}
                    workspaceRoot={props.selectedWorkspaceRoot}
                    isRemoteWorkspace={selectedWorkspaceIsRemote}
                    sessionId={focusedSessionId}
                    client={props.sofiaServerClient}
                    placement="bottom"
                    onMove={moveTerminal}
                    onClose={() => useTerminalStore.getState().setBottomOpen(false)}
                    onOpenUrl={(url) => openTarget({ id: `url:${url}`, kind: "url", value: url, name: url, preview: "browser", confidence: 1, reason: "terminal" })}
                  />
                </ResizablePanel>
              </>
            ) : null}
          </ResizablePanelGroup>

              {browserPresentationMode === "peek" && peekBrowserTab ? (
                <BrowserPeek
                  tab={peekBrowserTab}
                  onExpand={openBrowserRailPane}
                  onHide={() => dispatchBrowserPresentation({ type: "user-hide-peek" })}
                />
              ) : null}
              <ComputerPeek sessionId={props.selectedSessionId} runStartedAt={computerUseRunStartedAt} active={computerPreviewActive} completedAt={computerPreviewCompletedAt}
                visible={browserPresentationMode !== "peek" && !isMobile} />
              </main>
            </ResizablePanel>
              {sidePanelOpen && !isMobile ? (
              <>
                <ResizableHandle
                  data-testid="browser-panel-divider"
                  className="hidden bg-transparent transition-colors hover:bg-foreground/20 active:bg-primary/40 lg:flex lg:cursor-col-resize"
                  onPointerDown={() => { browserPanelDragRef.current = true; }}
                />
                <ResizablePanel
                  panelRef={browserPanelRef}
                  // The width this panel mounts at and the width this component
                  // asks it for have to be the same number. When they disagreed,
                  // the group re-applied its own default, the resize callback
                  // committed the result, and the two chased each other through
                  // React's nested-update limit — "Maximum update depth
                  // exceeded" — the moment the rail mounted (the sidebar's
                  // browser button).
                  defaultSize={`${Math.round(
                    browserPanelTargetWidth ??
                      (activeSidePanel === "extensions" ? Math.max(panelOpeningWidth, 480) : panelOpeningWidth),
                  )}px`}
                  minSize={activeSidePanel === "extensions" ? "420px" : "320px"}
                  maxSize="70%"
                  className="min-h-0 overflow-hidden lg:flex lg:flex-col"
                >
                  <div
                    data-testid="browser-panel-shell"
                    data-native-browser-host
                    data-browser-presentation={panelExpanded ? "expanded" : "docked"}
                    data-panel-presentation={panelExpanded ? "expanded" : "docked"}
                    style={panelExpanded && browserFullViewBounds.width > 0 ? {
                      position: "fixed",
                      left: browserFullViewBounds.left,
                      top: browserFullViewBounds.top,
                      width: browserFullViewBounds.width,
                      height: browserFullViewBounds.height,
                      zIndex: 40,
                    } : undefined}
                    className={cn(
                      "flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-dls-canvas",
                      WORKSPACE_PANEL_FRAME,
                      // Docked, it shares the chat panel's edge: one surface, one hairline.
                      panelExpanded ? "rounded-[11px]" : "rounded-r-[11px] border-l-0",
                    )}
                  >
                  {activeSidePanel === "extensions" && props.settingsSlot ? (
                    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-dls-canvas">
                      {props.settingsSlot}
                    </div>
                  ) : activeSidePanel === "voice" ? (
                    <VoicePanel
                      client={props.sofiaServerClient}
                      workspaceId={props.runtimeWorkspaceId}
                      sessionId={props.selectedSessionId}
                      onClose={closeRightPane}
                    />
                  ) : activeSidePanel === "panel" ? (
                    <SidePanel
                      sessionId={sidePanelSessionKey}
                      client={props.sofiaServerClient}
                      workspaceId={props.runtimeWorkspaceId}
                      workspaceRoot={props.selectedWorkspaceRoot}
                      isRemoteWorkspace={props.surface?.isRemoteWorkspace ?? false}
                      expanded={panelExpanded}
                      onToggleExpand={toggleSidePanelExpanded}
                      onClose={closeBrowserPane}
                      onOpenExtensions={props.settingsSlot ? () => setCurrentSidePanel("extensions") : undefined}
                      onOpenVoice={voiceExtensionEnabled ? openVoiceRailPane : undefined}
                      onMoveTerminal={() => moveTerminal("bottom")}
                    />
                  ) : null}
                  </div>
                </ResizablePanel>
              </>
            ) : null}
            {isMobile ? (
              <Sheet
                open={sidePanelOpen}
                onOpenChange={(open) => {
                  if (!open) closeRightPane();
                }}
              >
                <SheetContent
                  side="bottom"
                  className="h-[min(88dvh,100dvh)] max-h-[88dvh] p-0 pb-[env(safe-area-inset-bottom)]"
                >
                  <SheetHeader className="sr-only">
                    <SheetTitle>Session panel</SheetTitle>
                    <SheetDescription>Artifacts, files, and session tools</SheetDescription>
                  </SheetHeader>
                  <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-dls-canvas">
                    {activeSidePanel === "extensions" && props.settingsSlot ? (
                      <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-dls-canvas">
                        {props.settingsSlot}
                      </div>
                    ) : activeSidePanel === "voice" ? (
                      <VoicePanel
                        client={props.sofiaServerClient}
                        workspaceId={props.runtimeWorkspaceId}
                        sessionId={props.selectedSessionId}
                        onClose={closeRightPane}
                      />
                    ) : activeSidePanel === "panel" ? (
                      <SidePanel
                        sessionId={sidePanelSessionKey}
                        client={props.sofiaServerClient}
                        workspaceId={props.runtimeWorkspaceId}
                        workspaceRoot={props.selectedWorkspaceRoot}
                        isRemoteWorkspace={props.surface?.isRemoteWorkspace ?? false}
                        onClose={closeRightPane}
                        onOpenExtensions={props.settingsSlot ? () => setCurrentSidePanel("extensions") : undefined}
                        onOpenVoice={voiceExtensionEnabled ? openVoiceRailPane : undefined}
                      />
                    ) : null}
                  </div>
                </SheetContent>
              </Sheet>
            ) : null}
          </ResizablePanelGroup>
          </div>
        </SidebarInset>
        {shellConfig.sidebar ? <SidebarTrigger className="hidden mac:absolute mac:left-[88px] top-[3px] z-50 mac:flex titlebar-no-drag" /> : null}
      </SidebarProvider>

      {props.providerAuthModal ? <ProviderAuthModal {...props.providerAuthModal} /> : null}

      {props.onRenameSession ? (
        <RenameSessionModal
          open={renameOpen}
          title={renameTitle}
          busy={renameBusy}
          canSave={renameTitle.trim().length > 0 && renameTitle.trim() !== sessionActionTitle.trim()}
          onClose={() => {
            if (!renameBusy) setRenameOpen(false);
          }}
          onSave={() => void submitRename()}
          onTitleChange={setRenameTitle}
        />
      ) : null}

      {props.onDeleteSession ? (
        <ConfirmModal
          open={deleteOpen}
          title={t("session.delete_session_title")}
          message={
            sessionActionTitle.trim()
              ? t("session.delete_named_session_message", { title: sessionActionTitle.trim() })
              : t("session.delete_session_generic")
          }
          confirmLabel={deleteBusy ? t("session.deleting") : t("session.delete")}
          cancelLabel={t("common.cancel")}
          variant="danger"
          onConfirm={() => void confirmDelete()}
          onCancel={() => {
            if (!deleteBusy) setDeleteOpen(false);
          }}
        />
      ) : null}

      <Dialog open={createGroupOpen} onOpenChange={(open) => { if (!open) setCreateGroupOpen(false); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("session_management.new_group")}</DialogTitle>
          </DialogHeader>
          <Input
            type="text"
            value={createGroupLabel}
            onChange={(e) => setCreateGroupLabel(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && createGroupLabel.trim()) {
                if (createGroupWorkspaceId) useSessionManagementStore.getState().createGroup(createGroupWorkspaceId, createGroupLabel.trim());
                setCreateGroupOpen(false);
              }
            }}
            placeholder={t("session_management.new_group_prompt")}
          />
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("common.cancel")}</DialogClose>
            <Button
              type="button"
              disabled={!createGroupLabel.trim()}
              onClick={() => {
                if (createGroupWorkspaceId) useSessionManagementStore.getState().createGroup(createGroupWorkspaceId, createGroupLabel.trim());
                setCreateGroupOpen(false);
              }}
            >
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {props.shareWorkspaceModal ? <ShareWorkspaceModal {...props.shareWorkspaceModal} /> : null}

      {/* Cloud provider notifications are now handled globally by CloudProvidersToast in app-root.tsx */}
    </div>
  );
}
