#!/usr/bin/env node
// Fails a Windows package if any shipped native binary has the wrong PE
// architecture.
//
// Two things can silently cross-package wrong:
//   * the Sofia engine sidecar, built by prepare-sidecar from the engine
//     checkout (it takes --target, so this catches a regression there);
//   * native node modules, because electron-builder runs with npmRebuild:false
//     and therefore ships whatever pnpm installed on the runner.
//
// The NSIS installer is a 32-bit stub by design, so the .exe cannot be
// inspected after packaging — check win-unpacked, which is what gets stuffed
// into it.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const MACHINE = new Map([
  [0x014c, "x86"],
  [0x8664, "x64"],
  [0xaa64, "arm64"],
]);
const EXPECTED_FOR_ARCH = new Map([
  ["x64", "x64"],
  ["arm64", "arm64"],
]);

function readArg(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1] ?? null;
}

function peMachine(filePath) {
  const buffer = readFileSync(filePath);
  if (buffer.length < 0x40 || buffer.readUInt16LE(0) !== 0x5a4d) return null; // "MZ"
  const peOffset = buffer.readUInt32LE(0x3c);
  if (peOffset + 6 > buffer.length) return null;
  if (buffer.readUInt32LE(peOffset) !== 0x00004550) return null; // "PE\0\0"
  return buffer.readUInt16LE(peOffset + 4);
}

/**
 * electron-builder names the unpacked directory per architecture:
 *   x64   -> win-unpacked
 *   arm64 -> win-arm64-unpacked
 * Fall back to any *-unpacked that actually contains the app, so a future
 * naming change fails on the binaries rather than on the path.
 */
function resolveAppDir(distRoot, arch) {
  const preferred = join(distRoot, arch === "arm64" ? "win-arm64-unpacked" : "win-unpacked");
  if (existsSync(join(preferred, "Sofia.exe"))) return preferred;
  if (!existsSync(distRoot)) return null;
  for (const entry of readdirSync(distRoot)) {
    if (!entry.endsWith("-unpacked")) continue;
    const candidate = join(distRoot, entry);
    if (existsSync(join(candidate, "Sofia.exe"))) return candidate;
  }
  return null;
}

function main() {
  const distRoot = readArg("--dist");
  const arch = readArg("--arch");
  if (!distRoot || !arch) {
    console.error("usage: assert-windows-arch.mjs --dist <dist-electron> --arch <x64|arm64>");
    return 2;
  }
  const expected = EXPECTED_FOR_ARCH.get(arch);
  if (!expected) {
    console.error(`unknown arch: ${arch}`);
    return 2;
  }
  const dir = resolveAppDir(distRoot, arch);
  if (!dir) {
    console.error(`No *-unpacked app with Sofia.exe under ${distRoot} — packaging produced nothing?`);
    return 1;
  }
  console.log(`checking ${dir}`);

  // better-sqlite3 v13 ships every platform prebuild in one package and picks
  // one at runtime, so check the target prebuild exists and is right — not the
  // legacy build/Release/better_sqlite3.node, which no longer exists.
  const unpacked = join(dir, "resources", "app.asar.unpacked", "node_modules");
  const candidates = [
    join(dir, "Sofia.exe"),
    join(dir, "resources", "sidecars", "sofia.exe"),
    join(unpacked, "better-sqlite3", "prebuilds", `win32-${expected}.node`),
    join(unpacked, "@lydell", `node-pty-win32-${expected}`, "prebuilds", `win32-${expected}`, "conpty.node"),
    join(unpacked, "@lydell", `node-pty-win32-${expected}`, "prebuilds", `win32-${expected}`, "conpty", "conpty.dll"),
  ];

  const failures = [];
  let checked = 0;
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    const machine = peMachine(filePath);
    if (machine === null) {
      failures.push(`${filePath}: not a PE binary`);
      continue;
    }
    const actual = MACHINE.get(machine) ?? `0x${machine.toString(16)}`;
    checked += 1;
    if (actual !== expected) failures.push(`${filePath}: ${actual} (expected ${expected})`);
    else console.log(`ok ${actual.padEnd(5)} ${filePath.slice(dir.length + 1)}`);
  }

  if (checked === 0) {
    console.error(`No native binaries found under ${dir} — packaging produced an empty app?`);
    return 1;
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} binary/binaries do not match ${expected}:`);
    for (const failure of failures) console.error(`  ${failure}`);
    return 1;
  }
  console.log(`\nAll ${checked} native binaries match ${expected}.`);
  return 0;
}

process.exit(main());
