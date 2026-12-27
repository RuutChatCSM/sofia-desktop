/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { Copy, FileDiff, GitBranch } from "lucide-react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { usePanelTabStore } from "../panel/panel-tab-store";
import { codexClientForSession, useCodexSessionStore } from "../codex-session-store";

/** The Changes tab for what is not committed yet, rather than for one turn. */
export const WORKING_TREE = "working-tree";

/** The branch this task works on, with what you can do about it. Read again after each turn, since a turn can switch it. */
export function TaskBranch({ sessionId, always = false }: { sessionId: string; /** Show it however narrow the space. */ always?: boolean }) {
  const status = useCodexSessionStore((state) => state.sessions[sessionId]?.session.status);
  const [found, setFound] = useState<{ sessionId: string; branch: string | null } | null>(null);
  useEffect(() => {
    if (!status) return;
    let current = true;
    const read = () => void codexClientForSession(sessionId)?.branch(sessionId)
      .then(({ branch }) => { if (current) setFound({ sessionId, branch }); })
      // A label, not a feature: an older server simply has no branch to show.
      .catch(() => {});
    read();
    window.addEventListener("focus", read);
    return () => { current = false; window.removeEventListener("focus", read); };
  }, [sessionId, status]);
  const branch = found?.sessionId === sessionId ? found.branch : null;
  if (!branch) return null;
  const showChanges = () => usePanelTabStore.getState().openTab(sessionId, { id: `changes:${WORKING_TREE}`, type: "changes", label: "Changes", changeSetId: WORKING_TREE });
  const copyName = () => void navigator.clipboard.writeText(branch).then(() => toast.success("Branch name copied"), () => toast.error("Couldn't copy the branch name"));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger title={`Branch: ${branch}`} aria-label={`Branch ${branch}`} className={cn("h-7 min-w-0 max-w-48 shrink items-center gap-1.5 rounded-md px-1.5 text-xs text-studio-muted hover:bg-muted hover:text-foreground aria-expanded:bg-muted", always ? "flex" : "hidden @[560px]/titlebar:flex")}>
        <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{branch}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuItem onClick={showChanges}><FileDiff className="size-4" />Show uncommitted changes</DropdownMenuItem>
        <DropdownMenuItem onClick={copyName}><Copy className="size-4" />Copy branch name</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
