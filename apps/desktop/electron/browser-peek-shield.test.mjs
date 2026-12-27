import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  PEEK_SHIELD_DOCUMENT,
  peekPointerReport,
  peekShieldUrl,
} from "./browser-peek-shield.mjs";

describe("peek shield document", () => {
  it("is the transparent native layer over the live page", () => {
    const url = peekShieldUrl();
    assert.ok(url.startsWith("data:text/html;charset=utf-8,"));
    assert.ok(url.includes(encodeURIComponent("<!doctype html>")));
    assert.match(PEEK_SHIELD_DOCUMENT, /html, body \{[^}]*background: transparent/);
    // The browser harness filters this marker, so the shield never surfaces as a
    // page the agent can drive.
    assert.ok(url.endsWith("#sofia-internal-peek-shield"));
  });

  it("draws nothing over the page until it is hovered, then one close button", () => {
    assert.match(PEEK_SHIELD_DOCUMENT, /body:hover \.ring/);
    assert.match(PEEK_SHIELD_DOCUMENT, /opacity: 0;/);
    assert.equal(PEEK_SHIELD_DOCUMENT.match(/<button/g).length, 1);
    assert.match(PEEK_SHIELD_DOCUMENT, /aria-label="Hide browser preview"/);
    assert.doesNotMatch(PEEK_SHIELD_DOCUMENT, /mask|gradient/);
  });

  it("reports pointer gestures and never touches the page", () => {
    // Capture is what keeps a drag alive once the pointer leaves the card.
    assert.match(PEEK_SHIELD_DOCUMENT, /setPointerCapture\(event\.pointerId\)/);
    for (const phase of ["down", "move", "up", "cancel"]) assert.ok(PEEK_SHIELD_DOCUMENT.includes(`"${phase}"`));
    assert.doesNotMatch(PEEK_SHIELD_DOCUMENT, /webFrame|setZoomFactor|innerWidth =/);
  });
});

describe("peek pointer reports", () => {
  it("normalizes the phase and preserves cancellation", () => {
    assert.equal(peekPointerReport({ phase: "down" }, 1).phase, "down");
    assert.equal(peekPointerReport({ phase: "up" }, 1).phase, "up");
    assert.equal(peekPointerReport({ phase: "cancel" }, 1).phase, "cancel");
    assert.equal(peekPointerReport({ phase: "hide" }, 1).phase, "hide");
    assert.equal(peekPointerReport({ phase: "move" }, 1).phase, "move");
    assert.equal(peekPointerReport({ phase: "nonsense" }, 1).phase, "move");
    assert.equal(peekPointerReport(undefined, 1).phase, "move");
  });

  it("converts device-independent pixels into renderer CSS pixels", () => {
    assert.deepEqual(peekPointerReport({ phase: "move", dx: 120, dy: -80 }, 1), {
      phase: "move",
      dx: 120,
      dy: -80,
    });
    // A zoomed window makes one renderer CSS pixel larger than one DIP.
    assert.deepEqual(peekPointerReport({ phase: "move", dx: 120, dy: -80 }, 1.25), {
      phase: "move",
      dx: 96,
      dy: -64,
    });
    // A nonsensical zoom must not turn a drag into a division by zero.
    assert.deepEqual(peekPointerReport({ phase: "move", dx: 10, dy: 10 }, 0), {
      phase: "move",
      dx: 10,
      dy: 10,
    });
  });
});
