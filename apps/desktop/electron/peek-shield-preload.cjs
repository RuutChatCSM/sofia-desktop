// Bridge for the Peek shield document.
//
// The shield is a sandboxed, isolated renderer, so the only thing it can do is
// report the pointer. It has no access to window state, tab state, or Node.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__SOFIA_PEEK_SHIELD__", {
  pointer(payload) {
    ipcRenderer.send("sofia:browser:peek-shield:pointer", payload);
  },
});
