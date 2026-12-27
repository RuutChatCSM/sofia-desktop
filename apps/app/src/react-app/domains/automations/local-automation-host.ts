import { create } from "zustand"
import type { AutomationModel } from "@sofia/types/automations"
import type { SofiaServerClient } from "@/app/lib/sofia-server"

/** What a suggestion in the chat needs to become a real automation here. */
export type LocalAutomationHost = {
  client: SofiaServerClient | null
  projectId: string
  model: AutomationModel | null
  modelName: string
}

export const useLocalAutomationHost = create<LocalAutomationHost>(() => ({ client: null, projectId: "", model: null, modelName: "" }))

export const LOCAL_AUTOMATIONS_KEY = ["local-automations"]
