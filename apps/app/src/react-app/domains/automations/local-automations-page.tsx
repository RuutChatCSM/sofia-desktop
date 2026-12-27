/** @jsxImportSource react */
import { useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarClock, MoreHorizontal, Pause, Pencil, Play, Plus, Square, Trash2 } from "lucide-react"
import type { AutomationModel, CreateAutomation } from "@sofia/types/automations"
import type { LocalAutomation, LocalAutomationRun, SofiaServerClient } from "@/app/lib/sofia-server"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { toast } from "@/components/ui/sonner"
import { ConfirmModal } from "@/react-app/design-system/modals/confirm-modal"
import { AutomationEditor } from "./automation-editor"
import { LOCAL_AUTOMATIONS_KEY as QUERY_KEY } from "./local-automation-host"
import { describeWhen, runSummary } from "./local-automation-text"
import type { AutomationModelOption, AutomationProviderCatalog } from "./automation-model-options"

const IDEAS = [
  { name: "Weekly summary", instructions: "Look at what changed in this project over the last week and write a one-page summary: what got done, what is unfinished, and what needs my attention.", weekly: [5], hour: 16 },
  { name: "Monday plan", instructions: "Read the notes and documents in this project and suggest the three most useful things to do this week, with a sentence on why each matters.", weekly: [1], hour: 9 },
  { name: "Tidy new files", instructions: "Look at files added to this folder since yesterday. Suggest clearer names and where each belongs. Don't move or delete anything; list your suggestions.", weekly: null, hour: 17 },
]

export type LocalAutomationsPageProps = {
  client: SofiaServerClient | null
  projects: readonly { id: string; name: string }[]
  selectedProjectId: string
  modelOptions: readonly AutomationModelOption[]
  defaultModel: AutomationModel | null
  onOpenTask: (projectId: string, sessionId: string) => void
}

type Draft = { id: string | null; key: string; projectId: string; input: CreateAutomation }

export function LocalAutomationsPage(props: LocalAutomationsPageProps & { providerCatalog: AutomationProviderCatalog }) {
  const { client, projects, modelOptions } = props
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [removing, setRemoving] = useState<LocalAutomation | null>(null)
  const [busy, setBusy] = useState(false)
  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => (await client!.listLocalAutomations()).automations,
    enabled: client !== null,
    refetchInterval: (current) => current.state.data?.some((item) => item.runs[0]?.status === "running") ? 3_000 : 20_000,
  })
  const items = query.data ?? []
  const projectName = useMemo(() => new Map(projects.map((project) => [project.id, project.name])), [projects])

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
      return true
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work. Try again.")
      return false
    } finally {
      setBusy(false)
    }
  }

  const start = (idea?: (typeof IDEAS)[number]) => {
    const first = modelOptions[0]
    const model = props.defaultModel ?? (first ? { providerId: first.providerId, modelId: first.modelId } : null)
    if (!model) {
      toast.error("Connect a model first, in Settings.")
      return
    }
    const clock = { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", hour: idea?.hour ?? 9, minute: 0 }
    setDraft({
      id: null,
      key: `new:${idea?.name ?? ""}`,
      projectId: props.selectedProjectId || projects[0]?.id || "",
      input: {
        name: idea?.name ?? "",
        instructions: idea?.instructions ?? "",
        schedule: idea?.weekly ? { kind: "weekly", daysOfWeek: idea.weekly, ...clock } : { kind: "daily", ...clock },
        model,
      },
    })
  }

  if (draft) {
    return (
      <div className="mx-auto max-w-2xl space-y-5 p-6">
        <h2 className="text-lg font-semibold">{draft.id ? "Edit automation" : "New automation"}</h2>
        <AutomationEditor
          initial={draft.input}
          initialKey={draft.key}
          modelOptions={modelOptions}
          providerCatalog={props.providerCatalog}
          busy={busy}
          submitLabel={draft.id ? "Save" : "Create"}
          runsOnThisComputer
          onCancel={() => setDraft(null)}
          onSave={async (input) => {
            if (!client) return
            const { name, instructions, schedule, model } = input
            const value = { name, instructions, schedule, model, workspaceId: draft.projectId }
            const saved = await act(() => draft.id ? client.updateLocalAutomation(draft.id, value) : client.createLocalAutomation(value))
            if (saved) setDraft(null)
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="automation-project">Project</Label>
            <select
              id="automation-project"
              className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
              value={draft.projectId}
              onChange={(event) => {
                const projectId = event.currentTarget.value
                setDraft((current) => current && { ...current, projectId })
              }}
            >
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Sofia works with the files in this project's folder.</p>
          </div>
        </AutomationEditor>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6" data-local-automations>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Automations</h2>
          <p className="mt-1 text-sm text-muted-foreground">Work Sofia repeats for you while it is open on this computer.</p>
        </div>
        <Button size="sm" disabled={!client || projects.length === 0} onClick={() => start()}><Plus />New automation</Button>
      </div>

      {query.isError && !query.data ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-4 py-3 text-sm" role="alert">
          <span>Your automations couldn't be loaded.</span>
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : null}

      {query.data && items.length === 0 ? (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Nothing yet. Start from one of these, or write your own.</p>
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {IDEAS.map((idea) => (
              <button key={idea.name} type="button" className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/40" onClick={() => start(idea)}>
                <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{idea.name}</span>
                  <span className="line-clamp-2 text-[13px] text-muted-foreground">{idea.instructions}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {items.length > 0 ? (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {items.map((item) => {
            const running = item.runs[0]?.status === "running"
            return (
              <li key={item.id} className="px-4 py-3" data-local-automation={item.id}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                      {[describeWhen(item.schedule), projectName.get(item.workspaceId) ?? "Project removed", item.enabled ? null : "Paused"].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {running
                    ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => client!.stopLocalAutomation(item.id))}><Square />Stop</Button>
                    : <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => client!.runLocalAutomation(item.id))}><Play />Run now</Button>}
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={`More for ${item.name}`} />}><MoreHorizontal /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setDraft({ id: item.id, key: item.id, projectId: item.workspaceId, input: { name: item.name, instructions: item.instructions, schedule: item.schedule, model: item.model } })}><Pencil />Edit</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void act(() => client!.updateLocalAutomation(item.id, { enabled: !item.enabled }))}>{item.enabled ? <Pause /> : <Play />}{item.enabled ? "Pause" : "Resume"}</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setRemoving(item)}><Trash2 />Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {item.runs.length > 0 ? <Runs runs={item.runs} onOpen={(sessionId) => props.onOpenTask(item.workspaceId, sessionId)} /> : null}
              </li>
            )
          })}
        </ul>
      ) : null}

      <ConfirmModal
        open={removing !== null}
        title="Delete this automation?"
        message={`"${removing?.name ?? ""}" will stop running. The tasks it already made stay in your sidebar.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const target = removing
          setRemoving(null)
          if (target) void act(() => client!.deleteLocalAutomation(target.id))
        }}
      />
    </div>
  )
}

/** The latest result in a line; earlier ones on request. */
function Runs({ runs, onOpen }: { runs: readonly LocalAutomationRun[]; onOpen: (sessionId: string) => void }) {
  const [all, setAll] = useState(false)
  return (
    <div className="mt-2 space-y-1">
      {(all ? runs : runs.slice(0, 1)).map((run) => (
        <div key={run.id} className="flex items-baseline gap-2 text-[13px] text-muted-foreground">
          <span className={run.status === "failed" ? "min-w-0 text-destructive" : "min-w-0"}>{runSummary(run)}</span>
          {run.sessionId ? <button type="button" className="shrink-0 text-foreground underline-offset-2 hover:underline" onClick={() => onOpen(run.sessionId!)}>Open task</button> : null}
        </div>
      ))}
      {runs.length > 1 ? <button type="button" className="text-[13px] text-muted-foreground hover:text-foreground" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show less" : `${runs.length - 1} earlier`}</button> : null}
    </div>
  )
}
