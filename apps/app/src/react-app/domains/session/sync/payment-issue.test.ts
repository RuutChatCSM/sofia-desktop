import { isLowCredit, paymentIssueBody, paymentIssueFrom, paymentIssueTitle, sofiaBillingPage } from "./payment-issue";

declare const test: (name: string, run: () => void) => void;
declare const expect: (value: unknown) => {
  toBe(expected: unknown): void;
  toBeNull(): void;
  toContain(expected: unknown): void;
  toEqual(expected: unknown): void;
  toMatchObject(expected: unknown): void;
};

const read = (message: string) => paymentIssueFrom(message, "sofia.ruut.chat");

test("Sofia credit running out names Sofia, not a status code", () => {
  const issue = read("unexpected status 402 Payment Required: Insufficient Sofia balance, url: https://sofia.ruut.chat/api/v1/responses, request id: abc");
  expect(issue).toMatchObject({ kind: "no-credit", account: "sofia", reason: "Insufficient Sofia balance" });
  expect(paymentIssueTitle(issue!)).toBe("You're out of Sofia credit");
  expect(paymentIssueBody(issue!, false)).toContain("Ask your admin");
  expect(paymentIssueBody(issue!, true)).toContain("Add credit");
});

test("spending limits keep which limit was reached", () => {
  const issue = read("unexpected status 429 Too Many Requests: Daily spend limit reached, url: https://sofia.ruut.chat/api/v1/responses");
  expect(issue).toMatchObject({ kind: "spend-limit", account: "sofia" });
  expect(sofiaBillingPage(issue!)).toBe("spend_policies");
  expect(paymentIssueBody(issue!, true)).toContain("Daily spend limit reached.");
  expect(read("unexpected status 429 Too Many Requests: Concurrency limit reached, url: https://sofia.ruut.chat/api/v1/responses")?.kind).toBe("busy");
});

test("a person's own provider is named and linked", () => {
  expect(read("unexpected status 402 Payment Required: Insufficient Balance, url: https://api.deepseek.com/v1/responses")).toMatchObject({ account: "provider", providerName: "DeepSeek", billingUrl: "https://platform.deepseek.com/top_up" });
  expect(read("unexpected status 429 Too Many Requests: You exceeded your current quota, please check your plan and billing details., url: https://api.openai.com/v1/responses")).toMatchObject({ providerName: "OpenAI" });
  expect(read('{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}')).toMatchObject({ kind: "no-credit", providerName: "Anthropic", billingUrl: "https://console.anthropic.com/settings/billing" });
  expect(read("unexpected status 402 Payment Required: Insufficient account balance, url: https://api.xiaomimimo.com/v1/chat/completions")).toMatchObject({ providerName: "Xiaomi MiMo", billingUrl: null });
  const unknown = read("unexpected status 402 Payment Required: No money, url: https://models.example.com/v1");
  expect(unknown?.billingUrl).toBeNull();
  expect(paymentIssueTitle(unknown!)).toBe("Your model provider is out of credit");
});

test("ChatGPT plan limits keep their reset time", () => {
  const issue = read("You've hit your usage limit. Try again at 5:00 PM.");
  expect(issue?.kind).toBe("plan-limit");
  expect(paymentIssueBody(issue!, null)).toContain("Try again at 5:00 PM.");
});

test("other failures are not about payment", () => {
  for (const message of [
    "exceeded retry limit, last status: 429 Too Many Requests",
    "unexpected status 401 Unauthorized: Incorrect API key provided., url: https://api.openai.com/v1/responses",
    "unexpected status 500 Internal Server Error: boom, url: https://sofia.ruut.chat/api/v1/responses",
    "network error: error sending request",
  ]) expect(read(message)).toBeNull();
});

test("the early warning is for low credit, not none", () => {
  expect([null, 0, 0.42, 1, 20].map(isLowCredit)).toEqual([false, false, true, false, false]);
});
