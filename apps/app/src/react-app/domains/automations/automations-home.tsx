/** @jsxImportSource react */
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { AutomationsPage } from "./automations-page"
import type { AutomationProviderCatalog } from "./automation-model-options"
import { LocalAutomationsPage, type LocalAutomationsPageProps } from "./local-automations-page"

/** Jobs on this computer, and the organization's when its cloud offers them. */
export function AutomationsHome({ cloud, providerCatalog, ...local }: LocalAutomationsPageProps & {
  cloud: boolean
  providerCatalog: AutomationProviderCatalog
}) {
  const [place, setPlace] = useState<"cloud" | "computer">("cloud")
  if (!cloud) return <LocalAutomationsPage {...local} providerCatalog={providerCatalog} />
  return (
    <>
      <div className="mx-auto flex max-w-5xl gap-1 px-6 pt-4" role="group" aria-label="Where automations run">
        <Button size="sm" variant={place === "cloud" ? "secondary" : "ghost"} aria-pressed={place === "cloud"} onClick={() => setPlace("cloud")}>Organization</Button>
        <Button size="sm" variant={place === "computer" ? "secondary" : "ghost"} aria-pressed={place === "computer"} onClick={() => setPlace("computer")}>This computer</Button>
      </div>
      {place === "cloud" ? <AutomationsPage providerCatalog={providerCatalog} /> : <LocalAutomationsPage {...local} providerCatalog={providerCatalog} />}
    </>
  )
}
