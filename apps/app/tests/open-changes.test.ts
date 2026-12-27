import { describe, expect, test } from "bun:test";
import { usePanelTabStore } from "../src/react-app/domains/session/panel/panel-tab-store";
import { openChanges, openChangesEvent } from "../src/react-app/domains/session/changes/open-changes";


describe("opening changes", () => {
  test("asks for the panel once per request, including for a tab that is already there", () => {
    // Other test files may have installed a DOM whose window cannot be replaced.
    const host = globalThis as { window?: EventTarget };
    const added = !host.window;
    const target = host.window ?? new EventTarget();
    if (added) host.window = target;
    const asked: string[] = [];
    const listen = (event: Event) => { asked.push((event as CustomEvent<{ sessionId: string }>).detail.sessionId); };
    target.addEventListener(openChangesEvent, listen);
    try {
      openChanges("s1", "turn-1");
      openChanges("s1", "turn-1", "a.ts");
    } finally {
      target.removeEventListener(openChangesEvent, listen);
      if (added) delete host.window;
    }
    expect(asked).toEqual(["s1", "s1"]);
    const tabs = usePanelTabStore.getState().sessions.s1?.tabs ?? [];
    expect(tabs.length).toBe(1);
    expect(tabs[0]?.type === "changes" ? tabs[0].filePath : null).toBe("a.ts");
  });
});
