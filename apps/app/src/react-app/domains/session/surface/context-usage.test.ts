import { compactNumber, contextShare, formatCost } from "./context-usage";

declare const test: (name: string, run: () => void) => void;
declare const expect: (value: unknown) => { toBe: (value: unknown) => void; toEqual: (value: unknown) => void };

test("context and cost read naturally", () => {
  expect([950, 1000, 12_400, 200_000, 999_900, 33_939_754].map(compactNumber)).toEqual(["950", "1k", "12.4k", "200k", "1M", "33.9M"]);
  expect([0, 0.0002, 0.0123, 0.5, 12].map(formatCost)).toEqual(["$0", "less than $0.001", "$0.012", "$0.50", "$12.00"]);
  expect(contextShare(300, 200)).toBe(1);
  expect(contextShare(10, null)).toBe(null);
});
