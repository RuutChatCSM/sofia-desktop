// Regression: server/dist/local-managed-mcp-url-guard.js failed to resolve undici in the packaged app (PR #3652).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { describe, it } from "node:test";

const desktopPackage = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
const serverPackage = JSON.parse(
  readFileSync(new URL("../../server/package.json", import.meta.url), "utf8"),
);
const mcpSdkPackage = JSON.parse(
  readFileSync(new URL("../node_modules/@modelcontextprotocol/sdk/package.json", import.meta.url), "utf8"),
);

describe("server dependency mirror", () => {
  it("mirrors every server runtime dependency in the desktop package", () => {
    for (const [name, spec] of Object.entries(serverPackage.dependencies)) {
      assert.equal(
        desktopPackage.dependencies[name],
        spec,
        `Server runtime dependency "${name}" must be mirrored with the same version in apps/desktop/package.json because the packaged app imports server/dist from app.asar and electron-builder only packs node_modules declared by apps/desktop/package.json.`,
      );
    }
  });

  // 0.2.0 shipped unable to start: a server file imported @sofia/types, which
  // only exists in the repository, never in the packaged app.
  it("imports only packages the packaged app carries", () => {
    const carried = new Set([...Object.keys(desktopPackage.dependencies), ...builtinModules, "electron"]);
    // Built into self-contained files by the server's build script.
    const bundled = new Set([...serverPackage.scripts.build.matchAll(/src\/(\S+\.ts)/g)].map((match) => match[1]));
    const missing = [];
    for (const folder of ["../../server/src/", "./"]) {
      const root = new URL(folder, import.meta.url);
      for (const file of readdirSync(root, { recursive: true })) {
        const name = String(file).replaceAll("\\", "/");
        if (!/\.(ts|mjs)$/.test(name) || /\.(test|d)\.|test-helpers|fixtures\//.test(name) || (folder !== "./" && bundled.has(name))) continue;
        const source = readFileSync(new URL(name, root), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
        for (const [, clause, specifier] of source.matchAll(/^(?:import|export)\s+([^"';]*?\s*from\s*)?["']([^"'\n]+)["']/gm)) {
          if (/^type\s/.test(clause ?? "") || /^(\.|node:|bun:)/.test(specifier)) continue;
          const packageName = specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
          if (!carried.has(packageName)) missing.push(`${name} -> ${specifier}`);
        }
      }
    }
    assert.deepEqual(missing, []);
  });

  it("declares MCP validation dependencies that electron-builder must pack", () => {
    for (const name of ["ajv", "ajv-formats"]) {
      assert.equal(
        desktopPackage.dependencies[name],
        mcpSdkPackage.dependencies[name],
        `MCP SDK runtime dependency "${name}" must be declared directly in apps/desktop/package.json so it is available from app.asar.`,
      );
    }
  });
});
