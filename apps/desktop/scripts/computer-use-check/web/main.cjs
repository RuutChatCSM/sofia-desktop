// The same order screen as a web page in Electron, like Slack or VS Code.
const { app, BrowserWindow, Menu } = require("electron");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const dir = process.argv.at(-1);
mkdirSync(dir, { recursive: true });
let saves = 0;
let lastReset = "";
app.whenReady().then(async () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: "File", submenu: [{ label: "Save", click: () => { saves += 1; } }] }]));
  const window = new BrowserWindow({ x: 140, y: 140, width: 640, height: 520, show: false, title: "Order Web" });
  await window.loadFile(join(__dirname, "index.html"));
  window.showInactive();
  setInterval(async () => {
    try {
      let reset = lastReset;
      try { reset = readFileSync(join(dir, "reset"), "utf8"); } catch {}
      if (reset !== lastReset) { lastReset = reset; saves = 0; await window.webContents.executeJavaScript("resetAll()"); }
      const state = await window.webContents.executeJavaScript("readAll()");
      writeFileSync(join(dir, "state.json"), JSON.stringify({ ...state, nonce: lastReset, saves }));
    } catch {}
  }, 60);
});
