import { menuPlacement } from "./composer-menu";

declare const describe: (name: string, run: () => void) => void;
declare const test: (name: string, run: () => void) => void;
declare const expect: (value: unknown) => { toEqual: (expected: unknown) => void };

describe("menuPlacement", () => {
  const page = { top: 48, bottom: 900 };
  test("opens above a message box at the bottom of the page", () => {
    expect(menuPlacement({ top: 660, bottom: 780 }, page)).toEqual({ side: "above", maxHeight: 368 });
  });
  test("opens below one near the top, where above would be cut off", () => {
    expect(menuPlacement({ top: 230, bottom: 340 }, page)).toEqual({ side: "below", maxHeight: 368 });
  });
  test("shrinks to the room there is", () => {
    expect(menuPlacement({ top: 200, bottom: 320 }, { top: 0, bottom: 400 })).toEqual({ side: "above", maxHeight: 186 });
  });
});
