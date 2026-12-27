/**
 * Hand text to a task's composer from anywhere in the shell (plan, review notes).
 * A draft waits for the user to press send; `sendToTask` is for a button whose
 * label already said what will be asked.
 */
export const COMPOSER_DRAFT_EVENT = "sofia:composer:draft";

export type ComposerDraftRequest = { sessionId: string; text: string; send?: true };

export function draftInComposer(sessionId: string, text: string) {
  window.dispatchEvent(new CustomEvent<ComposerDraftRequest>(COMPOSER_DRAFT_EVENT, { detail: { sessionId, text } }));
}

/** False when the task isn't open, so nothing was there to send it. */
export function sendToTask(sessionId: string, text: string): boolean {
  return !window.dispatchEvent(new CustomEvent<ComposerDraftRequest>(COMPOSER_DRAFT_EVENT, { detail: { sessionId, text, send: true }, cancelable: true }));
}

export function readComposerDraftRequest(event: Event): ComposerDraftRequest | null {
  if (!(event instanceof CustomEvent)) return null;
  const detail: unknown = event.detail;
  if (!detail || typeof detail !== "object") return null;
  const { sessionId, text, send } = detail as Partial<ComposerDraftRequest>;
  return typeof sessionId === "string" && typeof text === "string" && text ? { sessionId, text, ...(send === true ? { send } : {}) } : null;
}

/** Added below what the user already typed, never over it. */
export function appendToDraft(draft: string, text: string): string {
  return draft.trim() ? `${draft.replace(/\s+$/, "")}\n\n${text}` : text;
}
