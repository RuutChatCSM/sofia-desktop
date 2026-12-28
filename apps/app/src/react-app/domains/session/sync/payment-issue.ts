/** A task that stopped because of money rather than a fault. */
export type PaymentIssue = {
  kind: "no-credit" | "spend-limit" | "plan-limit" | "busy";
  /** Who refused: Sofia's own balance, or a provider the person pays directly. */
  account: "sofia" | "provider";
  providerName: string | null;
  billingUrl: string | null;
  /** The provider's own sentence, without status codes or addresses. */
  reason: string | null;
};

const PROVIDERS: Record<string, { name: string; billingUrl: string | null }> = {
  "api.openai.com": { name: "OpenAI", billingUrl: "https://platform.openai.com/settings/organization/billing" },
  "api.anthropic.com": { name: "Anthropic", billingUrl: "https://console.anthropic.com/settings/billing" },
  "api.deepseek.com": { name: "DeepSeek", billingUrl: "https://platform.deepseek.com/top_up" },
  "openrouter.ai": { name: "OpenRouter", billingUrl: "https://openrouter.ai/settings/credits" },
  "api.xiaomimimo.com": { name: "Xiaomi MiMo", billingUrl: null },
  "api.groq.com": { name: "Groq", billingUrl: null },
  "api.mistral.ai": { name: "Mistral", billingUrl: null },
  "api.x.ai": { name: "xAI", billingUrl: null },
};

const NO_CREDIT = /insufficient (?:\w+ )?(?:balance|credits?|funds)|credit balance is too low|exceeded your current quota|quota exceeded\. check your plan|out of credits|billing (?:hard )?limit/i;
const PLAN_LIMIT = /you(?:'|’)ve hit your usage limit|you hit your spend cap|upgrade to plus/i;

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Read an engine error as a payment problem, or null when it is something else. */
export function paymentIssueFrom(message: string, sofiaHost: string | null): PaymentIssue | null {
  const shaped = /unexpected status (\d{3})[^:]*:\s*([\s\S]*?)(?:, url: ([^\s,]+))?(?:, (?:cf-ray|request id|auth error)[\s\S]*)?$/i.exec(message);
  const status = shaped ? Number(shaped[1]) : null;
  const reason = (shaped ? shaped[2] : message).trim() || null;
  const text = reason ?? "";

  // ChatGPT plans have their own limits and already explain when they reset.
  if (PLAN_LIMIT.test(text) || /your workspace is out of credits/i.test(text)) {
    return { kind: "plan-limit", account: "provider", providerName: "ChatGPT", billingUrl: null, reason };
  }

  const spendLimit = /spend(?:ing)? limit/i.test(text);
  const busy = /concurrency limit reached/i.test(text);
  if (status !== 402 && !(status === 429 && (spendLimit || busy)) && !NO_CREDIT.test(text)) return null;

  const host = hostOf(shaped?.[3] ?? null);
  const sofia = /sofia balance/i.test(text) || (host !== null && host === sofiaHost);
  // Anthropic refuses with a plain 400 that carries its name but no address.
  const provider = PROVIDERS[host ?? (/anthropic api/i.test(text) ? "api.anthropic.com" : "")];
  return {
    kind: busy ? "busy" : spendLimit ? "spend-limit" : "no-credit",
    account: sofia ? "sofia" : "provider",
    providerName: sofia ? null : provider?.name ?? null,
    billingUrl: sofia ? null : provider?.billingUrl ?? null,
    reason,
  };
}

/** The Sofia page that fixes the problem: limits are set where they were set. */
export function sofiaBillingPage(issue: PaymentIssue): "billing" | "spend_policies" | "members" | "cloud/teams" {
  if (issue.kind !== "spend-limit") return "billing";
  if (/^member /i.test(issue.reason ?? "")) return "members";
  if (/^(?:daily|monthly) |per-request/i.test(issue.reason ?? "")) return "spend_policies";
  return "cloud/teams";
}

export function paymentIssueTitle(issue: PaymentIssue): string {
  if (issue.kind === "busy") return "Too many tasks are running at once";
  if (issue.kind === "plan-limit") return "You've reached your ChatGPT plan's limit";
  if (issue.kind === "spend-limit") return "You've reached your spending limit";
  if (issue.account === "sofia") return "You're out of Sofia credit";
  return issue.providerName ? `Your ${issue.providerName} account is out of credit` : "Your model provider is out of credit";
}

/** What to do about it. `canManage` is null when the person's role isn't known. */
export function paymentIssueBody(issue: PaymentIssue, canManage: boolean | null): string {
  const saved = "Your work so far is saved.";
  if (issue.kind === "plan-limit") return `${issue.reason ?? ""} ${saved}`.trim();
  if (issue.kind === "busy") return `${saved} Wait for another task to finish, then try again.`;
  if (issue.kind === "spend-limit") {
    const which = issue.reason ? `${issue.reason.replace(/\.$/, "")}. ` : "";
    return `${which}${saved} ${canManage === false ? "Ask your admin to raise the limit, or switch models." : "Raise the limit, or switch models to carry on."}`;
  }
  if (issue.account === "sofia") {
    return `${saved} ${canManage === false ? "Ask your admin to add credit, or switch models." : "Add credit, or switch models to carry on."}`;
  }
  return `${saved} Add credit with ${issue.providerName ?? "the provider"}, or switch models to carry on.`;
}

/** Below this, a task could plausibly stop halfway. */
export const LOW_CREDIT_USD = 1;

/** Zero is left out: free models still work, and a refused task explains itself. */
export function isLowCredit(availableUsd: number | null | undefined): availableUsd is number {
  return typeof availableUsd === "number" && availableUsd > 0 && availableUsd < LOW_CREDIT_USD;
}
