"use client"

import { useState } from "react"
import { CalendarClock, Check } from "lucide-react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router"
import type { AutomationProposal } from "@sofia/types/automations"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/sonner"
import { LOCAL_AUTOMATIONS_KEY, useLocalAutomationHost } from "@/react-app/domains/automations/local-automation-host"
import { describeWhen } from "@/react-app/domains/automations/local-automation-text"
import { automationsRoute } from "@/react-app/shell/workspace-routes"

/** Sofia's suggestion for work to repeat on this computer. The user creates it. */
export function LocalAutomationProposal({ proposal }: { proposal: AutomationProposal }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { client, projectId, model, modelName } = useLocalAutomationHost()
  const [busy, setBusy] = useState(false)
  const { data } = useQuery({
    queryKey: LOCAL_AUTOMATIONS_KEY,
    queryFn: async () => (await client!.listLocalAutomations()).automations,
    enabled: client !== null,
  })
  // Looked up, not remembered, so a reopened task never offers it twice.
  const created = data?.some((item) => item.name === proposal.name && item.instructions === proposal.instructions) ?? false

  const create = async () => {
    if (!client || !model) return
    setBusy(true)
    try {
      await client.createLocalAutomation({ name: proposal.name, instructions: proposal.instructions, schedule: proposal.schedule, model, workspaceId: projectId })
      await queryClient.invalidateQueries({ queryKey: LOCAL_AUTOMATIONS_KEY })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't create this automation.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="not-prose w-full max-w-2xl rounded-[10px] border border-border bg-card" data-sofia-automation-proposal data-automation-created={created || undefined}>
      <div className="flex items-start gap-3 px-4 py-3">
        {created ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium text-foreground">{proposal.name}</h3>
          <p className="text-[13px] text-muted-foreground">{describeWhen(proposal.schedule)}{modelName ? `, with ${modelName}` : ""}</p>
          <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap text-[13px] text-foreground">{proposal.instructions}</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-border py-2 pe-2 ps-4">
        <p className="min-w-0 text-xs text-muted-foreground">{created ? "Created. It runs while Sofia is open." : model ? "Nothing repeats until you create it." : "Connect a model first, in Settings."}</p>
        {created
          ? <Button size="sm" variant="outline" onClick={() => navigate(automationsRoute())}>See automations</Button>
          : <Button size="sm" disabled={busy || !client || !model} data-create-automation onClick={() => void create()}>{busy ? "Creating…" : "Create"}</Button>}
      </div>
    </section>
  )
}
