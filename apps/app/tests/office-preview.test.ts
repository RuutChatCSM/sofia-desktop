import { expect, test } from "bun:test"
import { CFB } from "xlsx"
import { readWordDocument } from "../src/react-app/domains/session/artifacts/office/docx"
import { readDeck } from "../src/react-app/domains/session/artifacts/office/pptx"

function zip(parts: Record<string, string>): ArrayBuffer {
  const file = CFB.utils.cfb_new()
  for (const [path, xml] of Object.entries(parts)) CFB.utils.cfb_add(file, `/${path}`, new TextEncoder().encode(xml))
  const bytes = Uint8Array.from(CFB.write(file, { fileType: "zip", type: "buffer" }))
  return bytes.buffer
}
const relations = (...entries: [id: string, target: string, type?: string, mode?: string][]) =>
  `<Relationships>${entries.map(([id, target, type = "slide", mode]) => `<Relationship Id="${id}" Target="${target}" Type="x/${type}"${mode ? ` TargetMode="${mode}"` : ""}/>`).join("")}</Relationships>`

test("a Word file keeps its words, styles and tables, and drops unsafe links", () => {
  const document = readWordDocument(zip({
    "word/document.xml": `<w:document><w:body>
      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Q4 &amp; costs</w:t></w:r></w:p>
      <w:p><w:hyperlink r:id="bad"><w:r><w:t>click</w:t></w:r></w:hyperlink><w:hyperlink r:id="good"><w:r><w:t>site</w:t></w:r></w:hyperlink></w:p>
      <w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      <w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`,
    "word/_rels/document.xml.rels": relations(["bad", "javascript:alert(1)", "hyperlink", "External"], ["good", "https://example.com", "hyperlink", "External"]),
  }))
  const text = JSON.stringify(document)
  expect(text).toContain("Q4 & costs")
  expect(text).toContain('"bold":true')
  expect(text).toContain("https://example.com")
  expect(text).not.toContain("javascript:")
  expect(document.sheets[0]?.some((block) => block.kind === "table")).toBe(true)
  expect(document.page.width).toBeLessThan(document.page.height)
})

test("a deck keeps its slide order and shape", () => {
  const slide = (text: string) => `<p:sld><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  const deck = readDeck(zip({
    "ppt/presentation.xml": `<p:presentation><p:sldIdLst><p:sldId id="1" r:id="b"/><p:sldId id="2" r:id="a"/></p:sldIdLst><p:sldSz cx="1600" cy="900"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": relations(["a", "slides/slide1.xml"], ["b", "slides/slide2.xml"]),
    "ppt/slides/slide1.xml": slide("Second"),
    "ppt/slides/slide2.xml": slide("First"),
  }))
  expect(deck.ratio).toBeCloseTo(16 / 9)
  expect(deck.slides.map((entry) => entry.title)).toEqual(["First", "Second"])
})

test("a protected or damaged file says so", () => {
  expect(() => readDeck(new Uint8Array([1, 2, 3]).buffer)).toThrow("damaged or protected")
})
