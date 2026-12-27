/**
 * Computer use on Windows. Offers the same tools as the Mac helper, carried out
 * by Cua's driver (a separate program, started here and spoken to over MCP).
 *
 * Three rules this layer adds to the driver:
 * - It stays in the background unless told otherwise. When only the foreground
 *   would work it says so, and does not take the screen by itself.
 * - It looks again after every action, because the driver can report success for
 *   an action that the app ignored.
 * - A ref is matched to the control as it is now. If that control is gone or
 *   ambiguous, the action is refused instead of landing on something else.
 *
 * Also run directly: --check, --list-apps, --activate-pid <pid>.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One file per user, read by the desktop app to show Peek. */
export function computerPeekFile() {
  return path.join(os.tmpdir(), `sofia-computer-peek-${process.getuid?.() ?? "user"}.json`);
}

export function computerDriverPath() {
  const name = process.platform === "win32" ? "cua-driver.exe" : "cua-driver";
  return [
    process.env.SOFIA_COMPUTER_DRIVER?.trim(),
    process.resourcesPath ? path.join(process.resourcesPath, "sidecars", name) : null,
    path.resolve(here, "..", "resources", "sidecars", name),
  ].find((candidate) => candidate && existsSync(candidate)) ?? null;
}

class ToolError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.extra = extra;
  }
}
const stale = (message) => new ToolError(message, {
  staleSnapshot: true,
  retryable: false,
  requiredNextAction: "snapshot",
  hint: "Take a fresh snapshot before retrying. Do not repeat the same action against old refs.",
});
const needsForeground = (message) => new ToolError(message, {
  needsForeground: true,
  retryable: false,
  hint: "Nothing was sent. Try another way first, such as set_value or a different control. Otherwise ask the user if the app may come to the front for a moment, then repeat with strict:false.",
});

// ---------------------------------------------------------------------------
// Driver connection
// ---------------------------------------------------------------------------

export function connectDriver(command, args = ["mcp", "--legacy-mcp", "--no-overlay"]) {
  let session = null;

  const start = () => {
    const child = spawn(command, args, {
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
      env: {
        ...process.env,
        // No usage reporting and no update checks: Sofia ships a fixed version.
        DO_NOT_TRACK: "1",
        CUA_TELEMETRY: "0",
        CUA_DRIVER_RS_TELEMETRY_ENABLED: "0",
        CUA_DRIVER_RS_UPDATE_CHECK: "0",
      },
    });
    const waiting = new Map();
    let nextId = 1;
    const current = { child, ready: null, request: null };
    const fail = () => {
      if (session === current) session = null;
      for (const { reject } of waiting.values()) reject(new ToolError("The computer-use driver stopped.", { requiredNextAction: "snapshot" }));
      waiting.clear();
    };
    child.on("error", fail);
    child.on("exit", fail);
    child.stdin.on("error", fail);
    createInterface({ input: child.stdout }).on("line", (line) => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      const waiter = waiting.get(message.id);
      if (!waiter) return;
      waiting.delete(message.id);
      if (message.error) waiter.reject(new ToolError(message.error.message ?? "The computer-use driver failed."));
      else waiter.resolve(message.result);
    });
    current.request = (method, params, timeout = 30_000) => new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        waiting.delete(id);
        // It may still act later, so its queue cannot be trusted any more.
        child.kill();
        reject(new ToolError("The app did not respond in time. The action may or may not have happened.", { requiredNextAction: "snapshot" }));
      }, timeout);
      waiting.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
    current.ready = current.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "sofia", version: "1" },
    }).then(() => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`));
    return current;
  };

  return {
    async call(name, input = {}) {
      session ??= start();
      const active = session;
      await active.ready;
      const result = await active.request("tools/call", { name, arguments: input });
      const text = (result.content ?? []).filter((part) => part.type === "text").map((part) => part.text).join("\n");
      return {
        data: result.structuredContent ?? {},
        text,
        image: (result.content ?? []).find((part) => part.type === "image") ?? null,
        failed: result.isError === true,
      };
    },
    close() { session?.child.kill(); session = null; },
  };
}

// ---------------------------------------------------------------------------
// Elements
// ---------------------------------------------------------------------------

const identity = (element) => [element.role, element.label ?? "", element.automation_id ?? ""].join("\u0000");

/** The control `wanted` pointed at, in a newer reading of the same window. */
export function rematch(wanted, before, now) {
  const key = identity(wanted);
  const same = (list) => list.filter((element) => identity(element) === key);
  const old = same(before);
  const current = same(now);
  if (!current.length || current.length !== old.length) return null;
  return current[old.findIndex((element) => element.element_index === wanted.element_index)] ?? null;
}

const visibleState = (element) => JSON.stringify([
  identity(element), element.value ?? null, element.checked ?? null, element.selected ?? null,
  element.expanded ?? null, element.enabled ?? null,
]);
export const treeChanged = (before, after) =>
  before.length !== after.length || before.some((element, index) => visibleState(element) !== visibleState(after[index]));

const KEYS = { return: "enter", esc: "escape", spacebar: "space", del: "delete", arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right" };
// Models that learned Mac shortcuts write command+c; the Windows equivalent is Ctrl.
const MODIFIERS = { control: "ctrl", ctrl: "ctrl", command: "ctrl", cmd: "ctrl", shift: "shift", alt: "alt", option: "alt", win: "win", windows: "win", super: "win", meta: "win" };

export function parseCombo(combo) {
  const parts = String(combo ?? "").trim().toLowerCase().split("+").map((part) => part.trim()).filter(Boolean);
  const key = parts.pop();
  if (!key) throw new ToolError("Say which key to press, for example return or control+s.");
  const modifiers = parts.map((part) => {
    if (!MODIFIERS[part]) throw new ToolError(`Unknown modifier: ${part}.`);
    return MODIFIERS[part];
  });
  return { key: KEYS[key] ?? key, modifiers: [...new Set(modifiers)] };
}

const appLabel = (name) => String(name ?? "").replace(/\.exe$/i, "");
const text = (description) => ({ type: "string", description });
const number = (description) => ({ type: "number", description });
const strict = { type: "boolean", description: "True (default) stays in the background. False may briefly bring the app to the front: ask the user first." };
const onElement = {
  ref: text("Ref from a snapshot, for example {e1}."),
  snapshot_id: text("The snapshot the ref or coordinates came from. Default: the latest."),
};
const atPoint = { x: number("Screenshot x, in pixels of the snapshot image."), y: number("Screenshot y, in pixels of the snapshot image.") };
const onWindow = {
  target_id: text("Exact window id from list_windows or an earlier snapshot. Preferred."),
  app: text("App name. Omit for the app in front."),
  pid: number("Process id."),
  window_title: text("Part of the window title."),
};
const tool = (name, description, properties = {}, required = [], readOnly = false) => ({
  name, description,
  inputSchema: { type: "object", properties, required },
  annotations: { readOnlyHint: readOnly },
});

export const TOOLS = [
  tool("list_windows", "List open app windows with stable target ids. Never pick a window by its position in the list.", { app: onWindow.app, pid: onWindow.pid }, [], true),
  tool("snapshot", "A window's screenshot plus its controls, each with a ref. Never sends input or changes focus.", {
    ...onWindow,
    wait_for: text("Wait until a control's label or value contains this text."),
    wait_milliseconds: { type: "integer", minimum: 0, maximum: 5000, description: "How long wait_for may take. Default 2000." },
    image_width: { type: "integer", minimum: 256, maximum: 2048, description: "Longest side of the screenshot. Default 1024; raise it for detail." },
  }, [], true),
  tool("snapshot_elements", "Page or search a saved snapshot without looking at the screen again. Refs stay valid.", {
    snapshot_id: onElement.snapshot_id,
    offset: { type: "integer", minimum: 0 },
    limit: { type: "integer", minimum: 1, maximum: 50 },
    query: text("Part of a label, value or role."),
  }, [], true),
  tool("click", "Click a control by ref, or a point in the screenshot.", {
    ...onElement, ...atPoint,
    button: { type: "string", enum: ["left", "right"] },
    click_count: { type: "integer", minimum: 1, maximum: 2 },
    strict,
  }),
  tool("type_text", "Type into a control. Adds to what is there; use set_value to replace it.", { text: text("Text to type."), ...onElement, ...atPoint, strict }, ["text"]),
  tool("set_value", "Replace a control's whole value.", { value: text("New value."), ...onElement, strict }, ["value"]),
  tool("press_key", "Press a key or shortcut such as return, tab, escape or control+s.", { combo: text("Key combination."), ...onElement, strict }, ["combo"]),
  tool("scroll", "Scroll a window, or the control given by ref.", { direction: { type: "string", enum: ["up", "down", "left", "right"] }, pages: number("How many pages. Default 1."), ...onElement, strict }, ["direction"]),
  tool("perform_action", "Do a named action on a control: press, select, expand, collapse or show_menu.", { action: { type: "string", enum: ["press", "select", "expand", "collapse", "show_menu"] }, ...onElement, strict }, ["action"]),
  tool("choose_menu", "Choose from a window's menu bar by the exact titles, for example [\"File\", \"Save\"].", { path: { type: "array", items: { type: "string" }, minItems: 1 }, snapshot_id: onElement.snapshot_id, strict }, ["path"]),
  tool("wait", "Give the app time to settle.", { milliseconds: { type: "integer", minimum: 0, maximum: 10000 } }, [], true),
  tool("set_strict_mode", "Turn background-only mode on or off for later actions. Only turn it off after the user agreed.", { enabled: { type: "boolean" } }, ["enabled"]),
  tool("check_permissions", "Whether computer use is ready on this PC.", {}, [], true),
  tool("list_apps", "Apps with an open window.", {}, [], true),
  tool("launch_app", "Open an app by name without bringing it to the front.", { name: text("App name.") }, ["name"]),
  tool("activate_app", "Bring a window to the front. Ask the user first.", onWindow),
  tool("open_url", "Open a web or mail address in the default app.", { url: text("Address.") }, ["url"]),
  tool("clipboard_read", "Read text from the clipboard.", {}, [], true),
  tool("clipboard_write", "Put text on the clipboard.", { text: text("Text to copy.") }, ["text"]),
];

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

export function createComputerUse(driver, { settleMs = 150, publish = publishPeek } = {}) {
  const snapshots = new Map();
  let latest = null;
  let strictMode = true;

  const run = async (name, input) => {
    const reply = await driver.call(name, input);
    if (!reply.failed) return reply;
    const code = String(reply.data.code ?? reply.data.refusal?.code ?? "");
    if (/uipi/.test(code)) throw new ToolError("Windows does not let Sofia control this app because it runs as administrator.", { retryable: false });
    if (/^background_|foreground/.test(code) || /delivery_mode:"foreground"|is occluded/.test(reply.text)) {
      const covered = /occluded/i.test(reply.text);
      if (input.delivery_mode === "foreground") throw new ToolError("The app could not be brought to the front, so nothing was sent.", { retryable: false, hint: "Another window may be holding the screen. Tell the user." });
      throw needsForeground(covered ? "The app is covered by another window and cannot take this action there." : "This app only accepts that action while it is in front.");
    }
    throw new ToolError(reply.text.split("\n")[0].slice(0, 400) || "The app refused that action.");
  };

  const windows = async () => ((await run("list_windows", {})).data.windows ?? [])
    .filter((window) => window.pid && window.title)
    .sort((a, b) => (b.z_index ?? -1) - (a.z_index ?? -1));

  const describe = (window, index) => ({
    target_id: `${window.pid}:${window.window_id}`,
    app: appLabel(window.app_name),
    pid: window.pid,
    window_number: Number(window.window_id),
    window_title: window.title,
    bounds: window.bounds,
    minimized: window.minimized === true,
    frontmost: index === 0,
  });

  const findWindows = async (input) => {
    const wanted = appLabel(input.app ?? input.name).toLowerCase();
    const all = (await windows()).map(describe);
    if (input.target_id) return all.filter((window) => window.target_id === input.target_id);
    const matches = all.filter((window) =>
      (!input.pid || window.pid === input.pid) &&
      (!input.window_title || window.window_title.toLowerCase().includes(input.window_title.toLowerCase())) &&
      (!wanted || window.app.toLowerCase() === wanted));
    if (matches.length || !wanted) return matches;
    return all.filter((window) => window.app.toLowerCase().includes(wanted) || window.window_title.toLowerCase().includes(wanted));
  };

  const pickWindow = async (input) => {
    const named = Boolean(input.target_id || input.app || input.name || input.pid || input.window_title);
    const matches = await findWindows(input);
    if (!matches.length) throw new ToolError(input.target_id ? "That window has closed." : "No open window matches.", { requiredNextAction: "list_windows" });
    if (named && matches.length > 1) throw new ToolError("Several windows match. Pick one by target_id.", { windows: matches });
    return matches[0];
  };

  const read = async (window, extra = {}) => {
    const reply = await run("get_window_state", {
      pid: window.pid, window_id: window.window_number,
      include_screenshot: false, tree_format: "elements", max_elements: 1000, timeout_ms: 3000, ...extra,
    });
    const elements = (reply.data.elements ?? []).filter((element) => element.element_token);
    // Chromium apps drop input, and may describe old content, while covered.
    return { reply, elements, covered: /occluded/i.test(`${reply.text} ${reply.data.degraded_reason ?? ""}`) };
  };

  const saved = (id) => {
    const snapshot = id ? snapshots.get(id) : latest;
    if (!snapshot) throw stale(id ? "That snapshot is no longer available." : "Take a snapshot first.");
    return snapshot;
  };

  const shown = (snapshot, element) => {
    const { frame } = element;
    const { bounds, scale } = snapshot;
    return {
      ref: `{e${element.element_index}}`,
      role: element.role,
      label: element.label ?? "",
      ...(element.is_password ? { password: true } : element.value != null && element.value !== "" ? { value: String(element.value).slice(0, 500) } : {}),
      ...Object.fromEntries(["checked", "selected", "expanded"].filter((key) => element[key] != null).map((key) => [key, element[key]])),
      ...(element.enabled === false ? { enabled: false } : {}),
      ...(element.actions?.length ? { actions: element.actions } : {}),
      ...(frame && bounds ? { center: { x: Math.round((frame.x + frame.w / 2 - bounds.x) * scale), y: Math.round((frame.y + frame.h / 2 - bounds.y) * scale) } } : {}),
    };
  };

  const page = (snapshot, { offset = 0, limit = 10, query = "" } = {}) => {
    const needle = query.toLowerCase();
    const matching = needle
      ? snapshot.elements.filter((element) => `${element.role} ${element.label ?? ""} ${element.is_password ? "" : element.value ?? ""}`.toLowerCase().includes(needle))
      : snapshot.elements;
    const end = offset + Math.min(Math.max(limit, 1), 50);
    return {
      ok: true,
      snapshot_id: snapshot.id,
      target_id: snapshot.window.target_id,
      app: snapshot.window.app,
      window_title: snapshot.window.window_title,
      elements: matching.slice(offset, end).map((element) => shown(snapshot, element)),
      totalElements: snapshot.elements.length,
      matchingElements: matching.length,
      nextOffset: end < matching.length ? end : null,
      treeTruncated: snapshot.truncated,
    };
  };

  const snapshot = async (input) => {
    const window = await pickWindow(input);
    if (window.minimized) throw new ToolError("The window is minimized, so there is nothing to see.", { hint: "Ask the user to open it, or if it may come to the front, then use activate_app.", target_id: window.target_id });
    if (input.wait_for) {
      const wanted = input.wait_for.toLowerCase();
      for (const end = Date.now() + (input.wait_milliseconds ?? 2000); ;) {
        const { elements } = await read(window);
        if (elements.some((element) => `${element.label ?? ""} ${element.value ?? ""}`.toLowerCase().includes(wanted))) break;
        if (Date.now() >= end) throw new ToolError(`"${input.wait_for}" did not appear.`, { target_id: window.target_id });
        await sleep(200);
      }
    }
    const look = () => read(window, { include_screenshot: true, screenshot_format: "jpeg", screenshot_quality: 80, max_image_dimension: input.image_width ?? 1024 });
    let taking = await look();
    // Electron apps only start describing themselves once somebody asks.
    for (let tries = 0; tries < 3 && taking.elements.length <= 2 && !taking.covered; tries += 1) {
      await sleep(settleMs * 3);
      taking = await look();
    }
    const { reply, elements, covered } = taking;
    const { data } = reply;
    const bounds = data.window_bounds ?? window.bounds;
    const taken = {
      id: `s_${randomUUID().slice(0, 8)}`, window, elements, bounds, truncated: data.truncated === true,
      scale: data.screenshot_width && bounds?.width ? data.screenshot_width / bounds.width : 1,
    };
    snapshots.set(taken.id, taken);
    if (snapshots.size > 20) snapshots.delete(snapshots.keys().next().value);
    latest = taken;
    if (reply.image) await publish({ window, image: reply.image, width: data.screenshot_width, height: data.screenshot_height }).catch(() => {});
    return {
      image: reply.image,
      payload: {
        ...page(taken),
        ...(data.screenshot_error || !reply.image ? { screenshotError: data.screenshot_error ?? "No screenshot was available." } : { image: { width: data.screenshot_width, height: data.screenshot_height } }),
        background: strictMode,
        ...(covered ? { covered: true, coveredHint: "Another window covers this app. What you see may be out of date, and the app ignores input until it is uncovered. Ask the user to uncover it, or whether it may come to the front." } : {}),
        hint: "Act with refs and this snapshot_id. More controls: snapshot_elements. Look again after acting.",
      },
    };
  };

  /** Do one thing in a window, then look at what became of it. */
  const act = async (name, input, options = {}) => {
    const from = saved(input.snapshot_id);
    const { window } = from;
    const front = !(input.strict ?? strictMode);
    const index = input.ref === undefined ? null : Number(/^\{?e?(\d+)\}?$/.exec(String(input.ref).trim())?.[1] ?? NaN);
    const hasPoint = typeof input.x === "number" && typeof input.y === "number";
    let seen = await read(window);
    let usersWindow = null;
    if (seen.covered) {
      if (!front) throw needsForeground("The app is covered by another window and ignores input there.");
      usersWindow = (await windows())[0];
      await run("bring_to_front", { pid: window.pid, window_id: window.window_number });
      await sleep(settleMs * 3);
      seen = await read(window);
    }
    const before = seen.elements;
    let element = null;
    let place;
    if (index !== null) {
      const wanted = from.elements.find((candidate) => candidate.element_index === index);
      if (!wanted) throw stale(`${input.ref} is not in that snapshot.`);
      element = rematch(wanted, from.elements, before);
      if (!element) throw stale("That control has changed or gone since the snapshot.");
      if (element.enabled === false) throw new ToolError("That control is disabled.", { requiredNextAction: "snapshot" });
      place = { element_token: element.element_token };
    } else if (hasPoint) {
      if (from !== latest) throw stale("Coordinates only work with the latest snapshot.");
      place = { pid: window.pid, window_id: window.window_number, x: input.x, y: input.y };
    } else if (options.windowOnly) {
      place = { pid: window.pid, window_id: window.window_number };
    } else throw new ToolError("Say which control: pass a ref from the snapshot, or x and y.");

    await run(name, { ...place, ...options.input, delivery_mode: front ? "foreground" : "background" });

    const giveBack = async () => { if (usersWindow) await run("bring_to_front", { pid: usersWindow.pid, window_id: Number(usersWindow.window_id) }).catch(() => {}); };
    // The driver may answer before the app has caught up.
    let after = before;
    let now = null;
    let changed = false;
    for (const pause of [settleMs, settleMs * 3]) {
      await sleep(pause);
      try { after = (await read(window)).elements; } catch { await giveBack(); return { ok: true, windowClosed: true, hint: "The window is gone. Use list_windows to see what is open." }; }
      now = element && rematch(element, before, after);
      changed = treeChanged(before, after);
      if (changed) break;
    }
    await giveBack();
    const readable = element && now && !element.is_password && (element.value != null || now.value != null);
    const value = readable ? String(now.value ?? "") : undefined;
    if (options.expect !== undefined && readable && value === String(element.value ?? "") && value !== options.expect) {
      throw new ToolError("The app ignored that: the value did not change.", {
        value: value.slice(0, 500), requiredNextAction: "snapshot",
        hint: `Do not report this as done. For a dropdown, expand it and click the option.${front ? "" : " Otherwise ask the user if the app may come to the front, then repeat with strict:false."}`,
      });
    }
    return {
      ok: true, changed,
      ...(value !== undefined ? { value: value.slice(0, 500) } : {}),
      hint: changed ? "Take a new snapshot before the next step." : "Nothing visible changed yet. Look at a new snapshot before deciding whether it worked; do not just repeat it.",
    };
  };

  const handlers = {
    list_windows: async (input) => ({ ok: true, windows: await findWindows(input) }),
    snapshot_elements: async (input) => page(saved(input.snapshot_id), input),
    click: (input) => act("click", input, { input: { button: input.button ?? "left", count: input.click_count ?? 1 } }),
    type_text: (input) => act("type_text", input, { input: { text: input.text }, expect: input.text === "" ? undefined : input.text }),
    set_value: (input) => act("set_value", input, { input: { value: input.value }, expect: input.value }),
    press_key: (input) => act("press_key", input, { input: parseCombo(input.combo), windowOnly: true }),
    scroll: (input) => act("scroll", input, { input: { direction: input.direction, by: "page", amount: Math.max(1, Math.round(input.pages ?? 1)) }, windowOnly: true }),
    perform_action: (input) => act("click", input, {
      input: input.action === "show_menu" ? { button: "right" } : input.action === "press" ? {} : { action: input.action },
    }),
    choose_menu: (input) => act("invoke_menu", { snapshot_id: input.snapshot_id, strict: input.strict }, { input: { path: input.path }, windowOnly: true }),
    wait: async (input) => { await sleep(Math.min(input.milliseconds ?? 1000, 10_000)); return { ok: true }; },
    set_strict_mode: async (input) => { strictMode = input.enabled !== false; return { ok: true, background: strictMode }; },
    check_permissions: async () => { await windows(); return { ok: true, accessibility: true, screenRecording: true }; },
    list_apps: async () => ({ ok: true, apps: [...new Set((await windows()).map((window) => appLabel(window.app_name)))] }),
    launch_app: async (input) => {
      const open = await findWindows({ app: input.name });
      if (open.length) return { ok: true, alreadyRunning: true, windows: open };
      const { data } = await run("launch_app", { name: input.name });
      const started = (data.windows ?? []).map((window) => describe({ ...window, pid: window.pid ?? data.pid, app_name: window.app_name ?? input.name }, 1));
      return { ok: true, windows: started, ...(started.length ? {} : { hint: "It is still starting. Use list_windows in a moment." }) };
    },
    activate_app: async (input) => {
      const window = await pickWindow(input);
      await run("bring_to_front", { pid: window.pid, window_id: window.window_number });
      return { ok: true, target_id: window.target_id };
    },
    open_url: async (input) => {
      if (!/^(https?|mailto):/i.test(String(input.url ?? ""))) throw new ToolError("Only web and mail addresses can be opened.");
      await run("launch_app", { urls: [input.url] });
      return { ok: true };
    },
    clipboard_read: async () => { const reply = await run("clipboard_read", {}); return { ok: true, text: String(reply.data.text ?? reply.text) }; },
    clipboard_write: async (input) => { await run("clipboard_write", { text: input.text }); return { ok: true }; },
  };

  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();
  const callTool = async (name, input) => {
    try {
      if (name === "snapshot") {
        const { image, payload } = await snapshot(input);
        return { content: [...(image ? [image] : []), { type: "text", text: JSON.stringify(payload) }] };
      }
      if (!Object.hasOwn(handlers, name)) throw new ToolError(`Unknown tool: ${name}`);
      return { content: [{ type: "text", text: JSON.stringify(await handlers[name](input)) }] };
    } catch (error) {
      const payload = { ok: false, error: error.message, ...(error instanceof ToolError ? error.extra : {}) };
      return { isError: true, content: [{ type: "text", text: JSON.stringify(payload) }] };
    }
  };
  // One thing at a time: two actions at once would act on each other's screen.
  return (name, input = {}) => {
    const next = queue.then(() => callTool(name, input ?? {}));
    queue = next;
    return next;
  };
}

// ---------------------------------------------------------------------------
// Peek
// ---------------------------------------------------------------------------

const presentationId = randomUUID();
let revision = 0;
async function publishPeek({ window, image, width, height }) {
  if (image.mimeType !== "image/jpeg" || !width || !height) return;
  const file = computerPeekFile();
  const draft = `${file}.${process.pid}`;
  await writeFile(draft, JSON.stringify({
    pid: window.pid, helperPid: process.pid, windowNumber: window.window_number,
    app: window.app, windowTitle: window.window_title,
    image: image.data, mimeType: image.mimeType, imageWidth: width, imageHeight: height,
    capturedAt: Date.now() / 1000, presentationId, revision: ++revision,
  }), { mode: 0o600 });
  await rename(draft, file);
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

/** @param {string[]} args */
async function main([command, value]) {
  const print = (payload) => process.stdout.write(`${JSON.stringify(payload)}\n`);
  const binary = computerDriverPath();
  if (command !== "mcp" && !binary) { print({ ok: false, error: "Computer use is missing from this Sofia build." }); process.exitCode = 1; return; }
  const driver = connectDriver(binary ?? "cua-driver");
  const call = createComputerUse(driver);
  const once = async (name, input) => JSON.parse((await call(name, input)).content.at(-1).text);

  if (command === "--check") print(await once("check_permissions"));
  else if (command === "--list-apps") print(await once("list_apps"));
  else if (command === "--activate-pid") {
    const { windows = [] } = await once("list_windows", { pid: Number(value) });
    const result = windows.length ? await once("activate_app", { target_id: windows[0].target_id }) : { ok: false };
    process.exitCode = result.ok ? 0 : 1;
  } else if (command === "mcp") {
    const send = (message) => print({ jsonrpc: "2.0", ...message });
    const input = createInterface({ input: process.stdin });
    input.on("line", async (line) => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      const { id, method, params } = message;
      if (id === undefined) return;
      if (method === "initialize") return send({ id, result: { protocolVersion: params?.protocolVersion ?? "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "sofia-computer-use", version: "1.0.0" } } });
      if (method === "ping") return send({ id, result: {} });
      if (method === "tools/list") return send({ id, result: { tools: TOOLS } });
      if (method === "tools/call") return send({ id, result: await call(params?.name, params?.arguments) });
      send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
    });
    await new Promise((resolve) => input.on("close", resolve));
  }
  driver.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
