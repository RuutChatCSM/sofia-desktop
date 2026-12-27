/**
 * Agents that came with a plugin or that the project keeps in `.sofia/agents`.
 *
 * They are Markdown files; the engine only reads its own role format. Written
 * out as roles, they become specialists it can hand a subtask to.
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { parseFrontmatter } from "./frontmatter.js";

export type InstalledAgent = { name: string; description: string; instructions: string };

/** Names the engine already uses for its own roles. */
const BUILT_IN = new Set(["default", "explorer", "worker"]);

export async function listInstalledAgents(workspaceRoot: string, home = process.env.REAL_HOME?.trim() || homedir()): Promise<InstalledAgent[]> {
  const agents = new Map<string, InstalledAgent>();
  // The project's own agents win over the user's.
  for (const root of [join(home, ".sofia", "agents"), join(workspaceRoot, ".sofia", "agents")]) {
    const files = await readdir(root, { recursive: true }).catch(() => []);
    for (const file of files.filter((entry) => entry.endsWith(".md")).sort()) {
      try {
        const { data, body } = parseFrontmatter(await readFile(join(root, file), "utf8"));
        const name = (typeof data.name === "string" ? data.name : basename(file, ".md")).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
        const description = typeof data.description === "string" ? data.description.replace(/\s+/g, " ").trim() : "";
        // Without a description Sofia couldn't know when to use it.
        if (!name || !description || !body.trim() || BUILT_IN.has(name) || data.hidden === true || data.mode === "primary") continue;
        agents.set(name, { name, description, instructions: body.trim() });
      } catch {
        // One broken file must not take the others, or the engine, down.
      }
    }
  }
  return [...agents.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Write each agent as an engine role and return the config that declares them. */
export async function writeAgentRoles(directory: string, agents: readonly InstalledAgent[]): Promise<string> {
  await rm(directory, { recursive: true, force: true });
  if (!agents.length) return "";
  await mkdir(directory, { recursive: true });
  const sections = await Promise.all(agents.map(async (agent) => {
    const file = join(directory, `${agent.name}.toml`);
    await writeFile(file, `developer_instructions = ${JSON.stringify(agent.instructions)}\n`, { mode: 0o600 });
    return `[agents.${JSON.stringify(agent.name)}]\ndescription = ${JSON.stringify(agent.description)}\nconfig_file = ${JSON.stringify(file)}\n`;
  }));
  return sections.join("\n");
}
