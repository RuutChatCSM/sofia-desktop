/** @jsxImportSource react */
import { useMemo, type CSSProperties, type ReactNode } from "react";
import { ChartView } from "./chart-view";
import { readWordDocument, type Border, type DocBlock, type DocParagraph, type DocRun, type DocTable, type TextStyle, type WordDocument } from "./docx";
import { readDeck, type Deck, type Slide, type SlideShape, type SlideText } from "./pptx";

type Loaded = { kind: "slides"; deck: Deck } | { kind: "document"; document: WordDocument } | { kind: "error"; message: string };

/** A Word document or a slide deck, drawn from the file itself. */
export default function OfficePreview({ data, kind, name }: { data: ArrayBuffer; kind: "slides" | "document"; name: string }) {
  const loaded = useMemo((): Loaded => {
    try {
      return kind === "slides" ? { kind, deck: readDeck(data) } : { kind, document: readWordDocument(data) };
    } catch (error) {
      return { kind: "error", message: error instanceof Error ? error.message : "This file couldn't be read." };
    }
  }, [data, kind]);
  if (loaded.kind === "error") return <p role="alert" className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">{loaded.message}</p>;
  return (
    <div tabIndex={0} aria-label={`Preview of ${name}`} data-office-preview={loaded.kind} className="h-full overflow-auto bg-muted/40 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50">
      {loaded.kind === "slides" ? <Slides deck={loaded.deck} /> : <Pages document={loaded.document} />}
    </div>
  );
}

function Slides({ deck }: { deck: Deck }) {
  if (deck.slides.length === 0) return <p className="p-6 text-center text-sm text-muted-foreground">This deck has no slides.</p>;
  return (
    <ol className="mx-auto flex max-w-[1100px] flex-col gap-4">
      {deck.slides.map((slide, index) => (
        <li key={index} aria-label={`Slide ${index + 1}${slide.title ? `: ${slide.title}` : ""}`}>
          <SlideView slide={slide} ratio={deck.ratio} />
          <p className="mt-1.5 text-xs tabular-nums text-muted-foreground">{index + 1} of {deck.slides.length}</p>
        </li>
      ))}
    </ol>
  );
}

const share = (value: number) => `${value}cqw`;

export function SlideView({ slide, ratio }: { slide: Slide; ratio: number }) {
  return (
    <div className="overflow-hidden rounded-md shadow-sm ring-1 ring-black/10" style={{ containerType: "inline-size", aspectRatio: ratio }}>
      <div className="relative size-full overflow-hidden" style={{ background: slide.background }}>
        {slide.shapes.map((shape, index) => <ShapeView key={index} shape={shape} />)}
      </div>
    </div>
  );
}

function ShapeView({ shape }: { shape: SlideShape }) {
  const frame: CSSProperties = {
    position: "absolute", left: share(shape.x), top: share(shape.y), width: share(shape.w), height: share(shape.h),
    ...(shape.rotate ? { rotate: `${shape.rotate}deg` } : {}),
  };
  if (shape.chart) return <div style={frame}><ChartView chart={shape.chart} ratio={shape.w / shape.h} /></div>;
  if (shape.table) {
    const total = shape.table.widths.reduce((sum, width) => sum + width, 0) || 1;
    return (
      <table style={{ ...frame, height: "auto", tableLayout: "fixed", borderCollapse: "collapse" }}>
        <colgroup>{shape.table.widths.map((width, index) => <col key={index} style={{ width: `${width / total * 100}%` }} />)}</colgroup>
        <tbody>{shape.table.rows.map((row, index) => (
          <tr key={index} style={{ height: share(row.height) }}>
            {row.cells.map((cell, column) => <td key={column} colSpan={cell.span} rowSpan={cell.rowSpan} style={{ background: cell.fill, border: "1px solid rgb(255 255 255 / 0.6)", padding: 0, verticalAlign: "middle" }}><TextView text={cell.text} /></td>)}
          </tr>
        ))}</tbody>
      </table>
    );
  }
  if (shape.shape === "line") {
    const [width, height] = [Math.max(shape.w, 0.01), Math.max(shape.h, 0.01)];
    return (
      <svg aria-hidden="true" style={{ ...frame, width: share(width), height: share(height), overflow: "visible" }} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <line x1="0" y1={shape.flip ? shape.h : 0} x2={shape.w} y2={shape.flip ? 0 : shape.h} stroke={shape.stroke?.color ?? shape.fill} strokeWidth={shape.stroke?.width ?? 0.08} />
      </svg>
    );
  }
  const surface: CSSProperties = {
    background: shape.fill, borderRadius: shape.shape === "ellipse" ? "50%" : shape.radius ? share(shape.radius) : undefined,
    clipPath: shape.points ? `polygon(${shape.points})` : undefined,
    boxShadow: shape.stroke && shape.shape !== "polygon" ? `inset 0 0 0 ${share(shape.stroke.width)} ${shape.stroke.color}` : undefined,
  };
  return (
    <div style={frame}>
      <div className="absolute inset-0 overflow-hidden" style={surface}>
        {shape.image ? <img src={shape.image} alt={shape.alt ?? ""} className="size-full object-fill" /> : null}
      </div>
      {shape.text ? <div className="absolute inset-0"><TextView text={shape.text} /></div> : null}
    </div>
  );
}

function TextView({ text }: { text: SlideText }) {
  return (
    <div className="flex size-full flex-col" style={{ justifyContent: text.anchor, padding: text.padding.map(share).join(" "), whiteSpace: text.wrap ? "pre-wrap" : "pre", overflowWrap: "break-word" }}>
      {text.paragraphs.map((paragraph, index) => {
        const size = Math.max(0, ...paragraph.runs.map((run) => run.size)) || 1.5;
        return (
          <div key={index} style={{ textAlign: paragraph.align, marginTop: share(paragraph.before), marginBottom: share(paragraph.after), paddingLeft: share(paragraph.indent), textIndent: paragraph.bullet ? share(paragraph.hang) : undefined, lineHeight: 1.2 * (paragraph.line ?? 1), fontSize: share(size), minHeight: "1lh" }}>
            {paragraph.bullet ? <span aria-hidden="true" style={{ display: "inline-block", minWidth: share(Math.max(-paragraph.hang, size * 0.8)), textIndent: 0, color: paragraph.runs[0]?.color }}>{paragraph.bullet}</span> : null}
            {paragraph.runs.map((run, position) => (
              <Linked key={position} href={run.href}>
                <span style={{ fontSize: share(run.size), fontWeight: run.bold ? 700 : 400, fontStyle: run.italic ? "italic" : undefined, textDecoration: run.underline ? "underline" : undefined, color: run.color, fontFamily: family(run.font) }}>{run.text}</span>
              </Linked>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const family = (font: string | undefined) => font ? `"${font.replace(/["\\]/g, "")}", ${/times|georgia|garamond|cambria|serif|book antiqua|palatino/i.test(font) ? "Georgia, serif" : /courier|consolas|mono/i.test(font) ? "monospace" : "Arial, sans-serif"}` : "Arial, sans-serif";

function Linked({ href, children }: { href?: string; children: ReactNode }) {
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="underline">{children}</a> : <>{children}</>;
}

function Pages({ document }: { document: WordDocument }) {
  const { page } = document;
  // A length in points, as a share of the page's width.
  const point = (value: number) => share(value / page.width * 100);
  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-4">
      {document.sheets.map((blocks, index) => (
        <article key={index} aria-label={document.sheets.length > 1 ? `Section ${index + 1}` : undefined} className="bg-white text-black shadow-sm ring-1 ring-black/10" style={{ containerType: "inline-size" }}>
          <div style={{ minHeight: point(page.height), padding: page.margin.map(point).join(" "), fontSize: point(11), fontFamily: "Arial, sans-serif", overflowWrap: "break-word" }}>
            <Blocks blocks={blocks} point={point} />
          </div>
        </article>
      ))}
    </div>
  );
}

type Point = (value: number) => string;

function Blocks({ blocks, point }: { blocks: DocBlock[]; point: Point }) {
  return <>{blocks.map((block, index) => block.kind === "table" ? <TableView key={index} table={block} point={point} /> : <ParagraphView key={index} paragraph={block} point={point} />)}</>;
}

const line = (border: Border | undefined, point: Point) => border ? `${point(Math.max(border.width, 0.5))} ${border.style} ${border.color}` : undefined;

function textCss(style: TextStyle, point: Point): CSSProperties {
  const decoration = [style.underline ? "underline" : "", style.strike ? "line-through" : ""].filter(Boolean).join(" ");
  return {
    fontWeight: style.bold ? 700 : 400, fontStyle: style.italic ? "italic" : undefined, textDecoration: decoration || undefined,
    color: style.color, background: style.highlight, fontSize: style.size ? point(style.raise ? style.size * 0.65 : style.size) : undefined,
    fontFamily: style.font ? family(style.font) : undefined, verticalAlign: style.raise, textTransform: style.caps ? "uppercase" : undefined,
  };
}

function ParagraphView({ paragraph, point }: { paragraph: DocParagraph; point: Point }) {
  const { borders } = paragraph;
  const css: CSSProperties = {
    margin: `${point(paragraph.before)} ${point(paragraph.right)} ${point(paragraph.after)} ${point(paragraph.indent)}`,
    textIndent: paragraph.first ? point(paragraph.first) : undefined, textAlign: paragraph.align, lineHeight: 1.17 * (paragraph.line ?? 1),
    background: paragraph.fill, fontSize: point(paragraph.size), minHeight: "1lh", whiteSpace: "pre-wrap",
    borderTop: line(borders?.top, point), borderBottom: line(borders?.bottom, point), borderLeft: line(borders?.left, point), borderRight: line(borders?.right, point),
  };
  const content = <>
    {paragraph.marker ? <span style={{ ...(paragraph.runs[0] ? { color: paragraph.runs[0].style.color } : {}), display: "inline-block", minWidth: point(Math.max(12, -paragraph.first)), textIndent: 0 }}>{paragraph.marker}</span> : null}
    {paragraph.runs.map((run, index) => <RunView key={index} run={run} point={point} />)}
  </>;
  const Heading = paragraph.heading ? (["h1", "h2", "h3", "h4", "h5", "h6"] as const)[Math.min(paragraph.heading, 6) - 1] ?? "h6" : "p";
  return <Heading style={css}>{content}</Heading>;
}

function RunView({ run, point }: { run: DocRun; point: Point }) {
  if (run.image) return <img src={run.image.src} alt={run.image.alt} style={{ display: "inline-block", width: run.image.width ? point(run.image.width) : undefined, maxWidth: "100%" }} />;
  if (run.chart) return <span style={{ display: "inline-block", width: point(run.chart.width), height: point(run.chart.height), maxWidth: "100%" }}><ChartView chart={run.chart.data} ratio={run.chart.width / run.chart.height} /></span>;
  return <Linked href={run.href}><span style={textCss(run.style, point)}>{run.text}</span></Linked>;
}

function TableView({ table, point }: { table: DocTable; point: Point }) {
  const total = table.widths.reduce((sum, width) => sum + width, 0);
  return (
    <table style={{ borderCollapse: "collapse", tableLayout: total ? "fixed" : "auto", width: total ? point(total) : "100%", maxWidth: "100%", margin: table.align === "center" ? "0 auto" : table.align === "right" ? "0 0 0 auto" : undefined }}>
      {total ? <colgroup>{table.widths.map((width, index) => <col key={index} style={{ width: `${width / total * 100}%` }} />)}</colgroup> : null}
      <tbody>{table.rows.map((row, index) => (
        <tr key={index} style={{ height: row.height ? point(row.height) : undefined }}>
          {row.cells.map((cell, column) => (
            <td key={column} colSpan={cell.span} rowSpan={cell.rowSpan} style={{
              background: cell.fill, verticalAlign: cell.vertical, padding: cell.padding.map(point).join(" "),
              borderTop: line(cell.borders.top, point), borderRight: line(cell.borders.right, point), borderBottom: line(cell.borders.bottom, point), borderLeft: line(cell.borders.left, point),
            }}><Blocks blocks={cell.blocks} point={point} /></td>
          ))}
        </tr>
      ))}</tbody>
    </table>
  );
}
