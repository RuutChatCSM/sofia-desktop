// Starts the packaged app with a throwaway profile and waits until its local
// server is running, so an app that cannot open never reaches a release.
// Usage: node check-packaged-start.mjs [folder with the unpacked app]
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dist = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "dist-electron"));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function findApp() {
  for (const folder of [dist, ...readdirSync(dist, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(dist, entry.name))]) {
    for (const [exe, resources] of [["Sofia.app/Contents/MacOS/Sofia", "Sofia.app/Contents/Resources"], ["Sofia.exe", "resources"], ["sofia-app", "resources"]]) {
      if (existsSync(join(folder, exe))) return { exe: join(folder, exe), resources: join(folder, resources) };
    }
  }
  throw new Error(`No packaged app in ${dist}`);
}

const { exe, resources } = findApp();
const engine = join(resources, "sidecars", process.platform === "win32" ? "sofia.exe" : "sofia");
const version = spawnSync(engine, ["--version"], { encoding: "utf8", timeout: 60_000 });
if (version.status !== 0) throw new Error(`The packaged engine does not run: ${version.error?.message ?? version.stderr}`);
console.log(`Engine: ${version.stdout.trim()}`);

const port = await new Promise((done) => { const probe = createServer().listen(0, "127.0.0.1", () => { const { port: free } = probe.address(); probe.close(() => done(free)); }); });
// Nothing from this computer's own Sofia may leak in.
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(SOFIA_|CODEX_|REAL_HOME|ELECTRON_)/.test(name)));
const app = spawn(exe, ["--blank-slate", ...(process.platform === "linux" ? ["--no-sandbox"] : [])], {
  env: { ...cleanEnv, SOFIA_ELECTRON_REMOTE_DEBUG_PORT: String(port), SOFIA_ELECTRON_DISABLE_PROTOCOL_REGISTRATION: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
for (const stream of [app.stdout, app.stderr]) stream.on("data", (chunk) => { output = (output + chunk).slice(-8000); });
let exited = null;
app.on("exit", (code, signal) => { exited = `exited early (${code ?? signal})`; });

/** Asks the app's own window, over the debugging port, what it can see. */
async function look() {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = pages.find((entry) => entry.type === "page" && /index\.html/.test(entry.url));
  if (!page) return null;
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  try {
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error("no debugger")); });
    const answer = new Promise((done) => { socket.onmessage = (event) => done(JSON.parse(event.data)); });
    const expression = `(async () => {
      const server = await window.__SOFIA_ELECTRON__.invokeDesktop("sofiaServerInfo");
      const healthy = server?.baseUrl ? (await fetch(server.baseUrl + "/health").catch(() => null))?.ok === true : false;
      return { healthy, text: document.body.innerText.slice(0, 600) };
    })()`;
    socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    return (await Promise.race([answer, sleep(8000)]))?.result?.result?.value ?? null;
  } finally {
    socket.close();
  }
}

let seen = null;
let problem = "did not start within 90 seconds";
for (const end = Date.now() + 90_000; Date.now() < end; await sleep(1000)) {
  if (exited) { problem = exited; break; }
  seen = (await look().catch(() => null)) ?? seen;
  if (/couldn't start/i.test(seen?.text ?? "")) { problem = "shows its \"couldn't start\" screen"; break; }
  if (seen?.healthy && seen.text.trim()) { problem = null; break; }
}
if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(app.pid), "/t", "/f"]);
else app.kill();
await sleep(1500);
if (!exited) app.kill("SIGKILL");

console.log(`Window: ${seen?.text.replace(/\s+/g, " ").slice(0, 300) ?? "(never appeared)"}`);
if (problem) {
  console.error(`The packaged app ${problem}.\n${output}`);
  process.exit(1);
}
console.log("The packaged app starts.");
process.exit(0);
