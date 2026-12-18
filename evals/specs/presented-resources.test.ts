import { expect } from "vitest";
import { test } from "@sofia/testkit";
import {
  finalAnswerItems,
  isPresentToolCall,
  markdownImages,
  presentedPaths,
} from "../../apps/app/src/react-app/domains/session/panel/presented-resources";
import type { CodexTrackedItem } from "../../apps/app/src/react-app/domains/session/codex-session-store";

const tracked = (id: string, turnId: string, item: Record<string, unknown>): CodexTrackedItem => ({ id, type: String(item.type), turnId, item, status: "done" }) as CodexTrackedItem;

test("only a present call counts as showing something to the user", () => {
  expect(isPresentToolCall({ type: "dynamicToolCall", tool: "present" })).toBe(true);
  expect(isPresentToolCall({ type: "mcpToolCall", server: "sofia", tool: "present" })).toBe(true);
  // Screenshots taken to check its own work are not presentations.
  expect(isPresentToolCall({ type: "mcpToolCall", server: "browser", tool: "screenshot" })).toBe(false);
  expect(isPresentToolCall({ type: "imageView", path: "/tmp/mock.png" })).toBe(false);
});

test("presented paths accept paths, files or one path, and ignore failed calls", () => {
  expect(presentedPaths({ type: "dynamicToolCall", tool: "present", arguments: { paths: ["/a.png", "/a.png", " /b.pdf "] } })).toEqual(["/a.png", "/b.pdf"]);
  expect(presentedPaths({ type: "dynamicToolCall", tool: "present", arguments: JSON.stringify({ files: [{ path: "/c.md" }] }) })).toEqual(["/c.md"]);
  expect(presentedPaths({ type: "dynamicToolCall", tool: "present", arguments: { path: "/d.html" } })).toEqual(["/d.html"]);
  expect(presentedPaths({ type: "dynamicToolCall", tool: "present", status: "failed", arguments: { path: "/d.html" } })).toEqual([]);
});

test("final answers are the last agent message of each turn; their web images are shown", () => {
  const items = [
    tracked("1", "t1", { type: "agentMessage", text: "Checking the page first ![peek](https://x.test/peek.png)" }),
    tracked("2", "t1", { type: "commandExecution", command: "ls" }),
    tracked("3", "t1", { type: "agentMessage", text: "Fixed. ![after](https://x.test/after.png)" }),
    tracked("4", "t2", { type: "agentMessage", text: "Second turn answer" }),
  ];
  expect(finalAnswerItems(items).map((item) => item.id)).toEqual(["3", "4"]);
  expect(markdownImages("![after](https://x.test/after.png) and ![local](./shot.png)")).toEqual([{ src: "https://x.test/after.png", alt: "after" }]);
});

test("a present call's images reach the summary through the transcript translator", async () => {
  const { codexItemToToolParts } = await import("../../apps/app/src/react-app/domains/session/sync/codex-item-translator");
  const { toolImagesFor } = await import("../../apps/app/src/lib/tool-images");
  // Wire shape the engine's `present` tool emits (ThreadItem::DynamicToolCall).
  const item = {
    type: "dynamicToolCall",
    id: "call-present",
    tool: "present",
    arguments: { paths: ["proof/checkout.png", "SUMMARY.md"], caption: "Checkout after the fix" },
    status: "completed",
    success: true,
    // The server mirrors the text into `result`; the images must still win.
    result: "Presented:\n- proof/checkout.png\n- SUMMARY.md",
    contentItems: [
      { type: "inputText", text: "Presented:\n- proof/checkout.png\n- SUMMARY.md" },
      { type: "inputImage", imageUrl: "data:image/png;base64,iVBORw0KGgo=" },
    ],
  };
  expect(isPresentToolCall(item)).toBe(true);
  const images = codexItemToToolParts(item, "s1", "call-present", true).flatMap((part) => toolImagesFor(part));
  expect(images.map((image) => image.src)).toEqual(["data:image/png;base64,iVBORw0KGgo="]);
  // Named after the presented file, not "screenshot-1.png".
  expect(images.map((image) => image.alt)).toEqual(["checkout.png"]);

  // If an image failed to load the engine skips it; names would shift, so none are guessed.
  const skipped = { ...item, id: "call-present-2", arguments: { paths: ["missing.png", "proof/checkout.png"] } };
  const unnamed = codexItemToToolParts(skipped, "s1", "call-present-2", true).flatMap((part) => toolImagesFor(part));
  expect(unnamed.map((image) => image.alt)).toEqual(["screenshot-1.png"]);
});
