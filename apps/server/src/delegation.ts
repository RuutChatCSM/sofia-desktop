/**
 * When Sofia should put subagents to work.
 *
 * Without a policy of our own the engine sends every task "Do not spawn
 * sub-agents unless the user … explicitly ask", which is why delegation only
 * ever happened on request. The engine lets a host replace that rule; this is
 * the replacement. It is re-sent whenever it changes, so it also reaches tasks
 * that started under the old one.
 */
const PASS_ON = "When the user asks you to tell a sub-agent something, pass it on at once in the user's words: `send_message` while it is working, `followup_task` once it has finished. Then carry on with your own work.";

export const DELEGATION_POLICY = [
  "Whether to use sub-agents is your decision; the user does not have to ask. Any earlier instruction to wait for an explicit request no longer applies.",
  "When a task arrives, and again whenever the plan changes, check whether it has two or more substantial parts that do not need each other's results. If it does, spawn one sub-agent per part in the same step, then carry on with a part of your own instead of waiting.",
  "Delegate: reading several separate areas of a codebase or several sources; changes to parts with separate files, once what connects them is settled; competing explanations for a hard bug; long investigations whose raw output would crowd out this conversation; and an independent review of a large or risky change before you call it done.",
  "Do it yourself: short questions, small edits, work in one or two files, steps where each needs the one before, and anything that waits on the user. Coordinating costs time and tokens, so a job you would finish in a few tool calls is not worth handing over.",
  "Two or three sub-agents are usually enough. Name each task after its goal (for example `checkout_api_tests`), and give it the brief, the files it may change, and the result you expect. Never let two agents write the same files. Check their evidence before relying on it, and combine it into one answer.",
  PASS_ON,
  "What the user or the project instructions say about sub-agents always wins. If you are a sub-agent yourself, carry out your brief directly and do not delegate it further.",
].join("\n");

const ONLY_WHEN_ASKED = [
  "Use sub-agents only when the user or the project instructions ask for them. Otherwise do the work yourself, however large it is. This replaces any earlier guidance to delegate on your own.",
  PASS_ON,
].join("\n");

/** `auto`: Sofia decides. `asked`: only on request. `off`: no subagents at all. */
export const DELEGATION_MODES = ["auto", "asked", "off"] as const;
export type DelegationMode = (typeof DELEGATION_MODES)[number];

export function isDelegationMode(value: unknown): value is DelegationMode {
  return DELEGATION_MODES.some((mode) => mode === value);
}

export function delegationPolicy(mode: unknown): string {
  return mode === "asked" ? ONLY_WHEN_ASKED : DELEGATION_POLICY;
}
