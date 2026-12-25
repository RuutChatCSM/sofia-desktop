import { deriveSessionSubagents, type SessionSubagent } from "./session-subagents";
import type { UIMessage } from "ai";
import { getArtifactsFromMessages, type ArtifactItem } from "@/lib/artifacts";
import { isApplyPatchToolPart, isWriteToolPart } from "@/lib/build-in-tools";
import type { OpenTarget } from "../artifacts/open-target";
import { filePathFromFileUrl } from "../artifacts/open-target";
import { presentedPaths } from "./presented-resources";

const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|php|[ch](?:pp)?|cs|sql|sh|bash|zsh|css|scss|vue|svelte|jsonc?|ya?ml|toml)$/i;

type MessagePart = UIMessage["parts"][number];

/** Paths a `present` tool part put in front of the user. */
function presentedPartPaths(part: MessagePart): string[] {
  if (part.type !== "dynamic-tool") return [];
  const engine = part.callProviderMetadata?.engine;
  if (!engine || typeof engine !== "object") return [];
  const itemType = "codexItemType" in engine ? engine.codexItemType : undefined;
  const tool = "codexToolName" in engine ? engine.codexToolName : undefined;
  const input = part.input && typeof part.input === "object" ? part.input : {};
  return presentedPaths({
    type: itemType,
    tool,
    arguments: "arguments" in input ? input.arguments : undefined,
    status: part.state === "output-error" ? "failed" : "completed",
  });
}

/** A file this turn created (not one it edited): an added file or a written one. */
function createsFile(part: MessagePart): boolean {
  if (part.type !== "dynamic-tool" || part.state !== "output-available") return false;
  if (isWriteToolPart(part)) return true;
  if (!isApplyPatchToolPart(part)) return false;
  const input: unknown = part.input;
  const kind = input && typeof input === "object" && "changeKind" in input ? input.changeKind : undefined;
  return typeof kind === "string" && /^add$/i.test(kind);
}

function presentedFilePart(path: string, index: number): MessagePart {
  return { type: "dynamic-tool", toolName: "write", toolCallId: `presented:${index}:${path}`, state: "output-available", input: { filePath: path }, output: "" };
}

export type SessionSource = { id: string; kind: "file" | "url" | "document" | "tool" | "web"; label: string; value?: string; mediaType?: string };
export type SessionResources = { outputs: ArtifactItem[]; sources: SessionSource[]; subagents: SessionSubagent[] };
export const EMPTY_SESSION_RESOURCES: SessionResources = { outputs: [], sources: [], subagents: [] };

function httpUrl(value: string): string | null {
  try { const url = new URL(value); return url.protocol === "http:" || url.protocol === "https:" ? url.href : null; } catch { return null; }
}

/** Project recorded input/reference facts separately from produced artifacts. */
export function deriveSessionResources(messages: readonly UIMessage[], verifiedTargets: OpenTarget[] = []): SessionResources {
  const sources = new Map<string, SessionSource>();
  const outputs: UIMessage[] = [];
  const presented: UIMessage[] = [];
  const add = (source: SessionSource) => { if (!sources.has(source.id)) sources.set(source.id, source); };
  for (const message of [...messages].reverse()) {
    const produced: UIMessage["parts"] = [];
    const shown: UIMessage["parts"] = [];
    // Only the answer names deliverables; narration mentions files it is
    // about to read or check, which are not outputs.
    let lastText = -1;
    message.parts.forEach((part, index) => { if (part.type === "text") lastText = index; });
    for (const [index, part] of message.parts.entries()) {
      if (part.type === "dynamic-tool") {
        const metadata = part.callProviderMetadata?.engine;
        if (metadata && typeof metadata === "object" && "codexItemType" in metadata && metadata.codexItemType === "webSearch") {
          add({id:"web-search",kind:"web",label:"Web search"});
        }
        if (metadata && typeof metadata === "object" && "codexItemType" in metadata && metadata.codexItemType === "mcpToolCall") {
          const server = "codexToolServer" in metadata && typeof metadata.codexToolServer === "string" ? metadata.codexToolServer : "";
          const name = "codexToolName" in metadata && typeof metadata.codexToolName === "string" ? metadata.codexToolName : part.toolName;
          add({id:`tool:${server || name}`,kind:"tool",label:server || name});
        }
      }
      if (part.type === "file" && message.role === "user") {
        const path = filePathFromFileUrl(part.url);
        add({id:`file:${path ?? part.url}`,kind:"file",label:part.filename || "Attached file",value:path ?? part.url,mediaType:part.mediaType});
      } else if (part.type === "source-url") {
        const url = httpUrl(part.url);
        if (url) add({id:`url:${url}`,kind:"url",label:part.title || new URL(url).hostname,value:url});
      } else if (part.type === "source-document") {
        add({id:`document:${part.sourceId}`,kind:"document",label:part.title,mediaType:part.mediaType});
      } else {
        if (message.role !== "assistant") continue;
        const paths = presentedPartPaths(part);
        if (paths.length) shown.push(...paths.map((path, offset) => presentedFilePart(path, index * 100 + offset)));
        else if (part.type === "text" ? index === lastText : part.type === "dynamic-tool" ? createsFile(part) : true) produced.push(part);
      }
    }
    if (produced.length) outputs.unshift({...message,parts:produced});
    if (shown.length) presented.unshift({...message,parts:shown});
  }
  // What Sofia presented is always listed; created or named files skip code,
  // which belongs to the change review rather than to deliverables.
  const presentedOutputs = getArtifactsFromMessages(presented, verifiedTargets, { includeTargetFallbacks: false });
  const presentedIds = new Set(presentedOutputs.map((artifact) => artifact.id));
  const producedOutputs = getArtifactsFromMessages(outputs, verifiedTargets, { includeTargetFallbacks: false })
    .filter((artifact) => !presentedIds.has(artifact.id) && !CODE_FILE.test(artifact.path));
  const priority: Record<SessionSource["kind"],number>={file:0,url:1,document:1,tool:2,web:3};
  return {subagents:deriveSessionSubagents(messages),outputs:[...presentedOutputs,...producedOutputs],sources:[...sources.values()].sort((left,right)=>priority[left.kind]-priority[right.kind])};
}
