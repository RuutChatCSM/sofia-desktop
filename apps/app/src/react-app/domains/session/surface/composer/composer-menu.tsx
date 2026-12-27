/** @jsxImportSource react */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import type { ComposerMenuItem } from "./composer-menu-items";

const PREFERRED_HEIGHT = 368;
const GAP = 6;
const EDGE = 8;

/** Which side of the message box has room for its menu, and how tall it may be. */
export function menuPlacement(anchor: { top: number; bottom: number }, bounds: { top: number; bottom: number }) {
  const above = anchor.top - bounds.top - GAP - EDGE;
  const below = bounds.bottom - anchor.bottom - GAP - EDGE;
  const side = above >= PREFERRED_HEIGHT || above >= below ? "above" as const : "below" as const;
  return { side, maxHeight: Math.max(96, Math.min(PREFERRED_HEIGHT, side === "above" ? above : below)) };
}

/** The area the menu can be seen in: the window, cut down by every parent that clips. */
function visibleBounds(element: HTMLElement) {
  const bounds = { top: 0, bottom: window.innerHeight };
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowY === "visible") continue;
    const box = parent.getBoundingClientRect();
    bounds.top = Math.max(bounds.top, box.top);
    bounds.bottom = Math.min(bounds.bottom, box.bottom);
  }
  return bounds;
}

/** Suggestions for what is being typed ("/" and "@"), floating beside the message box. */
export function ComposerMenu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<ReturnType<typeof menuPlacement> | null>(null);

  useLayoutEffect(() => {
    const anchor = ref.current?.parentElement;
    if (!anchor) return;
    const place = () => {
      const next = menuPlacement(anchor.getBoundingClientRect(), visibleBounds(anchor));
      setPlacement((current) => current?.side === next.side && current.maxHeight === next.maxHeight ? current : next);
    };
    place();
    // The box grows as people type, which can take the room on one side.
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, []);

  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      data-composer-menu={placement?.side ?? ""}
      className={cn(
        "absolute -inset-x-px z-30 overflow-y-auto overscroll-contain rounded-xl border border-studio-line-strong bg-popover p-1 shadow-(--studio-pop-shadow)",
        placement?.side === "below" ? "top-full mt-1.5" : "bottom-full mb-1.5",
      )}
      style={{ maxHeight: placement?.maxHeight ?? PREFERRED_HEIGHT }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {children}
    </div>
  );
}

export function ComposerMenuRows({ items, active, query, page, empty, onActive, onAccept, onBack }: {
  items: ComposerMenuItem[];
  active: number;
  /** While searching, rows are ranked, so group headings would only repeat themselves. */
  query: string;
  page: string | null;
  empty: string;
  onActive: (index: number) => void;
  onAccept: (item: ComposerMenuItem) => void;
  onBack: () => void;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { activeRef.current?.scrollIntoView({ block: "nearest" }); }, [active, items]);
  return (
    <>
      {page ? (
        <button type="button" className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-xs font-medium text-studio-muted hover:bg-muted" onClick={onBack}>
          <ArrowLeft className="size-3.5" aria-hidden="true" />{page}
        </button>
      ) : null}
      {items.map((item, index) => (
        <div key={item.id}>
          {!page && !query && item.group !== items[index - 1]?.group ? (
            <div className={cn("px-2.5 pb-1 text-xs text-studio-muted", index === 0 ? "pt-1.5" : "pt-2.5")}>{item.group}</div>
          ) : null}
          <button
            ref={index === active ? activeRef : undefined}
            type="button"
            data-menu-item={item.id}
            data-active={index === active || undefined}
            aria-current={item.checked ? "true" : undefined}
            className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-[13px] data-active:bg-muted"
            onMouseMove={() => { if (index !== active) onActive(index); }}
            onClick={() => onAccept(item)}
          >
            <item.icon className="size-3.5 shrink-0 text-studio-muted" aria-hidden="true" />
            <span className="max-w-[60%] shrink-0 truncate">{item.title}</span>
            <span className="min-w-0 flex-1 truncate text-studio-muted">{item.detail}</span>
            {query && !page ? <span className="shrink-0 text-xs text-studio-faint">{item.group}</span>
              : item.value ? <span className="max-w-[40%] shrink-0 truncate text-xs text-studio-muted">{item.value}</span> : null}
            {item.checked ? <Check className="size-3.5 shrink-0" aria-label="Current" /> : null}
            {"page" in item ? <ChevronRight className="size-3.5 shrink-0 text-studio-muted" aria-hidden="true" /> : null}
          </button>
        </div>
      ))}
      {items.length === 0 ? <div role="status" className="px-2.5 py-2 text-[13px] text-studio-muted">{empty}</div> : null}
    </>
  );
}
