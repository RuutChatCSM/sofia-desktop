import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createComputerUse, parseCombo, rematch, TOOLS } from "./computer-use-adapter.mjs";

const window = { pid: 7, window_id: 70, app_name: "Orders.exe", title: "Order Form", bounds: { x: 100, y: 50, width: 800, height: 600 }, z_index: 2 };
const other = { pid: 8, window_id: 80, app_name: "Mail.exe", title: "Inbox", bounds: { x: 0, y: 0, width: 400, height: 300 }, z_index: 1 };

/** A driver whose app we control: `on` handles actions, `state.elements` is what it shows.
 * @param {{ elements?: any[], on?: (name: string, input: any, state: any) => any, windows?: any[] }} options */
function setup({ elements, on = () => ({}), windows = [window, other] } = {}) {
  let reading = 0;
  const state = {
    calls: [], covered: false, peeks: [],
    elements: elements ?? [
      { element_index: 0, role: "Button", label: "Save", frame: { x: 200, y: 150, w: 100, h: 20 }, enabled: true },
      { element_index: 1, role: "Edit", label: "Name", value: "Ada" },
      { element_index: 2, role: "Text", label: "Ready" },
    ],
  };
  const driver = {
    async call(name, input) {
      if (name === "list_windows") return { data: { windows }, text: "", failed: false };
      if (name === "get_window_state") {
        reading += 1;
        const shown = state.covered ? [] : state.elements;
        return {
          data: {
            elements: shown.map((element) => ({ ...element, element_token: `s${reading}:${element.element_index}` })),
            window_bounds: window.bounds, screenshot_width: 400, screenshot_height: 300,
          },
          text: state.covered ? "Note: this Chromium window is occluded, so its UIA tree is thin" : "",
          image: input.include_screenshot ? { type: "image", data: "aGk=", mimeType: "image/jpeg" } : null,
          failed: false,
        };
      }
      state.calls.push({ name, input });
      return { data: {}, text: "", failed: false, ...on(name, input, state) };
    },
  };
  const call = createComputerUse(driver, { settleMs: 1, publish: async (peek) => { state.peeks.push(peek); } });
  return { state, call: async (name, input) => { const result = await call(name, input); return { ...JSON.parse(result.content.at(-1).text), failed: result.isError === true, content: result.content }; } };
}
const refused = (text, code) => ({ failed: true, text, data: { code } });

describe("Windows computer use", () => {
  it("looks at the front window and gives coordinates in the picture's pixels", async () => {
    const { call, state } = setup();
    const taken = await call("snapshot", {});
    assert.equal(taken.target_id, "7:70");
    assert.equal(taken.app, "Orders");
    assert.equal(taken.content[0].type, "image");
    assert.deepEqual(taken.elements[0].center, { x: 75, y: 55 });
    assert.equal(state.peeks[0].window.window_number, 70);
  });

  it("acts in the background and uses the control's current handle", async () => {
    const { call, state } = setup({ on: (name, input, app) => { app.elements = app.elements.map((element) => element.label === "Save" ? { ...element, enabled: false } : element); return {}; } });
    const { snapshot_id } = await call("snapshot", {});
    const result = await call("click", { ref: "{e0}", snapshot_id });
    assert.equal(result.changed, true);
    assert.deepEqual(state.calls[0].input, { element_token: "s2:0", button: "left", count: 1, delivery_mode: "background" });
  });

  it("reports a value the app ignored as a failure", async () => {
    const { call } = setup();
    const { snapshot_id } = await call("snapshot", {});
    const result = await call("set_value", { ref: "e1", value: "Grace", snapshot_id });
    assert.equal(result.ok, false);
    assert.equal(result.failed, true);
    assert.equal(result.value, "Ada");
  });

  it("does not claim a click worked when nothing changed", async () => {
    const { call } = setup();
    const { snapshot_id } = await call("snapshot", {});
    const result = await call("click", { ref: "e0", snapshot_id });
    assert.equal(result.ok, true);
    assert.equal(result.changed, false);
  });

  it("says when only the foreground would work, and never takes it by itself", async () => {
    const { call, state } = setup({ on: (_, input) => input.delivery_mode === "foreground" ? {} : refused("Background delivery is not available", "background_unavailable") });
    const { snapshot_id } = await call("snapshot", {});
    const result = await call("press_key", { combo: "return", snapshot_id });
    assert.equal(result.needsForeground, true);
    assert.deepEqual(state.calls.map((entry) => entry.input.delivery_mode), ["background"]);
    assert.equal((await call("press_key", { combo: "return", snapshot_id, strict: false })).ok, true);
  });

  it("explains a covered app, and uncovers it only when allowed", async () => {
    const { call, state } = setup({ on: (name, _, app) => { if (name === "bring_to_front") app.covered = false; return {}; } });
    const { snapshot_id } = await call("snapshot", {});
    state.covered = true;
    const blocked = await call("click", { ref: "e0", snapshot_id });
    assert.equal(blocked.needsForeground, true);
    assert.equal(state.calls.length, 0);
    assert.equal((await call("snapshot", {})).covered, true);
    assert.equal((await call("click", { ref: "e0", snapshot_id, strict: false })).ok, true);
    assert.deepEqual(state.calls.map((entry) => [entry.name, entry.input.window_id]), [["bring_to_front", 70], ["click", undefined], ["bring_to_front", 70]]);
  });

  it("waits for an app that has not described itself yet", async () => {
    const { call, state } = setup({ elements: [] });
    setTimeout(() => { state.elements = [0, 1, 2].map((index) => ({ element_index: index, role: "Button", label: `B${index}` })); }, 4);
    assert.equal((await call("snapshot", {})).totalElements, 3);
  });

  it("refuses a control that has gone, moved among twins, or is disabled", async () => {
    const { call, state } = setup();
    const { snapshot_id } = await call("snapshot", {});
    state.elements = state.elements.slice(1);
    assert.equal((await call("click", { ref: "e0", snapshot_id })).staleSnapshot, true);
    state.elements = [{ element_index: 0, role: "Button", label: "Save", enabled: false }];
    const fresh = await call("snapshot", {});
    assert.match((await call("click", { ref: "e0", snapshot_id: fresh.snapshot_id })).error, /disabled/);
    assert.equal(state.calls.length, 0);

    const row = (index) => ({ element_index: index, role: "Button", label: "Delete" });
    assert.equal(rematch(row(4), [row(3), row(4)], [row(5), row(6)]).element_index, 6);
    assert.equal(rematch(row(4), [row(3), row(4)], [row(5)]), null);
  });

  it("accepts coordinates only from the latest picture", async () => {
    const { call } = setup();
    const first = await call("snapshot", {});
    await call("snapshot", {});
    assert.equal((await call("click", { x: 5, y: 5, snapshot_id: first.snapshot_id })).staleSnapshot, true);
  });

  it("asks which window when several match", async () => {
    const { call } = setup({ windows: [window, { ...window, window_id: 71, title: "Order Form 2" }] });
    const result = await call("snapshot", { app: "orders" });
    assert.equal(result.windows.length, 2);
  });

  it("never shows a password", async () => {
    const { call } = setup({ elements: [{ element_index: 0, role: "Edit", label: "Password", value: "hunter2", is_password: true }] });
    const taken = await call("snapshot", {});
    assert.equal(JSON.stringify(taken).includes("hunter2"), false);
    assert.equal((await call("snapshot_elements", { query: "hunter" })).matchingElements, 0);
  });

  it("does not reopen a running app, and opens only web and mail addresses", async () => {
    const { call, state } = setup();
    assert.equal((await call("launch_app", { name: "Mail" })).alreadyRunning, true);
    assert.equal((await call("open_url", { url: "file:///C:/Windows/System32/calc.exe" })).ok, false);
    assert.equal(state.calls.length, 0);
  });

  it("handles one action at a time", async () => {
    const order = [];
    const { call } = setup({ on: (_, input) => { order.push(input.key); return {}; } });
    await call("snapshot", {});
    await Promise.all(["a", "b", "c"].map((combo) => call("press_key", { combo })));
    assert.deepEqual(order, ["a", "b", "c"]);
  });

  it("reads shortcuts the way people and models write them", () => {
    assert.deepEqual(parseCombo("Command+S"), { key: "s", modifiers: ["ctrl"] });
    assert.deepEqual(parseCombo("control+shift+Return"), { key: "enter", modifiers: ["ctrl", "shift"] });
    assert.throws(() => parseCombo("hyper+k"), /Unknown modifier/);
  });

  it("marks which tools only look", () => {
    const looking = TOOLS.filter((entry) => entry.annotations.readOnlyHint).map((entry) => entry.name);
    assert.deepEqual(looking.sort(), ["check_permissions", "clipboard_read", "list_apps", "list_windows", "snapshot", "snapshot_elements", "wait"]);
  });
});
