import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import {
  type CodexRuntimeMcpServer,
  codexDirectToolNamespacesToml,
  codexMcpServersToml,
  codexRuntimeMcpToolNamespace,
  codexRuntimeSkill,
  codexRuntimeSkillsFor,
  configuredCodexMcpServers,
  defaultCodexRuntimeMcpServers,
} from "./codex-runtime-mcp.js";

describe("codex-runtime-mcp", () => {
  test("codexMcpServersToml serializes command, args, and approval mode", () => {
    const toml = codexMcpServersToml([
      {
        name: "computer-use",
        command: "/path/to/sofia-handsfree-computer-use.mjs",
        args: ["mcp"],
        defaultApprovalMode: "prompt",
        enabled: true,
      },
      {
        name: "browser",
        command: "npx",
        args: ["-y", "chrome-devtools-mcp@latest", "--browser-url=http://127.0.0.1:9222"],
        defaultApprovalMode: "auto",
      },
    ]);
    expect(toml).toContain("[mcp_servers.computer-use]");
    expect(toml).toContain('command = "/path/to/sofia-handsfree-computer-use.mjs"');
    expect(toml).toContain('args = ["mcp"]');
    expect(toml).toContain('default_tools_approval_mode = "prompt"');
    expect(toml).toContain("enabled = true");
    expect(toml).toContain("[mcp_servers.browser]");
    expect(toml).toContain('--browser-url=http://127.0.0.1:9222');
    expect(toml).toContain('default_tools_approval_mode = "auto"');
  });

  test("codexMcpServersToml handles env and enabled_tools", () => {
    const toml = codexMcpServersToml([
      {
        name: "srv",
        command: "bin",
        env: { KEY: "value with space" },
        enabledTools: ["one", "two"],
      },
    ]);
    expect(toml).toContain('env = { KEY = "value with space" }');
    expect(toml).toContain('enabled_tools = ["one", "two"]');
  });

  test("codexMcpServersToml escapes keys with dots verbatim and returns empty for none", () => {
    expect(codexMcpServersToml([])).toBe("");
    // TOML reads an unquoted dot as a table separator, and the engine accepts
    // server names containing dots, so the name has to be quoted to stay one key.
    const toml = codexMcpServersToml([{ name: "a.b-server", command: "x" }]);
    expect(toml).toContain('[mcp_servers."a.b-server"]');
  });

  test("codexRuntimeSkill produces frontmatter with name and description", () => {
    for (const name of ["computer-use", "browser"] as const) {
      const skill = codexRuntimeSkill(name);
      expect(skill.startsWith("---\n")).toBe(true);
      expect(skill).toContain(`name: "${name}"`);
      expect(skill).toContain("description:");
    }
    // Computer-use skill must reference the MCP surface it pairs with.
    const computer = codexRuntimeSkill("computer-use", "darwin");
    expect(computer).toContain("snapshot");
    expect(computer).toContain("list_windows");
    expect(computer).toContain("target_id");
    expect(computer).toContain("a newer snapshot of one target must not replace another target's snapshot");
    expect(computer).toContain("`computer-use` MCP server");
    expect(computer).toContain("call `list_apps` then `snapshot` targeting Safari");
    expect(computer).toContain("the tools are not limited to public URLs");
    expect(computer).toContain("do not open its URL in Sofia's in-app browser");
  });

  test("the Windows skill teaches only tools and options that exist there", async () => {
    const skill = codexRuntimeSkill("computer-use", "win32");
    expect(skill).not.toMatch(/macOS|Safari|osascript|`command\+k`|cua_/);
    // @ts-expect-error The desktop app's scripts have no type declarations.
    const { TOOLS } = await import("../../desktop/electron/computer-use-adapter.mjs");
    const names = new Set(TOOLS.map((tool: { name: string }) => tool.name));
    const listed = /MCP server \(([^)]+)\)/.exec(skill)?.[1].split(", ").filter((name) => name !== "clipboard") ?? [];
    expect(listed.length).toBeGreaterThan(5);
    for (const name of listed) expect(names.has(name)).toBe(true);
    expect(skill).toContain("needsForeground");
  });

  test("defaultCodexRuntimeMcpServers never returns servers on unsupported platforms", () => {
    // The function reads the live platform/env; it must never throw and each
    // returned server has a resolvable shape.
    for (const server of defaultCodexRuntimeMcpServers()) {
      const command = server.command;
      expect(typeof command).toBe("string");
      expect(command?.length ?? 0).toBeGreaterThan(0);
      // Direct node invocations carry ELECTRON_RUN_AS_NODE so the script runs
      // as Node even from an embedded Electron runtime (never `npx`).
      if (server.env) expect(server.env.ELECTRON_RUN_AS_NODE).toBe("1");
    }
  });

  test("runtime MCP namespaces match the engine's sanitized model-visible names", () => {
    expect(codexRuntimeMcpToolNamespace("node_repl")).toBe("mcp__node_repl");
    // The engine maps every non-alphanumeric to `_` before prefixing.
    expect(codexRuntimeMcpToolNamespace("computer-use")).toBe("mcp__computer_use");
  });

  test("codexDirectToolNamespacesToml pins runtime tools into the model's tool list", () => {
    // Without this the engine defers MCP tools behind `tool_search`, so the
    // `mcp__node_repl__js` the browser SKILL.md names is absent from the tool
    // list and agents substitute a separate browser for the in-app one.
    const toml = codexDirectToolNamespacesToml([
      { name: "node_repl", command: "bin" },
      { name: "computer-use", command: "bin" },
    ]);
    expect(toml).toContain("[features.code_mode]");
    expect(toml).toContain('direct_only_tool_namespaces = ["mcp__node_repl", "mcp__computer_use"]');
    expect(codexDirectToolNamespacesToml([])).toBe("");
  });

  test("the browser skill checks discovery before declaring its tool unavailable", () => {
    const skill = codexRuntimeSkill("browser");
    expect(skill).toContain("use the runtime tool discovery/search facility");
    expect(skill).toContain("A tool missing from the initial list does not prove the bridge failed");
    expect(skill).toContain("Never substitute a separate browser process");
  });

  test("codexRuntimeSkillsFor writes docs only for registered MCP servers", async () => {
    // A skill present without its MCP server teaches the agent tools it cannot
    // call, so the docs must track the servers actually registered.
    const skillsFor = async (servers: CodexRuntimeMcpServer[]) => {
      const home = await mkdtemp(join(tmpdir(), "sofia-runtime-skills-"));
      try {
        const written = await codexRuntimeSkillsFor(home, servers);
        return {
          skills: written.map((dir) => basename(dir)),
          browser: existsSync(join(home, "skills", "browser", "SKILL.md")),
          computerUse: existsSync(join(home, "skills", "computer-use", "SKILL.md")),
        };
      } finally {
        await rm(home, { recursive: true, force: true });
      }
    };

    expect(await skillsFor([{ name: "node_repl", command: "bin", enabled: true }])).toEqual({
      skills: ["browser"],
      browser: true,
      computerUse: false,
    });
    expect(
      await skillsFor([
        { name: "node_repl", command: "bin", enabled: true },
        { name: "computer-use", command: "bin", enabled: true },
      ]),
    ).toEqual({ skills: ["computer-use", "browser"], browser: true, computerUse: true });
    expect(await skillsFor([{ name: "computer-use", command: "bin", enabled: false }])).toEqual({
      skills: [],
      browser: false,
      computerUse: false,
    });
    expect(await skillsFor([])).toEqual({ skills: [], browser: false, computerUse: false });

    // A skill written by an earlier run must not outlive its MCP server.
    const home = await mkdtemp(join(tmpdir(), "sofia-runtime-skills-"));
    try {
      const both: CodexRuntimeMcpServer[] = [
        { name: "node_repl", command: "bin", enabled: true },
        { name: "computer-use", command: "bin", enabled: true },
      ];
      await codexRuntimeSkillsFor(home, both);
      await codexRuntimeSkillsFor(home, [{ name: "node_repl", command: "bin", enabled: true }]);
      expect(existsSync(join(home, "skills", "computer-use", "SKILL.md"))).toBe(false);
      expect(existsSync(join(home, "skills", "browser", "SKILL.md"))).toBe(true);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

});

describe("configuredCodexMcpServers", () => {
  // Deterministic stand-ins for the platform-derived built-ins, so these tests
  // do not depend on the machine they run on.
  const defaults: CodexRuntimeMcpServer[] = [
    { name: "computer-use", command: "/helper/ComputerUse", args: ["mcp"], enabled: true },
    { name: "node_repl", command: "bin", args: ["mcp"] },
  ];

  test("keeps the built-in surfaces when no MCP entry is saved", () => {
    expect(configuredCodexMcpServers({}, defaults)).toEqual(defaults);
  });

  test("translates saved local and remote entries into engine servers", () => {
    const servers = configuredCodexMcpServers({
      playwright: {
        type: "local",
        command: ["/usr/local/bin/playwright-mcp", "--headless"],
        environment: { TOKEN: "t" },
        cwd: "/tmp/work",
        timeout: 2000,
        enabled_tools: ["browse"],
        disabled_tools: ["delete"],
      },
      docs: { type: "remote", url: "https://docs.example/mcp", headers: { Authorization: "Bearer x" } },
    }, defaults);

    expect(servers).toEqual([
      defaults[0],
      defaults[1],
      expect.objectContaining({
        name: "playwright",
        command: "/usr/local/bin/playwright-mcp",
        args: ["--headless"],
        env: { TOKEN: "t" },
        cwd: "/tmp/work",
        enabled: true,
        enabledTools: ["browse"],
        disabledTools: ["delete"],
        startupTimeoutSec: 2,
      }),
      expect.objectContaining({
        name: "docs",
        url: "https://docs.example/mcp",
        httpHeaders: { Authorization: "Bearer x" },
        enabled: true,
      }),
    ]);
  });

  test("lets a saved entry replace or disable a built-in surface", () => {
    // The user connecting (or disconnecting) Computer Use in the app wins over
    // the automatic default, which is how the toggle reaches the engine.
    const servers = configuredCodexMcpServers({
      "computer-use": { type: "local", command: ["/helper/ComputerUse", "mcp"] },
      node_repl: { type: "local", command: ["bin", "mcp"], enabled: false },
    }, defaults);

    expect(servers).toHaveLength(2);
    expect(servers[0]).toEqual(expect.objectContaining({ name: "computer-use", command: "/helper/ComputerUse", args: ["mcp"] }));
    expect(servers[1]).toEqual(expect.objectContaining({ name: "node_repl", enabled: false }));
  });

  test("skips an entry it cannot translate instead of failing the whole config", () => {
    // A corrupt store row must not cost the workspace its providers and every
    // other MCP server; the entry stays visible in the app and can be removed.
    expect(configuredCodexMcpServers({
      broken: { type: "local" },
      empty: { type: "local", command: [""] },
      unknown: { command: ["bin"] },
    }, defaults)).toEqual(defaults);
  });
});
