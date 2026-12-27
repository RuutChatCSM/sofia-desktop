import { describe, expect, test } from "bun:test";

import { resolveSubmitAction } from "../src/react-app/domains/session/surface/composer/submit-action";

// While the agent is busy, a plain submit follows the user's follow-up
// preference (steer unless they chose queue in Settings) and the Cmd/Ctrl
// modifier does the other one. Neither busy case may "send", which would make
// the message disappear without a pending row.
describe("resolveSubmitAction", () => {
  test("idle submits send (regardless of modifier)", () => {
    expect(resolveSubmitAction({ busy: false, modifier: false })).toBe("send");
    expect(resolveSubmitAction({ busy: false, modifier: true })).toBe("send");
  });

  test("busy submits steer by default, and the modifier queues", () => {
    expect(resolveSubmitAction({ busy: true, modifier: false })).toBe("steer");
    expect(resolveSubmitAction({ busy: true, modifier: true })).toBe("queue");
  });

  test("busy submits queue when the user prefers it, and the modifier steers", () => {
    expect(resolveSubmitAction({ busy: true, modifier: false, mode: "queue" })).toBe("queue");
    expect(resolveSubmitAction({ busy: true, modifier: true, mode: "queue" })).toBe("steer");
  });
});
