import { avoidSessionSummary } from "./session-summary-layout";
import type { PreviewRect } from "./computer-preview-layout";
/** @jsxImportSource react */
// Floating Peek: a glanceable live browser surface, not a miniature browser.
//
// The page is the same native `WebContentsView` the docked panel renders; only
// its host rectangle changes, so no tab, CDP target, session or agent lease is
// touched when the presentation changes.
//
// Three rules make the card feel like a floating piece of content rather than a
// window that happens to be small:
//
//   geometry   the card is one rectangle owned by the presentation, sized to
//              the shape of the page it frames. Page loads, tab switches and titles cannot resize it (the
//              viewport it *renders at* can), and it never changes the
//              conversation's layout.
//   chrome     there is none. The page sits in a thin frame, and the shield
//              shows one close button while the pointer is over it.
//   intent     a human click opens the browser, a human drag moves the card.
//              Both arrive from the shield; agent input never does.
import * as React from "react";

import type { BrowserPanelTab } from "@/app/lib/desktop-types";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";

import {
  BROWSER_PEEK_FRAME,
  beginPeekDrag,
  browserPeekCardSize,
  browserPresentationState,
  clampPeekPosition,
  defaultPeekPosition,
  dispatchBrowserPresentation,
  movePeekDrag,
  peekDragPosition,
  snapPeekPosition,
  useBrowserPresentationStore,
  type BrowserPeekDragState,
  type BrowserPeekPosition,
  type BrowserSurfaceSize,
} from "./browser-presentation";
import {
  MIN_VISIBLE_BROWSER_CANVAS_PX,
  getElectronBrowser,
  createPageStandIn,
  hasNativeBrowserOccluder,
  nativeBrowserBoundsFor,
  sameBounds,
} from "./utils";

type BrowserPeekProps = {
  tab: BrowserPanelTab;
  onExpand: () => void;
  onHide: () => void;
};

const NO_SURFACE: BrowserSurfaceSize = { width: 0, height: 0 };
const RESTING_ORIGIN: BrowserPeekPosition = { x: 0, y: 0 };

export function BrowserPeek({ tab, onExpand, onHide }: BrowserPeekProps) {
  const shellRef = React.useRef<HTMLDivElement>(null);
  const pageRef = React.useRef<HTMLDivElement>(null);
  // Page health is read through a ref so a navigation can never restart (and so
  // never blink) the presentation loop below.
  const pageFailedRef = React.useRef(false);
  const surfaceRef = React.useRef<BrowserSurfaceSize>(NO_SURFACE);
  const dragRef = React.useRef<BrowserPeekDragState | null>(null);
  const positionRef = React.useRef<BrowserPeekPosition>(RESTING_ORIGIN);
  const sizeRef = React.useRef(browserPeekCardSize());
  const expandRef = React.useRef(onExpand);
  expandRef.current = onExpand;
  const hideRef = React.useRef(onHide);
  hideRef.current = onHide;

  const [summaryObstacles,setSummaryObstacles]=React.useState<PreviewRect[]>([]);
  const [surface, setSurface] = React.useState<BrowserSurfaceSize | null>(null);
  const [stillImage, setStillImage] = React.useState<string | null>(null);
  const tabIdRef = React.useRef(tab.id);
  tabIdRef.current = tab.id;
  const [drag, setDrag] = React.useState<BrowserPeekDragState | null>(null);
  const storedPosition = useBrowserPresentationStore((state) => state.state.runtime.peekPosition);

  // The card is the shape of the content it holds, so its size follows the
  // viewport this tab renders at while peeked — never the page's own state.
  const size = React.useMemo(() => browserPeekCardSize(tab.viewport), [tab.viewport]);
  const available = surface ?? NO_SURFACE;
  const restingPosition = clampPeekPosition(
    storedPosition ?? avoidSessionSummary(defaultPeekPosition(available, size),size,available,summaryObstacles),
    available,
    size,
  );
  const position = drag ? peekDragPosition(drag, available, size) : restingPosition;
  positionRef.current = position;
  sizeRef.current = size;
  surfaceRef.current = available;
  pageFailedRef.current = tab.pageState.status === "error";

  // The card floats over the session surface, so that is the rectangle its
  // position is clamped to — never the whole window.
  React.useLayoutEffect(() => {
    const host = shellRef.current?.parentElement;
    if (!host) return;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      const obstacles=Array.from(host.querySelectorAll<HTMLElement>('[data-floating-session-summary] [data-session-resources], [data-computer-preview-obstacle]')).map(element=>{
        const box=element.getBoundingClientRect();return {x:box.left-rect.left,y:box.top-rect.top,width:box.width,height:box.height};
      });
      setSummaryObstacles(previous=>JSON.stringify(previous)===JSON.stringify(obstacles)?previous:obstacles);
      setSurface((previous) =>
        previous && previous.width === rect.width && previous.height === rect.height
          ? previous
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    const watch=()=>{host.querySelectorAll('[data-session-resources], [data-computer-preview-obstacle]').forEach(element=>observer.observe(element));measure();};
    const mutations=new MutationObserver(watch);
    mutations.observe(host,{childList:true,subtree:true});watch();
    return () => {observer.disconnect();mutations.disconnect();};
  }, []);

  // A workspace resize can leave the card hanging off an edge; the stored
  // position is the one that gets corrected, so the fix survives a re-render.
  React.useEffect(() => {
    if (!surface || !storedPosition) return;
    const clamped = clampPeekPosition(storedPosition, surface, size);
    if (clamped.x === storedPosition.x && clamped.y === storedPosition.y) return;
    dispatchBrowserPresentation({ type: "user-move-peek", position: clamped });
  }, [size, surface, storedPosition]);

  // Report the page slot to Electron. Exactly one host reports bounds at a time,
  // because the presentation renders either the docked panel or the card.
  React.useEffect(() => {
    const browser = getElectronBrowser();
    if (!browser) return;

    let frame: number | null = null;
    let last: { x: number; y: number; width: number; height: number } | null = null;
    const standIn = createPageStandIn(() => tabIdRef.current, setStillImage);

    const tick = () => {
      frame = null;
      const host = shellRef.current;
      const page = pageRef.current;
      const bounds = host && page ? nativeBrowserBoundsFor(page, host) : null;
      const tooSmall =
        !bounds ||
        bounds.width < MIN_VISIBLE_BROWSER_CANVAS_PX ||
        bounds.height < MIN_VISIBLE_BROWSER_CANVAS_PX;

      const hidePage = () => {
        if (last) void browser.hide?.();
        last = null;
      };
      const occluded = hasNativeBrowserOccluder(page);
      if (!occluded) standIn.uncover();

      if (pageFailedRef.current || tooSmall) hidePage();
      else if (occluded) {
        if (last) standIn.cover(hidePage);
      } else if (!last) {
        last = bounds;
        void browser.show?.(bounds);
      } else if (!sameBounds(last, bounds)) {
        last = bounds;
        void browser.setBounds?.(bounds);
      }

      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => {
      if (frame != null) window.cancelAnimationFrame(frame);
      standIn.dispose();
      // Docking mounts a new browser host in the same commit. Its show may
      // precede this cleanup, so a stale Peek must not hide the docked page.
      if (browserPresentationState().runtime.mode === "peek") void browser.hide?.();
    };
  }, []);

  /** One gesture from the page's shield. Ends true when it was a click. */
  const handlePointer = React.useCallback((pointer: { phase: "down" | "move" | "up" | "cancel"; dx: number; dy: number }): boolean => {
    if (pointer.phase === "down") {
      const next = beginPeekDrag(positionRef.current);
      dragRef.current = next;
      setDrag(next);
      return false;
    }
    let current = dragRef.current;
    if (pointer.phase === "move") {
      if (!current) return false;
      const next = movePeekDrag(current, pointer.dx, pointer.dy);
      dragRef.current = next;
      setDrag(next);
      return false;
    }
    if (current && pointer.phase === "up") current = movePeekDrag(current, pointer.dx, pointer.dy);
    dragRef.current = null;
    if (current?.dragging) {
      // Even a cancelled native pointer capture must retain the last visible
      // position. Reverting to the origin makes the card jump during a drag.
      const lastPosition = peekDragPosition(current, surfaceRef.current, sizeRef.current);
      dispatchBrowserPresentation({
        type: "user-move-peek",
        position: pointer.phase === "cancel"
          ? lastPosition
          : snapPeekPosition(lastPosition, surfaceRef.current, sizeRef.current),
      });
      setDrag(null);
      return false;
    }
    setDrag(null);
    return pointer.phase === "up";
  }, []);

  React.useEffect(() => getElectronBrowser()?.onBrowserPeekPointer?.((pointer) => {
    if (pointer.phase === "hide") hideRef.current();
    else if (handlePointer({ ...pointer, phase: pointer.phase })) expandRef.current();
  }), [handlePointer]);

  const failed = tab.pageState.status === "error";

  return (
    <div
      ref={shellRef}
      data-testid="browser-peek"
      data-native-browser-host
      data-browser-presentation="peek"
      className="absolute z-30 flex flex-col overflow-hidden rounded-[11px] border border-border bg-popover shadow-[0_16px_44px_rgba(0,0,0,0.28),0_2px_8px_rgba(0,0,0,0.16)]"
      style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
    >
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[7px] bg-dls-canvas" style={{ margin: BROWSER_PEEK_FRAME - 1 }}>
        {failed ? (
          <div className="absolute inset-0 flex items-center justify-center px-3 text-center text-xs text-studio-muted">
            This page could not be loaded.
            <Button variant="ghost" size="icon-xs" className="absolute end-1 top-1 text-studio-muted" aria-label="Hide browser preview" title="Hide" onClick={onHide}><X /></Button>
          </div>
        ) : null}
        <div ref={pageRef} data-testid="browser-peek-page" className="absolute inset-0">
          {stillImage && !failed ? <img src={stillImage} alt="" className="size-full object-cover object-top" /> : null}
        </div>
      </div>
    </div>
  );
}
