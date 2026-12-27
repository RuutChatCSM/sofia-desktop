import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const { normalizeAsarEntryPath, sidecarBases, targetTriple } = require("../scripts/electron-after-pack.cjs");

describe("after-pack asar entry paths", () => {
  it("normalizes Windows separators", () => {
    assert.equal(
      normalizeAsarEntryPath("\\node_modules\\@hono\\node-server\\package.json", "\\"),
      "/node_modules/@hono/node-server/package.json",
    );
  });

  it("leaves POSIX separators unchanged", () => {
    assert.equal(
      normalizeAsarEntryPath("/node_modules/@hono/node-server/package.json", "/"),
      "/node_modules/@hono/node-server/package.json",
    );
  });

  it("normalizes nested node_modules paths", () => {
    assert.equal(
      normalizeAsarEntryPath("\\node_modules\\a\\node_modules\\b\\package.json", "\\"),
      "/node_modules/a/node_modules/b/package.json",
    );
  });
});

describe("packaged engine files", () => {
  it("understands electron-builder's numeric architectures", () => {
    const { Arch } = createRequire(require.resolve("electron-builder"))("builder-util");
    assert.equal(targetTriple("darwin", Arch.arm64), "aarch64-apple-darwin");
    assert.equal(targetTriple("darwin", Arch.x64), "x86_64-apple-darwin");
    assert.equal(targetTriple("linux", Arch.x64), "x86_64-unknown-linux-gnu");
    assert.equal(targetTriple("win32", Arch.arm64), "aarch64-pc-windows-msvc");
  });

  it("requires the sandbox programs where the engine needs them", () => {
    assert.deepEqual(sidecarBases("darwin"), ["sofia"]);
    assert.ok(sidecarBases("linux").includes("bwrap"));
    assert.ok(sidecarBases("win32").includes("sofia-command-runner"));
    assert.ok(sidecarBases("win32").includes("sofia-windows-sandbox-setup"));
    assert.ok(sidecarBases("win32").includes("cua-driver"));
  });
});
