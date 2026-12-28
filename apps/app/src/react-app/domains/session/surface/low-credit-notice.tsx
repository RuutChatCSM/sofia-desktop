/** @jsxImportSource react */
import { useState } from "react";
import { X } from "lucide-react";

import { SOFIA_MODELS_PROVIDER_ID } from "@/react-app/domains/cloud/sofia-models-promo";
import { useSofiaCredit } from "@/react-app/domains/cloud/use-sofia-credit";
import { usePlatform } from "@/react-app/kernel/platform";
import { isLowCredit } from "../sync/payment-issue";

/** Warns before a task on Sofia's own models runs out of credit halfway. */
export function LowCreditNotice({ providerId }: { providerId: string }) {
  const platform = usePlatform();
  const [dismissed, setDismissed] = useState(false);
  const hosted = providerId.trim().toLowerCase() === SOFIA_MODELS_PROVIDER_ID;
  const credit = useSofiaCredit(hosted);
  if (!hosted || dismissed || !isLowCredit(credit.availableUsd)) return null;
  return (
    <div role="status" data-testid="low-credit" className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs">
      <span aria-hidden="true" className="size-[7px] shrink-0 rounded-full bg-studio-attention" />
      <span className="min-w-0 flex-1 text-foreground">Sofia credit is low: ${credit.availableUsd.toFixed(2)} left</span>
      {credit.canManage === false
        ? <span className="text-studio-muted">Ask your admin to add more</span>
        : <button type="button" className="font-medium text-foreground hover:underline" onClick={() => platform.openLink(credit.billingUrl)}>Add credit</button>}
      <button type="button" aria-label="Dismiss" className="rounded p-0.5 text-studio-muted hover:text-foreground" onClick={() => setDismissed(true)}><X className="size-3.5" /></button>
    </div>
  );
}
