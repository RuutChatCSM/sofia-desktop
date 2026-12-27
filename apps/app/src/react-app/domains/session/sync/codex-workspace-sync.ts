import type { CodexSessionClient } from "@/app/lib/codex-session";
import { runCodexStream, useCodexSessionStore } from "../codex-session-store";
import { recoverCodexSessions, restoreCodexSessionItems } from "./codex-transcript-adapter";
import { createReconnectRecovery, createSessionHistoryRecovery } from "./reconnect-recovery";

type SessionListResolution = { status: "ready" | "error"; error: string | null };

function waitOrAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

/** Keep workspace events live independently of initial list/history reads. */
export async function syncCodexWorkspace(
  client: CodexSessionClient,
  workspaceId: string,
  signal: AbortSignal,
  onListResolved: (resolution: SessionListResolution) => void,
): Promise<void> {
  const store = useCodexSessionStore.getState();
  const requestRecovery = createReconnectRecovery(
    () => recoverCodexSessions(client, signal, workspaceId), signal,
    error => store.setError(error instanceof Error ? error.message : "Failed to recover sessions"),
  );
  const requestSessionHistory = createSessionHistoryRecovery(async sessionId => {
    const entry = useCodexSessionStore.getState().sessions[sessionId];
    if (entry) await restoreCodexSessionItems(client, entry.session.workspaceId, sessionId, signal);
  }, signal, error => store.setError(error instanceof Error ? error.message : "Failed to recover thread history"));
  // Subscribe before loading history: a slow old transcript must not block
  // newly created tasks, their first-message titles, or completion events.
  const stream = runCodexStream(client, signal, event => {
    // A resumed stream replayed every missed event; only a fresh one needs
    // the list and open transcripts re-read.
    if (event.type === "stream.ready" && !event.replayed) requestRecovery();
    if (event.type === "turn.completed" || event.type === "error") requestSessionHistory(event.sessionId);
  }, workspaceId);
  // A slow or failed list is asked for again until it arrives. Giving up after
  // one try left the project marked "Error" until the app was restarted.
  const hydrate = async (attempt = 0): Promise<void> => {
    try {
      const snapshot = useCodexSessionStore.getState().sessions;
      const list = (await client.listSessions()).map(session => ({ ...session, workspaceId }));
      if (signal.aborted) return;
      store.replaceSessions(list, { workspaceId, entries: snapshot });
      onListResolved({ status: "ready", error: null });
      if (attempt > 0) store.setError(null);
      // Older servers have no archived listing; the section just stays empty.
      const archived = await client.listArchivedSessions().catch(() => []);
      if (signal.aborted) return;
      for (const session of archived) {
        if (!useCodexSessionStore.getState().sessions[session.id]) store.upsertSession({ ...session, workspaceId, archived: true });
      }
      // History is read when a task is opened (ensureCodexTranscriptCached).
      // Reading every transcript here queued hundreds of reads ahead of the
      // one the user clicked and stalled the server on large rollouts.
    } catch {
      if (signal.aborted) return;
      // One miss is usually the engine still starting: keep saying "loading".
      if (attempt > 0) {
        onListResolved({ status: "error", error: "Tasks could not be loaded. Trying again…" });
        store.setError("Failed to load tasks");
      }
      await waitOrAbort(Math.min(1_000 * 2 ** attempt, 30_000), signal);
      if (!signal.aborted) return hydrate(attempt + 1);
    }
  };
  await Promise.all([stream, hydrate()]);
}
