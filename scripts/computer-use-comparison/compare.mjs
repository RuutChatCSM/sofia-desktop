// Runs the same jobs through both drivers and judges them by what the target
// app recorded, never by what the driver claims.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect } from "./mcp.mjs";

const { CUA, AD, WORK, OUT, DRIVER, APP, PLACEMENT } = process.env;
const REPEATS = 3;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const read = (app) => { try { return JSON.parse(readFileSync(join(WORK, app, "state.json"), "utf8")); } catch { return null; } };
const until = async (check, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) { const value = check(); if (value) return value; } return check(); };
// The apps poll these files, so a write can briefly find them open.
const put = async (file, text) => { for (let tries = 0; ; tries += 1) { try { return writeFileSync(file, text); } catch (error) { if (tries > 80) throw error; await sleep(10); } } };
const log = (entry) => appendFileSync(join(OUT, "calls.jsonl"), `${JSON.stringify(entry)}\n`);

function unpack(result) {
  const text = (result.content ?? []).filter((part) => part.type === "text").map((part) => part.text).join("\n");
  let data = result.structuredContent;
  if (!data) { try { data = JSON.parse(text); } catch { data = null; } }
  return { data, text, refused: result.isError === true || data?.ok === false };
}
function* walk(value) { if (value && typeof value === "object") { yield value; for (const child of Object.values(value)) yield* walk(child); } }

class Refusal extends Error {}
async function call(driver, tool, args) {
  const reply = unpack(await driver.client.call(tool, args));
  log({ driver: driver.name, tool, args, refused: reply.refused, text: reply.text.slice(0, 1500) });
  if (reply.refused) throw new Refusal(`${tool}: ${reply.text.slice(0, 400)}`);
  return reply;
}

const cua = (client, front) => {
  const self = { name: "cua", client };
  const mode = { delivery_mode: front ? "foreground" : "background" };
  let win;
  const find = async (name) => {
    const { data, text } = await call(self, "get_window_state", { ...win, include_screenshot: false, tree_format: "elements", query: name });
    const hits = [...walk(data)].filter((node) => node.element_token && [node.name, node.label, node.title, node.text].some((label) => label === name));
    if (!hits.length) throw new Error(`could not find ${name}: ${text.slice(0, 300)}`);
    return (hits.find((node) => !/text|static|label/i.test(node.role ?? node.control_type ?? "")) ?? hits[0]).element_token;
  };
  return {
    async open(title) {
      const { data } = await call(self, "list_windows", {});
      const hit = [...walk(data)].find((node) => node.title === title && node.window_id);
      win = { pid: hit.pid, window_id: hit.window_id };
    },
    click: async (name) => call(self, "click", { element_token: await find(name), ...mode }),
    right: async (name) => call(self, "click", { element_token: await find(name), button: "right", ...mode }),
    double: async (name) => call(self, "click", { element_token: await find(name), count: 2, ...mode }),
    type: async (name, text) => call(self, "type_text", { element_token: await find(name), text, ...mode }),
    set: async (name, value) => call(self, "set_value", { element_token: await find(name), value, ...mode }),
    pick: async (name, value) => call(self, "set_value", { element_token: await find(name), value, ...mode }),
    enter: async (name) => call(self, "press_key", { element_token: await find(name), key: "enter", ...mode }),
    scroll: async (name) => call(self, "scroll", { element_token: await find(name), direction: "down", amount: 5, ...mode }),
    menu: async (path) => call(self, "invoke_menu", { ...win, path, ...mode }),
    look: async () => call(self, "get_window_state", { ...win, include_screenshot: false }),
    picture: async () => { const raw = await client.call("get_window_state", { ...win, include_accessibility_tree: false }); return raw.content?.find((part) => part.type === "image")?.data; },
  };
};

const ad = (client) => {
  const self = { name: "agent-desktop", client };
  let win;
  const find = async (name, extra = {}) => {
    const { data, text } = await call(self, "desktop_find", { window_id: win, name, exact: true, ...extra });
    const hits = [...walk(data)].filter((node) => node.ref_id ?? node.ref);
    if (!hits.length) throw new Error(`could not find ${name}: ${text.slice(0, 300)}`);
    const hit = hits.find((node) => !/text$|static|label/i.test(node.role ?? "") || /textfield/i.test(node.role ?? "")) ?? hits[0];
    return hit.ref_id ?? hit.ref;
  };
  return {
    async open(title) {
      const { data } = await call(self, "desktop_list_windows", {});
      const hit = [...walk(data)].find((node) => node.title === title);
      win = hit.window_id ?? hit.id;
    },
    click: async (name) => call(self, "desktop_click", { ref_id: await find(name) }),
    right: async (name) => call(self, "desktop_right_click", { ref_id: await find(name) }),
    double: async (name) => call(self, "desktop_double_click", { ref_id: await find(name) }),
    type: async (name, text) => call(self, "desktop_type", { ref_id: await find(name), text }),
    set: async (name, value) => call(self, "desktop_set_value", { ref_id: await find(name), value }),
    pick: async (name, value) => call(self, "desktop_select", { ref_id: await find(name), value }),
    enter: async () => call(self, "desktop_press", { window_id: win, combo: "return" }),
    scroll: async (name) => call(self, "desktop_scroll", { ref_id: await find(name), direction: "down", amount: 5 }),
    menu: async ([top, item]) => { await call(self, "desktop_expand", { ref_id: await find(top) }); return call(self, "desktop_click", { ref_id: await find(item, { surface: "menu" }) }); },
    look: async () => call(self, "desktop_snapshot", { window_id: win }),
    picture: async () => { const raw = await client.call("desktop_screenshot", { window_id: win }); return raw.content?.find((part) => part.type === "image")?.data ?? (unpack(raw).refused ? null : unpack(raw).text.slice(0, 200)); },
  };
};

const jobs = {
  "Click a button": { run: (d) => d.click("Add item"), ok: (s) => s.clicks === 1 },
  "Tick a box": { run: (d) => d.click("Urgent"), ok: (s) => s.checked },
  "Type into an empty field": { run: (d) => d.type("Customer", "Ada Lovelace"), ok: (s) => s.customer === "Ada Lovelace" },
  "Add to existing text": { run: (d) => d.type("Notes", "world"), ok: (s) => s.notes === "hello world" },
  "Replace a value": { run: (d) => d.set("Notes", "done"), ok: (s) => s.notes === "done" },
  "Press Enter in a field": { run: (d) => d.enter("Customer"), ok: (s) => s.enters === 1 },
  "Choose from a dropdown": { run: (d) => d.pick("Priority", "High"), ok: (s) => s.priority === "High" },
  "Scroll a list": { run: (d) => d.scroll("Orders"), ok: (s) => s.scroll > 0 },
  "Right-click": { run: (d) => d.right("Row actions"), ok: (s) => s.rights === 1 },
  "Double-click": { run: (d, app) => d.double(app === "form" ? "Invoice 7" : "Open order"), ok: (s) => s.doubles === 1 },
  "Use a menu": { run: (d) => d.menu(["File", "Save"]), ok: (s) => s.saves === 1 },
};

let nonce = 0;
async function attempt(driver, app, job) {
  const id = String(++nonce);
  await put(join(WORK, app, "reset"), id);
  await until(() => read(app)?.nonce === id, 3_000);
  await put(join(WORK, "guard", "reset"), id);
  const ready = await until(() => { const guard = read("guard"); return guard?.nonce === id && guard.armed && guard.front; }, 3_000);
  if (!ready) return { outcome: "setup" };
  await sleep(120);
  const started = Date.now();
  let refusal = null;
  let error = null;
  try { await job.run(driver, app); } catch (cause) { if (cause instanceof Refusal) refusal = cause.message; else error = cause.message; }
  const ms = Date.now() - started;
  const worked = await until(() => { const state = read(app); return state?.nonce === id && job.ok(state); }, refusal || error ? 300 : 1_500);
  await sleep(100);
  const guard = read("guard") ?? {};
  return {
    outcome: worked ? "worked" : refusal ? "refused" : error ? "error" : "false-success",
    ms, detail: refusal ?? error ?? undefined, state: worked ? undefined : read(app),
    tookFocus: guard.lost > 0, focusReturned: guard.front, movedPointer: guard.moved > 0, leaked: guard.leaked > 0,
  };
}

const results = [];
const makers = {
  cua: { background: () => connect(CUA, ["mcp", "--legacy-mcp"]), foreground: () => connect(CUA, ["mcp", "--legacy-mcp"]), wrap: cua },
  "agent-desktop": { background: () => connect(AD, ["mcp"]), foreground: () => connect(AD, ["--headed", "mcp"]), wrap: ad },
};
for (const [name, maker] of Object.entries(makers).filter(([key]) => key === DRIVER)) {
  for (const mode of ["background", "foreground"]) {
    let client;
    try { client = await maker[mode](); } catch (error) { results.push({ driver: name, mode, outcome: "error", detail: error.message }); continue; }
    for (const [app, title] of [["form", "Order Form"], ["web", "Order Web"]].filter(([key]) => key === APP)) {
      const driver = maker.wrap(client, mode === "foreground");
      try { await driver.open(title); } catch (error) { results.push({ driver: name, app, mode, job: "open", outcome: "error", detail: error.message }); continue; }
      if (mode === "background") {
        if (PLACEMENT === "covered-later") {
          // The driver meets the app while it is visible; then the user's window covers it.
          for (let look = 0; look < 3; look += 1) { try { await driver.look(); } catch {} await sleep(700); }
          await put(join(WORK, "guard", "cover"), "1");
          await sleep(1_500);
        }
        for (const [job, act] of [["Read the window", driver.look], ["Take a screenshot", driver.picture]]) {
          const started = Date.now();
          try { const got = await act(); results.push({ driver: name, app, mode, job, outcome: got ? "worked" : "refused", ms: Date.now() - started, size: got?.text?.length ?? got?.length }); if (job.startsWith("Screen") && got?.length > 1000) writeFileSync(join(OUT, `${name}-${app}.png`), Buffer.from(got, "base64")); }
          catch (error) { results.push({ driver: name, app, mode, job, outcome: "error", detail: error.message }); }
        }
      }
      for (const [job, spec] of Object.entries(jobs)) {
        // Foreground is only the fallback, so only try what background could not do.
        if (mode === "foreground" && results.filter((r) => r.driver === name && r.app === app && r.mode === "background" && r.job === job).every((r) => r.outcome === "worked")) continue;
        for (let run = 1; run <= REPEATS; run += 1) {
          const result = { driver: name, app, mode, job, run, ...(await attempt(driver, app, spec)) };
          results.push(result);
          writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 1));
        }
      }
    }
    client.close();
  }
}

const cell = (driver, app, job, mode) => {
  const rows = results.filter((r) => r.driver === driver && r.app === app && r.job === job && r.mode === mode);
  if (!rows.length) return "-";
  const worked = rows.filter((r) => r.outcome === "worked").length;
  const others = [...new Set(rows.filter((r) => r.outcome !== "worked").map((r) => r.outcome))];
  const flags = [rows.some((r) => r.tookFocus) && "took focus", rows.some((r) => r.movedPointer) && "moved pointer", rows.some((r) => r.leaked) && "LEAKED"].filter(Boolean);
  return `${worked}/${rows.length}${others.length ? ` ${others.join(",")}` : ""}${flags.length ? ` (${flags.join(", ")})` : ""} ${Math.round(rows.reduce((sum, r) => sum + (r.ms ?? 0), 0) / rows.length)}ms`;
};
let table = `| App | Job | ${DRIVER} in background | ${DRIVER} in front |\n|---|---|---|---|\n`;
for (const app of [APP]) for (const job of ["Read the window", "Take a screenshot", ...Object.keys(jobs)]) {
  table += `| ${app} | ${job} | ${["background", "foreground"].map((m) => cell(DRIVER, app, job, m)).join(" | ")} |\n`;
}
writeFileSync(join(OUT, "summary.md"), table);
console.log(table);
process.exit(0);
