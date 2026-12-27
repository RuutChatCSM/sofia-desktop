// Drives two practice apps through Sofia's Windows computer-use layer and
// judges each step by what the app recorded, not by what the tools said.
// Usage: node check.mjs <form|web> <folder with FormApp.exe, GuardApp.exe, electron>
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [kind, bin] = process.argv.slice(2);
const work = mkdtempSync(join(os.tmpdir(), "sofia-check-"));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const read = (app) => { try { return JSON.parse(readFileSync(join(work, app, "state.json"), "utf8")); } catch { return {}; } };
const until = async (check, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) if (check()) return true; return Boolean(check()); };
const put = async (file, value) => { for (let tries = 0; ; tries += 1) { try { return writeFileSync(file, value); } catch (error) { if (tries > 80) throw error; await sleep(10); } } };
for (const app of [kind, "guard"]) mkdirSync(join(work, app), { recursive: true });

const children = [];
const open = (command, args) => children.push(spawn(command, args, { stdio: "ignore" }));
if (kind === "form") open(join(bin, "FormApp.exe"), [join(work, kind)]);
else open(join(bin, "electron", "node_modules", "electron", "dist", "electron.exe"), [join(here, "web"), join(work, kind)]);
await until(() => read(kind).nonce !== undefined, 30_000);
open(join(bin, "GuardApp.exe"), [join(work, "guard"), "beside"]);
await until(() => read("guard").nonce !== undefined, 15_000);

const server = spawn(process.execPath, [resolve(here, "../../electron/computer-use-adapter.mjs"), "mcp"], { stdio: ["pipe", "pipe", "inherit"] });
children.push(server);
const waiting = new Map();
createInterface({ input: server.stdout }).on("line", (line) => { const message = JSON.parse(line); waiting.get(message.id)?.(message.result ?? message.error); });
let id = 0;
const request = (method, params) => new Promise((done) => { waiting.set(++id, done); server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
const call = async (name, args = {}) => {
  const started = Date.now();
  const result = await request("tools/call", { name, arguments: args });
  const payload = JSON.parse(result.content.at(-1).text);
  console.log(`   ${name} ${JSON.stringify(args).slice(0, 110)} -> ${JSON.stringify(payload).slice(0, 330)} (${Date.now() - started}ms)`);
  return { ...payload, picture: result.content.find((part) => part.type === "image") };
};
await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } });

const title = kind === "form" ? "Order Form" : "Order Web";
const { windows } = await call("list_windows");
const target_id = windows.find((window) => window.window_title === title).target_id;
const look = (extra) => call("snapshot", { target_id, ...extra });
const find = async (label, not = /text$|static/i) => {
  const taken = await look();
  const found = await call("snapshot_elements", { snapshot_id: taken.snapshot_id, query: label, limit: 20 });
  const hits = found.elements.filter((element) => element.label === label);
  const hit = hits.find((element) => !not.test(element.role)) ?? hits[0];
  if (!hit) throw new Error(`No control called ${label}`);
  return { ref: hit.ref, snapshot_id: taken.snapshot_id, center: hit.center };
};

const failures = [];
let nonce = 0;
/** `front` steps may bring the app forward; every other step must not disturb the user. */
async function step(name, act, worked, { front = false } = {}) {
  nonce += 1;
  await put(join(work, kind, "reset"), String(nonce));
  await until(() => read(kind).nonce === String(nonce));
  await put(join(work, "guard", "reset"), String(nonce));
  await until(() => { const guard = read("guard"); return guard.nonce === String(nonce) && guard.armed && guard.front; });
  await sleep(150);
  let result;
  let problem = "";
  try { result = await act(); } catch (error) { problem = error.message; }
  const ok = !problem && await until(() => worked(read(kind), result), 1500);
  if (!problem && !ok) problem = `the app shows ${JSON.stringify(read(kind))}`;
  await sleep(100);
  const guard = read("guard");
  if (!problem && guard.leaked > 0) problem = "typed into the user's window";
  if (!problem && !front && (guard.lost > 0 || guard.moved > 0)) problem = `disturbed the user (lost focus ${guard.lost}, moved pointer ${guard.moved})`;
  console.log(`${problem ? "FAIL" : "ok  "} ${name}${problem ? `: ${problem}` : ""}`);
  if (problem) failures.push(name);
}
const on = (label) => async (name, args = {}) => { const { ref, snapshot_id } = await find(label); return call(name, { ref, snapshot_id, ...args }); };
const form = kind === "form";

await step("Looks at the window", () => look(), (_, result) => result.ok && result.picture?.data.length > 2000 && result.totalElements > 5);
await step("Clicks a button", () => on("Add item")("click"), (state, result) => state.clicks === 1 && result.ok);
await step("Clicks a point in the picture", async () => { const { snapshot_id, center } = await find("Add item"); return call("click", { snapshot_id, ...center }); }, (state) => state.clicks === 1);
await step("Ticks a box", () => on("Urgent")("click"), (state, result) => state.checked && result.changed);
await step("Replaces a value", () => on("Notes")("set_value", { value: "done" }), (state, result) => state.notes === "done" && result.value === "done");
await step("Scrolls a list", () => on("Orders")("scroll", { direction: "down" }), (state) => state.scroll > 0);
await step("Right-clicks", () => on("Row actions")("click", { button: "right" }), (state) => state.rights === 1);
if (form) {
  await step("Adds to existing text", () => on("Notes")("type_text", { text: "world" }), (state, result) => state.notes === "hello world" && result.ok);
  await step("Chooses from a dropdown", () => on("Priority")("set_value", { value: "High" }), (state) => state.priority === "High");
  await step("Uses a menu", () => call("choose_menu", { path: ["File", "Save"] }), (state) => state.saves === 1, { front: true });
} else {
  await step("Says when only the front will do", () => on("Customer")("press_key", { combo: "return" }), (state, result) => state.enters === 0 && result.needsForeground === true);
  await step("Does it in front when allowed", () => on("Customer")("press_key", { combo: "return", strict: false }), (state) => state.enters === 1, { front: true });
  await step("Chooses from a dropdown by opening it", async () => {
    await on("Priority")("perform_action", { action: "expand", strict: false });
    return on("High")("click", { strict: false });
  }, (state) => state.priority === "High", { front: true });
  await step("Never claims an ignored dropdown worked", () => on("Priority")("set_value", { value: "High", strict: false }), (state, result) => state.priority === "High" ? result.ok : !result.ok, { front: true });
}
await step("Refuses a ref that is gone", async () => { const { snapshot_id } = await find("Add item"); return call("click", { ref: "{e9999}", snapshot_id }); }, (state, result) => state.clicks === 0 && result.staleSnapshot);

const preview = JSON.parse(readFileSync(join(os.tmpdir(), "sofia-computer-peek-user.json"), "utf8"));
const peekOk = preview.mimeType === "image/jpeg" && preview.windowTitle === title && preview.image.length > 2000 && preview.imageWidth > 0;
console.log(`${peekOk ? "ok  " : "FAIL"} Publishes Peek`);
if (!peekOk) failures.push("Publishes Peek");

await put(join(work, "guard", "cover"), "1");
await sleep(1500);
if (form) await step("Clicks while covered", () => on("Add item")("click"), (state) => state.clicks === 1);
else {
  await step("Explains that the app is covered", () => on("Add item")("click"), (state, result) => state.clicks === 0 && result.needsForeground === true);
  await step("Comes forward when allowed, then gives the screen back", () => on("Add item")("click", { strict: false }), (state) => state.clicks === 1 && read("guard").front, { front: true });
}

for (const child of children) child.kill();
console.log(failures.length ? `\n${failures.length} failed: ${failures.join(", ")}` : "\nAll steps passed");
process.exit(failures.length ? 1 : 0);
