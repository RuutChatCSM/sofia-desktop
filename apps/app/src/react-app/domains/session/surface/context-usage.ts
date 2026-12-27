/** How much of the window is taken, 0 to 1. Null when the size is unknown. */
export function contextShare(tokens: number, contextWindow: number | null): number | null {
  return contextWindow && contextWindow > 0 ? Math.min(1, Math.max(0, tokens / contextWindow)) : null;
}

/** 950 → "950", 12400 → "12.4k", 33939754 → "33.9M". */
export function compactNumber(value: number): string {
  if (value < 1000) return String(Math.round(value));
  const [scaled, unit] = value < 999_500 ? [value / 1000, "k"] : [value / 1_000_000, "M"];
  return `${scaled < 100 ? scaled.toFixed(1).replace(/\.0$/, "") : Math.round(scaled)}${unit}`;
}

/** Small amounts keep a digit that means something; nothing real shows as $0.00. */
export function formatCost(dollars: number): string {
  if (dollars <= 0) return "$0";
  if (dollars < 0.001) return "less than $0.001";
  return `$${dollars.toFixed(dollars < 0.1 ? 3 : 2)}`;
}
