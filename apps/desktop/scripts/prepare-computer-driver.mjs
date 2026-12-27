// Builds the Windows computer-use driver from Cua's source at one fixed commit
// and stages it beside the engine. Other platforms do not need it.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// cua-driver-rs-v0.87.0. Workflows check out this commit; keep them in step.
export const CUA_COMMIT = "58fd2cf726de3cfae1cba29e0498a2fd97b2bdd1";

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "resources", "sidecars");
const target = process.env.TARGET?.trim() || (process.platform === "win32" ? `${process.arch === "arm64" ? "aarch64" : "x86_64"}-pc-windows-msvc` : "");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed${result.stderr ? `: ${result.stderr.trim()}` : ""}`);
  return result.stdout?.trim();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && target.endsWith("-pc-windows-msvc")) {
  const source = process.env.SOFIA_COMPUTER_DRIVER_SOURCE_DIR?.trim();
  const staged = join(outDir, `cua-driver-${target}.exe`);
  if (source) {
    const commit = run("git", ["-C", source, "rev-parse", "HEAD"]);
    if (commit !== CUA_COMMIT) throw new Error(`The computer-use driver source is at ${commit}, not the reviewed ${CUA_COMMIT}.`);
    const workspace = join(source, "libs", "cua-driver", "rust");
    run(process.env.CARGO?.trim() || "cargo", ["build", "--locked", "--release", "-p", "cua-driver", "--bin", "cua-driver", "--target", target], { cwd: workspace, stdio: "inherit" });
    mkdirSync(outDir, { recursive: true });
    copyFileSync(join(workspace, "target", target, "release", "cua-driver.exe"), staged);
    copyFileSync(staged, join(outDir, "cua-driver.exe"));
    writeFileSync(join(outDir, "cua-driver-LICENSES.txt"), [join(source, "LICENSE.md"), join(workspace, "THIRD_PARTY_NOTICES.md")].map((file) => readFileSync(file, "utf8")).join("\n\n"));
  } else if (!existsSync(staged)) {
    // Fine for development; packaging refuses to continue without it.
    console.warn("[computer-use] No driver source, so computer use is unavailable in this build. Set SOFIA_COMPUTER_DRIVER_SOURCE_DIR to a trycua/cua checkout.");
  }
}
