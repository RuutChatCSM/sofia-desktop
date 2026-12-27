// The Peek shield: a transparent native layer directly above the live page.
//
// The page is a native `WebContentsView`, so a human click on it never reaches
// React. A second native view over the same rectangle turns it into one target:
// a click opens the browser, a drag moves the card. Agent input is untouched,
// because CDP goes straight to the page and never through hit testing.
//
// The card is nothing but the page in a thin frame. On hover this layer adds a
// ring and one close button, the only control a preview needs.
export const PEEK_SHIELD_POINTER_CHANNEL = "sofia:browser:peek-shield:pointer";

export const PEEK_SHIELD_DOCUMENT = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html, body {
    margin: 0; height: 100%; background: transparent; overflow: hidden;
    -webkit-user-select: none; user-select: none; cursor: pointer;
  }
  body[data-pressing] { cursor: grabbing; }
  .ring { position: fixed; inset: 0; border-radius: 7px; transition: box-shadow 120ms ease; }
  body:hover .ring { box-shadow: inset 0 0 0 2px rgb(127 167 255 / 0.7); }
  .hide {
    position: fixed; top: 6px; right: 6px; width: 24px; height: 24px; padding: 0;
    display: grid; place-items: center; border: 0; border-radius: 7px; cursor: pointer;
    color: #fff; background: rgb(18 19 23 / 0.78); opacity: 0; transition: opacity 120ms ease, background 120ms ease;
  }
  body:hover .hide, .hide:focus-visible { opacity: 1; }
  .hide:hover { background: rgb(18 19 23 / 0.95); }
  body[data-pressing] .hide { opacity: 0; }
</style></head>
<body title="Open browser">
  <div class="ring"></div>
  <button class="hide" type="button" title="Hide" aria-label="Hide browser preview"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg></button>
  <script>
    (function () {
      var api = window.__SOFIA_PEEK_SHIELD__;
      var body = document.body;
      var pressed = null;
      function report(phase, event) {
        api && api.pointer({ phase: phase, dx: event.screenX - pressed.x, dy: event.screenY - pressed.y });
      }
      function finish(phase, event) {
        if (!pressed || event.pointerId !== pressed.pointerId) return;
        report(phase, event);
        pressed = null;
        body.removeAttribute("data-pressing");
      }
      var hide = document.querySelector(".hide");
      hide.addEventListener("pointerdown", function (event) { event.stopPropagation(); });
      hide.addEventListener("click", function () { api && api.pointer({ phase: "hide" }); });
      body.addEventListener("pointerdown", function (event) {
        if (event.button !== 0 || pressed) return;
        event.preventDefault();
        pressed = { pointerId: event.pointerId, x: event.screenX, y: event.screenY };
        body.setAttribute("data-pressing", "");
        try { body.setPointerCapture(event.pointerId); } catch (error) { /* capture is best effort */ }
        api && api.pointer({ phase: "down" });
      });
      body.addEventListener("pointermove", function (event) {
        if (pressed && event.pointerId === pressed.pointerId) report("move", event);
      });
      body.addEventListener("pointerup", function (event) { finish("up", event); });
      body.addEventListener("pointercancel", function (event) { finish("cancel", event); });
    })();
  </script>
</body></html>`;

/**
 * One pointer report from the shield, in the units the renderer works in.
 *
 * The shield reports device-independent pixels because that is what its own
 * document measures; a zoomed main window scales renderer CSS pixels, so the
 * conversion belongs here rather than in presentation policy.
 * @param {{ phase?: string, dx?: number, dy?: number }} payload
 * @param {number} zoom
 */
export function peekPointerReport(payload, zoom) {
  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const phase = payload?.phase === "down" || payload?.phase === "up" || payload?.phase === "cancel" || payload?.phase === "hide" ? payload.phase : "move";
  return {
    phase,
    dx: Math.round(Number(payload?.dx ?? 0) / scale),
    dy: Math.round(Number(payload?.dy ?? 0) / scale),
  };
}

export function peekShieldUrl() {
  // The trailing fragment is a stable marker the browser harness filters on, so
  // this internal shield never shows up as a page the agent can drive
  // (see `isSofiaApp` in sofia-browser-repl.mjs).
  return `data:text/html;charset=utf-8,${encodeURIComponent(PEEK_SHIELD_DOCUMENT)}#sofia-internal-peek-shield`;
}
