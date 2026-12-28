/** @jsxImportSource react */
import { setTaskDragImage, TASK_DRAG_TYPE, useTaskDrag } from "../task-context";
import { PullRequestChip, usePullRequests } from "../pull-requests";
import { getComposerDraft, useComposerStateStore } from "../surface/composer-state-store";
import { markComposerAutoSend } from "../surface/composer-auto-send";
import { appendToDraft, sendToTask } from "../surface/composer/composer-draft-request";
import { useCodexSessionStore } from "../codex-session-store";
import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  Clock3,
  ChevronRight,
  Columns2,
  FolderPlus,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Share2,
  Trash2,
  RefreshCw,
  RotateCcw,
  Settings,
  FolderOpen,
  SquarePen,
  Tag,
  X,
  Check,
} from "lucide-react";
import { LazyMotion, Reorder, domMax, m, useDragControls } from "motion/react";

import { getDisplaySessionTitle } from "../../../../app/lib/session-title";
import type { WorkspaceInfo } from "../../../../app/lib/desktop";
import { SofiaDenHelpLink } from "../../workspace/sofia-den-help-link";
import { NotificationBell } from "../../../shell/notification-center";
import type {
  WorkspaceConnectionState,
  WorkspaceSessionGroup,
} from "../../../../app/types";
import {
  isRemoteConnectionErrorMessage,
  getWorkspaceTaskLoadErrorDisplay,
  isRemoteConnectionWorkspace,
  isMacPlatform,
  isWindowsPlatform,
} from "../../../../app/utils";
import { t } from "../../../../i18n";
import { DEFAULT_BRAND_LOGO_SRC, useBrandLogoUrl } from "../../cloud/brand-theme";
import { canCreateWorkspaces } from "../../../../app/lib/workspace-creation-policy";

import {
  Sidebar,
  SidebarGroup,
  SidebarHeader,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  SidebarContext,
  SidebarSessionActionsContext,
  useSidebarContext,
  useSidebarSessionActions,
} from "./app-sidebar-provider";
import { UpdateNotice } from "./update-notice";
import { AccountStatusMenu, type AccountStatusMenuProps } from "./account-status-menu";
import { usePlatform } from "../../../kernel/platform";
import {
  sessionNumberAriaKeyShortcut,
  sessionNumberShortcutDescription,
  sessionNumberShortcutLabel,
  sessionNumberShortcutTargetKey,
  type SessionNumberShortcutsState,
} from "../../../shell/session-number-shortcuts";
import type { SidebarContextValue, SidebarSessionActions } from "./app-sidebar-provider";
import {
  MAX_SESSIONS_PREVIEW,
  SESSIONS_PAGE_SIZE,
  buildSessionTreeState,
  flattenSessionRows,
  formatSessionRelativeTime,
  getRootSessions,
  isActiveWorkSessionStatus,
  isNeedsAttentionSessionStatus,
  isSessionArchived,
  nextSessionPreviewCount,
  partitionArchivedSessions,
  workspaceKindLabel,
  workspaceLabel,
} from "./utils";
import type { FlattenedSessionRow, SessionListItem, SessionTreeState } from "./utils";
import {
  useSessionManagementStore,
  usePinnedSessionIds,
  useUnreadSessionIds,
  useNeedsAttentionSessionIds,
  useSessionOrder,
  useWorkspaceGroups,
  type SessionGroupDefinition,
} from "./session-management-store";
import { cn } from "@/lib/utils";
import { getSessionActivityStatusLabel, type SessionActivityStatus } from "../status/session-activity-store";
import { activityTitleForStatus, currentActivity } from "../activity";
import { useSessionActivities } from "../use-session-activities";
import { SessionDotMatrixLoader } from "./session-dot-matrix-loader";
import {
  SIDEBAR_ROW_LANE,
  SIDEBAR_SECTION_LABEL,
  SIDEBAR_SECTION_LANE,
  SidebarGlyphSlot,
  sidebarRowPaddingInlineStart,
} from "./sidebar-lanes";
import { WorkspaceAvatarPicker } from "./workspace-avatar-picker";
import { useWorkbenchStore } from "../chat/workbench-store";
import { SidebarDestination } from "./sidebar-destination";
import { SessionTitle } from "./session-title";

/** Colour is state: green has news, amber is waiting for you. */
const OUTCOME_DOT_UNREAD = "var(--studio-success)";
const OUTCOME_DOT_NEEDS_ACTION = "var(--studio-attention)";

const TOP_BUTTON = "rounded-lg text-sidebar-foreground/60 transition-colors hover:text-sidebar-foreground disabled:opacity-40";

interface SessionLoadingIndicatorProps {
  status?: string;
  isActiveWork: boolean;
  /** How much of the task's plan is done, from 0 to 1. */
  progress?: number;
}

function ShowMoreSessionsButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        className="h-7 text-[13px] text-muted-foreground"
        style={{ paddingInlineStart: sidebarRowPaddingInlineStart(0) }}
        onClick={onClick}
      >
        <SidebarGlyphSlot />
        <span className="truncate">{label}</span>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  );
}

/** Glyph-lane activity only — never used for unread / completion. */
function SessionLoadingIndicator({ status, isActiveWork, progress = 0 }: SessionLoadingIndicatorProps) {
  if (!isActiveWork) return <SidebarGlyphSlot />;

  const title = isSessionActivityStatus(status) && status !== "idle"
    ? getSessionActivityStatusLabel(status)
    : t("workspace_list.session_streaming");

  // With a plan, the ring fills as its steps are done.
  if (progress > 0) {
    const label = `${title}, ${Math.round(progress * 100)}% of the plan done`;
    return (
      <SidebarGlyphSlot>
        <span className="sofia-plan-ring" style={{ "--plan-progress": progress } as React.CSSProperties} role="img" aria-label={label} title={label} />
      </SidebarGlyphSlot>
    );
  }

  // Same live glyph as the turn header, so "running" reads identically in the
  // sidebar and in the transcript.
  return (
    <SidebarGlyphSlot>
      <span className="sofia-orbit" data-tone="working" role="img" aria-label={title} title={title} />
    </SidebarGlyphSlot>
  );
}

interface SessionOutcomeIndicatorProps {
  className?: string;
  status?: string;
  isActiveWork: boolean;
  isUnread: boolean;
  /** A background process failed; needs the user even though the turn is idle. */
  needsAttention?: boolean;
}

/** Same lane as the working glyph: amber dot = needs you, green check = finished and unread. */
function SessionOutcomeIndicator({ className, status, isActiveWork, isUnread, needsAttention = false }: SessionOutcomeIndicatorProps) {
  if (isActiveWork) return null;

  if (needsAttention || isNeedsAttentionSessionStatus(status)) {
    const title = isSessionActivityStatus(status)
      ? getSessionActivityStatusLabel(status)
      : t("workspace_list.session_needs_attention");
    return (
      <span
        data-session-attention-indicator
        className={cn("size-2 shrink-0 rounded-full", className)}
        style={{ backgroundColor: OUTCOME_DOT_NEEDS_ACTION }}
        title={title}
        aria-label={title}
      />
    );
  }

  if (!isUnread) return null;

  return (
    <Check
      data-session-attention-indicator
      role="img"
      className={cn("size-3.5 shrink-0", className)}
      style={{ color: OUTCOME_DOT_UNREAD }}
      aria-label={t("workspace_list.session_unread")}
    />
  );
}

/**
 * Inline in the row: a quiet generic dot for background work — never a
 * terminal/process glyph. The semantic title lives in the tooltip; the dot
 * only says "something is still running here" ("!" when it needs the user).
 */
function SessionActivityBadge({ sessionId }: { sessionId: string }) {
  const activities = useSessionActivities(sessionId);
  const visible = activities.filter(
    (activity) => activity.status === "running" || activity.status === "failed",
  );
  if (visible.length === 0) return null;
  const current = currentActivity(activities) ?? visible[0];
  const label = activityTitleForStatus(current);
  const title = visible.length > 1 ? `${label} +${visible.length - 1}` : label;
  const failed = visible.some((activity) => activity.status === "failed");
  return (
    <span
      data-session-activity-indicator={failed ? "failed" : "running"}
      className={cn(
        "inline-flex size-3 shrink-0 items-center justify-center text-[10px] font-semibold leading-none",
        failed ? "text-amber-11" : "text-emerald-11",
      )}
      title={title}
      aria-label={title}
    >
      {failed ? "!" : <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
    </span>
  );
}

function useCanManageSession() {
  // Pin and group actions come from the Zustand store (always available).
  // Rename/delete/archive depend on wired callbacks but the menu should
  // always render so pin/group remain accessible.
  return true;
}

type SessionActionsProps = {
  className: string;
  sessionId: string;
  workspaceId: string;
  isPinned: boolean;
  isArchived: boolean;
};

type SessionMenuContentProps = {
  variant: "dropdown" | "context";
  sessionId: string;
  workspaceId: string;
  isPinned: boolean;
  isArchived: boolean;
};

function SessionMenuContent({ variant, sessionId, workspaceId, isPinned, isArchived }: SessionMenuContentProps) {
  const ctx = useSidebarContext();
  const { groups, assignments } = useWorkspaceGroups(workspaceId);
  const store = useSessionManagementStore;
  const assignedGroupId = assignments[sessionId] ?? null;

  // Sidebar rows are the vertical tabs: any non-active session in the current
  // workspace can be opened side-by-side with the active one.
  const splitSessionId = useWorkbenchStore((state) => state.splitSessionId);
  const isInSplit = Boolean(splitSessionId)
    && (splitSessionId === sessionId || sessionId === ctx.selectedSessionId);
  const canOpenInSplit = !isInSplit
    && workspaceId === ctx.selectedWorkspaceId
    && Boolean(ctx.selectedSessionId)
    && sessionId !== ctx.selectedSessionId;
  const openInSplitView = () => {
    const workbench = useWorkbenchStore.getState();
    workbench.openTab({ workspaceId, sessionId });
    workbench.setSplit(sessionId);
  };
  const closeSplitView = () => useWorkbenchStore.getState().setSplit(null);

  if (variant === "dropdown") {
    return (
      <>
        <DropdownMenuItem onClick={() => store.getState().togglePin(sessionId)}>
          {isPinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
          {isPinned ? t("session_management.unpin_session") : t("session_management.pin_session")}
        </DropdownMenuItem>
        {canOpenInSplit ? (
          <DropdownMenuItem data-session-menu-open-split onClick={openInSplitView}>
            <Columns2 className="size-4" />
            {t("session_management.open_in_split_view")}
          </DropdownMenuItem>
        ) : null}
        {isInSplit ? (
          <DropdownMenuItem data-session-menu-close-split onClick={closeSplitView}>
            <Columns2 className="size-4" />
            {t("session_management.close_split_view")}
          </DropdownMenuItem>
        ) : null}
        {ctx.onOpenRenameSession ? (
          <DropdownMenuItem onClick={() => ctx.onOpenRenameSession?.(sessionId)}>
            <Pencil className="size-4" />
            {t("workspace_list.rename_session")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Tag className="size-4" />
            {t("session_management.move_to_group")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-52">
            {groups.length === 0 ? (
              <DropdownMenuItem onClick={() => ctx.onOpenCreateGroupModal?.(workspaceId)}>
                <span className="min-w-0 flex-1 ow-fade-truncate text-muted-foreground">
                  {t("session_management.no_groups_yet")}
                </span>
                <span className="ml-auto flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-foreground">
                  <Plus className="size-3.5" />
                </span>
              </DropdownMenuItem>
            ) : (
              <>
                <DropdownMenuItem
                  onClick={() => store.getState().assignGroup(workspaceId, sessionId, null)}
                  disabled={!assignedGroupId}
                >
                  {t("session_management.no_group")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {groups.map((group) => (
                  <DropdownMenuItem
                    key={group.id}
                    onClick={() => store.getState().assignGroup(workspaceId, sessionId, group.id)}
                    disabled={assignedGroupId === group.id}
                  >
                    {group.label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => ctx.onOpenCreateGroupModal?.(workspaceId)}>
                  <FolderPlus className="size-4" />
                  {t("session_management.new_group")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {ctx.onArchiveSession ? (
          <DropdownMenuItem onClick={() => ctx.onArchiveSession?.(sessionId, !isArchived)}>
            {isArchived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
            {isArchived ? t("session_management.unarchive_session") : t("session_management.archive_session")}
          </DropdownMenuItem>
        ) : null}
        {ctx.onOpenDeleteSession ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => ctx.onOpenDeleteSession?.(sessionId)}>
              <Trash2 className="size-4" />
              {t("workspace_list.delete_session")}
            </DropdownMenuItem>
          </>
        ) : null}
      </>
    );
  }

  return (
    <>
      <ContextMenuItem onClick={() => store.getState().togglePin(sessionId)}>
        {isPinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
        {isPinned ? t("session_management.unpin_session") : t("session_management.pin_session")}
      </ContextMenuItem>
      {canOpenInSplit ? (
        <ContextMenuItem data-session-menu-open-split onClick={openInSplitView}>
          <Columns2 className="size-4" />
          {t("session_management.open_in_split_view")}
        </ContextMenuItem>
      ) : null}
      {isInSplit ? (
        <ContextMenuItem data-session-menu-close-split onClick={closeSplitView}>
          <Columns2 className="size-4" />
          {t("session_management.close_split_view")}
        </ContextMenuItem>
      ) : null}
      {ctx.onOpenRenameSession ? (
        <ContextMenuItem onClick={() => ctx.onOpenRenameSession?.(sessionId)}>
          <Pencil className="size-4" />
          {t("workspace_list.rename_session")}
        </ContextMenuItem>
      ) : null}
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <Tag className="mr-2 size-4" />
          {t("session_management.move_to_group")}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {groups.length === 0 ? (
            <ContextMenuItem onClick={() => ctx.onOpenCreateGroupModal?.(workspaceId)}>
              <span className="min-w-0 flex-1 ow-fade-truncate text-muted-foreground">
                {t("session_management.no_groups_yet")}
              </span>
              <span className="ml-auto flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-foreground">
                <Plus className="size-3.5" />
              </span>
            </ContextMenuItem>
          ) : (
            <>
              <ContextMenuItem
                onClick={() => store.getState().assignGroup(workspaceId, sessionId, null)}
                disabled={!assignedGroupId}
              >
                {t("session_management.no_group")}
              </ContextMenuItem>
              <ContextMenuSeparator />
              {groups.map((group) => (
                <ContextMenuItem
                  key={group.id}
                  onClick={() => store.getState().assignGroup(workspaceId, sessionId, group.id)}
                  disabled={assignedGroupId === group.id}
                >
                  {group.label}
                </ContextMenuItem>
              ))}
              <ContextMenuSeparator />
              <ContextMenuItem onClick={() => ctx.onOpenCreateGroupModal?.(workspaceId)}>
                <FolderPlus className="size-4" />
                {t("session_management.new_group")}
              </ContextMenuItem>
            </>
          )}
        </ContextMenuSubContent>
      </ContextMenuSub>
      {ctx.onArchiveSession ? (
        <ContextMenuItem onClick={() => ctx.onArchiveSession?.(sessionId, !isArchived)}>
          {isArchived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
          {isArchived ? t("session_management.unarchive_session") : t("session_management.archive_session")}
        </ContextMenuItem>
      ) : null}
      {ctx.onOpenDeleteSession ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onClick={() => ctx.onOpenDeleteSession?.(sessionId)}>
            <Trash2 className="size-4" />
            {t("workspace_list.delete_session")}
          </ContextMenuItem>
        </>
      ) : null}
    </>
  );
}

function SessionActions({ className, sessionId, workspaceId, isPinned, isArchived }: SessionActionsProps) {
  if (!useCanManageSession()) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="size-6 text-muted-foreground"
        render={
          <Button variant="ghost" size="icon-sm" className={cn("size-6", className)}>
            <MoreHorizontal className="size-4" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" side="bottom" sideOffset={4} alignOffset={-4} className="w-56">
        <SessionMenuContent
          variant="dropdown"
          sessionId={sessionId}
          workspaceId={workspaceId}
          isPinned={isPinned}
          isArchived={isArchived}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type SessionHoverQuickActionsProps = {
  className?: string;
  sessionId: string;
  isPinned: boolean;
  isArchived: boolean;
  relativeTime: string | null;
};

/** Pin → Archive → relative time — same trailing slot as status dots (Paper hover). */
function SessionHoverQuickActions({
  className,
  sessionId,
  isPinned,
  isArchived,
  relativeTime,
}: SessionHoverQuickActionsProps) {
  const { onArchiveSession } = useSidebarSessionActions();
  const store = useSessionManagementStore;

  return (
    <div
      data-session-hover-actions
      className={cn(
        "absolute right-2 top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5 opacity-0 pointer-events-none transition-opacity group-hover/menu-sub-item:opacity-100 group-hover/menu-sub-item:pointer-events-auto group-has-data-popup-open/menu-sub-item:opacity-100 group-has-data-popup-open/menu-sub-item:pointer-events-auto max-lg:opacity-100 max-lg:pointer-events-auto pointer-coarse:opacity-100 pointer-coarse:pointer-events-auto",
        className,
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        className="size-5 text-muted-foreground hover:bg-transparent hover:text-foreground"
        aria-label={isPinned ? t("session_management.unpin_session") : t("session_management.pin_session")}
        onClick={(event) => {
          event.stopPropagation();
          store.getState().togglePin(sessionId);
        }}
      >
        {isPinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
      </Button>
      {onArchiveSession ? (
        <Button
          variant="ghost"
          size="icon"
          className="size-5 text-muted-foreground hover:bg-transparent hover:text-foreground"
          aria-label={isArchived ? t("session_management.unarchive_session") : t("session_management.archive_session")}
          onClick={(event) => {
            event.stopPropagation();
            onArchiveSession(sessionId, !isArchived);
          }}
        >
          {isArchived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
        </Button>
      ) : null}
      {relativeTime ? (
        <span className="min-w-[1.25rem] text-right text-[11px] tabular-nums text-muted-foreground/80">
          {relativeTime}
        </span>
      ) : null}
    </div>
  );
}

type SessionContextMenuProps = {
  children: React.ReactElement;
  sessionId: string;
  workspaceId: string;
  isPinned: boolean;
  isArchived: boolean;
};

function SessionContextMenu({ children, sessionId, workspaceId, isPinned, isArchived }: SessionContextMenuProps) {
  if (!useCanManageSession()) return children;

  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent className="w-56">
        <SessionMenuContent
          variant="context"
          sessionId={sessionId}
          workspaceId={workspaceId}
          isPinned={isPinned}
          isArchived={isArchived}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

type WorkspaceActionsMenuProps = {
  workspace: WorkspaceInfo;
  isConnectionActionBusy: boolean;
  canRecover: boolean;
  className: string;
};

function WorkspaceActionsMenu({ workspace, isConnectionActionBusy, canRecover, className }: WorkspaceActionsMenuProps) {
  const ctx = useSidebarContext();
  const platform = usePlatform();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className={cn("size-6", className)}
            onClick={(e) => {
              e.stopPropagation();
            }}
            aria-label={t("workspace_list.workspace_options")}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" side="bottom" sideOffset={4} className="w-56">
        <DropdownMenuItem onClick={() => ctx.onOpenRenameWorkspace(workspace.id)}>
          <Pencil className="size-4" />
          {t("workspace_list.edit_name")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => ctx.onShareWorkspace(workspace.id)}>
          <Share2 className="size-4" />
          {t("workspace_list.share")}
        </DropdownMenuItem>
        {workspace.workspaceType === "local" && platform.capabilities.revealInFileManager ? (
          <DropdownMenuItem onClick={() => ctx.onRevealWorkspace(workspace.id)}>
            <FolderOpen className="size-4" />
            {isWindowsPlatform() ? t("workspace_list.reveal_explorer") : t("workspace_list.reveal_finder")}
          </DropdownMenuItem>
        ) : null}
        {workspace.workspaceType === "remote" ? (
          <>
            {canRecover ? (
              <DropdownMenuItem
                onClick={() => void Promise.resolve(ctx.onRecoverWorkspace(workspace.id))}
                disabled={isConnectionActionBusy}
              >
                <RefreshCw className="size-4" />
                {t("workspace_list.recover")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onClick={() => void Promise.resolve(ctx.onTestWorkspaceConnection(workspace.id))}
              disabled={isConnectionActionBusy}
            >
              <RefreshCw className="size-4" />
              {t("workspace_list.test_connection")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => ctx.onEditWorkspaceConnection(workspace.id)}
              disabled={isConnectionActionBusy}
            >
              <Settings className="size-4" />
              {t("workspace_list.edit_connection")}
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => ctx.onOpenCreateGroupModal?.(workspace.id)}>
          <FolderPlus className="size-4" />
          {t("session_management.new_group")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => ctx.onForgetWorkspace(workspace.id)}
        >
          <Trash2 className="size-4" />
          {t("workspace_list.remove_workspace")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RemoteConnectionIssueCard(props: {
  message: string;
  tone: "error" | "offline";
  canRecover: boolean;
  busy: boolean;
  onRecover: () => void;
  onTest: () => void;
  onEdit: () => void;
}) {
  const isOffline = props.tone === "offline";

  return (
    <SidebarMenuSubItem>
      <div
        className={cn(
          "w-full rounded-[15px] border border-red-7/35 bg-red-1/40 px-3 py-3 text-left",
          isOffline && "border-amber-7/35 bg-amber-2/45",
        )}
      >
        <div className="flex items-start gap-2.5">
          <div
            className={cn(
              "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-3/60 text-red-11",
              isOffline && "bg-amber-3/60 text-amber-11",
            )}
          >
            <AlertCircle size={14} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium text-dls-text">
              {t("workspace_list.remote_worker_unavailable")}
            </div>
            <div className="mt-1 text-[11px] leading-5 text-gray-10">
              {t("workspace_list.remote_worker_unavailable_hint")}
            </div>
            <div
              className={cn(
                "mt-2 rounded-lg border border-red-7/25 bg-red-1/40 px-2 py-1.5 text-[11px] leading-4 text-red-11 whitespace-pre-wrap wrap-anywhere",
                isOffline && "border-amber-7/25 bg-amber-1/40 text-amber-11",
              )}
              title={props.message}
            >
              {props.message}
            </div>
            <SofiaDenHelpLink />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {props.canRecover ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1.5 rounded-lg px-2 text-[11px]"
                  onClick={props.onRecover}
                  disabled={props.busy}
                >
                  <RotateCcw size={12} />
                  {t("workspace_list.recover")}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 rounded-lg px-2 text-[11px]"
                onClick={props.onTest}
                disabled={props.busy}
              >
                <RefreshCw size={12} />
                {t("workspace_list.test_connection")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 rounded-lg px-2 text-[11px]"
                onClick={props.onEdit}
                disabled={props.busy}
              >
                <Settings size={12} />
                {t("common.edit")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </SidebarMenuSubItem>
  );
}

type SidebarSplitPillProps = {
  workspaceSessionGroups: WorkspaceSessionGroup[];
  selectedWorkspaceId: string;
  selectedSessionId: string | null;
  onOpenSession: (workspaceId: string, sessionId: string) => void;
};

/**
 * Arc-style joined pill: while a split view is active the pair renders as a
 * single unit at the top of the vertical tab list (the sidebar). Clicking a
 * segment focuses its pane; closing a segment dissolves the split.
 */
function SidebarSplitPill({ workspaceSessionGroups, selectedWorkspaceId, selectedSessionId, onOpenSession }: SidebarSplitPillProps) {
  const workbenchWorkspaceId = useWorkbenchStore((state) => state.workspaceId);
  const splitSessionId = useWorkbenchStore((state) => state.splitSessionId);
  const focusedPane = useWorkbenchStore((state) => state.focusedPane);

  if (
    !splitSessionId
    || !selectedSessionId
    || workbenchWorkspaceId !== selectedWorkspaceId
    || splitSessionId === selectedSessionId
  ) {
    return null;
  }

  const titleFor = (sessionId: string) => {
    for (const group of workspaceSessionGroups) {
      const match = group.sessions.find((session) => session.id === sessionId);
      if (match) return getDisplaySessionTitle(match.title);
    }
    return t("session.default_title");
  };

  const segments = [
    { sessionId: selectedSessionId, pane: "primary" as const },
    { sessionId: splitSessionId, pane: "secondary" as const },
  ];

  return (
    <div className="px-2 pb-1">
      <div className="mb-1 flex h-8 items-center gap-1 px-1 text-[12px] font-normal text-muted-foreground">
        <Columns2 className="size-3" />
        {t("session_management.split_view")}
      </div>
      <div
        data-session-tab-split-pill
        className="flex items-stretch divide-x divide-sidebar-border overflow-hidden rounded-[11px] border border-sidebar-border"
      >
        {segments.map(({ sessionId, pane }) => {
          const title = titleFor(sessionId);
          const focused = focusedPane === pane;
          return (
            <div
              key={pane}
              data-session-tab-id={sessionId}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-1 px-2 py-1.5 text-xs transition-colors",
                focused
                  ? "bg-black/[0.07] text-sidebar-foreground dark:bg-white/[0.12]"
                  : "text-sidebar-foreground/70 hover:bg-black/[0.05] dark:hover:bg-white/[0.09]",
              )}
            >
              <button
                type="button"
                className="min-w-0 flex-1 ow-fade-truncate text-left"
                title={title}
                onClick={() => useWorkbenchStore.getState().focusPane(pane)}
              >
                {title}
              </button>
              <button
                type="button"
                className="shrink-0 rounded p-0.5 text-sidebar-foreground/50 hover:text-sidebar-foreground"
                title={t("session_management.close_split_view")}
                aria-label={t("session_management.close_split_view")}
                onClick={() => {
                  if (pane === "primary") {
                    // Closing the primary segment promotes the split session
                    // to primary, which dissolves the split.
                    onOpenSession(selectedWorkspaceId, splitSessionId);
                  } else {
                    useWorkbenchStore.getState().setSplit(null);
                  }
                }}
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export type AppSidebarProps = {
  sessionNumberShortcuts: SessionNumberShortcutsState;
  workspaceSessionGroups: WorkspaceSessionGroup[];
  selectedWorkspaceId: string;
  developerMode: boolean;
  selectedSessionId: string | null;
  showSessionActions?: boolean;
  sessionStatusById?: Record<string, string>;
  connectingWorkspaceId: string | null;
  workspaceConnectionStateById: Record<string, WorkspaceConnectionState>;
  newTaskDisabled: boolean;
  onSelectWorkspace: (workspaceId: string) => Promise<boolean> | boolean | void;
  onOpenSession: (workspaceId: string, sessionId: string) => void;
  onPrefetchSession?: (workspaceId: string, sessionId: string) => void;
  onCreateTaskInWorkspace: (workspaceId: string, groupId?: string) => void;
  onOpenRenameSession?: (sessionId: string) => void;
  onOpenDeleteSession?: (sessionId: string) => void;
  onArchiveSession?: (sessionId: string, archived: boolean) => void;
  onOpenCreateGroupModal?: (workspaceId: string) => void;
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
  /** Back/forward across recently viewed conversations, rendered at the top of the sidebar. */
  conversationHistory?: {
    canGoBack: boolean;
    canGoForward: boolean;
    onNavigate: (direction: "back" | "forward") => void;
  };
  onReorderWorkspaces?: (workspaceIds: string[]) => void;
  onStartResize?: React.PointerEventHandler<HTMLButtonElement>;
  onOpenAccountSettings?: () => void;
  onOpenExtensions: () => void;
  extensionsActive?: boolean;
  /** Live app status, shown inside the footer account menu. */
  status: Omit<AccountStatusMenuProps, "onOpenAccountSettings">;
};

function useSessionTree(
  sessions: WorkspaceSessionGroup["sessions"],
  sessionStatusById: Record<string, string> | undefined,
) {
  return React.useMemo(
    () => buildSessionTreeState(sessions, sessionStatusById),
    [sessions, sessionStatusById],
  );
}

function isSessionActivityStatus(status: string | undefined): status is SessionActivityStatus {
  return status === "idle" || status === "thinking" || status === "responding" || status === "error" || status === "compacting" || status === "waiting";
}

export function AppSidebar(props: AppSidebarProps) {
  const [expandedWorkspaceIds, setExpandedWorkspaceIds] = React.useState<Set<string>>(
    () => new Set(props.workspaceSessionGroups.map((group) => group.workspace.id)),
  );
  const seenWorkspaceIds = React.useRef(new Set(props.workspaceSessionGroups.map((group) => group.workspace.id)));
  const [previewCountByWorkspaceId, setPreviewCountByWorkspaceId] = React.useState<Record<string, number>>({});
  const [expandedSessionIds, setExpandedSessionIds] = React.useState<Set<string>>(
    () => new Set(),
  );
  const previousSessionStatusRef = React.useRef<Record<string, string>>({});
  React.useEffect(() => {
    const newlyLoaded = props.workspaceSessionGroups
      .map((group) => group.workspace.id)
      .filter((id) => !seenWorkspaceIds.current.has(id));
    if (!newlyLoaded.length) return;
    newlyLoaded.forEach((id) => seenWorkspaceIds.current.add(id));
    setExpandedWorkspaceIds((current) => new Set([...current, ...newlyLoaded]));
  }, [props.workspaceSessionGroups]);
  const sessionNumberShortcutByTarget = React.useMemo(
    () => new Map(props.sessionNumberShortcuts.targets.map((target) => [
      sessionNumberShortcutTargetKey(target.workspaceId, target.sessionId),
      target.digit,
    ])),
    [props.sessionNumberShortcuts.targets],
  );

  // Green unread dots: agent finished while the user was on another session.
  React.useEffect(() => {
    const statuses = props.sessionStatusById ?? {};
    const previous = previousSessionStatusRef.current;
    const selectedId = props.selectedSessionId;
    const store = useSessionManagementStore.getState();

    for (const [sessionId, status] of Object.entries(statuses)) {
      if (sessionId === selectedId) {
        store.clearUnread(sessionId);
        continue;
      }
      const prior = previous[sessionId];
      if (isActiveWorkSessionStatus(prior) && status === "idle") {
        store.markUnread(sessionId);
      }
    }

    if (selectedId) store.clearUnread(selectedId);
    previousSessionStatusRef.current = statuses;
  }, [props.selectedSessionId, props.sessionStatusById]);

  const expandWorkspace = React.useCallback((workspaceId: string) => {
    const id = workspaceId.trim();
    if (!id) return;
    setExpandedWorkspaceIds((previous) => {
      if (previous.has(id)) return previous;
      const next = new Set(previous);
      next.add(id);
      return next;
    });
  }, []);

  const toggleWorkspaceExpanded = React.useCallback((workspaceId: string) => {
    const id = workspaceId.trim();
    if (!id) return;
    setExpandedWorkspaceIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleSessionExpanded = React.useCallback((sessionId: string) => {
    const id = sessionId.trim();
    if (!id) return;
    setExpandedSessionIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  React.useEffect(() => {
    const id = props.selectedWorkspaceId.trim();
    if (!id) return;
    expandWorkspace(id);
  }, [props.selectedWorkspaceId, expandWorkspace]);

  const previewCount = (workspaceId: string) =>
    previewCountByWorkspaceId[workspaceId] ?? MAX_SESSIONS_PREVIEW;

  const showMoreSessions = (workspaceId: string, totalRoots: number, visibleRoots: number) => {
    expandWorkspace(workspaceId);
    setPreviewCountByWorkspaceId((current) => ({
      ...current,
      [workspaceId]: nextSessionPreviewCount(
        current[workspaceId] ?? MAX_SESSIONS_PREVIEW,
        visibleRoots,
        totalRoots,
      ),
    }));
  };

  React.useEffect(() => {
    const workspaceId = props.selectedWorkspaceId.trim();
    if (!workspaceId) return;

    const group = props.workspaceSessionGroups.find(
      (entry) => entry.workspace.id === workspaceId,
    );
    if (!group?.sessions.length) return;

    const selectedId = props.selectedSessionId?.trim() ?? "";
    const selectedIndex = selectedId
      ? group.sessions.findIndex((session) => session.id === selectedId)
      : -1;
    const start = selectedIndex >= 0 ? Math.max(0, selectedIndex - 2) : 0;
    const end = selectedIndex >= 0
      ? Math.min(group.sessions.length, selectedIndex + 3)
      : Math.min(group.sessions.length, 4);

    group.sessions.slice(start, end).forEach((session) => {
      props.onPrefetchSession?.(workspaceId, session.id);
    });
  }, [
    props.onPrefetchSession,
    props.selectedSessionId,
    props.selectedWorkspaceId,
    props.workspaceSessionGroups,
  ]);

  const contextValue: SidebarContextValue = {
    selectedWorkspaceId: props.selectedWorkspaceId,
    selectedSessionId: props.selectedSessionId,
    developerMode: props.developerMode,
    showSessionActions: props.showSessionActions,
    sessionStatusById: props.sessionStatusById,
    newTaskDisabled: props.newTaskDisabled,
    connectingWorkspaceId: props.connectingWorkspaceId,
    workspaceConnectionStateById: props.workspaceConnectionStateById,
    onSelectWorkspace: props.onSelectWorkspace,
    onOpenSession: props.onOpenSession,
    onPrefetchSession: props.onPrefetchSession,
    onCreateTaskInWorkspace: props.onCreateTaskInWorkspace,
    onOpenRenameSession: props.onOpenRenameSession,
    onOpenDeleteSession: props.onOpenDeleteSession,
    onArchiveSession: props.onArchiveSession,
    onOpenCreateGroupModal: props.onOpenCreateGroupModal,
    onOpenRenameWorkspace: props.onOpenRenameWorkspace,
    onShareWorkspace: props.onShareWorkspace,
    onRevealWorkspace: props.onRevealWorkspace,
    onRecoverWorkspace: props.onRecoverWorkspace,
    onTestWorkspaceConnection: props.onTestWorkspaceConnection,
    onEditWorkspaceConnection: props.onEditWorkspaceConnection,
    onForgetWorkspace: props.onForgetWorkspace,
    expandWorkspace,
    toggleWorkspaceExpanded,
    toggleSessionExpanded,
    expandedWorkspaceIds,
    expandedSessionIds,
    sessionNumberShortcutOs: props.sessionNumberShortcuts.os,
    sessionNumberShortcutByTarget,
  };

  // Session rows read actions from this ref-backed value so a fresh inline
  // callback from the app shell never invalidates every memoized row.
  const sessionActionsRef = React.useRef({
    onOpenSession: props.onOpenSession,
    onPrefetchSession: props.onPrefetchSession,
    onArchiveSession: props.onArchiveSession,
    toggleSessionExpanded,
  });
  sessionActionsRef.current = {
    onOpenSession: props.onOpenSession,
    onPrefetchSession: props.onPrefetchSession,
    onArchiveSession: props.onArchiveSession,
    toggleSessionExpanded,
  };
  const canPrefetchSessions = Boolean(props.onPrefetchSession);
  const canArchiveSessions = Boolean(props.onArchiveSession);
  const sessionActions = React.useMemo<SidebarSessionActions>(() => ({
    onOpenSession: (workspaceId, sessionId) =>
      sessionActionsRef.current.onOpenSession(workspaceId, sessionId),
    onPrefetchSession: canPrefetchSessions
      ? (workspaceId, sessionId) =>
          sessionActionsRef.current.onPrefetchSession?.(workspaceId, sessionId)
      : undefined,
    onArchiveSession: canArchiveSessions
      ? (sessionId, archived) =>
          sessionActionsRef.current.onArchiveSession?.(sessionId, archived)
      : undefined,
    toggleSessionExpanded: (sessionId) =>
      sessionActionsRef.current.toggleSessionExpanded(sessionId),
    sessionNumberShortcutOs: props.sessionNumberShortcuts.os,
  }), [canArchiveSessions, canPrefetchSessions, props.sessionNumberShortcuts.os]);

  // The window already says Sofia; the row is for an organization's own mark.
  const configuredLogoUrl = useBrandLogoUrl();
  const brandLogoUrl = configuredLogoUrl === DEFAULT_BRAND_LOGO_SRC ? null : configuredLogoUrl;
  const pinnedIds = useSessionManagementStore((state) => state.pinnedIds);
  const pinnedSessions = React.useMemo(() => {
    const sessionsById = new Map<string, GlobalPinnedSessionEntry>();
    for (const group of props.workspaceSessionGroups) {
      const roots = getRootSessions(partitionArchivedSessions(group.sessions).active);
      for (const session of roots) {
        sessionsById.set(session.id, { group, sessionId: session.id });
      }
    }
    return pinnedIds.flatMap((sessionId) => {
      const entry = sessionsById.get(sessionId);
      return entry ? [entry] : [];
    });
  }, [pinnedIds, props.workspaceSessionGroups]);
  const attentionIds = useNeedsAttentionSessionIds();
  const needsYouSessions = React.useMemo(() => {
    const entries: GlobalPinnedSessionEntry[] = [];
    for (const group of props.workspaceSessionGroups) {
      for (const session of partitionArchivedSessions(group.sessions).active) {
        if (attentionIds.has(session.id) || isNeedsAttentionSessionStatus(props.sessionStatusById?.[session.id])) {
          entries.push({ group, sessionId: session.id });
        }
      }
    }
    return entries;
  }, [attentionIds, props.sessionStatusById, props.workspaceSessionGroups]);
  const archivedSessions = React.useMemo(() => {
    const entries: GlobalArchivedSessionEntry[] = [];
    for (const group of props.workspaceSessionGroups) {
      for (const session of partitionArchivedSessions(group.sessions).archived) {
        entries.push({ group, session });
      }
    }
    return entries;
  }, [props.workspaceSessionGroups]);

  return (
    <SidebarContext.Provider value={contextValue}>
      <SidebarSessionActionsContext.Provider value={sessionActions}>
        <Sidebar
        collapsible="offcanvas"
        className="mac:**:data-[sidebar=sidebar]:bg-transparent border-e-0 group-data-[side=left]:border-e-0"
      >
        <div className="hidden h-11 shrink-0 mac:block mac:titlebar-drag"/>
        {brandLogoUrl ? (
          <div
            data-testid="brand-logo"
            className="flex h-16 shrink-0 items-center px-[18px]"
          >
            <img
              src={brandLogoUrl}
              alt="Organization logo"
              className="h-8 w-8 object-contain object-left"
            />
          </div>
        ) : null}
        {/* Beside the window's own controls: getting back, finding, being told. */}
        <div className="flex shrink-0 items-center justify-end gap-0.5 px-2 pb-1 mac:absolute mac:right-1.5 mac:top-[5.5px] mac:z-50 mac:p-0 mac:titlebar-no-drag">
          {props.conversationHistory ? (
            <div className="flex items-center gap-0.5 max-lg:hidden" role="group" aria-label="Conversation history controls">
              <Button
                variant="ghost" size="icon-xs" className={TOP_BUTTON}
                aria-label="Back in conversation history" title="Back in conversation history"
                data-conversation-history-control="back"
                disabled={!props.conversationHistory.canGoBack}
                onClick={() => props.conversationHistory?.onNavigate("back")}
              >
                <ArrowLeft size={14} />
              </Button>
              <Button
                variant="ghost" size="icon-xs" className={TOP_BUTTON}
                aria-label="Forward in conversation history" title="Forward in conversation history"
                data-conversation-history-control="forward"
                disabled={!props.conversationHistory.canGoForward}
                onClick={() => props.conversationHistory?.onNavigate("forward")}
              >
                <ArrowRight size={14} />
              </Button>
            </div>
          ) : null}
          {props.onOpenSessionSearch ? (
            <Button
              variant="ghost" size="icon-xs" className={TOP_BUTTON}
              aria-label={t("workspace_list.search_sessions")}
              title={`${t("workspace_list.search_sessions")} (${isMacPlatform() ? "⌘⇧F" : "Ctrl+Shift+F"})`}
              aria-keyshortcuts={isMacPlatform() ? "Meta+Shift+F" : "Control+Shift+F"}
              onClick={props.onOpenSessionSearch}
            >
              <Search size={14} />
            </Button>
          ) : null}
          <NotificationBell variant="sidebar" />
        </div>
        <SidebarHeader className="mb-0 mac:mt-0 [&_[data-sidebar=menu-button]]:text-sidebar-foreground/75 [&_[data-sidebar=menu-button]]:gap-[9px] [&_[data-sidebar=menu-button]_svg]:mx-px [&_[data-sidebar=menu-button]_svg]:size-3.5">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                type="button"
                data-sidebar-new-chat
                aria-label={t("session.new_task")}
                tooltip={t("session.new_task")}
                disabled={props.newTaskDisabled}
                onClick={() => props.onCreateTaskInWorkspace(props.selectedWorkspaceId)}
              >
                <SquarePen className="size-4" />
                <span className="flex-1 truncate">{t("session.new_task")}</span>
                <kbd className="ml-auto font-sans text-[11px] text-studio-faint max-lg:hidden pointer-coarse:hidden">{isMacPlatform() ? "⌘N" : "Ctrl+N"}</kbd>
              </SidebarMenuButton>
            </SidebarMenuItem>
            {props.onOpenAutomations ? (
              <SidebarDestination
                active={props.automationsActive === true}
                icon={Clock3}
                label="Automations"
                labelContent={(
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="truncate">Automations</span>
                    {props.automationsNeedAttention ? (
                      <AlertTriangle
                        data-automations-attention-indicator
                        className="ml-auto size-3.5 shrink-0 text-warning"
                        aria-label="An Automation needs attention"
                      />
                    ) : null}
                  </span>
                )}
                onSelect={props.onOpenAutomations}
              />
            ) : null}
            <SidebarDestination
              active={props.extensionsActive === true}
              icon={LayoutGrid}
              label={t("settings.tab_extensions")}
              onSelect={props.onOpenExtensions}
            />
          </SidebarMenu>
        </SidebarHeader>
        <SidebarSplitPill
          workspaceSessionGroups={props.workspaceSessionGroups}
          selectedWorkspaceId={props.selectedWorkspaceId}
          selectedSessionId={props.selectedSessionId}
          onOpenSession={props.onOpenSession}
        />
        <LazyMotion features={domMax}>
          <m.div
            layoutScroll
            data-slot="sidebar-content"
            data-sidebar="content"
            data-session-number-modifier-held={props.sessionNumberShortcuts.modifierHeld ? "true" : undefined}
            className="no-scrollbar flex min-h-0 flex-1 flex-col gap-0 overflow-x-hidden overflow-y-auto [--radius:var(--radius-md)] group-data-[collapsible=icon]:overflow-hidden"
          >
            {needsYouSessions.length > 0 ? (
              <NeedsYouSessions entries={needsYouSessions} />
            ) : null}
            {pinnedSessions.length > 0 ? (
              <GlobalPinnedSessions entries={pinnedSessions} />
            ) : null}
            <div className={cn("group/workspaces-header flex h-6 items-center mt-4", SIDEBAR_SECTION_LANE)}>
              <span className={SIDEBAR_SECTION_LABEL}>
                {t("workspace_list.title")}
              </span>
              {canCreateWorkspaces() ? (
                <button
                  type="button"
                  className="ml-auto flex size-5 items-center justify-center rounded text-muted-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-foreground"
                  onClick={props.onOpenCreateWorkspace}
                  aria-label={t("workspace_list.add_workspace")}
                  title={t("workspace_list.add_workspace")}
                >
                  <Plus className="size-3.5" />
                </button>
              ) : null}
            </div>
            <Reorder.Group
              as="div"
              axis="y"
              values={props.workspaceSessionGroups.map((group) => group.workspace.id)}
              onReorder={(workspaceIds) => props.onReorderWorkspaces?.(workspaceIds)}
              className="flex flex-col gap-0.5"
            >
              {props.workspaceSessionGroups.map((group, index) => (
                <WorkspaceReorderItem
                  key={group.workspace.id}
                  group={group}
                  className={cn(index === 0 && "mac:pt-0")}
                  previewCount={previewCount(group.workspace.id)}
                  showMoreSessions={showMoreSessions}
                />
              ))}
            </Reorder.Group>
            {archivedSessions.length > 0 ? (
              <GlobalArchivedSessions entries={archivedSessions} />
            ) : null}
          </m.div>
        </LazyMotion>

        <SidebarFooter className="border-t border-sidebar-border/60 p-1.5 pe-0">
          <UpdateNotice />
          <AccountStatusMenu {...props.status} onOpenAccountSettings={props.onOpenAccountSettings} />
        </SidebarFooter>

        <SidebarRail
          style={{ cursor: "col-resize" }}
          aria-label={props.onStartResize ? t("session.resize_workspace_column") : undefined}
          title={props.onStartResize ? t("session.resize_workspace_column") : undefined}
          onClick={props.onStartResize ? (event) => {
            event.preventDefault();
          } : undefined}
          onPointerDown={props.onStartResize}
        />
        </Sidebar>
      </SidebarSessionActionsContext.Provider>
    </SidebarContext.Provider>
  );
}

/**
 * Everything waiting on the user, across projects, before anything else. These
 * are shortcuts: each task also keeps its place in its own project below.
 */
function NeedsYouSessions({ entries }: { entries: GlobalPinnedSessionEntry[] }) {
  const ctx = useSidebarContext();
  return (
    <SidebarGroup data-needs-you-sessions className="pb-0 pt-3">
      <SidebarGroupContent>
        <div className="flex h-6 items-center justify-between pe-2 ps-2.5">
          <span className={SIDEBAR_SECTION_LABEL}>{t("workspace_list.needs_you")}</span>
          <span className="text-xs tabular-nums text-studio-attention">{entries.length}</span>
        </div>
        <ul className="flex flex-col">
          {entries.map(({ group, sessionId }) => {
            const session = group.sessions.find((item) => item.id === sessionId);
            if (!session) return null;
            const title = getDisplaySessionTitle(session.title);
            const project = workspaceLabel(group.workspace);
            return (
              <li key={`${group.workspace.id}:${sessionId}`}>
                <button
                  type="button"
                  data-needs-you-session-id={sessionId}
                  aria-current={ctx.selectedSessionId === sessionId ? "page" : undefined}
                  title={`${title} — ${project}`}
                  className={cn(
                    "flex h-7 w-full items-center gap-2 rounded-md pe-2 ps-2.5 text-start text-[13px] text-sidebar-foreground outline-hidden transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                    ctx.selectedSessionId === sessionId && "bg-sidebar-accent",
                  )}
                  onClick={() => {
                    useSessionManagementStore.getState().clearUnread(sessionId);
                    useSessionManagementStore.getState().clearNeedsAttention(sessionId);
                    ctx.onOpenSession(group.workspace.id, sessionId);
                  }}
                >
                  <SidebarGlyphSlot>
                    <span className="size-[7px] rounded-full bg-studio-attention" />
                  </SidebarGlyphSlot>
                  <span className="min-w-0 flex-1 truncate">{title}</span>
                  <span className="max-w-20 shrink-0 truncate text-xs text-studio-faint">{project}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

type GlobalPinnedSessionEntry = {
  group: WorkspaceSessionGroup;
  sessionId: string;
};

function GlobalPinnedSessions({ entries }: { entries: GlobalPinnedSessionEntry[] }) {
  return (
    <SidebarGroup data-global-pinned-sessions className="pb-0 pt-4">
      <SidebarGroupContent>
        <div className="flex h-6 items-center pe-2 ps-2.5">
          <span className={SIDEBAR_SECTION_LABEL}>{t("session_management.pinned")}</span>
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuSub>
              {entries.map((entry) => (
                <GlobalPinnedSessionTree
                  key={`${entry.group.workspace.id}:${entry.sessionId}`}
                  group={entry.group}
                  sessionId={entry.sessionId}
                />
              ))}
            </SidebarMenuSub>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

type GlobalArchivedSessionEntry = {
  group: WorkspaceSessionGroup;
  session: SessionListItem;
};

function GlobalArchivedSessions({ entries }: { entries: GlobalArchivedSessionEntry[] }) {
  const [expanded, setExpanded] = React.useState(false);
  const [visibleCount, setVisibleCount] = React.useState(SESSIONS_PAGE_SIZE);
  const visibleEntries = entries.slice(0, visibleCount);
  const remaining = Math.max(0, entries.length - visibleEntries.length);

  return (
    <SidebarGroup data-global-archived-sessions className="mt-4 pb-1 pt-0">
      <SidebarGroupContent>
        <Collapsible open={expanded} onOpenChange={setExpanded} className="group/archived">
          <CollapsibleTrigger
            render={
              <button
                type="button"
                className={cn("group/separator flex h-6 w-full cursor-pointer items-center gap-2 pe-2 rounded-md transition-colors hover:bg-sidebar-accent/50", SIDEBAR_ROW_LANE)}
              >
                <SidebarGlyphSlot>
                  <Archive className="size-3.5 text-muted-foreground" />
                </SidebarGlyphSlot>
                <span className={SIDEBAR_SECTION_LABEL}>
                  {t("session_management.archived_label")}
                </span>
                <span className="text-[10px] tabular-nums text-muted-foreground/70">{entries.length}</span>
                <ChevronRight className="ml-auto size-3.5 text-muted-foreground transition-transform duration-200 group-data-open/archived:rotate-90" />
              </button>
            }
          />
          <CollapsibleContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuSub>
                  {visibleEntries.map((entry) => (
                    <GlobalArchivedSessionItem
                      key={`${entry.group.workspace.id}:${entry.session.id}`}
                      group={entry.group}
                      session={entry.session}
                    />
                  ))}
                  {remaining > 0 ? (
                    <ShowMoreSessionsButton
                      label={t("workspace_list.show_more", {
                        count: Math.min(SESSIONS_PAGE_SIZE, remaining),
                      })}
                      onClick={() => setVisibleCount((current) =>
                        nextSessionPreviewCount(current, visibleEntries.length, entries.length)
                      )}
                    />
                  ) : null}
                </SidebarMenuSub>
              </SidebarMenuItem>
            </SidebarMenu>
          </CollapsibleContent>
        </Collapsible>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function GlobalArchivedSessionItem({ group, session }: GlobalArchivedSessionEntry) {
  const ctx = useSidebarContext();
  const pinnedIds = usePinnedSessionIds();
  const unreadIds = useUnreadSessionIds();
  const needsAttentionIds = useNeedsAttentionSessionIds();
  const tree = useSessionTree(group.sessions, ctx.sessionStatusById);
  const forcedExpandedSessionIds = React.useMemo(
    () => new Set(
      ctx.selectedSessionId
        ? tree.ancestorIdsBySessionId.get(ctx.selectedSessionId) ?? []
        : [],
    ),
    [ctx.selectedSessionId, tree.ancestorIdsBySessionId],
  );

  return (
    <SessionMenuItem
      {...getSessionRowProps({ session, depth: 0 }, ctx, {
        workspaceId: group.workspace.id,
        tree,
        forcedExpandedSessionIds,
        pinnedIds,
        unreadIds,
        needsAttentionIds,
        workspaceName: workspaceLabel(group.workspace),
      })}
    />
  );
}

function GlobalPinnedSessionTree({ group, sessionId }: GlobalPinnedSessionEntry) {
  const ctx = useSidebarContext();
  const pinnedIds = usePinnedSessionIds();
  const unreadIds = useUnreadSessionIds();
  const needsAttentionIds = useNeedsAttentionSessionIds();
  const tree = useSessionTree(group.sessions, ctx.sessionStatusById);
  const forcedExpandedSessionIds = React.useMemo(
    () => new Set(
      ctx.selectedSessionId
        ? tree.ancestorIdsBySessionId.get(ctx.selectedSessionId) ?? []
        : [],
    ),
    [ctx.selectedSessionId, tree.ancestorIdsBySessionId],
  );
  const rootIds = React.useMemo(() => new Set([sessionId]), [sessionId]);
  const rows = flattenSessionRows(
    group.sessions,
    1,
    tree,
    ctx.expandedSessionIds,
    forcedExpandedSessionIds,
    pinnedIds,
    [],
    { include: rootIds },
  );

  return rows.map((row) => (
    <SessionMenuItem
      key={row.session.id}
      {...getSessionRowProps(row, ctx, {
        workspaceId: group.workspace.id,
        tree,
        forcedExpandedSessionIds,
        pinnedIds,
        unreadIds,
        needsAttentionIds,
        workspaceName: row.depth === 0 ? workspaceLabel(group.workspace) : undefined,
      })}
    />
  ));
}

type WorkspaceReorderItemProps = {
  className: string;
  group: WorkspaceSessionGroup;
  previewCount: number;
  showMoreSessions: (workspaceId: string, totalRoots: number, visibleRoots: number) => void;
};

function WorkspaceReorderItem({
  className,
  group,
  previewCount,
  showMoreSessions,
}: WorkspaceReorderItemProps) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      as="div"
      value={group.workspace.id}
      id={group.workspace.id}
      layout="position"
      dragElastic={0}
      dragListener={false}
      dragControls={dragControls}
      transformTemplate={(_latest, generated) =>
        // Keep Motion's translate-based reorder movement, but drop projection scale
        // so expanded workspace contents don't stretch during collapse/expand.
        generated.replace(/ ?scale[XY]?\([^)]*\)/g, "")
      }
      className="relative"
    >
      <WorkspaceSidebarGroup
        className={className}
        group={group}
        previewCount={previewCount}
        showMoreSessions={showMoreSessions}
        onWorkspaceTitlePointerDown={(event) => dragControls.start(event)}
      />
    </Reorder.Item>
  );
}

type WorkspaceHeaderProps = React.ComponentProps<typeof SidebarMenuButton> & {
  workspace: WorkspaceInfo;
  statusLabel: string;
  isError: boolean;
  isLoading: boolean;
  onTitlePointerDown: React.PointerEventHandler<HTMLDivElement>;
};

function WorkspaceHeader({
  workspace,
  statusLabel,
  isError,
  isLoading,
  onTitlePointerDown,
  onClick,
  ...props
}: WorkspaceHeaderProps) {
  const ctx = useSidebarContext();
  const label = workspaceLabel(workspace);

  const handleSelectWorkspace = () => {
    void Promise.resolve(ctx.onSelectWorkspace(workspace.id));
  };

  return (
    <SidebarMenuButton
      {...props}
      className={cn(
        "h-7 gap-2 text-xs font-medium text-studio-muted group-hover/workspace-header:bg-sidebar-accent group-hover/workspace-header:text-sidebar-accent-foreground mac:group-hover/workspace-header:bg-black/5 dark:mac:group-hover/workspace-header:bg-white/10",
        statusLabel && "h-10",
      )}
      onClick={(event) => {
        onClick?.(event);
        handleSelectWorkspace();
      }}
    >
      <SidebarGlyphSlot>
        {isLoading ? (
          <SessionDotMatrixLoader label={t("workspace.loading_tasks")} />
        ) : (
          // Layout spacer only. The interactive avatar is a *sibling* of this
          // row button (WorkspaceSidebarGroup), because a popover trigger inside
          // the menu button nested <button> in <button> — invalid HTML, and a
          // React hydration error on every render.
          <span aria-hidden="true" className="block size-4 shrink-0 rounded-full" />
        )}
      </SidebarGlyphSlot>
      <div
        className="min-w-0 flex-1 cursor-grab touch-none active:cursor-grabbing pr-8 group-hover/workspace-header:pr-20 group-has-[[data-workspace-actions]:focus-within]/workspace-header:pr-20 group-has-data-popup-open/workspace-header:pr-20"
        onPointerDown={onTitlePointerDown}
      >
        <span className="block ow-fade-truncate">{label}</span>
        {statusLabel ? (
          <span className={cn("block text-xs", isError ? "text-destructive" : "text-muted-foreground")}>
            {statusLabel}
          </span>
        ) : null}
      </div>
    </SidebarMenuButton>
  );
}

type WorkspaceSidebarGroupProps = {
  className: string;
  group: WorkspaceSessionGroup;
  previewCount: number;
  showMoreSessions: (workspaceId: string, totalRoots: number, visibleRoots: number) => void;
  onWorkspaceTitlePointerDown: React.PointerEventHandler<HTMLDivElement>;
};

function WorkspaceSidebarGroup({
  className,
  group,
  previewCount,
  showMoreSessions,
  onWorkspaceTitlePointerDown,
}: WorkspaceSidebarGroupProps) {
  const ctx = useSidebarContext();
  const workspace = group.workspace;
  const tree = useSessionTree(group.sessions, ctx.sessionStatusById);

  const forcedExpandedSessionIds = React.useMemo(
    () => new Set(
      ctx.selectedSessionId
        ? tree.ancestorIdsBySessionId.get(ctx.selectedSessionId) ?? []
        : [],
    ),
    [ctx.selectedSessionId, tree.ancestorIdsBySessionId],
  );

  const isConnecting = ctx.connectingWorkspaceId === workspace.id;
  const connectionState: WorkspaceConnectionState = ctx.workspaceConnectionStateById[workspace.id] ?? {
    status: "idle",
    message: null,
  };
  const isConnectionActionBusy = isConnecting || connectionState.status === "connecting";
  const isRemoteWorkspace = isRemoteConnectionWorkspace(workspace);
  const canRecover = isRemoteWorkspace && connectionState.status === "error";
  const taskLoadError = getWorkspaceTaskLoadErrorDisplay(workspace, group.error);
  const connectionIssueMessage = connectionState.status === "error"
    ? connectionState.message?.trim() || taskLoadError.message
    : group.error?.trim() || taskLoadError.message;
  const showRemoteConnectionIssue =
    (isRemoteWorkspace || isRemoteConnectionErrorMessage(connectionIssueMessage)) &&
    Boolean(connectionIssueMessage) &&
    (connectionState.status === "error" || group.status === "error");
  const isExpanded = ctx.expandedWorkspaceIds.has(workspace.id);
  const isSelected = ctx.selectedWorkspaceId === workspace.id;

  const statusLabel = (() => {
    if (showRemoteConnectionIssue) return t("workspace_list.unavailable");
    if (connectionState.status === "error") return connectionState.message?.trim() || taskLoadError.message;
    if (group.status === "error") return taskLoadError.label;
    if (isConnectionActionBusy) return t("workspace_list.connecting");
    if (isRemoteWorkspace && connectionState.status === "connected") return connectionState.message?.trim() || t("workspace_list.connected");
    if (!ctx.developerMode) return "";
    if (isSelected) return t("workspace.selected");
    return workspaceKindLabel(workspace);
  })();

  const pinnedIds = usePinnedSessionIds();
  const unreadIds = useUnreadSessionIds();
  const needsAttentionIds = useNeedsAttentionSessionIds();
  const orderIds = useSessionOrder(workspace.id);
  const { groups: wsGroups, assignments: wsAssignments } = useWorkspaceGroups(workspace.id);
  const store = useSessionManagementStore;

  const { active: activeSessions } = React.useMemo(
    () => partitionArchivedSessions(group.sessions),
    [group.sessions],
  );
  const selectedRootId = ctx.selectedSessionId
    ? tree.ancestorIdsBySessionId.get(ctx.selectedSessionId)?.[0] ?? ctx.selectedSessionId
    : undefined;
  const visibleRootCount = previewCount;
  const sessionRows = flattenSessionRows(
    group.sessions,
    wsGroups.length > 0 ? Number.MAX_SAFE_INTEGER : visibleRootCount,
    tree,
    ctx.expandedSessionIds,
    forcedExpandedSessionIds,
    EMPTY_PINNED_IDS,
    orderIds,
    { exclude: pinnedIds },
    isSelected ? selectedRootId : undefined,
  );
  const visibleRootIds = React.useMemo(
    () => sessionRows.flatMap((row) => (row.depth === 0 ? [row.session.id] : [])),
    [sessionRows],
  );
  const activeRootCount = React.useMemo(
    () => getRootSessions(activeSessions).filter((session) => !pinnedIds.has(session.id)).length,
    [activeSessions, pinnedIds],
  );
  const remainingRootSessions = Math.max(0, activeRootCount - visibleRootCount);
  const showMoreLabel = remainingRootSessions > 0
    ? t("workspace_list.show_more", {
      count: Math.min(SESSIONS_PAGE_SIZE, remainingRootSessions),
    })
    : t("workspace_list.show_more_fallback");

  return (
    <SidebarGroup className={className}>
      <SidebarGroupContent>
        <SidebarMenu>
          <Collapsible
            render={<SidebarMenuItem />}
            open={isExpanded}
            onOpenChange={() => ctx.toggleWorkspaceExpanded(workspace.id)}
            className="group/collapsible"
          >
            <div className="group/workspace-header relative max-md:hidden">
              <WorkspaceHeader
                workspace={workspace}
                statusLabel={statusLabel}
                isError={group.status === "error"}
                isLoading={isConnecting}
                onTitlePointerDown={onWorkspaceTitlePointerDown}
              />
              {/* Sibling of the row button, not a child of it: nested buttons are
                  invalid HTML and hydrated as an error. Mirrors the actions
                  cluster below. */}
              {isConnecting ? null : (
                <div className="absolute left-1.5 top-1/2 z-10 flex -translate-y-1/2">
                  <WorkspaceAvatarPicker workspaceId={workspace.id} label={workspaceLabel(workspace)} sizeClass="size-3.5" />
                </div>
              )}
              <div
                data-workspace-actions
                className="group/workspace-actions absolute right-8 top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5 opacity-0 pointer-events-none transition-opacity group-hover/workspace-header:opacity-100 group-hover/workspace-header:pointer-events-auto group-focus-within/workspace-actions:opacity-100 group-focus-within/workspace-actions:pointer-events-auto group-has-data-popup-open/workspace-header:opacity-100 group-has-data-popup-open/workspace-header:pointer-events-auto"
              >
                <Button
                  variant="ghost"
                  size="icon"
                  data-workspace-new-task
                  className="size-5 text-muted-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    ctx.onCreateTaskInWorkspace(workspace.id);
                  }}
                  aria-label={t("session.new_task")}
                  title={t("session.new_task")}
                >
                  <Plus className="size-4" />
                </Button>
                <WorkspaceActionsMenu
                  workspace={workspace}
                  isConnectionActionBusy={isConnectionActionBusy}
                  canRecover={canRecover}
                  className="size-5 text-muted-foreground"
                />
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-2 top-1/2 z-10 size-5 -translate-y-1/2 text-muted-foreground flex items-center justify-center group/expand-collapse-button"
                aria-label={isExpanded ? t("sidebar.collapse") : t("sidebar.expand")}
                aria-expanded={isExpanded}
                onClick={(e) => {
                  e.stopPropagation();
                  ctx.toggleWorkspaceExpanded(workspace.id);
                }}
              >
                <ChevronRight className={cn("size-4 transition-transform duration-200 text-muted-foreground group-hover/expand-collapse-button:text-foreground", isExpanded && "rotate-90")} />
              </Button>
            </div>

            <CollapsibleContent className="pt-px">
              <SidebarMenuSub>
                {showRemoteConnectionIssue ? (
                  <RemoteConnectionIssueCard
                    message={connectionIssueMessage}
                    tone={taskLoadError.tone}
                    canRecover={canRecover}
                    busy={isConnectionActionBusy}
                    onRecover={() => {
                      void Promise.resolve(ctx.onRecoverWorkspace(workspace.id));
                    }}
                    onTest={() => {
                      void Promise.resolve(ctx.onTestWorkspaceConnection(workspace.id));
                    }}
                    onEdit={() => {
                      ctx.onEditWorkspaceConnection(workspace.id);
                    }}
                  />
                ) : group.status === "loading" && group.sessions.length === 0 ? null : activeSessions.length > 0 ? (
                  <>
                    {wsGroups.length > 0 ? (
                      <GroupedSessionList
                        sessionRows={sessionRows}
                        groups={wsGroups}
                        assignments={wsAssignments}
                        pinnedIds={pinnedIds}
                        tree={tree}
                        workspaceId={workspace.id}
                        forcedExpandedSessionIds={forcedExpandedSessionIds}
                        store={store}
                      />
                    ) : (
                      <Reorder.Group
                        as="div"
                        axis="y"
                        values={visibleRootIds}
                        onReorder={(ids) => {
                          const visible = new Set(ids);
                          const allRootIds = getRootSessions(activeSessions).map((s) => s.id);
                          const full = [...ids, ...allRootIds.filter((id) => !visible.has(id))];
                          store.getState().reorderSessions(workspace.id, full);
                        }}
                        className="flex flex-col gap-0.5"
                      >
                        {sessionRows.map((row) => (
                          <SessionMenuItem
                            key={row.session.id}
                            {...getSessionRowProps(row, ctx, {
                              workspaceId: workspace.id,
                              tree,
                              forcedExpandedSessionIds,
                              pinnedIds,
                              unreadIds,
                              needsAttentionIds,
                              draggable: row.depth === 0,
                            })}
                          />
                        ))}
                      </Reorder.Group>
                    )}
                    {wsGroups.length === 0 && activeRootCount > visibleRootCount ? (
                      <ShowMoreSessionsButton
                        label={showMoreLabel}
                        onClick={() => showMoreSessions(workspace.id, activeRootCount, visibleRootCount)}
                      />
                    ) : null}
                  </>
                ) : group.status === "error" ? (
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton
                      aria-disabled
                      className={cn("text-xs", taskLoadError.tone === "offline" ? "text-amber-600" : "text-destructive")}
                    >
                      <span className="truncate">{taskLoadError.message}</span>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                ) : (
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton
                      className="text-muted-foreground text-xs"
                      onClick={() => ctx.onCreateTaskInWorkspace(workspace.id)}
                      aria-disabled={ctx.newTaskDisabled}
                    >
                      <span className="truncate">
                        {isRemoteWorkspace && connectionState.status === "connected"
                          ? connectionState.message?.trim() || t("workspace.connected_no_tasks")
                          : t("workspace.no_tasks")}
                      </span>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                )}
              </SidebarMenuSub>
            </CollapsibleContent>
          </Collapsible>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

const EMPTY_PINNED_IDS = new Set<string>();
const UNGROUPED_GROUP_ID = "__sofia_ungrouped";

function SessionGroupActions({ group, groups, workspaceId, count }: {
  group: SessionGroupDefinition;
  groups: SessionGroupDefinition[];
  workspaceId: string;
  count: number;
}) {
  const ctx = useSidebarContext();
  const [expanded, setExpanded] = React.useState(false);
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [renameLabel, setRenameLabel] = React.useState(group.label);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleteDestination, setDeleteDestination] = React.useState(UNGROUPED_GROUP_ID);
  const otherGroups = groups.filter((candidate) => candidate.id !== group.id);
  const trimmedRenameLabel = renameLabel.trim();
  const deleteDestinationLabel = deleteDestination === UNGROUPED_GROUP_ID
    ? t("session_management.ungrouped")
    : otherGroups.find((candidate) => candidate.id === deleteDestination)?.label;

  React.useEffect(() => {
    if (!renameOpen) setRenameLabel(group.label);
  }, [group.label, renameOpen]);

  const saveRename = () => {
    if (!trimmedRenameLabel) return;
    useSessionManagementStore.getState().renameGroup(workspaceId, group.id, trimmedRenameLabel);
    setRenameOpen(false);
  };

  return (
    <>
      <span
        data-session-group-actions={group.id}
        className={cn(
          "relative ml-auto flex h-5 shrink-0 items-center justify-end overflow-hidden transition-[width] duration-150",
          expanded ? "w-15" : "w-4",
        )}
        onMouseLeave={() => setExpanded(false)}
      >
        <span data-session-group-count className="text-[10px] tabular-nums text-muted-foreground/70 group-hover/separator:hidden">
          {count}
        </span>
        {!expanded ? (
          <button
            type="button"
            className="hidden size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-foreground group-hover/separator:flex"
            onMouseEnter={() => setExpanded(true)}
            onFocus={() => setExpanded(true)}
            onClick={(event) => event.stopPropagation()}
            aria-label={t("session_management.group_actions")}
          >
            <MoreHorizontal className="size-3.5" />
          </button>
        ) : (
          <span className="flex items-center">
            <button
              type="button"
              className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
              onClick={(event) => {
                event.stopPropagation();
                ctx.onCreateTaskInWorkspace(workspaceId, group.id);
                setExpanded(false);
              }}
              aria-label={t("session_management.new_session_in_group")}
            >
              <Plus className="size-3" />
            </button>
            <button
              type="button"
              className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
              onClick={(event) => {
                event.stopPropagation();
                setRenameLabel(group.label);
                setRenameOpen(true);
              }}
              aria-label={t("session_management.rename_group")}
            >
              <Pencil className="size-3" />
            </button>
            <button
              type="button"
              className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={(event) => {
                event.stopPropagation();
                setDeleteDestination(UNGROUPED_GROUP_ID);
                setDeleteOpen(true);
              }}
              aria-label={t("session_management.delete_group")}
            >
              <Trash2 className="size-3" />
            </button>
          </span>
        )}
      </span>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("session_management.rename_group")}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameLabel}
            onChange={(event) => setRenameLabel(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") saveRename();
            }}
            aria-label={t("session_management.group_name")}
          />
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>
              {t("common.cancel")}
            </DialogClose>
            <Button type="button" disabled={!trimmedRenameLabel} onClick={saveRename}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("session_management.delete_group")}</DialogTitle>
          </DialogHeader>
          <label className="grid gap-2 text-sm font-medium">
            {t("session_management.move_sessions_to")}
            <Select
              value={deleteDestination}
              onValueChange={(value) => setDeleteDestination(value ?? UNGROUPED_GROUP_ID)}
            >
              <SelectTrigger className="w-full rounded-xl" data-destination-group-id={deleteDestination}>
                <SelectValue>{deleteDestinationLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItem value={UNGROUPED_GROUP_ID}>{t("session_management.ungrouped")}</SelectItem>
                {otherGroups.map((candidate) => (
                  <SelectItem key={candidate.id} value={candidate.id}>{candidate.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>
              {t("common.cancel")}
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                useSessionManagementStore.getState().removeGroup(
                  workspaceId,
                  group.id,
                  deleteDestination === UNGROUPED_GROUP_ID ? null : deleteDestination,
                );
                setDeleteOpen(false);
              }}
            >
              {t("common.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SessionGroupSeparator({ label, count, expanded, onToggle, group, groups, workspaceId, onTitlePointerDown }: {
  label: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  group?: SessionGroupDefinition;
  groups?: SessionGroupDefinition[];
  workspaceId?: string;
  onTitlePointerDown?: React.PointerEventHandler<HTMLSpanElement>;
}) {
  return (
    <div
      data-session-group={group?.id}
      role="button"
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        onToggle();
      }}
      className={cn("group/separator flex h-8 w-full items-center gap-2 rounded-md pe-2 text-left transition-colors hover:bg-sidebar-accent/50")}
      style={{ paddingInlineStart: sidebarRowPaddingInlineStart(0) }}
      aria-expanded={expanded}
    >
      <SidebarGlyphSlot>
        <ChevronRight className={cn("size-3.5 text-muted-foreground transition-transform duration-200", expanded && "rotate-90")} />
      </SidebarGlyphSlot>
      <span
        className={cn("min-w-0 flex-1 cursor-grab touch-none ow-fade-truncate active:cursor-grabbing", SIDEBAR_SECTION_LABEL)}
        onPointerDown={onTitlePointerDown}
      >
        {label}
      </span>
      {group && groups && workspaceId ? (
        <SessionGroupActions group={group} groups={groups} workspaceId={workspaceId} count={count} />
      ) : (
        <span className="ml-auto text-[10px] tabular-nums text-muted-foreground/70">{count}</span>
      )}
    </div>
  );
}

/** Drop zone wrapping a group's header + sessions. Dropping a session anywhere in the zone assigns it to this group. */
function GroupDropZone({ groupId, workspaceId, children }: {
  groupId: string | null;
  workspaceId: string;
  children: React.ReactNode;
}) {
  const [dragOver, setDragOver] = React.useState(false);
  const store = useSessionManagementStore;

  return (
    <div
      className={cn(
        "rounded transition-colors",
        dragOver && "bg-accent/40 ring-1 ring-accent/60",
      )}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(TASK_DRAG_TYPE)) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        // Only clear when leaving this container, not when entering a child.
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setDragOver(false);
        }
      }}
      onDrop={(e) => {
        setDragOver(false);
        const sessionId = e.dataTransfer.getData(TASK_DRAG_TYPE);
        if (sessionId) {
          store.getState().assignGroup(workspaceId, sessionId, groupId);
        }
      }}
    >
      {children}
    </div>
  );
}

/** Renders sessions partitioned by group. Empty groups always show. Ungrouped sessions render at the end. */
function GroupedSessionList({ sessionRows, groups, assignments, pinnedIds, tree, workspaceId, forcedExpandedSessionIds, store }: {
  sessionRows: FlattenedSessionRow[];
  groups: SessionGroupDefinition[];
  assignments: Record<string, string>;
  pinnedIds: Set<string>;
  tree: SessionTreeState;
  workspaceId: string;
  forcedExpandedSessionIds: Set<string>;
  store: typeof useSessionManagementStore;
}) {
  const ctx = useSidebarContext();
  const unreadIds = useUnreadSessionIds();
  const needsAttentionIds = useNeedsAttentionSessionIds();
  const [previewCountByGroup, setPreviewCountByGroup] = React.useState<Record<string, number>>({});
  const selectedRootId = ctx.selectedSessionId
    ? tree.ancestorIdsBySessionId.get(ctx.selectedSessionId)?.[0] ?? ctx.selectedSessionId
    : undefined;

  const groupPreviewCount = (groupId: string) =>
    previewCountByGroup[groupId] ?? MAX_SESSIONS_PREVIEW;

  const showMoreInGroup = React.useCallback((groupId: string, totalCount: number) => {
    setPreviewCountByGroup((current) => ({
      ...current,
      [groupId]: nextSessionPreviewCount(
        current[groupId] ?? MAX_SESSIONS_PREVIEW,
        current[groupId] ?? MAX_SESSIONS_PREVIEW,
        totalCount,
      ),
    }));
  }, []);

  // Partition root rows into per-group buckets + ungrouped.
  const rootRowsByGroup = new Map<string, FlattenedSessionRow[]>();
  const ungroupedRows: FlattenedSessionRow[] = [];
  // Child rows follow their parent regardless of group.
  const childrenByParent = new Map<string, FlattenedSessionRow[]>();
  const rowIndexById = new Map(sessionRows.map((row, index) => [row.session.id, index]));

  for (const row of sessionRows) {
    if (row.depth > 0) {
      const rowIndex = rowIndexById.get(row.session.id);
      if (rowIndex === undefined) continue;
      let parentId: string | null = null;
      for (let j = rowIndex - 1; j >= 0; j--) {
        if (sessionRows[j].depth < row.depth) { parentId = sessionRows[j].session.id; break; }
      }
      if (parentId) {
        const kids = childrenByParent.get(parentId) ?? [];
        kids.push(row);
        childrenByParent.set(parentId, kids);
      }
      continue;
    }
    const groupId = assignments[row.session.id];
    if (groupId && groups.some((g) => g.id === groupId)) {
      const bucket = rootRowsByGroup.get(groupId) ?? [];
      bucket.push(row);
      rootRowsByGroup.set(groupId, bucket);
    } else {
      ungroupedRows.push(row);
    }
  }

  const renderRow = (row: FlattenedSessionRow) => (
    <React.Fragment key={row.session.id}>
      <SessionMenuItem
        {...getSessionRowProps(row, ctx, {
          workspaceId,
          tree,
          forcedExpandedSessionIds,
          pinnedIds,
          unreadIds,
          needsAttentionIds,
        })}
      />
      {(childrenByParent.get(row.session.id) ?? []).map(renderRow)}
    </React.Fragment>
  );

  const renderGroup = (group: SessionGroupDefinition) => {
    const rows = rootRowsByGroup.get(group.id) ?? [];
    const expanded = !(store.getState().groupsByWorkspace[workspaceId]?.collapsedGroupIds ?? []).includes(group.id);
    const limit = groupPreviewCount(group.id);

    return (
      <SessionGroupSection
        key={group.id}
        group={group}
        rows={rows}
        expanded={expanded}
        workspaceId={workspaceId}
        store={store}
        renderRow={renderRow}
        previewCount={limit}
        onShowMore={() => showMoreInGroup(group.id, rows.length)}
        selectedRootId={selectedRootId}
      />
    );
  };

  const ungroupedExpanded = !(store.getState().groupsByWorkspace[workspaceId]?.collapsedGroupIds ?? []).includes(UNGROUPED_GROUP_ID);
  const ungroupedLimit = groupPreviewCount(UNGROUPED_GROUP_ID);
  const visibleUngroupedRows = ungroupedRows.slice(0, ungroupedLimit);
  const ungroupedActiveRow = selectedRootId &&
    !visibleUngroupedRows.some((row) => row.session.id === selectedRootId)
    ? ungroupedRows.find((row) => row.session.id === selectedRootId)
    : undefined;
  const ungroupedRowsToRender = ungroupedActiveRow
    ? [...visibleUngroupedRows, ungroupedActiveRow]
    : visibleUngroupedRows;
  const ungroupedRemaining = Math.max(0, ungroupedRows.length - ungroupedLimit);
  const visibleUngroupedRootIds = ungroupedRowsToRender.map((r) => r.session.id);

  return (
    <>
      <Reorder.Group
        as="div"
        axis="y"
        values={groups.map((group) => group.id)}
        onReorder={(ids) => store.getState().reorderGroups(workspaceId, ids)}
        className="flex flex-col gap-0.5"
      >
        {groups.map(renderGroup)}
      </Reorder.Group>
      {ungroupedRows.length > 0 ? (
        <GroupDropZone groupId={null} workspaceId={workspaceId}>
          <Collapsible
            open={ungroupedExpanded}
            onOpenChange={() => store.getState().toggleGroupExpanded(workspaceId, UNGROUPED_GROUP_ID)}
          >
            <SessionGroupSeparator
              label={t("session_management.ungrouped")}
              count={ungroupedRows.length}
              expanded={ungroupedExpanded}
              onToggle={() => store.getState().toggleGroupExpanded(workspaceId, UNGROUPED_GROUP_ID)}
            />
            <CollapsibleContent>
              <Reorder.Group
                as="div"
                axis="y"
                values={visibleUngroupedRootIds}
                onReorder={(ids) => {
                  const allRootIds = sessionRows.filter((r) => r.depth === 0).map((r) => r.session.id);
                  const ungroupedSet = new Set(ungroupedRows.map((r) => r.session.id));
                  const visibleSet = new Set(ids);
                  const fullUngrouped = [...ids, ...ungroupedRows.map((r) => r.session.id).filter((id) => !visibleSet.has(id))];
                  let ui = 0;
                  const full = allRootIds.map((id) => ungroupedSet.has(id) ? fullUngrouped[ui++] : id);
                  store.getState().reorderSessions(workspaceId, full);
                }}
                className="flex flex-col gap-0.5"
              >
                {ungroupedRowsToRender.map((row) => (
                  <React.Fragment key={row.session.id}>
                    <SessionMenuItem
                      {...getSessionRowProps(row, ctx, {
                        workspaceId,
                        tree,
                        forcedExpandedSessionIds,
                        pinnedIds,
                        unreadIds,
                        needsAttentionIds,
                        draggable: row.depth === 0,
                      })}
                    />
                    {(childrenByParent.get(row.session.id) ?? []).map(renderRow)}
                  </React.Fragment>
                ))}
              </Reorder.Group>
              {ungroupedRemaining > 0 ? (
                <ShowMoreSessionsButton
                  label={t("workspace_list.show_more", { count: Math.min(SESSIONS_PAGE_SIZE, ungroupedRemaining) })}
                  onClick={() => showMoreInGroup(UNGROUPED_GROUP_ID, ungroupedRows.length)}
                />
              ) : null}
            </CollapsibleContent>
          </Collapsible>
        </GroupDropZone>
      ) : null}
    </>
  );
}

function SessionGroupSection({ group, rows, expanded, workspaceId, store, renderRow, previewCount, onShowMore, selectedRootId }: {
  group: SessionGroupDefinition;
  rows: FlattenedSessionRow[];
  expanded: boolean;
  workspaceId: string;
  store: typeof useSessionManagementStore;
  renderRow: (row: FlattenedSessionRow) => React.ReactNode;
  previewCount: number;
  onShowMore: () => void;
  selectedRootId?: string;
}) {
  const dragControls = useDragControls();
  const visibleRows = rows.slice(0, previewCount);
  const activeRow = selectedRootId &&
    !visibleRows.some((row) => row.session.id === selectedRootId)
    ? rows.find((row) => row.session.id === selectedRootId)
    : undefined;
  const rowsToRender = activeRow ? [...visibleRows, activeRow] : visibleRows;
  const remaining = Math.max(0, rows.length - previewCount);

  return (
    <Reorder.Item
      as="div"
      value={group.id}
      id={group.id}
      layout="position"
      dragElastic={0}
      dragListener={false}
      dragControls={dragControls}
      transformTemplate={(_latest, generated) => generated.replace(/ ?scale[XY]?\([^)]*\)/g, "")}
    >
      <GroupDropZone groupId={group.id} workspaceId={workspaceId}>
        <Collapsible
          open={expanded}
          onOpenChange={() => store.getState().toggleGroupExpanded(workspaceId, group.id)}
          className="group/session-group"
        >
          <SessionGroupSeparator
            label={group.label}
            count={rows.length}
            expanded={expanded}
            onToggle={() => store.getState().toggleGroupExpanded(workspaceId, group.id)}
            group={group}
            groups={store.getState().groupsByWorkspace[workspaceId]?.groups ?? []}
            workspaceId={workspaceId}
            onTitlePointerDown={(event) => dragControls.start(event)}
          />
          <CollapsibleContent className="flex flex-col gap-0.5">
            {rowsToRender.length > 0
              ? (
                <>
                  {rowsToRender.map(renderRow)}
                  {remaining > 0 ? (
                    <ShowMoreSessionsButton
                      label={t("workspace_list.show_more", { count: Math.min(SESSIONS_PAGE_SIZE, remaining) })}
                      onClick={onShowMore}
                    />
                  ) : null}
                </>
              )
              : (
                <SidebarMenuSubItem>
                  <SidebarMenuSubButton aria-disabled className="text-muted-foreground text-xs italic">
                    <span className="truncate">{t("session_management.empty_group")}</span>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              )}
          </CollapsibleContent>
        </Collapsible>
      </GroupDropZone>
    </Reorder.Item>
  );
}

type SessionMenuItemProps = {
  session: SessionListItem;
  depth: number;
  workspaceId: string;
  hasChildren: boolean;
  isExpanded: boolean;
  isSelected: boolean;
  isActiveWorkspace: boolean;
  status?: string;
  isUnread: boolean;
  needsAttention: boolean;
  shortcutDigit: number | undefined;
  isPinned?: boolean;
  draggable?: boolean;
  workspaceName?: string;
};

type SessionRowSource = {
  workspaceId: string;
  tree: SessionTreeState;
  forcedExpandedSessionIds: Set<string>;
  pinnedIds: Set<string>;
  unreadIds: Set<string>;
  needsAttentionIds: Set<string>;
  workspaceName?: string;
  draggable?: boolean;
};

function getSessionRowProps(
  row: FlattenedSessionRow,
  ctx: SidebarContextValue,
  source: SessionRowSource,
): SessionMenuItemProps {
  const sessionId = row.session.id;
  return {
    session: row.session,
    depth: row.depth,
    workspaceId: source.workspaceId,
    workspaceName: source.workspaceName,
    hasChildren: (source.tree.descendantCountBySessionId.get(sessionId) ?? 0) > 0,
    isExpanded: ctx.expandedSessionIds.has(sessionId) ||
      source.forcedExpandedSessionIds.has(sessionId),
    isSelected: ctx.selectedSessionId === sessionId,
    isActiveWorkspace: ctx.selectedWorkspaceId === source.workspaceId,
    status: ctx.sessionStatusById?.[sessionId],
    isUnread: source.unreadIds.has(sessionId),
    needsAttention: source.needsAttentionIds.has(sessionId),
    shortcutDigit: ctx.sessionNumberShortcutByTarget.get(
      sessionNumberShortcutTargetKey(source.workspaceId, sessionId),
    ),
    isPinned: source.pinnedIds.has(sessionId),
    draggable: source.draggable,
  };
}

function SessionNumberShortcutSlot({ digit, os }: {
  digit: number | undefined;
  os: SidebarSessionActions["sessionNumberShortcutOs"];
}) {
  if (digit === undefined) return null;

  const label = sessionNumberShortcutLabel(os, digit);

  return (
    <span
      data-session-action-slot="number-shortcut"
      aria-hidden="true"
      className={cn(
        "hidden h-5 shrink-0 items-center justify-center group-hover/menu-sub-item:flex group-focus-within/menu-sub-item:flex",
        os === "macos" ? "w-8" : "w-11",
      )}
    >
      <kbd
        data-session-shortcut-badge={digit}
        className="inline-flex h-5 items-center justify-center rounded-md border border-sidebar-border/70 bg-sidebar-accent/80 px-1.5 font-sans text-[10px] font-medium leading-none tracking-tight text-sidebar-foreground/70 shadow-xs"
      >
        {label}
      </kbd>
    </span>
  );
}

function SessionMenuItemImpl({
  session,
  workspaceId,
  depth,
  hasChildren,
  isExpanded,
  isSelected,
  isActiveWorkspace,
  status: sessionActivityStatus,
  isUnread: isUnreadFlag,
  needsAttention,
  shortcutDigit,
  isPinned = false,
  draggable = false,
  workspaceName,
}: SessionMenuItemProps) {
  const sessionActions = useSidebarSessionActions();
  const [isTitleHovered, setIsTitleHovered] = React.useState(false);
  const [isTitleFocused, setIsTitleFocused] = React.useState(false);
  const itemRef = React.useRef<HTMLLIElement>(null);
  const displayTitle = getDisplaySessionTitle(session.title);
  const itemTitle = workspaceName ? `${displayTitle} — ${workspaceName}` : displayTitle;
  const resolvedActiveWork = isActiveWorkSessionStatus(sessionActivityStatus);
  const isUnread = isUnreadFlag && !isSelected;
  const isArchived = isSessionArchived(session);
  const relativeTime = formatSessionRelativeTime(session.time?.updated ?? session.time?.created);
  const ariaKeyShortcuts = shortcutDigit === undefined
    ? undefined
    : sessionNumberAriaKeyShortcut(sessionActions.sessionNumberShortcutOs, shortcutDigit);

  // New activity moves the open task (usually to the top); keep it in view.
  // `nearest` scrolls only when the row is actually off-screen.
  const activityAt = session.time?.updated;
  React.useEffect(() => {
    if (!isSelected) return;
    itemRef.current?.scrollIntoView({ block: "nearest" });
  }, [isSelected, activityAt]);

  const hasPullRequests = usePullRequests((state) => Boolean(state.byTask[session.id]?.length));
  const planProgress = useCodexSessionStore((state) => {
    const plan = state.sessions[session.id]?.plan;
    return plan?.length ? plan.filter((step) => step.status === "completed").length / plan.length : 0;
  });

  const openSession = () => {
    useSessionManagementStore.getState().clearUnread(session.id);
    useSessionManagementStore.getState().clearNeedsAttention(session.id);
    sessionActions.onOpenSession(workspaceId, session.id);
  };

  const askTask = (text: string) => {
    const isOpen = sendToTask(session.id, text);
    openSession();
    if (isOpen) return;
    // The task sends it once it has opened, unless something is half written there.
    const composer = useComposerStateStore.getState();
    const draft = getComposerDraft(composer, session.id);
    composer.setDraft(session.id, appendToDraft(draft, text));
    if (!draft.trim()) markComposerAutoSend(session.id);
  };

  const prefetchSession = () => {
    if (!isActiveWorkspace) {
      return;
    }

    sessionActions.onPrefetchSession?.(workspaceId, session.id);
  };

  const handlePointerEnter = (event: React.PointerEvent) => {
    prefetchSession();
    if (event.pointerType === "mouse") setIsTitleHovered(true);
  };

  const titleIntent = isTitleFocused ? "focus" : isTitleHovered ? "hover" : null;

  const dragProps = depth === 0 ? {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(TASK_DRAG_TYPE, session.id);
      e.dataTransfer.effectAllowed = "copyMove";
      setTaskDragImage(e.dataTransfer, displayTitle);
      const row = e.currentTarget;
      // After the drag has begun: changing the page during dragstart cancels it.
      setTimeout(() => {
        row.setAttribute("data-dragging", "");
        useTaskDrag.setState({ task: { sessionId: session.id, workspaceId, title: displayTitle } });
      });
    },
    onDragEnd: (e: React.DragEvent) => {
      const row = e.currentTarget;
      setTimeout(() => {
        row.removeAttribute("data-dragging");
        useTaskDrag.setState({ task: null });
      });
    },
  } : {};

  const accessibleState = resolvedActiveWork && isSessionActivityStatus(sessionActivityStatus)
    ? `${displayTitle}, ${getSessionActivityStatusLabel(sessionActivityStatus)}`
    : isNeedsAttentionSessionStatus(sessionActivityStatus)
      ? `${displayTitle}, ${t("workspace_list.session_needs_attention")}`
      : isUnread
        ? `${displayTitle}, ${t("workspace_list.session_unread")}`
        : itemTitle;

  const visualDepth = depth;
  const rowButtonClass = cn(
    // Soft pill @ 11px radius from Paper; overlay tint adapts to theme
    // (light: --ow-light-hover ≈ black/5, dark: #FFFFFF17 ≈ white/9).
    // Nesting uses inline padding so each depth level steps 12px (not a binary nest).
    "relative h-7 rounded-md transition-[padding,background-color] duration-75 pe-9 group-hover/menu-sub-item:pe-18 group-has-data-popup-open/menu-sub-item:pe-18 group-hover/menu-sub-item:bg-black/[0.05] dark:group-hover/menu-sub-item:bg-white/[0.09] data-active:bg-black/[0.07] dark:data-active:bg-white/[0.12] text-[13px] text-sidebar-foreground/80 data-active:text-sidebar-foreground",
  );
  const rowButtonStyle = {
    paddingInlineStart: sidebarRowPaddingInlineStart(visualDepth),
  } as const;

  // Once a result has been seen, what is left of the task is its pull requests.
  // They sit on the left because hovering the row moves everything on its right.
  const showsPullRequests = hasPullRequests && !isUnread && !needsAttention && !isNeedsAttentionSessionStatus(sessionActivityStatus);

  // Pinned/archived rows identify their workspace via the tooltip title
  // only — no workspace color dot in these sections.
  const leading = resolvedActiveWork ? (
    <SessionLoadingIndicator status={sessionActivityStatus} isActiveWork progress={planProgress} />
  ) : showsPullRequests ? (
    <PullRequestChip sessionId={session.id} onSendToTask={askTask} />
  ) : (
    <SidebarGlyphSlot>
      <SessionOutcomeIndicator
        status={sessionActivityStatus}
        isActiveWork={false}
        isUnread={isUnread}
        needsAttention={needsAttention}
      />
    </SidebarGlyphSlot>
  );

  const trailing = (
    <>
      {relativeTime ? (
        <span aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 select-none text-xs tabular-nums text-studio-faint max-lg:hidden pointer-coarse:hidden group-hover/menu-sub-item:opacity-0 group-focus-within/menu-sub-item:opacity-0 group-has-data-popup-open/menu-sub-item:opacity-0">
          {relativeTime}
        </span>
      ) : null}
      <SessionHoverQuickActions
        sessionId={session.id}
        isPinned={isPinned}
        isArchived={isArchived}
        relativeTime={relativeTime}
      />
    </>
  );

  const item = hasChildren ? (
    <Collapsible
      open={isExpanded}
      onOpenChange={() => sessionActions.toggleSessionExpanded(session.id)}
      className="group/session-collapsible"
    >
      <SidebarMenuSubItem
        ref={itemRef}
        {...dragProps}
        data-sidebar-session-id={session.id}
        data-sidebar-session-workspace-id={workspaceId}
        data-sidebar-nest-depth={visualDepth}
      >
        <SessionContextMenu sessionId={session.id} workspaceId={workspaceId} isPinned={isPinned} isArchived={isArchived}>
          <CollapsibleTrigger
            render={
              <SidebarMenuSubButton
                className={rowButtonClass}
                style={rowButtonStyle}
                isActive={isSelected}
                data-session-tab-id={session.id}
                data-session-tab-active={isSelected ? "true" : undefined}
                onClick={openSession}
                onPointerEnter={handlePointerEnter}
                onPointerLeave={() => setIsTitleHovered(false)}
                onFocus={() => {
                  prefetchSession();
                  setIsTitleFocused(true);
                }}
                onBlur={() => setIsTitleFocused(false)}
                aria-label={accessibleState}
                aria-description={shortcutDigit === undefined ? undefined : sessionNumberShortcutDescription(sessionActions.sessionNumberShortcutOs, shortcutDigit)}
                aria-keyshortcuts={ariaKeyShortcuts}
              >
                {leading}
                <SessionTitle intent={titleIntent} title={displayTitle} tooltip={itemTitle} />
                <SessionActivityBadge sessionId={session.id} />
                <SessionNumberShortcutSlot digit={shortcutDigit} os={sessionActions.sessionNumberShortcutOs} />
                <span className="flex size-6 shrink-0 items-center justify-center">
                  <ChevronRight className="size-4 text-muted-foreground transition-transform duration-200 group-data-open/session-collapsible:rotate-90 hover:text-foreground" />
                </span>
              </SidebarMenuSubButton>
            }
          />
        </SessionContextMenu>
        {trailing}
      </SidebarMenuSubItem>
    </Collapsible>
  ) : (
    <SidebarMenuSubItem
      ref={itemRef}
      {...dragProps}
      data-sidebar-session-id={session.id}
      data-sidebar-session-workspace-id={workspaceId}
      data-sidebar-nest-depth={visualDepth}
    >
      <SessionContextMenu sessionId={session.id} workspaceId={workspaceId} isPinned={isPinned} isArchived={isArchived}>
        <SidebarMenuSubButton
          isActive={isSelected}
          data-session-tab-id={session.id}
          data-session-tab-active={isSelected ? "true" : undefined}
          onClick={openSession}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={() => setIsTitleHovered(false)}
          onFocus={() => {
            prefetchSession();
            setIsTitleFocused(true);
          }}
          onBlur={() => setIsTitleFocused(false)}
          aria-label={accessibleState}
          aria-description={shortcutDigit === undefined ? undefined : sessionNumberShortcutDescription(sessionActions.sessionNumberShortcutOs, shortcutDigit)}
          aria-keyshortcuts={ariaKeyShortcuts}
          className={rowButtonClass}
          style={rowButtonStyle}
        >
          {leading}
          <SessionTitle intent={titleIntent} title={displayTitle} tooltip={itemTitle} />
          <SessionActivityBadge sessionId={session.id} />
          <SessionNumberShortcutSlot digit={shortcutDigit} os={sessionActions.sessionNumberShortcutOs} />
        </SidebarMenuSubButton>
      </SessionContextMenu>
      {trailing}
    </SidebarMenuSubItem>
  );

  if (!draggable) return item;

  return (
    <Reorder.Item
      as="div"
      value={session.id}
      id={session.id}
      layout="position"
      dragElastic={0}
      transformTemplate={(_latest, generated) => generated.replace(/ ?scale[XY]?\([^)]*\)/g, "")}
    >
      {item}
    </Reorder.Item>
  );
}

const sameSessionData = (left: SessionListItem, right: SessionListItem) =>
  left.id === right.id &&
  left.title === right.title &&
  left.time?.updated === right.time?.updated &&
  left.time?.created === right.time?.created &&
  left.time?.archived === right.time?.archived;

function areSessionMenuItemPropsEqual(
  previous: Readonly<SessionMenuItemProps>,
  next: Readonly<SessionMenuItemProps>,
) {
  return sameSessionData(previous.session, next.session) &&
    previous.depth === next.depth &&
    previous.workspaceId === next.workspaceId &&
    previous.workspaceName === next.workspaceName &&
    previous.hasChildren === next.hasChildren &&
    previous.isExpanded === next.isExpanded &&
    previous.isSelected === next.isSelected &&
    previous.isActiveWorkspace === next.isActiveWorkspace &&
    previous.status === next.status &&
    previous.isUnread === next.isUnread &&
    previous.needsAttention === next.needsAttention &&
    previous.shortcutDigit === next.shortcutDigit &&
    (previous.isPinned ?? false) === (next.isPinned ?? false) &&
    (previous.draggable ?? false) === (next.draggable ?? false);
}

const SessionMenuItem = React.memo(SessionMenuItemImpl, areSessionMenuItemPropsEqual);
