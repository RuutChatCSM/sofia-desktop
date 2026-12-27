import { expect, test } from "bun:test"
import { changeSetFromFolder, mergeFolderWithHints } from "../src/react-app/domains/session/changes/change-set-source"
import { resultsTitle, splitTurnResults } from "../src/react-app/domains/session/changes/turn-results"

const turn = { sessionId: "s", turnId: "t", startedAt: 0, finalizedAt: 1 }
const folder = (...files: [path: string, status?: "added" | "modified" | "deleted"][]) =>
  changeSetFromFolder(turn, { root: "/work/cafe", files: files.map(([path, status = "added"]) => ({ path, status })) })

test("finished documents come first, as files to open", () => {
  const { results, changes } = splitTurnResults(folder(["notes.md"], ["out/deck.pptx"], ["out/brief.docx", "modified"]))
  expect(results.map((file) => [file.path, file.kind])).toEqual([
    ["/work/cafe/out/deck.pptx", "Slides"], ["/work/cafe/out/brief.docx", "Word document"], ["/work/cafe/notes.md", "Document"],
  ])
  expect(changes).toBeNull()
  expect(resultsTitle(results)).toBe("3 files ready")
})

test("beside code, notes and images stay changes; a document is still a result", () => {
  const { results, changes } = splitTurnResults(folder(["src/app.ts"], ["docs/guide.md"], ["report.pdf"]))
  expect(results.map((file) => file.name)).toEqual(["report.pdf"])
  expect(changes?.repositories[0]?.files.map((file) => file.path)).toEqual(["src/app.ts", "docs/guide.md"])
})

test("a deleted document is a change, never a result", () => {
  const { results, changes } = splitTurnResults(folder(["old.docx", "deleted"]))
  expect(results).toEqual([])
  expect(changes?.repositories[0]?.files).toHaveLength(1)
})

test("the folder decides which files changed; Sofia's own edits add line counts", () => {
  const hints = { ...folder(["/work/cafe/plan.md"]), recordedCounts: true }
  hints.repositories[0]!.files[0] = { ...hints.repositories[0]!.files[0]!, additions: 12 }
  expect(mergeFolderWithHints(folder(["plan.md"]), hints)).toMatchObject({ recordedCounts: true, repositories: [{ files: [{ path: "plan.md", additions: 12 }] }] })
  expect(mergeFolderWithHints(folder(["plan.md"], ["deck.pptx"]), hints).recordedCounts).toBe(false)
})
