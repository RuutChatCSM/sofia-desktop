/** @jsxImportSource react */
import { ArrowUpRight, Wallet } from "lucide-react";

import { useMessageList } from "@/components/chat/message-list-provider";
import { getDenBillingUrl } from "@/app/lib/den";
import { Button } from "@/components/ui/button";
import { useSofiaCredit } from "@/react-app/domains/cloud/use-sofia-credit";
import { paymentIssueBody, paymentIssueTitle, sofiaBillingPage, type PaymentIssue } from "@/react-app/domains/session/sync/payment-issue";
import { usePlatform } from "@/react-app/kernel/platform";

/** Why a task stopped over money, and the ways to carry on. */
export function PaymentIssueCard({ issue, active }: { issue: PaymentIssue; active: boolean }) {
  const platform = usePlatform();
  const { onOpenModelPicker, onResumeTask, readOnly } = useMessageList();
  const sofia = issue.account === "sofia";
  const credit = useSofiaCredit(sofia && active);
  const billingUrl = issue.kind === "busy" ? null : sofia ? (credit.canManage === false ? null : getDenBillingUrl(null, sofiaBillingPage(issue))) : issue.billingUrl;

  return (
    <div className="mx-auto w-full max-w-[720px] px-2 md:px-6">
    <div data-testid="payment-issue" data-kind={issue.kind} className="my-2 rounded-xl border border-border bg-card p-3.5 text-[13px]">
      <div className="flex items-start gap-2.5">
        <Wallet aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-studio-attention" />
        <div className="min-w-0 flex-1">
          <div className="font-medium text-foreground">{paymentIssueTitle(issue)}</div>
          <p className="mt-0.5 text-studio-muted">{paymentIssueBody(issue, sofia ? credit.canManage : null)}</p>
          {active && !readOnly ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {billingUrl ? (
                <Button size="sm" onClick={() => platform.openLink(billingUrl)}>
                  {issue.kind === "spend-limit" ? "Review limits" : "Add credit"}
                  <ArrowUpRight />
                </Button>
              ) : null}
              {onOpenModelPicker && issue.kind !== "busy" ? <Button variant="outline" size="sm" onClick={onOpenModelPicker}>Change model</Button> : null}
              {onResumeTask ? <Button variant="outline" size="sm" onClick={onResumeTask}>Try again</Button> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
    </div>
  );
}
