import type { ModelRef, SuggestedPlugin } from "./types";
import { t } from "../i18n";
import { getDenMcpUrl } from "./lib/den";
import {
  BUILT_IN_SOFIA_EXTENSION_MANIFESTS,
  extensionContribution,
  extensionResource,
  isTrustedBuiltInExtension,
  type SofiaExtensionManifest,
  type SofiaExtensionPlatform,
} from "./extensions";

export const MODEL_PREF_KEY = "sofia.defaultModel";
export const SESSION_MODEL_PREF_KEY = "sofia.sessionModels";
export const THINKING_PREF_KEY = "sofia.showThinking";
export const VARIANT_PREF_KEY = "sofia.modelVariant";
export { LANGUAGE_PREF_KEY } from "../i18n";
export const HIDE_TITLEBAR_PREF_KEY = "sofia.hideTitlebar";

export const DEFAULT_MODEL: ModelRef = {
  providerID: "",
  modelID: "",
};

export const SUGGESTED_PLUGINS: SuggestedPlugin[] = [];

export type ExtensionKind = "mcp" | "plugin" | "skill" | "ui-control" | "extension";

export type McpDirectoryInfo = {
  id?: string;
  /** Display name shown in the UI. */
  name: string;
  /** Safe server name for engine.jsonc (alphanumeric, - and _ only). Auto-derived from name if omitted. */
  serverName?: string;
  description: string;
  url?: string;
  type?: "remote" | "local";
  command?: string[];
  oauth: boolean;
  /** Route OAuth through the local Sofia gateway instead of delegating it to the hosted Sofia service. */
  managedOAuth?: boolean;
  /** Identifies MCP entries owned by Connections instead of workspace configuration. */
  managedBy?: "sofia-connect";
  oauthConfig?: {
    clientId?: string;
    clientSecret?: string;
    scope?: string;
  };
  /** Extension category for UI grouping. Defaults to "mcp". */
  kind?: ExtensionKind;
  /** Simple Icons slug for brand icon (e.g. "notion", "stripe", "figma"). */
  iconSlug?: string;
  /** Direct icon URL (e.g. local SVG). Takes priority over iconSlug. */
  iconSrc?: string;
  /** Prompt inserted from the composer extension picker. */
  composerPrompt?: string;
  /** Whether Sofia should show this extension as enabled before user setup. */
  defaultEnabled?: boolean;
  /** Whether Sofia should hide this extension from the default catalog view. */
  defaultHidden?: boolean;
  /** Whether this extension is still in preview. */
  preview?: boolean;
  /** Normalized extension manifest backing this catalog entry. */
  extensionManifest?: SofiaExtensionManifest;
};

function extensionManifestToDirectoryInfo(manifest: SofiaExtensionManifest): McpDirectoryInfo {
  const mcpResource = extensionResource(manifest, "mcp");
  return {
    id: manifest.id,
    name: manifest.name,
    serverName: mcpResource?.mcpServerName ?? manifest.id,
    description: manifest.description,
    type: mcpResource?.command ? "local" : undefined,
    command: mcpResource?.command,
    oauth: false,
    kind: "extension",
    iconSlug: manifest.icon?.simpleIconSlug,
    iconSrc: manifest.icon?.src,
    composerPrompt: extensionContribution(manifest, "composer-prompt")?.prompt ?? manifest.composer?.prompt,
    defaultEnabled: manifest.defaultEnabled,
    defaultHidden: manifest.defaultHidden,
    preview: manifest.preview,
    extensionManifest: manifest,
  };
}

export function isBuiltInSofiaExtension(entry: Pick<McpDirectoryInfo, "kind" | "extensionManifest">): boolean {
  return entry.kind === "extension" && isTrustedBuiltInExtension(entry.extensionManifest);
}

/** Derive a safe MCP server name from a display name or explicit serverName. */
export function getMcpServerName(entry: McpDirectoryInfo): string {
  if (entry.serverName) return entry.serverName;
  return entry.name
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "mcp";
}

export const MCP_QUICK_CONNECT: McpDirectoryInfo[] = [
  {
    get name() { return t("mcp.quick_connect_notion_title"); },
    serverName: "notion",
    get description() { return t("mcp.quick_connect_notion_desc"); },
    url: "https://mcp.notion.com/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "notion",
    iconSrc: "/ext-notion.svg",
  },
  {
    name: "Zapier",
    serverName: "zapier",
    get description() { return t("mcp.quick_connect_zapier_desc"); },
    url: "https://mcp.zapier.com/api/v1/connect",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "zapier",
  },
  {
    name: "Canva",
    serverName: "canva",
    get description() { return t("mcp.quick_connect_canva_desc"); },
    url: "https://mcp.canva.com/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
  },
  {
    name: "Airtable",
    serverName: "airtable",
    get description() { return t("mcp.quick_connect_airtable_desc"); },
    url: "https://mcp.airtable.com/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "airtable",
  },
  {
    name: "Todoist",
    serverName: "todoist",
    get description() { return t("mcp.quick_connect_todoist_desc"); },
    url: "https://ai.todoist.net/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "todoist",
  },
  {
    name: "Cal.com",
    serverName: "calcom",
    get description() { return t("mcp.quick_connect_calcom_desc"); },
    url: "https://mcp.cal.com/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "caldotcom",
  },
  {
    name: "Jira and Confluence",
    serverName: "atlassian",
    get description() { return t("mcp.quick_connect_atlassian_desc"); },
    url: "https://mcp.atlassian.com/v1/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "atlassian",
  },
  {
    name: "ClickUp",
    serverName: "clickup",
    get description() { return t("mcp.quick_connect_clickup_desc"); },
    url: "https://mcp.clickup.com/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "clickup",
  },
  {
    name: "monday.com",
    serverName: "monday",
    get description() { return t("mcp.quick_connect_monday_desc"); },
    url: "https://mcp.monday.com/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
  },
  {
    name: "Miro",
    serverName: "miro",
    get description() { return t("mcp.quick_connect_miro_desc"); },
    url: "https://mcp.miro.com/",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "miro",
  },
  {
    name: "Gamma",
    serverName: "gamma",
    get description() { return t("mcp.quick_connect_gamma_desc"); },
    url: "https://mcp.gamma.app/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
  },
  {
    name: "Granola",
    serverName: "granola",
    get description() { return t("mcp.quick_connect_granola_desc"); },
    url: "https://mcp.granola.ai/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
  },
  {
    get name() { return t("mcp.quick_connect_linear_title"); },
    serverName: "linear",
    get description() { return t("mcp.quick_connect_linear_desc"); },
    url: "https://mcp.linear.app/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "linear",
    iconSrc: "/ext-linear.svg",
  },
  {
    get name() { return t("mcp.quick_connect_sentry_title"); },
    serverName: "sentry",
    get description() { return t("mcp.quick_connect_sentry_desc"); },
    url: "https://mcp.sentry.dev/mcp",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "sentry",
    iconSrc: "/ext-sentry.svg",
  },
  {
    get name() { return t("mcp.quick_connect_stripe_title"); },
    serverName: "stripe",
    get description() { return t("mcp.quick_connect_stripe_desc"); },
    url: "https://mcp.stripe.com",
    type: "remote",
    oauth: true,
    kind: "mcp",
    iconSlug: "stripe",
    iconSrc: "/ext-stripe.svg",
  },
  {
    get name() { return t("mcp.quick_connect_context7_title"); },
    serverName: "context7",
    get description() { return t("mcp.quick_connect_context7_desc"); },
    url: "https://mcp.context7.com/mcp",
    type: "remote",
    oauth: false,
    kind: "mcp",
    iconSlug: "semanticscholar",
    iconSrc: "/ext-context7.svg",
  },
  {
    get name() { return t("mcp.quick_connect_sofia_cloud_title"); },
    serverName: "sofia-cloud",
    get description() { return t("mcp.quick_connect_sofia_cloud_desc"); },
    get url() {
      // The desktop app connects to the minimal, harness-facing surface
      // (/mcp/agent: search_capabilities + execute_capability only), not the
      // full catalog at bare /mcp. getDenMcpUrl heals stale web-app origins;
      // never at the web app's root (see
      // packages/docs/cloud/run-in-the-cloud/cloud-mcp.mdx).
      try {
        return `${getDenMcpUrl()}/agent`;
      } catch {
        return "https://sofia.ruut.chat/api/den/mcp/agent";
      }
    },
    type: "remote",
    oauth: true,
    managedBy: "sofia-connect",
    kind: "mcp",
    iconSrc: "/sofia-mark.png",
    // Auto-managed by the signed-in cloud reconciler (syncCloudControlMcp):
    // configured + enabled while signed in to Organization cloud. Hidden from the
    // default catalog; "Show hidden" reveals it.
    defaultHidden: true,
  },
  {
    get name() { return t("mcp.quick_connect_sofia_ui_title"); },
    serverName: "sofia-ui",
    get description() { return t("mcp.quick_connect_sofia_ui_desc"); },
    type: "local",
    // Dev builds replace this with the local checkout path before writing config.
    command: ["npx", "-y", "sofia-ui-mcp"],
    oauth: false,
    kind: "ui-control",
    iconSrc: "/sofia-mark.png",
    // Internal UI-control surface for agents driving the desktop app. Hidden
    // from the default catalog; "Show hidden" reveals it.
    defaultHidden: true,
  },
  ...BUILT_IN_SOFIA_EXTENSION_MANIFESTS.map(extensionManifestToDirectoryInfo),
];

export const SOFIA_EXTENSION_CATALOG = MCP_QUICK_CONNECT.filter((entry) => entry.kind === "extension");

export function resolveSofiaExtensionCatalogPlatform(
  platform: "web" | "desktop",
  os?: "macos" | "windows" | "linux",
): SofiaExtensionPlatform {
  if (platform === "web") return "web";
  if (os === "macos") return "darwin";
  if (os === "windows") return "windows";
  return "linux";
}

export function filterSofiaExtensionCatalogForPlatform<TEntry extends Pick<McpDirectoryInfo, "extensionManifest">>(
  entries: TEntry[],
  platform: SofiaExtensionPlatform,
): TEntry[] {
  return entries.filter((entry) => {
    const platforms = entry.extensionManifest?.platform;
    return !platforms || platforms.includes(platform);
  });
}
