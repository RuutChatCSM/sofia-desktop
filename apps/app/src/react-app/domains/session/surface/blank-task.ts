import { create } from "zustand";

/** The task on screen that has no messages yet, if any. */
export const useBlankTask = create<{ sessionId: string | null }>(() => ({ sessionId: null }));
