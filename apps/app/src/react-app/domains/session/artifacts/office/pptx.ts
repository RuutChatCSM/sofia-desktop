import { all, at, child, drawingColor, find, numberOf, openPackage, readTheme, safeLink, type OfficePackage, type Theme, type XmlNode } from "./ooxml";
import { readChart, type Chart } from "./chart";

/** Lengths are hundredths of the slide's width, so a slide scales as one piece. */
export type SlideRun = { text: string; size: number; bold: boolean; italic: boolean; underline: boolean; color?: string; font?: string; href?: string };
export type SlideParagraph = { runs: SlideRun[]; align?: "left" | "center" | "right" | "justify"; bullet?: string; indent: number; hang: number; before: number; after: number; line?: number };
export type SlideText = { paragraphs: SlideParagraph[]; anchor: "start" | "center" | "end"; padding: [number, number, number, number]; wrap: boolean };
export type SlideShape = {
  x: number; y: number; w: number; h: number; rotate: number;
  shape: "rect" | "ellipse" | "line" | "polygon";
  radius?: number; points?: string; flip?: boolean;
  fill?: string; stroke?: { color: string; width: number };
  image?: string; alt?: string;
  text?: SlideText;
  table?: { widths: number[]; rows: { height: number; cells: { text: SlideText; fill?: string; span: number; rowSpan: number }[] }[] };
  chart?: Chart;
};
export type Slide = { background: string; shapes: SlideShape[]; title: string };
export type Deck = { ratio: number; slides: Slide[] };

const POLYGONS: Record<string, string> = {
  triangle: "50% 0, 100% 100%, 0 100%", rtTriangle: "0 0, 100% 100%, 0 100%", diamond: "50% 0, 100% 50%, 50% 100%, 0 50%",
  parallelogram: "25% 0, 100% 0, 75% 100%, 0 100%", trapezoid: "25% 0, 75% 0, 100% 100%, 0 100%", hexagon: "25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%",
  chevron: "0 0, 75% 0, 100% 50%, 75% 100%, 0 100%, 25% 50%", homePlate: "0 0, 75% 0, 100% 50%, 75% 100%, 0 100%",
  rightArrow: "0 25%, 60% 25%, 60% 0, 100% 50%, 60% 100%, 60% 75%, 0 75%", leftArrow: "100% 25%, 40% 25%, 40% 0, 0 50%, 40% 100%, 40% 75%, 100% 75%",
  downArrow: "25% 0, 75% 0, 75% 60%, 100% 60%, 50% 100%, 0 60%, 25% 60%", upArrow: "25% 100%, 75% 100%, 75% 40%, 100% 40%, 50% 0, 0 40%, 25% 40%",
};

type Box = { x: number; y: number; w: number; h: number };
type Layer = { path: string; root: XmlNode | undefined };
type Context = {
  file: OfficePackage; theme: Theme; width: number;
  /** Where a placeholder looks for what the slide does not say: the layout, then the master. */
  parents: Layer[];
  textStyles: XmlNode | undefined;
  layer: Layer;
};

const EMU_PER_POINT = 12_700;

export function readDeck(data: ArrayBuffer): Deck {
  const file = openPackage(data);
  const main = "ppt/presentation.xml";
  const presentation = child(file.xml(main), "presentation");
  if (!presentation) throw new Error("This file isn't a PowerPoint presentation.");
  const width = numberOf(child(presentation, "sldSz")?.attrs.cx) ?? 12_192_000;
  const height = numberOf(child(presentation, "sldSz")?.attrs.cy) ?? 6_858_000;
  const relations = file.relations(main);
  const slides = all(child(presentation, "sldIdLst"), "sldId").flatMap((entry) => {
    const path = relations.get(entry.attrs["r:id"] ?? "")?.target;
    const slide = path ? readSlide(file, path, width) : null;
    return slide ? [slide] : [];
  });
  return { ratio: width / height, slides };
}

function related(file: OfficePackage, path: string, type: string): string | undefined {
  return [...file.relations(path).values()].find((entry) => entry.type === type)?.target;
}

function readSlide(file: OfficePackage, path: string, width: number): Slide | null {
  const slide = child(file.xml(path), "sld");
  if (!slide || slide.attrs.show === "0") return null;
  const layoutPath = related(file, path, "slideLayout");
  const masterPath = layoutPath ? related(file, layoutPath, "slideMaster") : undefined;
  const themePath = masterPath ? related(file, masterPath, "theme") : undefined;
  const layout: Layer = { path: layoutPath ?? "", root: layoutPath ? child(file.xml(layoutPath), "sldLayout") : undefined };
  const master: Layer = { path: masterPath ?? "", root: masterPath ? child(file.xml(masterPath), "sldMaster") : undefined };
  const theme = readTheme(themePath ? file.xml(themePath) : undefined);
  const own: Layer = { path, root: slide };
  const context: Context = { file, theme, width, parents: [layout, master], textStyles: child(master.root, "txStyles"), layer: own };

  let background = "rgb(255, 255, 255)";
  for (const layer of [own, layout, master]) {
    const node = at(layer.root, "cSld", "bg");
    const fill = node ? paint(child(node, "bgPr"), { ...context, layer }) ?? drawingColor(child(node, "bgRef"), theme) : undefined;
    if (fill) { background = fill; break; }
  }

  const shapes: SlideShape[] = [];
  // Decoration on the master and layout sits under the slide; their empty
  // placeholders are only there to lend position and type.
  const showsMaster = slide.attrs.showMasterSp !== "0";
  for (const layer of showsMaster ? [...(layout.root?.attrs.showMasterSp === "0" ? [] : [master]), layout] : []) {
    readTree(at(layer.root, "cSld", "spTree"), { ...context, layer, parents: [] }, shapes, undefined, true);
  }
  const inherited = shapes.length;
  readTree(at(slide, "cSld", "spTree"), context, shapes);
  const title = shapes.slice(inherited).map((shape) => shape.text?.paragraphs.map((paragraph) => paragraph.runs.map((run) => run.text).join("")).join(" ").trim() ?? "").find(Boolean) ?? "";
  return { background, shapes, title };
}

type Transform = (box: Box) => Box;

function readTree(tree: XmlNode | undefined, context: Context, out: SlideShape[], transform: Transform = (box) => box, decorationOnly = false) {
  for (const raw of tree?.children ?? []) {
    const node = raw.name === "AlternateContent" ? (child(raw, "Choice") ?? child(raw, "Fallback"))?.children[0] : raw;
    if (!node) continue;
    if (decorationOnly && find(node, "ph")) continue;
    if (find(node, "cNvPr")?.attrs.hidden === "1") continue;
    if (node.name === "grpSp") {
      const frame = at(node, "grpSpPr", "xfrm");
      const outer = boxOf(frame);
      const inner = boxOf(frame, "chOff", "chExt");
      readTree(node, context, out, outer && inner && inner.w && inner.h ? (box) => transform({
        x: outer.x + (box.x - inner.x) * outer.w / inner.w, y: outer.y + (box.y - inner.y) * outer.h / inner.h,
        w: box.w * outer.w / inner.w, h: box.h * outer.h / inner.h,
      }) : transform, decorationOnly);
    } else if (["sp", "pic", "cxnSp", "graphicFrame"].includes(node.name)) {
      const shape = readShape(node, context, transform);
      if (shape) out.push(shape);
    }
  }
}

function boxOf(frame: XmlNode | undefined, offset = "off", extent = "ext"): Box | undefined {
  const off = child(frame, offset);
  const ext = child(frame, extent);
  if (!off || !ext) return undefined;
  return { x: numberOf(off.attrs.x) ?? 0, y: numberOf(off.attrs.y) ?? 0, w: numberOf(ext.attrs.cx) ?? 0, h: numberOf(ext.attrs.cy) ?? 0 };
}

/** The same placeholder on the layout and the master. */
function placeholders(node: XmlNode, context: Context): XmlNode[] {
  const own = find(child(node, "nvSpPr") ?? child(node, "nvPicPr"), "ph");
  if (!own) return [];
  const kind = (value: string | undefined) => value === "ctrTitle" ? "title" : value === "subTitle" || !value || value === "obj" ? "body" : value;
  return context.parents.flatMap((layer) => {
    const candidates = all(at(layer.root, "cSld", "spTree"), "sp").map((shape) => ({ shape, ph: find(child(shape, "nvSpPr"), "ph") }));
    const match = candidates.find(({ ph }) => ph && own.attrs.idx && ph.attrs.idx === own.attrs.idx)
      ?? candidates.find(({ ph }) => ph && kind(ph.attrs.type) === kind(own.attrs.type));
    return match ? [match.shape] : [];
  });
}

function paint(node: XmlNode | undefined, context: Context): string | undefined {
  if (!node) return undefined;
  const solid = child(node, "solidFill");
  if (solid) return drawingColor(solid, context.theme);
  const gradient = child(node, "gradFill");
  if (gradient) {
    const stops = all(child(gradient, "gsLst"), "gs").map((stop) => `${drawingColor(stop, context.theme) ?? "transparent"} ${(numberOf(stop.attrs.pos) ?? 0) / 1000}%`);
    const angle = (numberOf(child(gradient, "lin")?.attrs.ang) ?? 5_400_000) / 60_000 + 90;
    return stops.length > 1 ? `linear-gradient(${angle}deg, ${stops.join(", ")})` : undefined;
  }
  const picture = child(node, "blipFill");
  const source = picture ? blip(picture, context) : undefined;
  return source ? `center / cover no-repeat url("${source}")` : undefined;
}

function blip(node: XmlNode, context: Context): string | undefined {
  const target = context.file.relations(context.layer.path).get(child(node, "blip")?.attrs["r:embed"] ?? "");
  return target && !target.external ? context.file.image(target.target) : undefined;
}

function readShape(node: XmlNode, context: Context, transform: Transform): SlideShape | null {
  const parents = placeholders(node, context);
  const properties = child(node, "spPr");
  const frame = child(properties, "xfrm") ?? child(node, "xfrm") ?? parents.map((parent) => at(parent, "spPr", "xfrm")).find(Boolean);
  const raw = boxOf(frame);
  if (!raw) return null;
  const box = transform(raw);
  const unit = (value: number) => value / context.width * 100;
  const shape: SlideShape = { x: unit(box.x), y: unit(box.y), w: unit(box.w), h: unit(box.h), rotate: (numberOf(frame?.attrs.rot) ?? 0) / 60_000, shape: "rect" };
  const details = find(node, "cNvPr")?.attrs;
  shape.alt = details?.descr || undefined;

  if (node.name === "graphicFrame") {
    const data = at(node, "graphic", "graphicData");
    const table = child(data, "tbl");
    if (table) { shape.table = readTable(table, context); return shape; }
    const chartPath = context.file.relations(context.layer.path).get(child(data, "chart")?.attrs["r:id"] ?? "")?.target;
    const chart = chartPath ? readChart(context.file.xml(chartPath), context.theme) : null;
    if (!chart) return null;
    shape.chart = chart;
    return shape;
  }

  const geometry = child(properties, "prstGeom")?.attrs.prst ?? parents.map((parent) => at(parent, "spPr", "prstGeom")?.attrs.prst).find(Boolean) ?? "rect";
  if (node.name === "cxnSp" || geometry === "line") {
    shape.shape = "line";
    shape.flip = (frame?.attrs.flipV === "1") !== (frame?.attrs.flipH === "1");
  } else if (geometry === "ellipse") shape.shape = "ellipse";
  else if (/^round/.test(geometry)) {
    const adjust = numberOf(at(properties, "prstGeom", "avLst", "gd")?.attrs.fmla?.replace("val ", "")) ?? 16_667;
    shape.radius = Math.min(shape.w, shape.h) * Math.min(adjust, 50_000) / 100_000;
  } else if (POLYGONS[geometry]) { shape.shape = "polygon"; shape.points = POLYGONS[geometry]; }

  if (node.name === "pic") {
    shape.image = blip(child(node, "blipFill") ?? node, context);
    return shape.image ? shape : null;
  }

  const style = child(node, "style");
  const chain = [properties, ...parents.map((parent) => child(parent, "spPr"))];
  if (!child(properties, "noFill")) {
    shape.fill = chain.map((entry) => paint(entry, context)).find(Boolean)
      ?? (numberOf(child(style, "fillRef")?.attrs.idx) ? drawingColor(child(style, "fillRef"), context.theme) : undefined);
  }
  const line = child(properties, "ln");
  if (!child(line, "noFill")) {
    const color = drawingColor(child(line, "solidFill"), context.theme)
      ?? (numberOf(child(style, "lnRef")?.attrs.idx) ? drawingColor(child(style, "lnRef"), context.theme) : undefined);
    if (color) shape.stroke = { color, width: unit(numberOf(line?.attrs.w) ?? 9_525) };
  }
  const body = child(node, "txBody");
  if (body && find(body, "t")) shape.text = readText(body, context, parents, node);
  return shape.fill || shape.stroke || shape.text ? shape : null;
}

function readText(body: XmlNode, context: Context, parents: XmlNode[] = [], owner?: XmlNode): SlideText {
  const kind = owner ? find(child(owner, "nvSpPr"), "ph") : undefined;
  const styleName = !kind ? "otherStyle" : /title/i.test(kind.attrs.type ?? "") ? "titleStyle" : ["dt", "ftr", "sldNum"].includes(kind.attrs.type ?? "") ? "otherStyle" : "bodyStyle";
  const bodies = [child(body, "bodyPr"), ...parents.map((parent) => at(parent, "txBody", "bodyPr"))];
  const bodyAttribute = (name: string) => bodies.map((entry) => entry?.attrs[name]).find((value) => value !== undefined);
  const unit = (value: number) => value / context.width * 100;
  const inset = (name: string, fallback: number) => unit(numberOf(bodyAttribute(name)) ?? fallback);
  const shrink = (numberOf(at(body, "bodyPr", "normAutofit")?.attrs.fontScale) ?? 100_000) / 100_000;
  const fontRef = child(child(owner, "style"), "fontRef");
  const anchor = bodyAttribute("anchor");
  let counter = 0;

  const paragraphs = all(body, "p").map((paragraph): SlideParagraph => {
    const own = child(paragraph, "pPr");
    const level = `lvl${(numberOf(own?.attrs.lvl) ?? 0) + 1}pPr`;
    const chain = [
      own, at(body, "lstStyle", level),
      ...parents.map((parent) => at(parent, "txBody", "lstStyle", level)),
      at(context.textStyles, styleName, level),
    ];
    const setting = <T,>(read: (node: XmlNode) => T | undefined) => {
      for (const node of chain) { const value = node ? read(node) : undefined; if (value !== undefined) return value; }
      return undefined;
    };
    const spacing = (name: string) => setting((node) => numberOf(at(node, name, "spcPts")?.attrs.val));
    const runs = paragraph.children.flatMap((run): SlideRun[] => {
      if (run.name === "br") return [{ text: "\n", size: unit(18 * EMU_PER_POINT), bold: false, italic: false, underline: false }];
      if (run.name !== "r" && run.name !== "fld") return [];
      const direct = child(run, "rPr");
      const fonts = [direct, ...chain.map((node) => child(node, "defRPr"))];
      const pick = <T,>(read: (node: XmlNode) => T | undefined) => {
        for (const node of fonts) { const value = node ? read(node) : undefined; if (value !== undefined) return value; }
        return undefined;
      };
      const face = pick((node) => child(node, "latin")?.attrs.typeface) ?? "+mn-lt";
      const link = context.file.relations(context.layer.path).get(child(direct, "hlinkClick")?.attrs["r:id"] ?? "")?.target;
      return [{
        text: child(run, "t")?.text ?? "",
        size: unit((pick((node) => numberOf(node.attrs.sz)) ?? 1800) / 100 * EMU_PER_POINT * shrink),
        bold: pick((node) => node.attrs.b) === "1", italic: pick((node) => node.attrs.i) === "1",
        underline: !["none", undefined].includes(pick((node) => node.attrs.u)),
        color: pick((node) => drawingColor(child(node, "solidFill"), context.theme)) ?? drawingColor(fontRef, context.theme) ?? drawingColor({ name: "", attrs: {}, text: "", children: [{ name: "schemeClr", attrs: { val: "tx1" }, children: [], text: "" }] }, context.theme),
        font: face === "+mj-lt" ? context.theme.major : face === "+mn-lt" ? context.theme.minor : face,
        href: safeLink(link),
      }];
    });
    const bulletNode = setting((node) => child(node, "buNone") ?? child(node, "buChar") ?? child(node, "buAutoNum"));
    const hasText = runs.some((run) => run.text.trim());
    if (bulletNode?.name === "buAutoNum" && hasText) counter += 1;
    else if (hasText) counter = 0;
    const align = setting((node) => node.attrs.algn);
    const lineSpacing = setting((node) => numberOf(at(node, "lnSpc", "spcPct")?.attrs.val));
    return {
      runs,
      align: align === "ctr" ? "center" : align === "r" ? "right" : align === "just" ? "justify" : "left",
      bullet: !hasText ? undefined : bulletNode?.name === "buChar" ? bulletNode.attrs.char : bulletNode?.name === "buAutoNum" ? `${counter}.` : undefined,
      indent: unit(setting((node) => numberOf(node.attrs.marL)) ?? 0), hang: unit(setting((node) => numberOf(node.attrs.indent)) ?? 0),
      before: unit((spacing("spcBef") ?? 0) / 100 * EMU_PER_POINT), after: unit((spacing("spcAft") ?? 0) / 100 * EMU_PER_POINT),
      line: lineSpacing ? lineSpacing / 100_000 : undefined,
    };
  });
  return {
    paragraphs, anchor: anchor === "ctr" ? "center" : anchor === "b" ? "end" : "start", wrap: bodyAttribute("wrap") !== "none",
    padding: [inset("tIns", 45_720), inset("rIns", 91_440), inset("bIns", 45_720), inset("lIns", 91_440)],
  };
}

function readTable(table: XmlNode, context: Context): NonNullable<SlideShape["table"]> {
  const unit = (value: number) => value / context.width * 100;
  // Without its own fills a PowerPoint table wears the theme's default style.
  const styled = Boolean(at(table, "tblPr", "tableStyleId"));
  const accent = context.theme.colors.get("accent1");
  const firstRow = child(table, "tblPr")?.attrs.firstRow === "1";
  return {
    widths: all(child(table, "tblGrid"), "gridCol").map((column) => unit(numberOf(column.attrs.w) ?? 0)),
    rows: all(table, "tr").map((row, index) => ({
      height: unit(numberOf(row.attrs.h) ?? 0),
      cells: all(row, "tc").filter((cell) => cell.attrs.hMerge !== "1" && cell.attrs.vMerge !== "1").map((cell) => {
        const properties = child(cell, "tcPr");
        const header = styled && firstRow && index === 0;
        const text = readText(child(cell, "txBody") ?? cell, context);
        const fill = child(properties, "noFill") ? undefined : paint(properties, context) ?? (styled && accent ? (header ? `#${accent}` : `#${accent}${index % 2 ? "33" : "1a"}`) : undefined);
        if (header) for (const paragraph of text.paragraphs) for (const run of paragraph.runs) { run.bold = true; if (!find(cell, "solidFill")) run.color = "rgb(255, 255, 255)"; }
        return { text, fill, span: numberOf(cell.attrs.gridSpan) ?? 1, rowSpan: numberOf(cell.attrs.rowSpan) ?? 1 };
      }),
    })),
  };
}
