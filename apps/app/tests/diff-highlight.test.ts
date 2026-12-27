import { describe, expect, test } from "bun:test";

import { highlightCode, hunkSideText, languageForPath } from "../src/react-app/domains/session/changes/diff-highlight";

describe("diff language detection", () => {
  test("maps the extensions this repo actually contains", () => {
    expect(languageForPath("apps/server/src/git-changes.ts")).toBe("ts");
    expect(languageForPath("review-pane.tsx")).toBe("tsx");
    expect(languageForPath("panel-tab-store.ts")).toBe("ts");
    expect(languageForPath("scripts/build.mjs")).toBe("mjs");
    expect(languageForPath("apps/app/src/app/index.css")).toBe("css");
    expect(languageForPath("README.md")).toBe("md");
    expect(languageForPath("sofia-rs/core/src/client.rs")).toBe("rs");
    expect(languageForPath("packages/types/src/sofia-context.ts")).toBe("ts");
  });

  test("knows files by name, by extension and by what runs them", () => {
    const expected = {
      "app/controllers/transactions_controller.rb": "rb", "Gemfile": "ruby", "Rakefile": "ruby", "lib/tasks/seed.rake": "ruby", "config.ru": "ruby",
      "show.html.erb": "erb", "index.json.jbuilder": "ruby", "Dockerfile": "dockerfile", "Dockerfile.dev": "dockerfile", "Makefile": "makefile",
      ".env.local": "dotenv", "main.tf": "tf", "lib/main.dart": "dart", "app.ex": "elixir", "Info.plist": "xml", "Cargo.lock": "toml", "CMakeLists.txt": "cmake",
    };
    for (const [path, language] of Object.entries(expected)) expect([path, languageForPath(path)]).toEqual([path, language]);
    expect(languageForPath("bin/setup", "#!/usr/bin/env ruby\nputs 1")).toBe("ruby");
    expect(languageForPath("bin/deploy", "#!/bin/sh\n")).toBe("bash");
    expect(languageForPath("constructor")).toBe("text");
  });

  test("colours Ruby for both light and dark", async () => {
    const [line] = await highlightCode("def index; end", "orders_controller.rb");
    expect(line.map((token) => token.text).join("")).toBe("def index; end");
    expect(line[0].color).toMatch(/^light-dark\(#\w+, #\w+\)$/);
  });

  test("unknown or extensionless files are plain text, not a guess", () => {
    expect(languageForPath("LICENSE")).toBe("text");
    expect(languageForPath("assets/hero.png")).toBe("text");
    expect(languageForPath("notes.unknownext")).toBe("text");
  });
});

describe("hunk side text", () => {
  test("each side carries only the rows it renders, in order", () => {
    const hunk = {
      lines: [
        { type: "context" as const, text: "keep" },
        { type: "delete" as const, text: "old line" },
        { type: "add" as const, text: "new line" },
        { type: "context" as const, text: "tail" },
      ],
    };

    // The viewer walks rows and consumes one token line per non-blank cell, so
    // the counts must match exactly or colour lands on the wrong line.
    expect(hunkSideText(hunk, "old")).toBe("keep\nold line\ntail");
    expect(hunkSideText(hunk, "new")).toBe("keep\nnew line\ntail");
  });

  test("an empty hunk yields no text", () => {
    expect(hunkSideText({ lines: [] }, "old")).toBe("");
  });
});
