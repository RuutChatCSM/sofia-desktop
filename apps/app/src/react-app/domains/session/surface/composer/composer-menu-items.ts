import fuzzysort from "fuzzysort";
import type { LucideIcon } from "lucide-react";

/** One row of the "/" or "@" menu. Rows either act, or open a page of further rows. */
export type ComposerMenuItem = {
  id: string;
  group: string;
  title: string;
  /** Said after the title, in the same line. */
  detail?: string;
  /** The current setting, at the end of the row. */
  value?: string;
  /** Other words people type for this. */
  keywords?: string;
  icon: LucideIcon;
  checked?: boolean;
  /** Left out until someone searches, or opens the group's own page. */
  searchOnly?: boolean;
} & ({ run: () => void } | { page: ComposerMenuPage });

export type ComposerMenuPage = { title: string; items: ComposerMenuItem[] };

const SEARCH_LIMIT = 40;

/**
 * Without a query the menu is a tour, in groups. With one it is a search over
 * everything, best match first, so the first row is always the one to accept.
 */
export function visibleMenuItems(items: readonly ComposerMenuItem[], query: string): ComposerMenuItem[] {
  if (!query) return items.filter((item) => !item.searchOnly);
  return fuzzysort.go(query, items, {
    keys: ["title", "keywords", "detail"],
    limit: SEARCH_LIMIT,
    threshold: 0.5,
    // A command found by its name beats one that only mentions the word.
    scoreFn: (match) => Math.max(match[0].score, match[1].score * 0.9, match[2].score * 0.5),
  }).map((match) => match.obj);
}

/** The first few of a long group, then a row that opens all of it. */
export function shortGroup(items: ComposerMenuItem[], shown: number, more: { title: string; icon: LucideIcon }): ComposerMenuItem[] {
  if (items.length <= shown + 1) return items;
  const group = items[0]!.group;
  return [
    ...items.slice(0, shown),
    { id: `more:${group}`, group, title: more.title, value: String(items.length), icon: more.icon, page: { title: group, items } },
    ...items.slice(shown).map((item) => ({ ...item, searchOnly: true })),
  ];
}

/** "src/app/main.ts" reads as its name, then where it is. */
export function fileLabel(path: string): { title: string; detail?: string } {
  const clean = path.replace(/[\\/]+$/, "");
  const cut = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  return cut < 0 ? { title: clean } : { title: clean.slice(cut + 1), detail: clean.slice(0, cut) };
}
