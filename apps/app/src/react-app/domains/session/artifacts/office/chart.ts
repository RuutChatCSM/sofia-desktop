import { all, at, child, drawingColor, find, numberOf, type Theme, type XmlNode } from "./ooxml";

export type Chart = {
  kind: "column" | "bar" | "line" | "pie";
  title?: string;
  stacked: boolean;
  categories: string[];
  series: { name: string; color: string; values: (number | null)[]; pointColors?: string[] }[];
};

const FALLBACK = ["4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47"];

function points(node: XmlNode | undefined): string[] {
  const cache = find(node, "strCache") ?? find(node, "numCache") ?? find(node, "strLit") ?? find(node, "numLit");
  const values: string[] = [];
  for (const point of all(cache, "pt")) values[numberOf(point.attrs.idx) ?? values.length] = child(point, "v")?.text ?? "";
  return Array.from(values, (value) => value ?? "");
}

/** The numbers a chart was saved with. Kinds we can't draw return null. */
export function readChart(root: XmlNode | undefined, theme: Theme): Chart | null {
  const chart = at(root, "chartSpace", "chart");
  const plot = child(chart, "plotArea")?.children.find((entry) => /^(bar|bar3D|line|line3D|pie|pie3D|doughnut|area|area3D)Chart$/.test(entry.name));
  if (!plot) return null;
  const kind = /^bar/.test(plot.name) ? (child(plot, "barDir")?.attrs.val === "bar" ? "bar" : "column") : /^(line|area)/.test(plot.name) ? "line" : "pie";
  const themeColor = (index: number) => `#${theme.colors.get(`accent${index % 6 + 1}`) ?? FALLBACK[index % 6]}`;
  let categories: string[] = [];
  const series = all(plot, "ser").map((entry, index) => {
    if (!categories.length) categories = points(child(entry, "cat"));
    const values = points(child(entry, "val")).map((value) => numberOf(value) ?? null);
    const properties = child(entry, "spPr");
    const custom = new Map(all(entry, "dPt").map((point) => [numberOf(child(point, "idx")?.attrs.val), drawingColor(at(point, "spPr", "solidFill"), theme)]));
    return {
      name: points(child(entry, "tx"))[0] ?? child(child(entry, "tx"), "v")?.text ?? "",
      color: drawingColor(child(properties, "solidFill"), theme) ?? drawingColor(at(properties, "ln", "solidFill"), theme) ?? themeColor(index),
      values,
      ...(kind === "pie" || custom.size ? { pointColors: values.map((_, point) => custom.get(point) ?? (kind === "pie" ? themeColor(point) : "")) } : {}),
    };
  }).filter((entry) => entry.values.length > 0);
  if (!series.length) return null;
  const collect = (node: XmlNode | undefined): string => node ? (node.name === "t" ? node.text : node.children.map(collect).join("")) : "";
  const length = Math.max(...series.map((entry) => entry.values.length));
  return {
    kind, series, title: collect(at(chart, "title", "tx")) || undefined,
    stacked: /stacked/i.test(child(plot, "grouping")?.attrs.val ?? ""),
    categories: Array.from({ length }, (_, index) => categories[index] || String(index + 1)),
  };
}
