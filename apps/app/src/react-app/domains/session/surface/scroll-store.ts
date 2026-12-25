import { create } from "zustand";

const SESSION_SCROLL_STORAGE_KEY = "sofia:session-scroll:v1";

type StickyBottomSessionScrollState = {
  mode: "stickyBottom";
  topClippedMessageId: string | null;
};

export type SessionScrollAnchor = { messageId: string; offset: number };

type ManualSessionScrollState = {
  mode: "manual";
  scrollTop: number;
  anchor?: SessionScrollAnchor;
  topClippedMessageId: string | null;
};

export type SessionScrollState = StickyBottomSessionScrollState | ManualSessionScrollState;

export type SessionScrollStateById = Record<string, SessionScrollState>;

const INITIAL_SESSION_SCROLL_STATE: StickyBottomSessionScrollState = {
  mode: "stickyBottom",
  topClippedMessageId: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeTopClippedMessageId(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function normalizeSessionScrollState(value: unknown): SessionScrollState | null {
  if (!isRecord(value)) return null;

  const topClippedMessageId = normalizeTopClippedMessageId(value.topClippedMessageId);
  if (value.mode === "stickyBottom") {
    return { mode: "stickyBottom", topClippedMessageId };
  }

  if (value.mode !== "manual" || typeof value.scrollTop !== "number" || !Number.isFinite(value.scrollTop)) {
    return null;
  }

  return {
    mode: "manual",
    scrollTop: Math.max(0, Math.round(value.scrollTop)),
    ...(isRecord(value.anchor) && typeof value.anchor.messageId === "string" && typeof value.anchor.offset === "number" && Number.isFinite(value.anchor.offset) ? {anchor:{messageId:value.anchor.messageId,offset:value.anchor.offset}} : {}),
    topClippedMessageId,
  };
}

function readPersistedSessionScrollState(): SessionScrollStateById {
  if (globalThis.window === undefined) return {};

  try {
    const raw = window.localStorage.getItem(SESSION_SCROLL_STORAGE_KEY);
    if (!raw) return {};

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};

    const sessions: SessionScrollStateById = {};
    for (const [sessionId, value] of Object.entries(parsed)) {
      const state = normalizeSessionScrollState(value);
      if (state) sessions[sessionId] = state;
    }
    return sessions;
  } catch {
    return {};
  }
}

function persistSessionScrollState(sessions: SessionScrollStateById): void {
  if (globalThis.window === undefined) return;

  try {
    window.localStorage.setItem(SESSION_SCROLL_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    return;
  }
}

export function getSessionScrollState(
  sessions: SessionScrollStateById,
  sessionId: string | null | undefined,
): SessionScrollState {
  if (!sessionId) return INITIAL_SESSION_SCROLL_STATE;
  return sessions[sessionId] ?? INITIAL_SESSION_SCROLL_STATE;
}

export function selectSessionTopClippedMessageId(
  sessions: SessionScrollStateById,
  sessionId: string | null | undefined,
): string | null {
  return getSessionScrollState(sessions, sessionId).topClippedMessageId;
}

function setSessionStickyBottom(
  sessions: SessionScrollStateById,
  sessionId: string | null | undefined,
  topClippedMessageId: string | null,
): SessionScrollStateById {
  if (!sessionId) return sessions;

  const current = getSessionScrollState(sessions, sessionId);
  if (current.mode === "stickyBottom" && current.topClippedMessageId === topClippedMessageId) {
    return sessions;
  }

  return {
    ...sessions,
    [sessionId]: { mode: "stickyBottom", topClippedMessageId },
  };
}

function setSessionManualScroll(
  sessions: SessionScrollStateById,
  sessionId: string | null | undefined,
  scrollTop: number,
  topClippedMessageId: string | null,
  anchor?: SessionScrollAnchor,
): SessionScrollStateById {
  if (!sessionId) return sessions;

  const nextScrollTop = Math.max(0, Math.round(scrollTop));
  const current = getSessionScrollState(sessions, sessionId);
  if (
    current.mode === "manual" &&
    current.scrollTop === nextScrollTop &&
    current.topClippedMessageId === topClippedMessageId &&
    current.anchor?.messageId === anchor?.messageId && current.anchor?.offset === anchor?.offset
  ) {
    return sessions;
  }

  return {
    ...sessions,
    [sessionId]: { mode: "manual", scrollTop: nextScrollTop, topClippedMessageId, ...(anchor ? {anchor} : {}) },
  };
}

function setSessionTopClippedMessageId(
  sessions: SessionScrollStateById,
  sessionId: string | null | undefined,
  topClippedMessageId: string | null,
): SessionScrollStateById {
  if (!sessionId) return sessions;

  const current = getSessionScrollState(sessions, sessionId);
  if (current.topClippedMessageId === topClippedMessageId) return sessions;

  return {
    ...sessions,
    [sessionId]: { ...current, topClippedMessageId },
  };
}

type SessionScrollStore = {
  sessions: SessionScrollStateById;
  setStickyBottom: (sessionId: string | null | undefined, topClippedMessageId: string | null) => void;
  setManualScroll: (sessionId: string | null | undefined, scrollTop: number, topClippedMessageId: string | null, anchor?: SessionScrollAnchor) => void;
  setTopClippedMessageId: (sessionId: string | null | undefined, topClippedMessageId: string | null) => void;
};

export const useSessionScrollStore = create<SessionScrollStore>((set) => ({
  sessions: readPersistedSessionScrollState(),
  setStickyBottom: (sessionId, topClippedMessageId) => set((state) => {
    const sessions = setSessionStickyBottom(state.sessions, sessionId, topClippedMessageId);
    return sessions === state.sessions ? state : { sessions };
  }),
  setManualScroll: (sessionId, scrollTop, topClippedMessageId, anchor) => set((state) => {
    const sessions = setSessionManualScroll(state.sessions, sessionId, scrollTop, topClippedMessageId, anchor);
    return sessions === state.sessions ? state : { sessions };
  }),
  setTopClippedMessageId: (sessionId, topClippedMessageId) => set((state) => {
    const sessions = setSessionTopClippedMessageId(state.sessions, sessionId, topClippedMessageId);
    return sessions === state.sessions ? state : { sessions };
  }),
}));

// Persisting stringified every session's position into localStorage
// synchronously on each scroll event; the position only matters across
// reloads, so write it once scrolling settles (and on unload).
const PERSIST_DELAY_MS = 400;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
function flushPersistedSessionScrollState() {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  persistSessionScrollState(useSessionScrollStore.getState().sessions);
}
useSessionScrollStore.subscribe(() => {
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = setTimeout(flushPersistedSessionScrollState, PERSIST_DELAY_MS);
});
if (globalThis.window !== undefined) {
  window.addEventListener("pagehide", flushPersistedSessionScrollState);
}

/**
 * Whether the user is following the tail (intent) — never "is the scrollbar
 * near the bottom" (geometry). "stickyBottom" is the follow state.
 */
export function selectSessionIsFollowing(sessions: SessionScrollStateById, sessionId: string | null | undefined): boolean {
  return getSessionScrollState(sessions, sessionId).mode === "stickyBottom";
}

/** Non-persisted, per-session tail facts. Unknown sessions read as "at tail". */
export type SessionTailState = {
  tailVisible: boolean;
  hiddenUpdates: number;
};

const DEFAULT_TAIL_STATE: SessionTailState = { tailVisible: true, hiddenUpdates: 0 };

type SessionTailStore = {
  bySession: Record<string, SessionTailState>;
  setTailVisible: (sessionId: string | null | undefined, tailVisible: boolean) => void;
  noteHiddenUpdate: (sessionId: string | null | undefined) => void;
  clearHiddenUpdates: (sessionId: string | null | undefined) => void;
};

export const useSessionTailStore = create<SessionTailStore>((set) => ({
  bySession: {},
  setTailVisible: (sessionId, tailVisible) => set((state) => {
    if (!sessionId) return state;
    const current = state.bySession[sessionId] ?? DEFAULT_TAIL_STATE;
    if (current.tailVisible === tailVisible) return state;
    return { bySession: { ...state.bySession, [sessionId]: { ...current, tailVisible } } };
  }),
  noteHiddenUpdate: (sessionId) => set((state) => {
    if (!sessionId) return state;
    const current = state.bySession[sessionId] ?? DEFAULT_TAIL_STATE;
    return {
      bySession: {
        ...state.bySession,
        [sessionId]: { ...current, hiddenUpdates: current.hiddenUpdates + 1 },
      },
    };
  }),
  clearHiddenUpdates: (sessionId) => set((state) => {
    if (!sessionId) return state;
    const current = state.bySession[sessionId] ?? DEFAULT_TAIL_STATE;
    if (current.hiddenUpdates === 0) return state;
    return { bySession: { ...state.bySession, [sessionId]: { ...current, hiddenUpdates: 0 } } };
  }),
}));

/** The tail is assumed visible until an observer says otherwise. */
export function selectSessionTailVisible(bySession: Record<string, SessionTailState>, sessionId: string | null | undefined): boolean {
  if (!sessionId) return true;
  return bySession[sessionId]?.tailVisible ?? true;
}

export function selectSessionHiddenUpdates(bySession: Record<string, SessionTailState>, sessionId: string | null | undefined): number {
  if (!sessionId) return 0;
  return bySession[sessionId]?.hiddenUpdates ?? 0;
}
