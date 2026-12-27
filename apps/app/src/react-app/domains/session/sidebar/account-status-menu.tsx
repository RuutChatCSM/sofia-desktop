/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SOFIA_CLOUD_AVAILABLE } from "@/app/cloud-availability";
import {
  BookOpen,
  LogOut,
  MessageCircleMore,
  MoreHorizontal,
  Settings,
  Sparkles,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { useNavigate } from "react-router";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { usePlatform } from "../../../kernel/platform";
import { isDenSessionRestoring, useDenAuth } from "../../cloud/den-auth-provider";
import { useControlAction, type SofiaControlAction } from "../../../shell/control/control-provider";
import { useShellConfig } from "../../../shell/shell-config";
import type { SofiaServerStatus } from "../../../../app/lib/sofia-server";
import {
  buildDenAuthUrl,
  clearDenSession,
  createDenClient,
  readDenBootstrapConfig,
  readDenSettings,
} from "../../../../app/lib/den";
import { markDesktopSignInInitiated } from "../../../../app/lib/den-sign-in-intent";
import { exchangeHandoffAndSignIn } from "../../../../app/lib/den-handoff";
import { parseManualAuthInput } from "../../../../app/lib/manual-auth-input";
import {
  sofiaConnectAttentionTitle,
  resolveSofiaConnectStatus,
  type SofiaConnectStatus,
} from "../../connections/sofia-connect-status";
import type { SessionCloudMcpMaintenanceState } from "../../connections/use-session-mcp-maintenance";
import {
  getSofiaModelsActionUrl,
  hasSofiaModelsProvider,
  hideSofiaModelsPromo,
  isSofiaModelsPromoHidden,
  sofiaModelsPromoChangedEvent,
  useSofiaModelsPromoEligibility,
} from "../../cloud/sofia-models-promo";

const DOCS_URL = "https://sofia.ruut.chat/docs";
const BOOT_STARTED_AT = Date.now();
const INITIALIZING_MS = 15_000;

type StatusDotVariant = "connected" | "loading" | "partial" | "disconnected";

function StatusDot({ variant }: { variant: StatusDotVariant }) {
  return (
    <span className="relative flex size-2 shrink-0 items-center justify-center">
      {variant === "loading" ? (
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-9/35" />
      ) : null}
      <span
        className={cn(
          "relative inline-flex size-2 rounded-full",
          variant === "connected" && "bg-green-9",
          variant === "loading" && "bg-amber-9",
          variant === "partial" && "bg-amber-9",
          variant === "disconnected" && "bg-red-9",
        )}
      />
    </span>
  );
}

type RuntimeStatus = {
  variant: StatusDotVariant;
  label: string;
  detail: string | null;
};

type RuntimeStatusInput = {
  clientConnected: boolean;
  sofiaServerStatus: SofiaServerStatus;
  loading?: boolean;
  initializing: boolean;
  reloadBusy?: boolean;
  reloadError?: string | null;
};

function resolveRuntimeStatus(input: RuntimeStatusInput): RuntimeStatus {
  if (input.reloadBusy) {
    return {
      variant: "loading",
      label: t("status.reloading_config"),
      detail: t("config.reload_now_desc"),
    };
  }
  if (input.reloadError) {
    return { variant: "disconnected", label: t("system.reload_failed"), detail: input.reloadError };
  }
  if (input.loading || (input.sofiaServerStatus === "disconnected" && input.initializing)) {
    return {
      variant: "loading",
      label: t("session.preparing_workspace"),
      detail: t("session.loading_detail"),
    };
  }
  if (input.clientConnected) {
    return { variant: "connected", label: t("status.ready_for_tasks"), detail: null };
  }
  if (input.sofiaServerStatus === "limited") {
    return { variant: "partial", label: t("status.limited_mode"), detail: t("status.limited_hint") };
  }
  return {
    variant: "disconnected",
    label: t("status.disconnected_label"),
    detail: t("status.disconnected_hint"),
  };
}

function connectDotVariant(status: SofiaConnectStatus): StatusDotVariant {
  if (status.state === "ready") return "connected";
  if (status.state === "checking") return "loading";
  return "disconnected";
}

/**
 * Non-developer mode shows one status row: the runtime status, unless
 * Connections needs attention (or is the only signal available).
 * Developer mode keeps the two separate rows.
 */
export function resolveCollapsedStatus(
  runtime: RuntimeStatus | null,
  connect: SofiaConnectStatus | null,
): RuntimeStatus | null {
  if (runtime && runtime.variant !== "connected") return runtime;
  if (connect && connect.state === "needs_attention") {
    return {
      variant: "disconnected",
      label: `Connections: ${connect.label}`,
      detail: connect.description,
    };
  }
  if (runtime) return runtime;
  if (connect) {
    return {
      variant: connectDotVariant(connect),
      label: `Connections: ${connect.label}`,
      detail: connect.description,
    };
  }
  return null;
}

function accountInitials(name: string | null, email: string) {
  const source = name?.trim() || email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function useSofiaModelsPromoVisible(hasSofiaModels: boolean) {
  const { config } = useShellConfig();
  const eligible = useSofiaModelsPromoEligibility();
  const [hidden, setHidden] = useState(isSofiaModelsPromoHidden);

  useEffect(() => {
    const sync = () => setHidden(isSofiaModelsPromoHidden());
    window.addEventListener(sofiaModelsPromoChangedEvent, sync);
    return () => window.removeEventListener(sofiaModelsPromoChangedEvent, sync);
  }, []);

  return eligible && config.cloudSignin && !hasSofiaModels && !hidden;
}

export type AccountStatusMenuProps = {
  clientConnected: boolean;
  sofiaServerStatus: SofiaServerStatus;
  developerMode: boolean;
  /** Hidden until a workspace is selected, matching the old status bar. */
  showConnectionStatus: boolean;
  providerConnectedIds: string[];
  mcpConnectedCount: number;
  loading?: boolean;
  reloadBusy?: boolean;
  reloadError?: string | null;
  sofiaConnectState?: SessionCloudMcpMaintenanceState;
  showSettingsButton?: boolean;
  onOpenAccountSettings?: () => void;
  onSendFeedback?: () => void;
};

function StatusRow({ row, testId }: { row: RuntimeStatus; testId?: string }) {
  return (
    <div data-testid={testId} className="flex items-start gap-2 text-xs">
      <span className="mt-1"><StatusDot variant={row.variant} /></span>
      <div className="min-w-0 leading-4">
        <div className="text-studio-muted">{row.label}</div>
        {row.detail ? <div className="mt-0.5 text-studio-faint">{row.detail}</div> : null}
      </div>
    </div>
  );
}

/** One button for nearly everyone; the code field only for a browser that can't hand back. */
function SignInSection(props: {
  codeOpen: boolean;
  onToggleCode: () => void;
  code: string;
  onCodeChange: (code: string) => void;
  busy: boolean;
  error: string | null;
  onSignIn: () => void;
  onSubmitCode: () => void;
}) {
  return (
    <div className="flex flex-col gap-1 p-1" onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key !== "Escape") event.stopPropagation(); }}>
      <Button size="sm" className="w-full max-lg:h-11" onClick={props.onSignIn}>{t("den.signin_button")}</Button>
      {props.codeOpen ? (
        <>
          <form className="mt-1 flex items-center gap-1" onSubmit={(event) => { event.preventDefault(); if (props.code.trim() && !props.busy) props.onSubmitCode(); }}>
            <Input
              id="account-paste-signin-code"
              autoFocus
              aria-label={t("den.paste_signin_code")}
              aria-invalid={Boolean(props.error)}
              value={props.code}
              onChange={(event) => props.onCodeChange(event.currentTarget.value)}
              placeholder={t("den.signin_link_placeholder")}
              className="h-7 min-w-0 flex-1 text-[13px] max-lg:h-11"
              disabled={props.busy}
            />
            <Button type="submit" variant="outline" size="sm" className="max-lg:h-11" aria-label={t("den.finish_signin")} disabled={props.busy || !props.code.trim()}>
              {props.busy ? t("den.finishing") : "Continue"}
            </Button>
          </form>
          {props.error ? <p role="alert" className="px-1 text-xs text-destructive">{props.error}</p> : null}
        </>
      ) : (
        <button type="button" className="rounded-md py-1 text-xs text-studio-muted outline-none hover:text-foreground focus-visible:underline" onClick={props.onToggleCode}>
          Browser didn’t come back? {t("den.paste_signin_code")}
        </button>
      )}
    </div>
  );
}

/**
 * Sidebar footer control: the signed-in account plus the live status the app
 * used to show in a full-width bottom status bar.
 */
export function AccountStatusMenu(props: AccountStatusMenuProps) {
  const denAuth = useDenAuth();
  const platform = usePlatform();
  const navigate = useNavigate();
  const { config: shellConfig } = useShellConfig();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const [pasteCode, setPasteCode] = useState("");
  const [pasteBusy, setPasteBusy] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(
    () => Date.now() - BOOT_STARTED_AT < INITIALIZING_MS,
  );

  const hasSofiaModels = useMemo(
    () => hasSofiaModelsProvider(props.providerConnectedIds),
    [props.providerConnectedIds],
  );
  const promoVisible = useSofiaModelsPromoVisible(hasSofiaModels);

  useEffect(() => {
    if (!initializing) return;
    const remaining = Math.max(0, INITIALIZING_MS - (Date.now() - BOOT_STARTED_AT));
    const timeout = window.setTimeout(() => setInitializing(false), remaining);
    return () => window.clearTimeout(timeout);
  }, [initializing]);

  const openSettings = props.onOpenAccountSettings;
  const openDocs = useCallback(() => platform.openLink(DOCS_URL), [platform]);

  const docsControlAction = useMemo<SofiaControlAction>(() => ({
    id: "status.docs.open",
    label: "Open Sofia docs",
    description: "Open the documentation from the account menu.",
    sideEffect: "external",
    targetRef: triggerRef,
    execute: openDocs,
  }), [openDocs]);
  useControlAction(docsControlAction);

  const feedbackControlAction = useMemo<SofiaControlAction>(() => ({
    id: "status.feedback.open",
    label: "Send feedback",
    description: "Open the Sofia feedback surface from the account menu.",
    sideEffect: "external",
    disabled: !props.onSendFeedback,
    targetRef: triggerRef,
    execute: () => props.onSendFeedback?.(),
  }), [props.onSendFeedback]);
  useControlAction(feedbackControlAction);

  const settingsControlAction = useMemo<SofiaControlAction>(() => ({
    id: "status.settings.open",
    label: "Open settings from the account menu",
    description: "Use the account menu in the sidebar footer.",
    sideEffect: "navigation",
    disabled: props.showSettingsButton === false || !openSettings,
    targetRef: triggerRef,
    execute: () => openSettings?.(),
  }), [openSettings, props.showSettingsButton]);
  useControlAction(settingsControlAction);

  const user = denAuth.user;
  const signedIn = denAuth.isSignedIn && user !== null;
  // A retained session still restores in the background; never flash "Sign
  // in". This covers both the initial check and a retained session whose
  // first check failed transiently (local server restart, control-plane
  // blip) and is being retried.
  const restoringSession = isDenSessionRestoring({
    status: denAuth.status,
    hasUser: user !== null,
  });
  const accountLabel = signedIn
    ? user.name?.trim() || user.email
    : !SOFIA_CLOUD_AVAILABLE
      ? "Account"
      : restoringSession ? "Sofia Cloud" : "Sign in";
  const accountDetail = signedIn
    ? (user.name ? user.email : "Sofia Cloud")
    : !SOFIA_CLOUD_AVAILABLE
      ? "Local build"
      : restoringSession ? "Restoring your session" : "Sofia Cloud";

  const runtimeStatus = props.showConnectionStatus
    ? resolveRuntimeStatus({
      clientConnected: props.clientConnected,
      sofiaServerStatus: props.sofiaServerStatus,
      loading: props.loading,
      initializing,
      reloadBusy: props.reloadBusy,
      reloadError: props.reloadError,
    })
    : null;
  const connectStatus = resolveSofiaConnectStatus(
    denAuth.isSignedIn
      || (denAuth.status === "checking" && Boolean(readDenSettings().authToken?.trim())),
    props.sofiaConnectState,
  );
  const connectNeedsAttention = connectStatus?.state === "needs_attention";
  const collapsedStatus = resolveCollapsedStatus(runtimeStatus, connectStatus);
  const connectRow: RuntimeStatus | null = connectStatus ? {
    variant: connectDotVariant(connectStatus),
    label: `Connections: ${connectStatus.label}`,
    detail: connectStatus.description,
  } : null;
  const showStatus = shellConfig.statusBar && (runtimeStatus !== null || connectStatus !== null);

  const openSignIn = () => {
    markDesktopSignInInitiated();
    platform.openLink(buildDenAuthUrl(readDenBootstrapConfig().baseUrl, "sign-up"));
  };

  const submitPastedCode = async () => {
    const parsed = parseManualAuthInput(pasteCode);
    if (!parsed) {
      setPasteError(t("den.error_paste_valid_code"));
      return;
    }
    setPasteBusy(true);
    setPasteError(null);
    markDesktopSignInInitiated();
    const nextBaseUrl = parsed.baseUrl ?? readDenSettings().baseUrl;
    const result = await exchangeHandoffAndSignIn(parsed.grant, {
      baseUrl: nextBaseUrl,
      desktopInitiated: true,
      fallbackErrorMessage: t("den.error_no_token"),
    });
    setPasteBusy(false);
    if (!result.ok) {
      setPasteError(result.error);
      return;
    }
    setPasteCode("");
    setCodeOpen(false);
    void denAuth.refresh();
  };

  const logOut = () => {
    const settings = readDenSettings();
    if (settings.authToken) {
      void createDenClient({ baseUrl: settings.baseUrl, token: settings.authToken })
        .signOut()
        .catch(() => undefined);
    }
    clearDenSession();
    void denAuth.refresh();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            ref={triggerRef}
            type="button"
            data-testid="account-status-menu"
            data-runtime-state={runtimeStatus?.variant}
            data-connect-state={connectStatus?.state}
            /* ps-1.5 puts the 24px avatar 12px from the edge, so the name lands on the sidebar label lane. */
            className="flex w-full items-center gap-2 rounded-lg ps-1.5 pe-2 py-1.5 text-left transition-colors hover:bg-sidebar-accent max-lg:min-h-11"
            aria-label={signedIn ? `${user.email} — account and status` : "Account and status"}
            title={connectNeedsAttention
              ? sofiaConnectAttentionTitle(connectStatus.description)
              : connectStatus
                ? `${runtimeStatus ? `${runtimeStatus.label} · ` : ""}Connections: ${connectStatus.label}`
                : runtimeStatus?.label}
          >
              {signedIn ? (
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
                  {accountInitials(user.name, user.email)}
                </span>
              ) : (
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-border text-muted-foreground">
                  <UserRound size={13} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-sidebar-foreground">
                  {accountLabel}
                </span>
                <span className="block truncate text-xs leading-4 text-studio-faint">
                  {accountDetail}
                </span>
              </span>
              {connectNeedsAttention ? (
                <span className="flex size-4 shrink-0 items-center justify-center">
                  <StatusDot variant="disconnected" />
                </span>
              ) : null}
              <MoreHorizontal size={14} className="shrink-0 text-muted-foreground" />
          </button>
        }
      />
      <DropdownMenuContent side="top" align="start" className="w-72">
        {signedIn ? (
          <div className="truncate px-2 pb-1 pt-1.5 text-xs text-studio-muted">{user.email}</div>
        ) : null}
        {!signedIn && SOFIA_CLOUD_AVAILABLE && !restoringSession ? (
          <>
            <SignInSection
              codeOpen={codeOpen}
              onToggleCode={() => { setCodeOpen((open) => !open); setPasteError(null); }}
              code={pasteCode}
              onCodeChange={(code) => { setPasteCode(code); setPasteError(null); }}
              busy={pasteBusy}
              error={pasteError}
              onSignIn={openSignIn}
              onSubmitCode={() => void submitPastedCode()}
            />
            <DropdownMenuSeparator />
          </>
        ) : null}

        {connectNeedsAttention ? (
          <DropdownMenuItem onClick={() => navigate("/settings/debug")}>
            <Stethoscope className="size-3.5" />
            Run diagnostics
          </DropdownMenuItem>
        ) : null}
        {promoVisible ? (
          <DropdownMenuItem
            onClick={() => {
              hideSofiaModelsPromo();
              if (!denAuth.isSignedIn) {
                navigate("/settings/cloud-account");
                markDesktopSignInInitiated();
              }
              platform.openLink(getSofiaModelsActionUrl(denAuth.isSignedIn));
            }}
          >
            <Sparkles className="size-3.5 text-blue-11" />
            <span className="flex min-w-0 flex-col">
              <span>Hosted models</span>
              <span className="text-xs text-studio-muted">hosted frontier models</span>
            </span>
          </DropdownMenuItem>
        ) : null}
        {connectNeedsAttention || promoVisible ? <DropdownMenuSeparator /> : null}

        {props.showSettingsButton !== false ? (
          <DropdownMenuItem onClick={openSettings}>
            <Settings className="size-3.5" />
            {t("status.settings")}
          </DropdownMenuItem>
        ) : null}
        {shellConfig.docsButton ? (
          <DropdownMenuItem onClick={openDocs}>
            <BookOpen className="size-3.5" />
            {t("status.docs")}
          </DropdownMenuItem>
        ) : null}
        {shellConfig.feedbackButton && props.onSendFeedback ? (
          <DropdownMenuItem onClick={props.onSendFeedback}>
            <MessageCircleMore className="size-3.5" />
            {t("status.feedback")}
          </DropdownMenuItem>
        ) : null}
        {signedIn ? (
          <DropdownMenuItem onClick={logOut}>
            <LogOut className="size-3.5" />
            Log out
          </DropdownMenuItem>
        ) : null}
        {showStatus ? (
          <>
            <DropdownMenuSeparator />
            <div className="flex flex-col gap-1.5 px-2 py-1.5">
              {(props.developerMode ? [runtimeStatus, connectRow] : [collapsedStatus]).map((row) => row ? (
                <StatusRow key={row.label} row={row} testId={row === connectRow ? "sofia-connect-status" : row === collapsedStatus ? "collapsed-status" : undefined} />
              ) : null)}
              {props.showConnectionStatus && props.developerMode ? (
                <div className="ps-4 text-xs text-studio-faint">
                  {t("account.providers_connected", { count: props.providerConnectedIds.length })}
                  {" · "}
                  {t("account.mcp_connected", { count: props.mcpConnectedCount })}
                  {` · ${t("status.developer_mode")}`}
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
