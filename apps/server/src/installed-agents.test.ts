import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { applyEngineCapabilitiesToml } from "./codex-config.js";
import { listInstalledAgents, writeAgentRoles } from "./installed-agents.js";
import { listSofiaCommands, resolveSofiaPrompt } from "./sofia-commands.js";

test("agents and commands inside an installed plugin reach the engine", async () => {
  const root = await mkdtemp(join(tmpdir(), "sofia-plugin-parts-"));
  try {
    const agents = join(root, ".sofia/agents/shop");
    await mkdir(agents, { recursive: true });
    await mkdir(join(root, ".sofia/commands/shop"), { recursive: true });
    await writeFile(join(agents, "Price Checker.md"), "---\ndescription: Checks prices\ntools: Read\n---\nCompare \"old\" and new.\n");
    await writeFile(join(agents, "hidden.md"), "---\ndescription: x\nhidden: true\n---\nNo.\n");
    await writeFile(join(agents, "broken.md"), "---\ndescription: [\n---\nNo.\n");
    await writeFile(join(agents, "worker.md"), "---\ndescription: x\n---\nWould replace the engine's own.\n");
    await writeFile(join(root, ".sofia/commands/shop/restock.md"), "---\ndescription: Restock\n---\nOrder $ARGUMENTS\n");

    const found = await listInstalledAgents(root, join(root, "no-home"));
    expect(found).toEqual([{ name: "price-checker", description: "Checks prices", instructions: 'Compare "old" and new.' }]);

    const declared = await writeAgentRoles(join(root, "roles"), found);
    const toml = Bun.TOML.parse(`${applyEngineCapabilitiesToml("", null, "auto")}\n${declared}`);
    expect(toml).toMatchObject({ agents: { "price-checker": { description: "Checks prices" } } });
    expect(Bun.TOML.parse(await Bun.file(join(root, "roles/price-checker.toml")).text())).toEqual({ developer_instructions: 'Compare "old" and new.' });
    expect(await writeAgentRoles(join(root, "roles"), [])).toBe("");

    expect((await listSofiaCommands(root)).some((command) => command.name === "restock")).toBe(true);
    expect(await resolveSofiaPrompt(root, "/restock milk")).toBe("Order milk");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
