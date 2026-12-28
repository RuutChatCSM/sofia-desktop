import { beforeEach, describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

let credit = { availableUsd: null as number | null, canManage: null as boolean | null, billingUrl: "https://sofia.ruut.chat/billing" };
mock.module("@/react-app/domains/cloud/use-sofia-credit", () => ({ useSofiaCredit: () => credit }));
mock.module("@/react-app/kernel/platform", () => ({ usePlatform: () => ({ openLink: () => undefined }) }));
let actions: Record<string, unknown> = {};
mock.module("@/components/chat/message-list-provider", () => ({ useMessageList: () => actions }));

const { PaymentIssueCard } = await import("../src/components/chat/payment-issue-card");
const { LowCreditNotice } = await import("../src/react-app/domains/session/surface/low-credit-notice");
const { paymentIssueFrom } = await import("../src/react-app/domains/session/sync/payment-issue");
const { createDenClient } = await import("../src/app/lib/den");

const noCredit = paymentIssueFrom("unexpected status 402 Payment Required: Insufficient Sofia balance, url: https://sofia.ruut.chat/api/v1/responses", "sofia.ruut.chat")!;

beforeEach(() => {
  credit = { ...credit, availableUsd: null, canManage: null };
  actions = { onOpenModelPicker: () => undefined, onResumeTask: () => undefined };
});

describe("payment card", () => {
  test("offers ways to carry on, and never shows a status code", () => {
    const html = renderToStaticMarkup(<PaymentIssueCard issue={noCredit} active />);
    for (const text of ["Add credit", "Change model", "Try again"]) expect(html).toContain(text);
    expect(html).not.toContain("402");
  });
  test("a member is sent to their admin instead of a page they can't use", () => {
    credit = { ...credit, canManage: false };
    const html = renderToStaticMarkup(<PaymentIssueCard issue={noCredit} active />);
    expect(html).toContain("Ask your admin");
    expect(html).not.toContain(">Add credit");
  });
  test("an older stop keeps its explanation but not its buttons", () => {
    const html = renderToStaticMarkup(<PaymentIssueCard issue={noCredit} active={false} />);
    expect(html).toContain("out of Sofia credit");
    expect(html).not.toContain("<button");
  });
});

describe("low credit notice", () => {
  test("only warns on Sofia's own models", () => {
    credit = { ...credit, availableUsd: 0.42 };
    expect(renderToStaticMarkup(<LowCreditNotice providerId="sofia" />)).toContain("$0.42 left");
    expect(renderToStaticMarkup(<LowCreditNotice providerId="deepseek" />)).toBe("");
    credit = { ...credit, availableUsd: 25 };
    expect(renderToStaticMarkup(<LowCreditNotice providerId="sofia" />)).toBe("");
  });
  test("reads the spendable credit Sofia Cloud reports", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => Response.json({ billing: { featureGateEnabled: false, hasActivePlan: false, checkoutRequired: false, availableMicrousd: 420_000 } })) as unknown as typeof fetch;
    try {
      const billing = await createDenClient({ baseUrl: "https://sofia.test", token: "t" }).getBillingStatus();
      expect(billing.availableUsd).toBe(0.42);
    } finally {
      globalThis.fetch = original;
    }
  });
});
