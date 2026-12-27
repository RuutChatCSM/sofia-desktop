/** @jsxImportSource react */
import { useState } from "react";
import { Check, Sparkles } from "lucide-react";

import { SofiaServerError } from "@/app/lib/sofia-server";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { codexClientForSession, useCodexSessionStore } from "@/react-app/domains/session/codex-session-store";
import { sendToTask } from "@/react-app/domains/session/surface/composer/composer-draft-request";

function reason(error: unknown): string | undefined {
  if (error instanceof SofiaServerError) {
    const details: unknown = error.details;
    if (details && typeof details === "object" && "cause" in details && typeof details.cause === "string") return details.cause;
  }
  return error instanceof Error ? error.message : undefined;
}

/** Take back exactly what one turn changed. Refused, untouched, if the files moved on. */
export async function undoTurn(sessionId: string, turnId: string, options: { redo?: boolean; path?: string } = {}): Promise<void> {
  const { redo = false, path } = options;
  const client = codexClientForSession(sessionId);
  if (!client) return;
  try {
    const { files } = await client.undoTurnChanges(sessionId, turnId, redo, path);
    const count = path ? path.split("/").pop() : `${files} ${files === 1 ? "file" : "files"}`;
    toast.success(redo ? `Put back changes in ${count}` : `Undid changes in ${count}`, {
      action: { label: redo ? "Undo" : "Redo", onClick: () => void undoTurn(sessionId, turnId, { redo: !redo, path }) },
    });
  } catch (error) {
    toast.error(redo ? "Couldn't put the changes back" : "Couldn't undo", { description: reason(error) });
  }
}

/** What to do with the changes once they look right, or need another look. */
export function ChangeActions({ sessionId, turnId }: {
  sessionId: string;
  /** The turn whose files are shown; without one, Sofia does the committing. */
  turnId?: string;
}) {
  const running = useCodexSessionStore((state) => state.sessions[sessionId]?.session.status === "running");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"review" | "commit" | null>(null);
  const [committed, setCommitted] = useState<{ turnId: string; commit: string } | null>(null);
  const done = committed && committed.turnId === turnId ? committed : null;
  const text = message.trim();

  const secondOpinion = async () => {
    setBusy("review");
    try {
      await codexClientForSession(sessionId)?.reviewChanges(sessionId);
    } catch (error) {
      toast.error("Couldn't start the review", { description: reason(error) });
    } finally {
      setBusy(null);
    }
  };
  const commit = async () => {
    if (!text || !turnId) {
      sendToTask(sessionId, text ? `Commit these changes with the message "${text}".` : "Commit these changes with a clear message.");
      setMessage("");
      return;
    }
    setBusy("commit");
    try {
      const result = await codexClientForSession(sessionId)?.commitTurnChanges(sessionId, turnId, text);
      if (!result) return;
      setCommitted({ turnId, commit: result.commit });
      setMessage("");
    } catch (error) {
      toast.error("Couldn't commit", { description: reason(error) });
    } finally {
      setBusy(null);
    }
  };
  const openPullRequest = () => {
    sendToTask(sessionId, done
      ? "Push this branch and open a pull request."
      : `Commit these changes${text ? ` with the message "${text}"` : ""}, push the branch and open a pull request.`);
    setMessage("");
  };

  const disabled = running || busy !== null;
  return (
    <div data-change-actions="" className="@container flex flex-wrap items-center justify-end gap-1.5">
      {done ? (
        <span role="status" className="flex h-7 min-w-0 flex-1 items-center gap-2 px-1.5 text-[13px] text-foreground">
          <Check className="size-3.5 shrink-0 text-studio-success" aria-hidden="true" />
          Committed <code className="font-mono text-xs text-studio-muted">{done.commit}</code>
        </span>
      ) : (
        <input
          aria-label="Commit message"
          placeholder="Commit message, or let Sofia write it"
          value={message}
          disabled={disabled}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && text && !event.nativeEvent.isComposing) void commit();
          }}
          className="h-7 min-w-0 flex-[1_1_180px] rounded-md border border-border bg-studio-input px-2.5 text-[13px] text-foreground outline-none transition-colors placeholder:text-studio-faint focus:border-studio-line-strong disabled:opacity-60"
        />
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        className="mr-auto text-studio-muted @[440px]:mr-0"
        title="A fresh reviewer reads all uncommitted changes and reports in the chat"
        onClick={() => void secondOpinion()}
      >
        <Sparkles className="size-3.5" aria-hidden="true" />
        Second opinion
      </Button>
      {done ? null : (
        <Button variant="outline" size="sm" disabled={disabled} title={text ? "Commit only the files shown here" : "Sofia writes the message and commits"} onClick={() => void commit()}>
          {busy === "commit" ? "Committing" : "Commit"}
        </Button>
      )}
      <Button size="sm" disabled={disabled} title="Sofia commits, pushes the branch and opens the pull request" onClick={openPullRequest}>Open PR</Button>
    </div>
  );
}
