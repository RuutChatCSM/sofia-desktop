import { create } from "zustand";

/**
 * Where a pending approval is shown: on the composer of the task that asked, if
 * that task is on screen, else on the one in use. Without any (settings, an
 * empty screen) approvals fall back to a dialog, so a request can never go unseen.
 */
type Slot = { sessionId: string; element: HTMLElement; focused: boolean };

export const useApprovalSlotStore = create<{ slots: Slot[] }>(() => ({ slots: [] }));

export function approvalSlotFor(slots: readonly Slot[], sessionId: string | null | undefined): HTMLElement | null {
  return (slots.find((slot) => slot.sessionId === sessionId) ?? slots.find((slot) => slot.focused) ?? slots[0])?.element ?? null;
}

export function registerApprovalSlot(sessionId: string, element: HTMLElement, focused: boolean): () => void {
  const slot: Slot = { sessionId, element, focused };
  useApprovalSlotStore.setState((state) => ({ slots: [...state.slots, slot] }));
  return () => useApprovalSlotStore.setState((state) => ({ slots: state.slots.filter((entry) => entry !== slot) }));
}
