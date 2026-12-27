import { usePanelTabStore } from "../panel/panel-tab-store";

export const openChangesEvent = "sofia:open-changes";

/**
 * Show a change set in the side panel. The page opens the panel once, for this
 * request: a Changes tab that merely stays selected must not reopen a panel the
 * user closed.
 */
export function openChanges(sessionId: string, changeSetId: string, filePath?: string): void {
  usePanelTabStore.getState().openTab(sessionId, {
    id: `changes:${changeSetId}`, type: "changes", label: "Changes", changeSetId, ...(filePath ? { filePath } : {}),
  });
  window.dispatchEvent(new CustomEvent(openChangesEvent, { detail: { sessionId } }));
}
