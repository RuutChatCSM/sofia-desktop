import { isTaskMode, type TaskGoal, type TaskMode } from "./codex-task-mode.js";
import { TurnUndoConflictError } from "./turn-changes.js";
import type { DurableTurnOutcome } from "./codex-turn-outcomes.js";
// Codex engine routes: an additive HTTP surface for the codex runtime that
// lives alongside the engine routes. Exposes:
//   GET  /workspace/:id/codex/engine          -> engine info + session list
//   POST /workspace/:id/codex/sessions        -> create a codex thread/session
//   POST /workspace/:id/codex/sessions/:sid/prompt
//   POST /workspace/:id/codex/sessions/:sid/abort
//   DELETE /workspace/:id/codex/sessions/:sid
//   GET  /workspace/:id/codex/stream          -> SSE event stream
import { randomUUID } from "node:crypto";

import { removeCodexAuthKey, setCodexAuthKey } from "./codex-auth-store.js";
import { taskPullRequests } from "./task-pull-requests.js";
import { readProjectState } from "./project-state.js";
import { usageCost, type TaskUsage } from "./task-usage.js";
import { getCatalogProvider, listCatalogProviders } from "./models-dev-catalog.js";
import { catalogProvider, providerAuthMethodsById } from "./provider-catalog.js";
import { discoverProviderModels, ensureProviderModels, mergeProviderModelMetadata } from "./codex-model-discovery.js";
import {
  codexEnvKeyForProvider,
  parseCodexEngineConfig,
  readCodexEngineConfig,
  readCodexProviders,
  removeCodexProvider,
  writeCodexEngineConfigFromProviders,
  writeCodexProviders,
} from "./codex-providers.js";
import type { BackgroundProcess, CodexQuestion, CodexEvent, CodexPlanItem, CodexSession } from "./codex-sessions.js";
import type { TurnChangeRecord } from "./turn-changes.js";
import {
  countUntrackedLines,
  createGitRun,
  listTurnCommits,
  readTurnDelta,
  readTurnDeltaForRoot,
  readWorkspaceChangesForRoot,
  snapshotWorkspaceTrees,
  type RepositoryBaseline,
  snapshotWorkspaceTree,
  readCurrentBranch,
} from "./git-changes.js";
import { CodexSteerError, CodexThreadBusyError, MAX_TRANSCRIPT_ITEMS, isCodexSessionId } from "./codex-sessions.js";
import type { CodexAttentionHub } from "./codex-attention.js";
import { ApiError } from "./errors.js";
import { addRoute, type RequestContext, type Route } from "./routes/registry.js";
import { createDeltaCoalescer } from "./sse-delta-coalescer.js";
import { eventLogFor } from "./codex-event-log.js";
import type { ServerConfig, TokenScope } from "./types.js";

const SSE_HEARTBEAT_MS = 15_000;

type ReadJsonBody = (request: Request) => Promise<Record<string, unknown>>;
type RequireClientScope = (ctx: RequestContext, required: TokenScope) => void;
type EnsureWritable = (config: ServerConfig) => void;

export interface CodexSessionRegistry {
  getOrCreate(workspaceId: string): Promise<{
    engineInfo: unknown;
    start: () => Promise<void>;
    listSessions: () => CodexSession[];
    listSessionsPassively?: () => Promise<CodexSession[] | null>;
    listArchivedSessions?: () => Promise<CodexSession[]>;
    listQuestions?: () => CodexQuestion[];
    respondQuestion?: (requestId: string, answers: string[][]) => void;
    getUsage?: (sessionId: string) => Promise<TaskUsage | null>;
    getSubagents?: (parentSessionId: string) => CodexSession[];
    pollSubagents?: (parentSessionId: string) => Promise<CodexSession[]>;
    getSession?: (sessionId: string) => CodexSession | null | undefined;
    createSession: (input: { title: string; prompt?: string; workspaceId: string; cwd?: string; model?: string; providerId?: string }) => Promise<CodexSession>;
    prompt: (sessionId: string, text: string, opts?: { model?: string; providerId?: string; effort?: string; images?: string[]; mode?: TaskMode }) => Promise<CodexSession>;
    getGoal?: (sessionId: string) => Promise<TaskGoal | null>;
    updateGoal?: (sessionId: string, change: { objective?: string; status?: "active" | "paused" }) => Promise<TaskGoal | null>;
    clearGoal?: (sessionId: string) => Promise<void>;
    compact?: (sessionId: string) => Promise<void>;
    reviewChanges?: (sessionId: string) => Promise<void>;
    commitTurnChanges?: (sessionId: string, turnId: string, message: string) => Promise<{ files: number; commit: string }>;
    undoTurnChanges?: (sessionId: string, turnId: string, options?: { redo?: boolean; path?: string }) => Promise<{ files: number }>;
    steer: (sessionId: string, text: string, images?: string[]) => Promise<CodexSession>;
    abort: (sessionId: string) => Promise<void>;
    delete: (sessionId: string) => Promise<void>;
    setArchived: (sessionId: string, archived: boolean) => Promise<CodexSession>;
    rename: (sessionId: string, title: string) => Promise<CodexSession>;
    forkSession: (sessionId: string, options?: { messageId?: string | null }) => Promise<CodexSession>;
    getSessionItems: (sessionId: string, options?: { limit?: number }) => Promise<Array<{ turnId: string; item: Record<string, unknown> }>>;
    getSubagentItems?: (sessionId: string, threadId: string) => Promise<Array<{ turnId: string; item: Record<string, unknown> }>>;
    stopSubagent?: (parentSessionId: string, threadId: string) => Promise<void>;
    getTurnOutcomes?: (sessionId: string) => Promise<DurableTurnOutcome[]>;
    getSessionPlan: (sessionId: string) => Promise<CodexPlanItem[] | null>;
    getTurnChanges: (sessionId: string) => Promise<TurnChangeRecord[]>;
    listBackgroundProcesses: (sessionId: string) => Promise<BackgroundProcess[]>;
    terminateBackgroundProcess: (sessionId: string, processId: string) => Promise<boolean>;
    cleanBackgroundProcesses: (sessionId: string) => Promise<void>;
    on: (listener: (event: CodexEvent) => void) => () => void;
  }>;
}

function sseEncode(event: CodexEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function optionalStringField(body: Record<string, unknown>, name: string): string | undefined {
  const value = body[name];
  return typeof value === "string" ? value : undefined;
}

/**
 * The composer's thinking level, forwarded as `turn/start.effort`. Effort is a
 * short lowercase token (`low`, `high`, `xhigh`, or a model-defined level);
 * anything else is dropped so a malformed value never fails the turn.
 */
export function codexReasoningEffortField(body: Record<string, unknown>): string | undefined {
  const value = body.effort;
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return /^[a-z][a-z0-9_-]{0,31}$/.test(normalized) ? normalized : undefined;
}

/** Optional list of image data URLs to attach to a turn. */
function optionalStringArrayField(body: Record<string, unknown>, name: string): string[] | undefined {
  const value = body[name];
  if (!Array.isArray(value)) return undefined;
  const items = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  return items.length ? items : undefined;
}

export interface RegisterCodexRoutesOptions {
  routes: Route[];
  config: ServerConfig;
  readJsonBody: ReadJsonBody;
  requireClientScope: RequireClientScope;
  ensureWritable: EnsureWritable;
  registry: CodexSessionRegistry;
  /**
   * Cross-workspace attention hub. When provided, the server exposes the
   * attention feed that stays live regardless of which workspace the renderer
   * is viewing.
   */
  attention?: CodexAttentionHub;
  /**
   * Fetch used when a connect-time model discovery probes a provider's
   * `/models` endpoint. Defaults to the server's external egress; tests inject a
   * stub. Discovery already accepts a fetch override, so this only forwards it.
   */
  providerDiscoveryFetch?: typeof fetch;
}

export function registerCodexRoutes(options: RegisterCodexRoutesOptions): void {
  const { routes, readJsonBody, requireClientScope, ensureWritable, registry } = options;
  const providerDiscoveryFetch = options.providerDiscoveryFetch;
  const notFound = (message: string) => new ApiError(404, "not_found", message);
  const workspaceManager = async (workspaceId: string) => registry.getOrCreate(workspaceId);

  // Wrap codex session operations so any engine failure surfaces as a
  // "Sofia request failed" ApiError instead of a bare 500 or an engine
  // error code (the codex runtime is the Sofia engine).
  const sofiaRequest = async <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof ApiError) throw error;
      // A live writer elsewhere is not a server fault: report it as a conflict
      // the client can explain ("open elsewhere") instead of a generic 502 with
      // the reason buried in details.
      if (error instanceof CodexThreadBusyError) {
        throw new ApiError(409, "thread_writer_conflict", error.message, { threadId: error.threadId });
      }
      if (error instanceof TurnUndoConflictError) throw new ApiError(409, "undo_conflict", error.message);
      console.error("[sofia-server] Sofia request failed:", error instanceof Error ? error.message : String(error));
      throw new ApiError(502, "sofia_request_failed", "Sofia request failed", {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
  };

  addRoute(routes, "GET", "/workspace/:id/codex/engine", "client", async ({ params, url }) => {
    try {
      const manager = await workspaceManager(params.id);
      // Sidebar refreshes for background workspaces must not spawn engines.
      if (url.searchParams.get("passive") === "1") {
        const sessions = await manager.listSessionsPassively?.().catch(() => null);
        if (sessions) return jsonResponse({ ok: true, engine: manager.engineInfo ?? null, sessions });
      }
      // Start the engine so persisted threads load from thread/list — without
      // this the session list is empty until the first session is created.
      await manager.start();
      return jsonResponse({ ok: true, engine: manager.engineInfo, sessions: manager.listSessions() });
    } catch (error) {
      // Codex binary not configured for this workspace yet: report an empty
      // engine state instead of a 500 so the UI can show "not available".
      if (error instanceof Error && /codex binary is not configured/.test(error.message)) {
        return jsonResponse({ ok: true, engine: null, sessions: [] });
      }
      throw error;
    }
  });

  // Archived tasks come from the engine's saved state, never by starting it.
  addRoute(routes, "GET", "/workspace/:id/codex/sessions/archived", "client", async ({ params }) => {
    const manager = await workspaceManager(params.id);
    return jsonResponse({ ok: true, sessions: await manager.listArchivedSessions?.() ?? [] });
  });

  // Codex model/provider config: what the app's model picker surfaces when the
  // selected engine is codex. Read from the app-owned codexengine.json.
  addRoute(routes, "GET", "/workspace/:id/codex/config", "client", async () => {
    // Providers persisted by the CLI's `/connect` flow always carry a catalog
    // in practice, but a provider whose `/models` response the CLI could not
    // parse lands with `models: []` and would vanish from the picker. Resolve
    // those catalogs from the provider before flattening the config.
    await ensureProviderModels().catch(() => undefined);
    await seedMissingCatalogModels();
    const config = await readCodexEngineConfig();
    return jsonResponse({ ok: true, config });
  });

  // Provider auth methods the app's provider-auth modal offers. Derived from
  // the shared connectable catalog (mirroring the engine's own provider
  // registry) instead of a hardcoded list, so every provider the engine knows
  // how to authenticate is connectable from the app. OAuth entries appear only
  // for providers the engine can actually complete a flow for; the rest
  // authenticate with an API key.
  addRoute(routes, "GET", "/workspace/:id/provider/auth", "client", async () => {
    // Merge the full models.dev catalog over the static well-known list so the
    // app offers every provider the CLI's `/connect` does, not a fixed 14. A
    // catalog outage degrades to the static list rather than an empty modal.
    const catalog = await listCatalogProviders({ fetchImpl: providerDiscoveryFetch }).catch(() => []);
    return jsonResponse(providerAuthMethodsById({ catalogProviderIds: catalog.map((entry) => entry.id) }));
  });

  // The app pushes its connected providers (with models.dev-backed models) here
  // so the codex engine's provider/model catalog stays in sync with what the
  // picker shows — including providers connected only via the app's auth store.
  addRoute(routes, "PUT", "/workspace/:id/codex/providers", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const body = await readJsonBody(ctx.request);
    const parsed = parseCodexEngineConfig(body);
    if (parsed.providers.length === 0) {
      throw new ApiError(400, "invalid_payload", "providers are required");
    }
    const path = await writeCodexEngineConfigFromProviders(parsed.providers);
    return jsonResponse({ ok: true, path });
  });

  addRoute(routes, "GET", "/workspace/:id/codex/questions", "client", async ctx => {
    const manager = await workspaceManager(ctx.params.id);
    return jsonResponse({ questions: manager.listQuestions?.() ?? [] });
  });
  addRoute(routes, "POST", "/workspace/:id/codex/questions/:requestId", "client", async ctx => {
    requireClientScope(ctx, "collaborator");
    const body = await readJsonBody(ctx.request);
    if (!Array.isArray(body.answers) || !body.answers.every(answer => Array.isArray(answer) && answer.every(value => typeof value === "string"))) throw new ApiError(400, "invalid_payload", "invalid answers");
    const manager = await workspaceManager(ctx.params.id);
    if (!manager.respondQuestion) throw new ApiError(503, "unavailable", "Question responses unavailable");
    manager.respondQuestion(ctx.params.requestId, body.answers);
    return jsonResponse({ ok: true });
  });

  addRoute(routes, "POST", "/workspace/:id/codex/sessions", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const body = await readJsonBody(ctx.request);
    const title = optionalStringField(body, "title") ?? "Sofia task";
    const prompt = optionalStringField(body, "prompt");
    const cwd = optionalStringField(body, "cwd");
    const model = optionalStringField(body, "model");
    const providerId = optionalStringField(body, "providerId");
    const manager = await workspaceManager(ctx.params.id);
    const session = await sofiaRequest(() => manager.createSession({ title, prompt, workspaceId: ctx.params.id, cwd, model, providerId }));
    return jsonResponse({ ok: true, session }, 201);
  });

  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/prompt", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const body = await readJsonBody(ctx.request);
    const text = optionalStringField(body, "text") ?? "";
    const images = optionalStringArrayField(body, "images");
    // An image-only turn is legitimate: pasting a screenshot with no words is a
    // normal Codex turn, and the composer's `[attachment …]` placeholder resolves
    // to an empty string. Demanding text produced a hard 400 that the client then
    // retried, which is the "text is required" loop.
    if (!text && !images?.length) throw new ApiError(400, "invalid_payload", "text is required");
    if (body.mode !== undefined && !isTaskMode(body.mode)) throw new ApiError(400, "invalid_payload", "unknown mode");
    const mode = isTaskMode(body.mode) ? body.mode : undefined;
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const session = await sofiaRequest(() => manager.prompt(ctx.params.sessionId, text, {
      model: optionalStringField(body, "model"),
      providerId: optionalStringField(body, "providerId"),
      effort: codexReasoningEffortField(body),
      images,
      ...(mode ? { mode } : {}),
    }));
    return jsonResponse({ ok: true, session });
  });

  // The goal a task keeps working towards.
  addRoute(routes, "GET", "/workspace/:id/codex/sessions/:sessionId/usage", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const usage = await manager.getUsage?.(ctx.params.sessionId) ?? null;
    if (!usage) return jsonResponse({ ok: true, usage: null });
    const cost = await usageCost(usage, async (provider, model) =>
      (await getCatalogProvider(provider).catch(() => null))?.models.find((entry) => entry.id === model)?.price ?? null);
    const { contextTokens, contextWindow, totalTokens } = usage;
    return jsonResponse({ ok: true, usage: { contextTokens, contextWindow, totalTokens, cost } });
  });

  // Across projects: the task list shows them all together.
  addRoute(routes, "GET", "/pull-requests", "client", async () => jsonResponse({ ok: true, pullRequests: await taskPullRequests().list() }));

  addRoute(routes, "GET", "/workspace/:id/project-state", "client", async (ctx) => {
    const workspace = options.config.workspaces.find((candidate) => candidate.id === ctx.params.id);
    if (!workspace) throw notFound("unknown workspace");
    return jsonResponse({ ok: true, repositories: await readProjectState(workspace.path?.trim() ?? "") });
  });

  addRoute(routes, "GET", "/workspace/:id/codex/sessions/:sessionId/goal", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    return jsonResponse({ ok: true, goal: await sofiaRequest(async () => await manager.getGoal?.(ctx.params.sessionId) ?? null) });
  });

  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/goal", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const body = await readJsonBody(ctx.request);
    const manager = await workspaceManager(ctx.params.id);
    if (body.status === "cleared") {
      await sofiaRequest(async () => await manager.clearGoal?.(ctx.params.sessionId));
      return jsonResponse({ ok: true, goal: null });
    }
    const objective = optionalStringField(body, "objective")?.trim();
    const status = body.status === "active" || body.status === "paused" ? body.status : undefined;
    if (!objective && !status) throw new ApiError(400, "invalid_payload", "objective or status is required");
    const goal = await sofiaRequest(async () => await manager.updateGoal?.(ctx.params.sessionId, {
      ...(objective ? { objective } : {}),
      ...(status ? { status } : {}),
    }) ?? null);
    return jsonResponse({ ok: true, goal });
  });

  for (const action of ["compact", "review"] as const) {
    addRoute(routes, "POST", `/workspace/:id/codex/sessions/:sessionId/${action}`, "client", async (ctx) => {
      ensureWritable(options.config);
      requireClientScope(ctx, "collaborator");
      if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
      const manager = await workspaceManager(ctx.params.id);
      await sofiaRequest(async () => action === "compact"
        ? await manager.compact?.(ctx.params.sessionId)
        : await manager.reviewChanges?.(ctx.params.sessionId));
      return jsonResponse({ ok: true });
    });
  }

  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/changes/:turnId/commit", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const message = optionalStringField(await readJsonBody(ctx.request), "message")?.trim();
    if (!message) throw new ApiError(400, "invalid_payload", "message is required");
    const manager = await workspaceManager(ctx.params.id);
    const result = await sofiaRequest(async () => await manager.commitTurnChanges?.(ctx.params.sessionId, ctx.params.turnId, message));
    return jsonResponse({ ok: true, files: result?.files ?? 0, commit: result?.commit ?? "" });
  });

  // Take back exactly what one turn changed, or put it back.
  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/changes/:turnId/undo", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const body = await readJsonBody(ctx.request).catch(() => null);
    const manager = await workspaceManager(ctx.params.id);
    const result = await sofiaRequest(async () => await manager.undoTurnChanges?.(ctx.params.sessionId, ctx.params.turnId, {
      redo: body?.redo === true,
      ...(typeof body?.path === "string" && body.path ? { path: body.path } : {}),
    }));
    return jsonResponse({ ok: true, files: result?.files ?? 0 });
  });

  // Steer an in-flight turn with a follow-up message (codex `turn/steer`).
  // Mirrors the Codex app: while the agent is working, a new message is injected
  // into the current turn rather than rejected. Structured 409s let the client
  // fall back (start a turn on `no_active_turn`, queue on `not_steerable`).
  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/steer", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const body = await readJsonBody(ctx.request);
    const text = optionalStringField(body, "text");
    // Steering is text by definition: there is no "steer with an image only".
    if (!text) throw new ApiError(400, "invalid_payload", "text is required");
    const images = optionalStringArrayField(body, "images");
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    try {
      const session = await manager.steer(ctx.params.sessionId, text, images);
      return jsonResponse({ ok: true, session });
    } catch (error) {
      if (error instanceof CodexSteerError) {
        throw new ApiError(409, `codex_${error.code}`, error.message, {
          ...(error.actualTurnId ? { actualTurnId: error.actualTurnId } : {}),
        });
      }
      throw new ApiError(502, "sofia_request_failed", "Sofia request failed", {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
  });

  // Restore a codex session's persisted items (for building a transcript).
  addRoute(routes, "GET", "/workspace/:id/codex/sessions/:sessionId/items", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    // The engine pages ~100 items at a time; the manager follows the cursors so
    // opening a task shows its whole transcript, not just the beginning.
    const items = await sofiaRequest(() => manager.getSessionItems(ctx.params.sessionId, { limit: MAX_TRANSCRIPT_ITEMS }));
    // "No messages" and "no such task" must not look the same to the app.
    if (items.length === 0 && manager.getSession && !manager.getSession(ctx.params.sessionId)) throw notFound("This task's history could not be found.");
    const plan = await sofiaRequest(() => manager.getSessionPlan(ctx.params.sessionId));
    return jsonResponse({ ok: true, parentSessionId: manager.getSession?.(ctx.params.sessionId)?.parentSessionId, subagentSessions: manager.getSubagents?.(ctx.params.sessionId), items, changes: await manager.getTurnChanges(ctx.params.sessionId), plan, outcomes: await manager.getTurnOutcomes?.(ctx.params.sessionId) ?? [] });
  });

  addRoute(routes, "GET", "/workspace/:id/codex/sessions/:sessionId/subagents", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const refresh = manager.pollSubagents?.bind(manager);
    const sessions = refresh
      ? await sofiaRequest(() => refresh(ctx.params.sessionId))
      : manager.getSubagents?.(ctx.params.sessionId) ?? [];
    return jsonResponse({ok: true, sessions});
  });

  addRoute(routes, "GET", "/workspace/:id/codex/sessions/:sessionId/subagents/:threadId/items", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const readHistory = manager.getSubagentItems?.bind(manager);
    if (!readHistory) throw notFound("subagent history unavailable");
    return jsonResponse({ ok: true, items: await sofiaRequest(() => readHistory(ctx.params.sessionId, ctx.params.threadId)) });
  });

  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/subagents/:threadId/stop", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const stop = manager.stopSubagent?.bind(manager);
    if (!stop) throw notFound("unknown subagent");
    await sofiaRequest(() => stop(ctx.params.sessionId, ctx.params.threadId));
    return jsonResponse({ ok: true });
  });

  // Background processes the agent started through unified exec. The list is
  // the server's merged view (engine live set + tracked exit status/output), so
  // a client that reconnects sees the same picture the stream would have built.
  addRoute(routes, "GET", "/workspace/:id/codex/sessions/:sessionId/background-processes", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const processes = await sofiaRequest(() => manager.listBackgroundProcesses(ctx.params.sessionId));
    return jsonResponse({ ok: true, processes });
  });

  // What the turn changed, read from the workspace's repository rather than
  // from the model's edit events: a shell command, a formatter, a script or an
  // MCP tool can write files with no apply_patch anywhere. `?scope=staged` reads
  // the index instead of the working tree, and `?hunks=1` includes the unified
  // diff for a review pane that renders it.
  // The read itself, shared by both routes: what changed in a workspace's
  // repository. Extracted because a repository change is a fact about the
  // *workspace*, not about a chat session — the codex-scoped route below only
  // existed because the client that needed it was session-scoped.
  type ChangesContext = Parameters<Route["handler"]>[0];
  const workspaceChangesHandler = async (ctx: ChangesContext, root: string): Promise<Response> => {
    // A content snapshot, taken without disturbing the user's index. The turn's
    // patch is the diff between the snapshot it started from and the one it ended
    // at — never "what is dirty right now", which is empty once the turn commits.
    if (ctx.url.searchParams.get("snapshot") === "1") {
      // Per repository: a workspace may cover several checkouts, and matching
      // baselines by canonical root is what keeps one repository's work from
      // being attributed to another.
      const repositories = await sofiaRequest(() => snapshotWorkspaceTrees(root));
      return jsonResponse({
        ok: true,
        repositories,
        ...(repositories.length === 1
          ? { tree: repositories[0]?.tree, head: repositories[0]?.head ?? null }
          : {}),
      });
    }

    const baselinesParam = ctx.url.searchParams.get("baselines");
    if (baselinesParam) {
      let baselines: RepositoryBaseline[] = [];
      try {
        const parsed: unknown = JSON.parse(baselinesParam);
        if (Array.isArray(parsed)) baselines = parsed as RepositoryBaseline[];
      } catch {
        return jsonResponse({ ok: false, error: "baselines must be JSON" }, 400);
      }
      const delta = await sofiaRequest(() =>
        readTurnDeltaForRoot(root, baselines, {
          includeHunks: ctx.url.searchParams.get("hunks") === "1",
          includePatch: ctx.url.searchParams.get("patch") === "1",
        }),
      );
      return jsonResponse({ ok: true, repositories: delta.repositories, files: delta.files });
    }

    const baselineTree = ctx.url.searchParams.get("baseline") ?? "";
    const endTree = ctx.url.searchParams.get("end") ?? "";
    if (baselineTree && endTree) {
      const run = createGitRun(root);
      const delta = await sofiaRequest(() =>
        readTurnDelta(run, {
          baselineTree,
          endTree,
          includeHunks: ctx.url.searchParams.get("hunks") === "1",
          includePatch: ctx.url.searchParams.get("patch") === "1",
        }),
      );
      const commits = await sofiaRequest(() =>
        listTurnCommits(run, {
          headBefore: ctx.url.searchParams.get("headBefore"),
          headAfter: ctx.url.searchParams.get("headAfter"),
        }),
      );
      const files = await countUntrackedLines(root, delta.files);
      return jsonResponse({
        ok: true,
        revision: delta.revision,
        files,
        ...(delta.patch === undefined ? {} : { patch: delta.patch }),
        commits,
      });
    }

    const snapshot = await sofiaRequest(() =>
      readWorkspaceChangesForRoot(root, {
        includeHunks: ctx.url.searchParams.get("hunks") === "1",
      }),
    );
    // `repositories` is the shape a multi-checkout workspace needs; `files` stays
    // for the single-repository case and older clients.
    return jsonResponse({
      ok: true,
      revision: snapshot.revision,
      files: snapshot.files,
      repositories: snapshot.repositories,
    });
  };

  addRoute(routes, "GET", "/workspace/:id/codex/sessions/:sessionId/changes", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const session = manager.listSessions().find((candidate) => candidate.id === ctx.params.sessionId);
    const workspace = options.config.workspaces.find((candidate) => candidate.id === ctx.params.id);
    const root = session?.cwd?.trim() || workspace?.path?.trim() || "";
    if (!root) return jsonResponse({ ok: false, error: "workspace path is unavailable for this session" }, 400);
    return workspaceChangesHandler(ctx, root);
  });

  addRoute(routes, "GET", "/workspace/:id/codex/sessions/:sessionId/branch", "client", async (ctx) => {
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const session = manager.listSessions().find((candidate) => candidate.id === ctx.params.sessionId);
    const workspace = options.config.workspaces.find((candidate) => candidate.id === ctx.params.id);
    const root = session?.cwd?.trim() || workspace?.path?.trim() || "";
    return jsonResponse({ ok: true, branch: await readCurrentBranch(root) });
  });

  // Workspace-scoped, so a session driven by the engine (rather than the codex
  // app-server) can read its own turn's changes too — without it, capture and
  // finalize had no client to call and every card stayed hint-only.
  addRoute(routes, "GET", "/workspace/:id/changes", "client", async (ctx) => {
    const workspace = options.config.workspaces.find((candidate) => candidate.id === ctx.params.id);
    const root = workspace?.path?.trim() ?? "";
    if (!root) return jsonResponse({ ok: false, error: "workspace path is unavailable" }, 400);
    return workspaceChangesHandler(ctx, root);
  });


  // Stop every background process on the session's thread.
  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/background-processes/clean", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    await sofiaRequest(() => manager.cleanBackgroundProcesses(ctx.params.sessionId));
    return jsonResponse({ ok: true });
  });

  // Terminate one background process. `processId` is the engine handle (never
  // an OS pid); the manager also accepts the item id as a fallback.
  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/background-processes/:processId/terminate", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const terminated = await sofiaRequest(() =>
      manager.terminateBackgroundProcess(ctx.params.sessionId, ctx.params.processId));
    return jsonResponse({ ok: true, terminated });
  });

  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/abort", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    await sofiaRequest(() => manager.abort(ctx.params.sessionId));
    return jsonResponse({ ok: true });
  });

  addRoute(routes, "DELETE", "/workspace/:id/codex/sessions/:sessionId", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    await sofiaRequest(() => manager.delete(ctx.params.sessionId));
    return jsonResponse({ ok: true });
  });

  // Branch a conversation into a new thread at a message boundary.
  addRoute(routes, "POST", "/workspace/:id/codex/sessions/:sessionId/fork", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const manager = await workspaceManager(ctx.params.id);
    if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown codex session");
    const body = await readJsonBody(ctx.request).catch(() => null);
    const messageId = optionalStringField(body ?? {}, "messageId");
    const session = await sofiaRequest(() => manager.forkSession(ctx.params.sessionId, { messageId }));
    return jsonResponse({ ok: true, session });
  });

  for (const action of ["archive", "rename"] as const) {
    addRoute(routes, "POST", `/workspace/:id/codex/sessions/:sessionId/${action}`, "client", async (ctx) => {
      ensureWritable(options.config);
      requireClientScope(ctx, "collaborator");
      if (!isCodexSessionId(ctx.params.sessionId)) throw notFound("unknown Sofia task");
      const body = await readJsonBody(ctx.request);
      const manager = await workspaceManager(ctx.params.id);
      if (action === "archive") {
        if (typeof body.archived !== "boolean") throw new ApiError(400, "invalid_payload", "archived must be a boolean");
        const archived = body.archived;
        return jsonResponse({ ok: true, session: await sofiaRequest(() => manager.setArchived(ctx.params.sessionId, archived)) });
      }
      const title = optionalStringField(body, "title")?.trim();
      if (!title) throw new ApiError(400, "invalid_payload", "title is required");
      return jsonResponse({ ok: true, session: await sofiaRequest(() => manager.rename(ctx.params.sessionId, title)) });
    });
  }

  /**
   * Every env var name a provider's credential may be stored under.
   *
   * The engine resolves a single `env_key` per provider, but the catalog lists
   * several aliases for some (`google` -> GOOGLE_API_KEY,
   * GOOGLE_GENERATIVE_AI_API_KEY, GEMINI_API_KEY). Writing all of them means the
   * engine finds the key whichever name its built-in registry uses.
   */
  async function providerEnvKeys(providerId: string): Promise<string[]> {
    const id = providerId.trim().toLowerCase();
    if (!id) return [];
    const catalogEntry = await getCatalogProvider(id, { fetchImpl: providerDiscoveryFetch }).catch(() => null);
    const keys = catalogEntry?.envKeys ?? [];
    const known = catalogProvider(id);
    if (known?.envKey) keys.push(known.envKey);
    return keys;
  }

  /**
   * Make sure a provider the user just connected exists in the engine's
   * provider catalog (`providers.json`) and is immediately usable.
   *
   * Storing the credential alone is not enough: the app renders providers
   * through their models and the engine only knows a provider that has a
   * catalog entry, so a key written for an unknown provider produced a
   * connection the user could never see or select. This is the registration
   * step `/connect` performs when it writes a new provider.
   *
   * A provider with an empty model catalog is still invisible in the picker, so
   * registration resolves the catalog from the provider's `/models` endpoint
   * before returning. Discovery is best-effort: a provider that cannot be
   * reached still gets a catalog entry and stays registered, and the deferred
   * retry on the next config read fills it in.
   *
   * Existing entries are left untouched so a connected provider's already
   * discovered models are never discarded by a key rotation.
   */
  async function ensureProviderRegistered(providerId: string): Promise<void> {
    const id = providerId.trim();
    if (!id) return;
    const file = await readCodexProviders();
    if (file.providers[id]) {
      // A previous failed /models probe may have persisted an empty catalog.
      // Use the shared catalog on reconnect before retrying live discovery.
      if (file.providers[id].models.length === 0) {
        const catalog = await getCatalogProvider(id, { fetchImpl: providerDiscoveryFetch }).catch(() => null);
        if (catalog?.models.length) {
          file.providers[id].models = catalog.models.map((model) => ({
            id: model.id,
            name: model.name,
            reasoning: model.reasoning,
            contextWindow: model.contextWindow,
          }));
          await writeCodexProviders(file);
        }
      }
      await resolveRegisteredProviderModels();
      return;
    }
    // Prefer the models.dev entry (base URL, display name) and fall back to the
    // static well-known list when the catalog is unavailable.
    const catalogEntry = await getCatalogProvider(id, { fetchImpl: providerDiscoveryFetch }).catch(() => null);
    const known = catalogProvider(id);
    const baseUrl = catalogEntry?.baseUrl ?? known?.baseUrl ?? "";
    file.providers[id] = {
      api_key: "",
      base_url: baseUrl,
      // The well-known list is authoritative for native wires (OpenAI Responses,
      // Anthropic Messages); a models.dev-only provider is OpenAI-compatible.
      wire_api: known?.wireApi === "anthropic"
        ? "anthropic"
        : known?.wireApi === "responses" && !catalogEntry
          ? "responses"
          : "chat_completions",
      name: catalogEntry?.name ?? known?.name ?? id,
      // Seed the catalog's own model list so a provider the user connects is
      // immediately selectable, before (or without) a live /models probe.
      models: (catalogEntry?.models ?? []).map((model) => ({
        id: model.id,
        name: model.name,
        reasoning: model.reasoning,
        contextWindow: model.contextWindow,
      })),
    };
    await writeCodexProviders(file);
    await resolveRegisteredProviderModels();
  }

  async function seedMissingCatalogModels(): Promise<void> {
    const file = await readCodexProviders();
    const missing = Object.entries(file.providers).filter(([, provider]) => provider.models.length === 0 || provider.models.some(model => !model.contextWindow));
    if (missing.length === 0) return;
    const catalog = await listCatalogProviders({ fetchImpl: providerDiscoveryFetch }).catch(() => []);
    const byId = new Map(catalog.map((entry) => [entry.id, entry]));
    let changed = false;
    for (const [id, provider] of missing) {
      const models = byId.get(id)?.models;
      if (!models?.length) continue;
      const merged = mergeProviderModelMetadata(provider.models, models);
      if (JSON.stringify(merged) === JSON.stringify(provider.models)) continue;
      provider.models = merged;
      changed = true;
    }
    if (changed) await writeCodexProviders(file);
  }

  /**
   * Populate a freshly registered provider's model catalog from its `/models`
   * endpoint. Never throws: a provider that cannot be reached keeps its empty
   * catalog and is retried on the next config read.
   */
  async function resolveRegisteredProviderModels(): Promise<void> {
    try {
      await discoverProviderModels(providerDiscoveryFetch ? { fetchImpl: providerDiscoveryFetch } : undefined);
    } catch {
      // Discovery is best-effort; the provider stays registered regardless.
    }
  }

  // Codex auth store: the app writes the same provider API key the user enters
  // in the UI here (mirroring engine's auth API), and the codex engine reads
  // it at spawn to inject into its child env. Stored server-side in the global
  // user config dir (codex-auth.json).
  addRoute(routes, "PUT", "/workspace/:id/codex/auth/:providerId", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const body = await readJsonBody(ctx.request);
    const providedEnvKey = optionalStringField(body, "envKey");
    const key = optionalStringField(body, "key");
    if (!key) {
      throw new ApiError(400, "invalid_payload", "key is required");
    }
    const providerId = decodeURIComponent(ctx.params.providerId);
    // Mirror codex's `/connect`: the credential is stored under the name the
    // engine resolves via config.toml's `env_key`. The catalog's env var is
    // authoritative when the app did not send one; otherwise the derived
    // `<ID>_API_KEY` name matches. Every distinct name is written so nothing is
    // orphaned — the engine may look up any of them.
    const names = new Set<string>();
    for (const name of [
      providedEnvKey,
      ...(await providerEnvKeys(providerId)),
      codexEnvKeyForProvider(providerId),
    ]) {
      if (name?.trim()) names.add(name.trim());
    }
    for (const name of names) {
      await setCodexAuthKey(providerId, name, key);
    }
    await ensureProviderRegistered(providerId);
    return jsonResponse({ ok: true });
  });

  addRoute(routes, "DELETE", "/workspace/:id/codex/auth/:providerId", "client", async (ctx) => {
    ensureWritable(options.config);
    requireClientScope(ctx, "collaborator");
    const providerId = decodeURIComponent(ctx.params.providerId);
    const body = await readJsonBody(ctx.request).catch(() => null);
    const providedEnvKey = body && typeof body.envKey === "string" && body.envKey.trim()
      ? body.envKey.trim()
      : null;
    // Mirror the PUT route: clear every env name this provider's credential may
    // be stored under, so a disconnect never leaves a key the engine can read.
    const names = new Set<string>();
    for (const name of [
      providedEnvKey,
      ...(await providerEnvKeys(providerId)),
      codexEnvKeyForProvider(providerId),
    ]) {
      if (name?.trim()) names.add(name.trim());
    }
    for (const name of names) {
      await removeCodexAuthKey(name);
    }
    await removeCodexProvider(providerId);
    return jsonResponse({ ok: true });
  });

  // SSE event stream: emits every CodexEvent as a `data:` frame. A single
  // subscriber per workspace is expected (the session sync layer). We keep the
  // connection open until the client aborts.
  addRoute(routes, "GET", "/workspace/:id/codex/stream", "client", async ({ params, request, url }) => {
    const manager = await workspaceManager(params.id);
    await manager.start();
    const streamId = randomUUID();
    const encoder = new TextEncoder();
    let closed = false;
    let unsubscribe = () => {};
    const controllerRef: { controller: ReadableStreamDefaultController<Uint8Array> | null } = { controller: null };
    const log = eventLogFor(manager);
    // Resume: a client that saw events up to `since` in this log's epoch gets
    // only what it missed. Otherwise it gets the full current state.
    const since = Number(url.searchParams.get("since"));
    const replay = url.searchParams.get("epoch") === log.epoch ? log.since(since) : null;

    // A comment frame every 15 s lets the client tell a quiet stream from a
    // dead one (sleep/wake, proxies, a stalled remote) and reconnect.
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef.controller = controller;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "stream.ready", streamId, epoch: log.epoch, seq: log.lastSeq, replayed: replay !== null })}\n\n`));
        heartbeat = setInterval(() => {
          if (closed) return;
          try { controller.enqueue(encoder.encode(": keepalive\n\n")); } catch { closed = true; }
        }, SSE_HEARTBEAT_MS);
      },
      cancel() {
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
      },
    });

    const coalescer = createDeltaCoalescer<CodexEvent & { seq?: number }>((event) => {
      if (closed || !controllerRef.controller) return;
      try {
        controllerRef.controller.enqueue(encoder.encode(sseEncode(event)));
      } catch {
        closed = true;
        unsubscribe();
      }
    });

    if (replay) {
      for (const event of replay) coalescer.push(event);
    } else {
      // Full state for a fresh or unresumable client.
      for (const session of manager.listSessions()) coalescer.push({ type: "session.created", session });
    }
    for (const question of manager.listQuestions?.() ?? []) {
      coalescer.push({ type: "question.asked", sessionId: question.sessionID, properties: question });
    }
    // Subscribed in the same tick as the replay was read: no event can fall
    // between the two.
    unsubscribe = log.on((event) => {
      if (closed || !controllerRef.controller) return;
      coalescer.push(event);
    });

    request.signal.addEventListener("abort", () => {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      try { controllerRef.controller?.close(); } catch { /* already closed */ }
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  });

  // Cross-workspace attention feed: only the transitions that need the user,
  // from every workspace this server observes. It is deliberately not
  // workspace-scoped, so a background failure is seen while the renderer shows
  // another workspace (or while the app was closed — pending events replay
  // until acknowledged).
  if (options.attention) {
    const attention = options.attention;

    addRoute(routes, "GET", "/codex/attention", "client", async ({ request }) => {
      const encoder = new TextEncoder();
      let closed = false;
      let unsubscribe = () => {};
      const controllerRef: { controller: ReadableStreamDefaultController<Uint8Array> | null } = { controller: null };

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controllerRef.controller = controller;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "stream.ready" })}\n\n`));
        },
        cancel() {
          closed = true;
          unsubscribe();
        },
      });

      const send = (event: CodexEvent) => {
        if (closed || !controllerRef.controller) return;
        try {
          controllerRef.controller.enqueue(encoder.encode(sseEncode(event)));
        } catch {
          closed = true;
          unsubscribe();
        }
      };
      const unsubscribeAttention = attention.on(send);
      // Status from every workspace keeps background sidebar rows live
      // without a per-workspace stream or polling.
      const unsubscribeStatus = attention.onStatus(send);
      unsubscribe = () => { unsubscribeAttention(); unsubscribeStatus(); };

      for (const event of attention.pendingEvents()) {
        if (closed || !controllerRef.controller) break;
        try {
          controllerRef.controller.enqueue(encoder.encode(sseEncode(event)));
        } catch {
          closed = true;
          break;
        }
      }

      request.signal.addEventListener("abort", () => {
        closed = true;
        unsubscribe();
        try { controllerRef.controller?.close(); } catch { /* already closed */ }
      });

      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        },
      });
    });

    addRoute(routes, "POST", "/codex/attention/ack", "client", async (ctx) => {
      const body = await readJsonBody(ctx.request).catch(() => null);
      const sessionId = body && typeof body.sessionId === "string" ? body.sessionId : "";
      const itemId = body && typeof body.itemId === "string" ? body.itemId : "";
      if (!sessionId || !itemId) {
        throw new ApiError(400, "invalid_payload", "sessionId and itemId are required");
      }
      attention.acknowledge({ sessionId, itemId });
      return jsonResponse({ ok: true });
    });
  }
}
