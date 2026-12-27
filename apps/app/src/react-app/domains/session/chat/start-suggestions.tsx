/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { FileDiff } from "lucide-react";
import { useShallow } from "zustand/react/shallow";

import type { RepositoryState } from "@/app/lib/codex-session";
import type { SofiaServerClient } from "@/app/lib/sofia-server";
import { resolveOrganizationPromptCardContent } from "@/components/chat/task-suggestions";
import { cn } from "@/lib/utils";
import { useOrgRestrictions } from "@/react-app/domains/cloud/desktop-config-provider";
import { useCodexSessionStore } from "../codex-session-store";
import { useWaitingTasksStore } from "../codex/use-codex-approvals";
import { isFailure } from "../terminal/terminal-output";
import { terminalText, useTerminalStore } from "../terminal/terminal-store";
import { nextSteps, type NextStep } from "./next-steps";

type Idea = { title: string; description: string } & ({ prompt: string } | { opens: "mcps" });

const IDEAS: Idea[] = [
  { title: "Understand this project", description: "An architecture map, grounded in your files.", prompt: "Explore this project and explain its architecture, main entry points, and how the pieces work together. Do not make changes." },
  { title: "Build something", description: "Turn an idea into a working first version.", prompt: "Help me build a new feature in this project. Start by asking what I want to create, then inspect the relevant files." },
  { title: "Find what needs attention", description: "Review changes and investigate problems.", prompt: "/review" },
  { title: "Work with a document", description: "Make a clear draft from your source material.", prompt: "Help me turn source material into a clear document. Ask what I want to create and which files to use." },
  { title: "Catch me up", description: "Summarize recent decisions and open questions.", prompt: "Catch me up on this project: recent decisions, what changed lately, and questions that are still open. Use my recent sessions and the commit history." },
  { title: "Review a pull request", description: "Talk through a pull request and its risks.", prompt: "Talk through the latest pull request in this repo: ask questions about the code, summarize what it does, and note any risks or follow-ups." },
  { title: "Browse the web", description: "Let Sofia look something up in the browser.", prompt: "Open the browser and look something up for me. Ask me what to find first, then show me the best results." },
  { title: "Create a spreadsheet", description: "A sample CSV with a summary.", prompt: "Create a sample CSV file with 20 rows of fake customer data (name, email, company, revenue). Then show me a summary of the data." },
  { title: "Connect an extension", description: "Add MCPs and integrations.", opens: "mcps" },
];
const IDEAS_SHOWN = 3;

function useProjectState(client: SofiaServerClient | null, workspaceId: string | null): RepositoryState[] {
  const [read, setRead] = useState<{ workspaceId: string; repositories: RepositoryState[] } | null>(null);
  useEffect(() => {
    if (!client || !workspaceId) return;
    let current = true;
    const refresh = () => void client.projectState(workspaceId)
      .then(({ repositories }) => { if (current) setRead({ workspaceId, repositories }); })
      // Suggestions only: without git there are simply fewer of them.
      .catch(() => undefined);
    refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [client, workspaceId]);
  return read?.workspaceId === workspaceId ? read.repositories : [];
}

function useNextSteps(client: SofiaServerClient | null, workspaceId: string | null, currentSessionId?: string): NextStep[] {
  const repositories = useProjectState(client, workspaceId);
  const waiting = useWaitingTasksStore((state) => state.ids);
  const entries = useCodexSessionStore(useShallow((state) => Object.values(state.sessions).filter(({ session }) =>
    session.workspaceId === workspaceId && !session.archived && !session.parentSessionId && session.id !== currentSessionId
    // A task nobody wrote in yet is not something to carry on with.
    && session.title && session.title !== "New session")));
  const failed = useTerminalStore((state) => state.terminals.find((terminal) =>
    terminal.workspaceId === workspaceId && terminal.command && !terminal.command.running && isFailure(terminal.command.exitCode)));
  if (!workspaceId) return [];
  return nextSteps({
    tasks: entries.map(({ session }) => ({ id: session.id, title: session.title, status: session.status, updated: Date.parse(session.updated ?? session.created) || 0 })),
    waiting,
    stoppedGoals: entries.flatMap(({ session, goal }) => goal && goal.status !== "active" && goal.status !== "complete" ? session.id : []),
    repositories,
    failedCommand: failed?.command ? { text: failed.command.text, exitCode: failed.command.exitCode ?? 1, output: terminalText(failed.id).output } : null,
    now: Date.now(),
  });
}

function StepGlyph({ tone }: { tone: NextStep["tone"] }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
      {tone === "working" ? <span className="sofia-orbit" />
        : tone === "change" ? <FileDiff className="size-3.5 text-studio-muted" />
        : <span className={cn("size-[7px] rounded-full", tone === "attention" ? "bg-studio-attention" : "border border-studio-faint")} />}
    </span>
  );
}

export type StartSuggestionsProps = {
  client: SofiaServerClient | null;
  workspaceId: string | null;
  currentSessionId?: string;
  onPrompt: (prompt: string) => void;
  onOpenTask?: (sessionId: string) => void;
  onOpenExtensions?: () => void;
  className?: string;
};

/** Below the first message box: what this project is waiting for, then ideas. */
export function StartSuggestions(props: StartSuggestionsProps) {
  const org = useOrgRestrictions();
  const [showAll, setShowAll] = useState(false);
  const steps = useNextSteps(props.client, props.workspaceId, props.currentSessionId)
    .filter((step) => "prompt" in step || props.onOpenTask);
  const fromOrganization = org.onboardingPrompts !== undefined;
  const ideas: Idea[] = org.onboardingPrompts?.map((prompt, index) => {
    const card = resolveOrganizationPromptCardContent({ prompt, description: org.onboardingPromptDescriptions?.[index], index });
    return { title: card.title, description: card.description, prompt: card.selectionPrompt };
  }) ?? IDEAS.filter((idea) => "prompt" in idea || props.onOpenExtensions);
  const shown = showAll || fromOrganization ? ideas : ideas.slice(0, IDEAS_SHOWN);
  const chip = "h-7 rounded-md border border-border px-2.5 text-xs text-studio-muted transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div data-start-suggestions="" className={cn("flex flex-col gap-5", props.className)}>
      {steps.length > 0 ? (
        <section aria-label="Carry on">
          <h2 className="px-2 pb-1 text-xs font-medium text-studio-muted">Carry on</h2>
          {steps.map((step) => (
            <button
              key={step.id}
              type="button"
              data-next-step={step.id}
              className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-start text-[13px] transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => "prompt" in step ? props.onPrompt(step.prompt) : props.onOpenTask?.(step.sessionId)}
            >
              <StepGlyph tone={step.tone} />
              <span className="min-w-0 flex-1 truncate text-foreground">{step.title}</span>
              <span className="shrink-0 text-xs text-studio-muted">{step.detail}</span>
            </button>
          ))}
        </section>
      ) : null}
      {shown.length > 0 ? (
        <section aria-label="Ideas" className="px-2">
          <h2 className="pb-2 text-xs font-medium text-studio-muted">{fromOrganization ? "From your organization" : steps.length ? "Or start something new" : "Start with"}</h2>
          <div className="flex flex-wrap gap-1.5">
            {shown.map((idea) => (
              <button key={idea.title} type="button" title={idea.description} className={chip} onClick={() => "prompt" in idea ? props.onPrompt(idea.prompt) : props.onOpenExtensions?.()}>
                {idea.title}
              </button>
            ))}
            {shown.length < ideas.length ? (
              <button type="button" className={cn(chip, "border-transparent")} onClick={() => setShowAll(true)}>More</button>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
