import { all, at, child, find, numberOf, openPackage, readTheme, safeLink, type OfficePackage, type Theme, type XmlNode } from "./ooxml";
import { readChart, type Chart } from "./chart";

/** Lengths are points. */
export type TextStyle = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; color?: string; highlight?: string; size?: number; font?: string; raise?: "super" | "sub"; caps?: boolean };
export type DocRun = { text: string; style: TextStyle; href?: string; image?: { src: string; alt: string; width: number }; chart?: { data: Chart; width: number; height: number } };
export type Border = { width: number; color: string; style: "solid" | "dashed" | "dotted" | "double" };
export type Borders = { top?: Border; right?: Border; bottom?: Border; left?: Border };
export type DocParagraph = {
  kind: "paragraph"; runs: DocRun[]; heading?: number; align?: "left" | "center" | "right" | "justify"; marker?: string;
  before: number; after: number; line?: number; indent: number; first: number; right: number; fill?: string; borders?: Borders; size: number;
};
export type DocCell = { blocks: DocBlock[]; span: number; rowSpan: number; fill?: string; borders: Borders; vertical: "top" | "middle" | "bottom"; padding: [number, number, number, number]; width?: number };
export type DocTable = { kind: "table"; align?: "left" | "center" | "right"; widths: number[]; rows: { height?: number; cells: DocCell[] }[] };
export type DocBlock = DocParagraph | DocTable;
export type WordDocument = { page: { width: number; height: number; margin: [number, number, number, number] }; sheets: DocBlock[][] };

type Style = { basedOn?: string; paragraph?: XmlNode; run?: XmlNode; table?: XmlNode; name: string };
type Numbering = Map<string, Map<number, { format: string; text: string; paragraph?: XmlNode }>>;
type Context = {
  file: OfficePackage; theme: Theme; styles: Map<string, Style>; defaultStyle?: string; defaults: { paragraph?: XmlNode; run?: XmlNode };
  numbering: Numbering; counters: Map<string, number[]>; relations: ReturnType<OfficePackage["relations"]>;
};
type TableLook = { paragraph?: XmlNode; run?: XmlNode };

const MAIN = "word/document.xml";
const HIGHLIGHTS: Record<string, string> = { yellow: "#ffff00", green: "#00ff00", cyan: "#00ffff", magenta: "#ff00ff", lightGray: "#d3d3d3", darkYellow: "#808000", red: "#ff0000", blue: "#0000ff" };
const twips = (value: string | undefined) => { const parsed = numberOf(value); return parsed === undefined ? undefined : parsed / 20; };
const isOn = (node: XmlNode | undefined) => node ? !["0", "false", "none", "off"].includes(node.attrs["w:val"] ?? "1") : undefined;
const hexColor = (value: string | undefined) => value && /^[\da-f]{6}$/i.test(value) ? `#${value}` : undefined;

export function readWordDocument(data: ArrayBuffer): WordDocument {
  const file = openPackage(data);
  const body = at(file.xml(MAIN), "document", "body");
  if (!body) throw new Error("This file isn't a Word document.");
  const styleRoot = child(file.xml("word/styles.xml"), "styles");
  const styles = new Map<string, Style>();
  let defaultStyle: string | undefined;
  for (const node of all(styleRoot, "style")) {
    const id = node.attrs["w:styleId"] ?? "";
    styles.set(id, { basedOn: child(node, "basedOn")?.attrs["w:val"], paragraph: child(node, "pPr"), run: child(node, "rPr"), table: node, name: child(node, "name")?.attrs["w:val"] ?? "" });
    if (node.attrs["w:type"] === "paragraph" && node.attrs["w:default"] === "1") defaultStyle = id;
  }
  const relations = file.relations(MAIN);
  const themePath = [...relations.values()].find((entry) => entry.type === "theme")?.target;
  const context: Context = {
    file, relations, styles, defaultStyle, theme: readTheme(themePath ? file.xml(themePath) : undefined),
    defaults: { paragraph: at(styleRoot, "docDefaults", "pPrDefault", "pPr"), run: at(styleRoot, "docDefaults", "rPrDefault", "rPr") },
    numbering: readNumbering(child(file.xml("word/numbering.xml"), "numbering")), counters: new Map(),
  };
  const section = all(body, "sectPr").at(-1);
  const margin = child(section, "pgMar")?.attrs ?? {};
  const side = (name: string) => Math.abs(twips(margin[`w:${name}`]) ?? 72);
  const sheets: DocBlock[][] = [[]];
  for (const block of readBlocks(body, context)) {
    if (block === "break") { if (sheets.at(-1)?.length) sheets.push([]); } else sheets.at(-1)?.push(block);
  }
  return {
    page: {
      width: twips(child(section, "pgSz")?.attrs["w:w"]) ?? 612, height: twips(child(section, "pgSz")?.attrs["w:h"]) ?? 792,
      margin: [side("top"), side("right"), side("bottom"), side("left")],
    },
    sheets: sheets.filter((sheet) => sheet.length > 0),
  };
}

function readNumbering(root: XmlNode | undefined): Numbering {
  const abstract = new Map(all(root, "abstractNum").map((node) => [node.attrs["w:abstractNumId"] ?? "", new Map(all(node, "lvl").map((level) => [
    numberOf(level.attrs["w:ilvl"]) ?? 0,
    { format: child(level, "numFmt")?.attrs["w:val"] ?? "decimal", text: child(level, "lvlText")?.attrs["w:val"] ?? "", paragraph: child(level, "pPr") },
  ]))]));
  return new Map(all(root, "num").map((node) => [node.attrs["w:numId"] ?? "", abstract.get(child(node, "abstractNumId")?.attrs["w:val"] ?? "") ?? new Map()]));
}

/** A style and everything it is based on, nearest first. */
function styleChain(id: string | undefined, context: Context): Style[] {
  const chain: Style[] = [];
  const seen = new Set<string>();
  for (let next = id; next && !seen.has(next);) {
    seen.add(next);
    const style = context.styles.get(next);
    if (!style) break;
    chain.push(style);
    next = style.basedOn;
  }
  return chain;
}

function first<T>(nodes: readonly (XmlNode | undefined)[], read: (node: XmlNode) => T | undefined): T | undefined {
  for (const node of nodes) { const value = node ? read(node) : undefined; if (value !== undefined) return value; }
  return undefined;
}

function* readBlocks(parent: XmlNode, context: Context, look?: TableLook): Generator<DocBlock | "break"> {
  for (const node of parent.children) {
    if (node.name === "p") yield* readParagraph(node, context, look);
    else if (node.name === "tbl") yield readTable(node, context);
    else if (node.name === "sdt") { const content = child(node, "sdtContent"); if (content) yield* readBlocks(content, context, look); }
  }
}

function markerText(format: string, count: number): string {
  if (/letter/i.test(format)) { const letter = String.fromCharCode(97 + (count - 1) % 26); return format === "upperLetter" ? letter.toUpperCase() : letter; }
  if (/roman/i.test(format)) {
    let rest = count; let text = "";
    for (const [value, symbol] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const) while (rest >= value) { text += symbol; rest -= value; }
    return format === "upperRoman" ? text.toUpperCase() : text;
  }
  return String(count);
}

function* readParagraph(node: XmlNode, context: Context, look?: TableLook): Generator<DocBlock | "break"> {
  const own = child(node, "pPr");
  const styleId = child(own, "pStyle")?.attrs["w:val"] ?? context.defaultStyle;
  const chain = styleChain(styleId, context);
  // Inside a table its style sits between a plain paragraph's own style and the defaults.
  const styled = [own, ...chain.map((style) => style.paragraph), look?.paragraph];
  const numbering = first(styled, (entry) => child(entry, "numPr"));
  const listId = child(numbering, "numId")?.attrs["w:val"];
  const depth = numberOf(child(numbering, "ilvl")?.attrs["w:val"]) ?? 0;
  const levels = listId && listId !== "0" ? context.numbering.get(listId) : undefined;
  const level = levels?.get(depth);
  const nodes = [own, level?.paragraph, ...styled.slice(1), context.defaults.paragraph];
  const spacing = (name: string) => first(nodes, (entry) => numberOf(child(entry, "spacing")?.attrs[`w:${name}`]));
  const indent = (...names: string[]) => first(nodes, (entry) => first(names.map(() => child(entry, "ind")), () => names.map((name) => twips(child(entry, "ind")?.attrs[`w:${name}`])).find((value) => value !== undefined)));

  const runNodes = [...chain.map((style) => style.run), look?.run, context.defaults.run];
  const base = textStyle(runNodes, context);
  const runs: DocRun[] = [];
  let pageBreak = isOn(first(nodes, (entry) => child(entry, "pageBreakBefore"))) === true;
  const readRuns = (parent: XmlNode, href?: string) => {
    for (const entry of parent.children) {
      if (entry.name === "hyperlink") readRuns(entry, safeLink(context.relations.get(entry.attrs["r:id"] ?? "")?.target) ?? href);
      else if (["ins", "smartTag", "sdt", "sdtContent", "fldSimple"].includes(entry.name)) readRuns(entry, href);
      if (entry.name !== "r") continue;
      const properties = child(entry, "rPr");
      if (isOn(child(properties, "vanish"))) continue;
      const characterStyle = styleChain(child(properties, "rStyle")?.attrs["w:val"], context).map((style) => style.run);
      const style = textStyle([properties, ...characterStyle, ...runNodes], context);
      for (const piece of entry.children) {
        if (piece.name === "t") runs.push({ text: piece.text, style, href });
        else if (piece.name === "tab") runs.push({ text: "\t", style });
        else if (piece.name === "noBreakHyphen") runs.push({ text: "\u2011", style });
        else if (piece.name === "br") { if (piece.attrs["w:type"] === "page") pageBreak = true; else runs.push({ text: "\n", style }); }
        else if (piece.name === "drawing" || piece.name === "AlternateContent") { const run = readDrawing(piece, context, style); if (run) runs.push(run); }
      }
    }
  };
  readRuns(node);

  let marker: string | undefined;
  if (level && listId) {
    const counts = context.counters.get(listId) ?? [];
    counts.length = Math.min(counts.length, depth + 1);
    counts[depth] = (counts[depth] ?? 0) + 1;
    context.counters.set(listId, counts);
    // Word stores its own bullets as private symbol-font characters.
    marker = level.format === "bullet" ? (/^[\uf000-\uf0ff]?$/.test(level.text) ? "•" : level.text)
      : level.text.replace(/%(\d)/g, (_, index: string) => markerText(levels?.get(Number(index) - 1)?.format ?? "decimal", counts[Number(index) - 1] ?? 1));
  }
  if (pageBreak) yield "break";
  const line = spacing("line");
  const exact = first(nodes, (entry) => child(entry, "spacing")?.attrs["w:lineRule"]);
  const align = first(nodes, (entry) => child(entry, "jc")?.attrs["w:val"]);
  const heading = /^heading (\d)/i.exec(chain[0]?.name ?? "")?.[1] ?? (/^title$/i.test(chain[0]?.name ?? "") ? "1" : undefined);
  const hanging = indent("hanging");
  yield {
    kind: "paragraph", runs, marker, size: base.size ?? 11,
    ...(heading ? { heading: Number(heading) } : {}),
    align: align === "center" ? "center" : align === "right" || align === "end" ? "right" : align === "both" ? "justify" : "left",
    before: (spacing("before") ?? 0) / 20, after: (spacing("after") ?? 0) / 20,
    line: line && (!exact || exact === "auto") ? line / 240 : undefined,
    indent: indent("left", "start") ?? (marker ? 18 * (depth + 1) : 0), right: indent("right", "end") ?? 0,
    first: hanging !== undefined ? -hanging : indent("firstLine") ?? (marker ? -18 : 0),
    fill: hexColor(first(nodes, (entry) => child(entry, "shd")?.attrs["w:fill"])),
    borders: readBorders(first(nodes, (entry) => child(entry, "pBdr"))),
  };
}

function textStyle(nodes: readonly (XmlNode | undefined)[], context: Context): TextStyle {
  const flag = (name: string) => first(nodes, (entry) => isOn(child(entry, name)));
  const size = first(nodes, (entry) => numberOf(child(entry, "sz")?.attrs["w:val"]));
  const raise = first(nodes, (entry) => child(entry, "vertAlign")?.attrs["w:val"]);
  return {
    bold: flag("b"), italic: flag("i"), underline: flag("u"), strike: flag("strike"), caps: flag("caps"),
    color: hexColor(first(nodes, (entry) => child(entry, "color")?.attrs["w:val"])),
    highlight: HIGHLIGHTS[first(nodes, (entry) => child(entry, "highlight")?.attrs["w:val"]) ?? ""] ?? hexColor(first(nodes, (entry) => child(entry, "shd")?.attrs["w:fill"])),
    size: size === undefined ? undefined : size / 2,
    font: first(nodes, (entry) => {
      const fonts = child(entry, "rFonts")?.attrs;
      if (!fonts) return undefined;
      const themed = fonts["w:asciiTheme"];
      return themed ? (/^major/.test(themed) ? context.theme.major : context.theme.minor) : fonts["w:ascii"];
    }),
    ...(raise === "superscript" ? { raise: "super" as const } : raise === "subscript" ? { raise: "sub" as const } : {}),
  };
}

function readDrawing(node: XmlNode, context: Context, style: TextStyle): DocRun | null {
  const extent = find(node, "extent");
  const width = (numberOf(extent?.attrs.cx) ?? 0) / 12_700;
  const height = (numberOf(extent?.attrs.cy) ?? 0) / 12_700;
  const chartPath = context.relations.get(find(node, "chart")?.attrs["r:id"] ?? "")?.target;
  const chart = chartPath ? readChart(context.file.xml(chartPath), context.theme) : null;
  if (chart) return { text: "", style, chart: { data: chart, width, height } };
  const target = context.relations.get(find(node, "blip")?.attrs["r:embed"] ?? "");
  const src = target && !target.external ? context.file.image(target.target) : undefined;
  return src ? { text: "", style, image: { src, alt: find(node, "docPr")?.attrs.descr ?? "", width } } : null;
}

function readBorder(node: XmlNode | undefined): Border | undefined {
  const kind = node?.attrs["w:val"];
  if (!node || !kind || kind === "nil" || kind === "none") return undefined;
  return {
    width: (numberOf(node.attrs["w:sz"]) ?? 4) / 8, color: hexColor(node.attrs["w:color"]) ?? "#000000",
    style: /dash/i.test(kind) ? "dashed" : /dot/i.test(kind) ? "dotted" : kind === "double" ? "double" : "solid",
  };
}

function readBorders(node: XmlNode | undefined): Borders | undefined {
  if (!node) return undefined;
  return { top: readBorder(child(node, "top")), bottom: readBorder(child(node, "bottom")), left: readBorder(child(node, "left") ?? child(node, "start")), right: readBorder(child(node, "right") ?? child(node, "end")) };
}

function readTable(node: XmlNode, context: Context): DocTable {
  const properties = child(node, "tblPr");
  const chain = styleChain(child(properties, "tblStyle")?.attrs["w:val"], context);
  const look = child(properties, "tblLook")?.attrs ?? {};
  const styleTables = chain.map((style) => child(style.table, "tblPr"));
  const borders = first([properties, ...styleTables], (entry) => child(entry, "tblBorders"));
  const outer = readBorders(borders);
  const insideRow = readBorder(child(borders, "insideH"));
  const insideColumn = readBorder(child(borders, "insideV"));
  const margins = first([properties, ...styleTables], (entry) => child(entry, "tblCellMar"));
  const part = (name: string) => chain.map((style) => all(style.table, "tblStylePr").find((entry) => entry.attrs["w:type"] === name)).find(Boolean);
  const header = look["w:firstRow"] !== "0" ? part("firstRow") : undefined;
  const band = look["w:noHBand"] !== "1" ? part("band1Horz") : undefined;
  const firstColumn = look["w:firstColumn"] !== "0" ? part("firstCol") : undefined;
  const rowNodes = all(node, "tr");
  const open = new Map<number, DocCell>();

  const rows = rowNodes.map((row, rowIndex) => {
    let column = 0;
    const cells: DocCell[] = [];
    for (const cell of all(row, "tc")) {
      const own = child(cell, "tcPr");
      const span = numberOf(child(own, "gridSpan")?.attrs["w:val"]) ?? 1;
      const start = column;
      column += span;
      const merge = child(own, "vMerge");
      if (merge && merge.attrs["w:val"] !== "restart") { const above = open.get(start); if (above) above.rowSpan += 1; continue; }
      const conditional = [rowIndex === 0 ? header : undefined, start === 0 ? firstColumn : undefined, band && (rowIndex + (header ? 1 : 0)) % 2 === 0 && !(header && rowIndex === 0) ? band : undefined];
      const cellBorders = readBorders(child(own, "tcBorders"));
      const pad = (name: string, alternative: string, fallback: number) => first([child(own, "tcMar"), margins], (entry) => twips((child(entry, name) ?? child(entry, alternative))?.attrs["w:w"])) ?? fallback;
      const vertical = child(own, "vAlign")?.attrs["w:val"];
      const styleRun = first(conditional, (entry) => child(entry, "rPr"));
      const result: DocCell = {
        blocks: [...readBlocks(cell, context, { paragraph: first([...conditional, ...chain.map((style) => style.table)], (entry) => child(entry, "pPr")), run: styleRun })].filter((block): block is DocBlock => block !== "break"),
        span, rowSpan: 1, width: twips(child(own, "tcW")?.attrs["w:w"]),
        fill: hexColor(first([own, ...conditional.map((entry) => child(entry, "tcPr"))], (entry) => child(entry, "shd")?.attrs["w:fill"])),
        borders: {
          top: cellBorders?.top ?? (rowIndex === 0 ? outer?.top : insideRow), bottom: cellBorders?.bottom ?? (rowIndex === rowNodes.length - 1 ? outer?.bottom : insideRow),
          left: cellBorders?.left ?? (start === 0 ? outer?.left : insideColumn), right: cellBorders?.right ?? (cell === row.children.at(-1) ? outer?.right : insideColumn),
        },
        vertical: vertical === "center" ? "middle" : vertical === "bottom" ? "bottom" : "top",
        padding: [pad("top", "top", 0), pad("right", "end", 5.4), pad("bottom", "bottom", 0), pad("left", "start", 5.4)],
      };
      if (merge) open.set(start, result); else open.delete(start);
      cells.push(result);
    }
    return { height: twips(at(row, "trPr", "trHeight")?.attrs["w:val"]), cells };
  });
  const align = child(properties, "jc")?.attrs["w:val"];
  return { kind: "table", rows, align: align === "center" ? "center" : align === "right" ? "right" : "left", widths: all(child(node, "tblGrid"), "gridCol").map((entry) => twips(entry.attrs["w:w"]) ?? 0) };
}
