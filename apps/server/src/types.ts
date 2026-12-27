import type { WorkspaceWire } from "@sofia/types/workspace";

export type WorkspaceType = "local" | "remote";

export type RemoteType = "engine" | "sofia";

export type ApprovalMode = "manual" | "auto" | "ask" | "approve" | "full";

export type TokenScope = "owner" | "collaborator" | "viewer";

export type SandboxBackend = "none" | "docker" | "container";

export type ProviderPlacement = "in-sandbox" | "host-machine" | "client-machine" | "external";

export type LogFormat = "pretty" | "json";

export interface WorkspaceConfig {
  id?: string;
  path: string;
  name?: string;
  preset?: string;
  workspaceType?: WorkspaceType;
  remoteType?: RemoteType;
  baseUrl?: string;
  directory?: string;
  displayName?: string;
  sofiaHostUrl?: string;
  sofiaToken?: string;
  sofiaWorkspaceId?: string;
  sofiaWorkspaceName?: string;
  sandboxBackend?: string;
  sandboxRunId?: string;
  sandboxContainerName?: string;
  engineUsername?: string;
  enginePassword?: string;
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  path: string;
  preset: string;
  workspaceType: WorkspaceType;
  remoteType?: RemoteType;
  baseUrl?: string;
  directory?: string;
  displayName?: string;
  sofiaHostUrl?: string;
  sofiaToken?: string;
  sofiaWorkspaceId?: string;
  sofiaWorkspaceName?: string;
  sandboxBackend?: string;
  sandboxRunId?: string;
  sandboxContainerName?: string;
  engineUsername?: string;
  enginePassword?: string;
  engine?: {
    baseUrl?: string;
    directory?: string;
    username?: string;
    password?: string;
  };
}

// Compile-time contract tripwires against the shared wire shape consumed by
// apps/app (packages/types/src/workspace.ts). The first check rejects fields
// whose values no longer fit the wire contract; the second rejects fields the
// contract does not know about. Both are erased at build time.
type Extends<A extends B, B> = A;
type _WorkspaceInfoFitsWire = Extends<WorkspaceInfo, WorkspaceWire>;
type _WorkspaceInfoKeysKnown = Extends<keyof WorkspaceInfo, keyof WorkspaceWire>;

export interface WorkspaceEngineConfigFile {
  path: string;
  exists: boolean;
  content: string | null;
}

export interface ApprovalConfig {
  mode: ApprovalMode;
  timeoutMs: number;
  /**
   * The task's own requests follow the saved "Task permissions" choice, even
   * when `mode` lets this app's own actions through without asking.
   */
  followTaskPermissions?: boolean;
}

export type LocalManagedMcpVaultKeyProvider = () => Promise<Uint8Array>;

export interface ServerConfig {
  host: string;
  port: number;
  token: string;
  hostToken: string;
  configPath?: string;
  engineBaseUrl?: string;
  engineDirectory?: string;
  engineUsername?: string;
  enginePassword?: string;
  approval: ApprovalConfig;
  corsOrigins: string[];
  workspaces: WorkspaceInfo[];
  authorizedRoots: string[];
  readOnly: boolean;
  startedAt: number;
  tokenSource: "cli" | "env" | "file" | "generated";
  hostTokenSource: "cli" | "env" | "file" | "generated";
  logFormat: LogFormat;
  logRequests: boolean;
  /**
   * Roll the managed engine over instead of disposing it when a reload is
   * needed while sessions are live: a standby engine takes new work and the
   * old one is closed once its runs finish. Off by default (alpha).
   */
  engineRollover?: boolean;
  /** In-memory secure key custody supplied by an embedding host such as Sofia Desktop. */
  localManagedMcpVaultKey?: LocalManagedMcpVaultKeyProvider;
}

export interface Capabilities {
  schemaVersion: number;
  serverVersion: string;
  engineVersion: string;
  providerSync: true;
  skills: { read: boolean; write: boolean; source: "sofia" | "engine" };
  plugins: { read: boolean; write: boolean };
  mcp: { read: boolean; write: boolean };
  commands: { read: boolean; write: boolean };
  config: { read: boolean; write: boolean };
  engine: { rollover: boolean };

  approvals: { mode: ApprovalMode; timeoutMs: number };
  sandbox: { enabled: boolean; backend: SandboxBackend };
  tokens: { scoped: boolean; scopes: TokenScope[] };
  toolProviders: {
    browser: {
      enabled: boolean;
      placement: ProviderPlacement;
      mode: "none" | "headless" | "interactive";
    };
    files: {
      injection: boolean;
      outbox: boolean;
      inboxPath: string;
      outboxPath: string;
      maxBytes: number;
    };
  };
}

export type ReloadReason = "plugins" | "skills" | "mcp" | "config" | "agents" | "commands";

export type ReloadTrigger = {
  type: "skill" | "plugin" | "config" | "mcp" | "agent" | "command";
  name?: string;
  action?: "added" | "removed" | "updated";
  path?: string;
};

export interface ReloadEvent {
  id: string;
  seq: number;
  workspaceId: string;
  reason: ReloadReason;
  trigger?: ReloadTrigger;
  timestamp: number;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface PluginItem {
  spec: string;
  source: "config" | "dir.project" | "dir.global";
  scope: "project" | "global";
  path?: string;
}

export interface McpItem {
  name: string;
  config: Record<string, unknown>;
  source: "config.project" | "config.global" | "config.remote";
  /** Which runtime config layer the entry is recorded in. */
  scope?: "global" | "project";
  disabledByTools?: boolean;
  toolDenies?: Array<{
    source: "config.project" | "config.global";
    style: "tools.deny" | "tools" | "permission" | "permissions";
    pattern: string;
    matched: string;
  }>;
}

export interface SkillItem {
  sourceDirectory?: string;
  readOnly?: boolean;
  name: string;
  path: string;
  description: string;
  scope: "project" | "global";
  trigger?: string;
  error?: string;
}

export interface CommandItem {
  name: string;
  description?: string;
  template: string;
  agent?: string;
  model?: string | null;
  subtask?: boolean;
  scope: "workspace" | "global";
}

export interface Actor {
  type: "remote" | "host";
  clientId?: string;
  tokenHash?: string;
  scope?: TokenScope;
}

export interface ApprovalRequest {
  id: string;
  workspaceId: string;
  action: string;
  summary: string;
  paths: string[];
  createdAt: number;
  actor: Actor;
  /** The task that asked, when one did. */
  sessionId?: string;
  /** The task that started it, when a subagent asked. */
  parentSessionId?: string;
  /** The exact command, as the engine will run it. */
  command?: string;
  /** Why the agent says it needs this. */
  reason?: string;
  /** Whether the answer can also cover the same request for the rest of the task. */
  canRemember?: boolean;
}

export interface AuditEntry {
  id: string;
  workspaceId: string;
  actor: Actor;
  action: string;
  target: string;
  summary: string;
  timestamp: number;
}
