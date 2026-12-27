/**
 * Reading Word and PowerPoint files, which are zip archives of XML.
 *
 * Just enough to show a document as it looks. Everything is turned into plain
 * data and drawn by React, so nothing in a file can run in the app.
 */
import { CFB } from "xlsx";

export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, code: string) => {
    if (code[0] !== "#") return ENTITIES[code] ?? match;
    const point = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
  });
}

const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const localName = (name: string) => name.slice(name.indexOf(":") + 1);

/** Elements lose their prefix; attributes keep theirs, because `id` and `r:id` differ. */
export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  for (const match of source.matchAll(TOKEN)) {
    const parent = stack[stack.length - 1] ?? root;
    const [, cdata, closing, name, attributes, selfClosing, text] = match;
    if (cdata !== undefined) parent.text += cdata;
    else if (text !== undefined) parent.text += decode(text);
    else if (name && closing) {
      if (stack.length > 1) stack.pop();
    } else if (name) {
      const node: XmlNode = { name: localName(name), attrs: {}, children: [], text: "" };
      for (const pair of (attributes ?? "").matchAll(ATTRIBUTE)) node.attrs[pair[1] ?? ""] = decode(pair[2] ?? pair[3] ?? "");
      parent.children.push(node);
      if (!selfClosing) stack.push(node);
    }
  }
  return root;
}

export const child = (node: XmlNode | undefined, name: string) => node?.children.find((entry) => entry.name === name);
export const all = (node: XmlNode | undefined, name: string) => node?.children.filter((entry) => entry.name === name) ?? [];

/** Follow a path of child names. */
export function at(node: XmlNode | undefined, ...path: string[]): XmlNode | undefined {
  return path.reduce<XmlNode | undefined>((current, name) => child(current, name), node);
}

export function find(node: XmlNode | undefined, name: string): XmlNode | undefined {
  if (!node) return undefined;
  for (const entry of node.children) {
    const hit = entry.name === name ? entry : find(entry, name);
    if (hit) return hit;
  }
  return undefined;
}

export function numberOf(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export type OfficePackage = {
  xml: (path: string) => XmlNode | undefined;
  /** What a part's relationship ids point at: a path in the package, or a web address. */
  relations: (path: string) => Map<string, { target: string; type: string; external: boolean }>;
  image: (path: string) => string | undefined;
};

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml",
};

function resolvePath(from: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part) parts.push(part);
  }
  return parts.join("/");
}

export function openPackage(data: ArrayBuffer): OfficePackage {
  const bytes = new Uint8Array(data);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("This file is damaged or protected with a password.");
  const archive = CFB.read(bytes, { type: "array" });
  const files = new Map<string, Uint8Array>();
  archive.FullPaths.forEach((path: string, index: number) => {
    const content = archive.FileIndex[index]?.content;
    if (content) files.set(path.replace(/^[^/]*\//, ""), Uint8Array.from(content));
  });
  const parsed = new Map<string, XmlNode | undefined>();
  const images = new Map<string, string | undefined>();
  const xml = (path: string) => {
    if (!parsed.has(path)) {
      const content = files.get(path);
      parsed.set(path, content ? parseXml(new TextDecoder().decode(content)) : undefined);
    }
    return parsed.get(path);
  };
  return {
    xml,
    relations(path) {
      const slash = path.lastIndexOf("/") + 1;
      const node = child(xml(`${path.slice(0, slash)}_rels/${path.slice(slash)}.rels`), "Relationships");
      return new Map(all(node, "Relationship").map((entry) => {
        const external = entry.attrs.TargetMode === "External";
        const target = entry.attrs.Target ?? "";
        return [entry.attrs.Id ?? "", { target: external ? target : resolvePath(path, target), type: localType(entry.attrs.Type), external }];
      }));
    },
    image(path) {
      if (!images.has(path)) {
        const type = IMAGE_TYPES[path.split(".").pop()?.toLowerCase() ?? ""];
        const content = files.get(path);
        images.set(path, type && content ? `data:${type};base64,${base64(content)}` : undefined);
      }
      return images.get(path);
    },
  };
}

const localType = (type: string | undefined) => type?.split("/").pop() ?? "";

function base64(bytes: Uint8Array): string {
  let text = "";
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(text);
}

/** Only web and mail links leave a document. */
export function safeLink(target: string | undefined): string | undefined {
  return target && /^(https?:|mailto:)/i.test(target) ? target : undefined;
}

export type Theme = { colors: Map<string, string>; major?: string; minor?: string };

export function readTheme(node: XmlNode | undefined): Theme {
  const elements = at(node, "theme", "themeElements");
  const colors = new Map<string, string>();
  for (const entry of child(elements, "clrScheme")?.children ?? []) {
    const color = entry.children[0];
    const hex = color?.name === "sysClr" ? color.attrs.lastClr : color?.attrs.val;
    if (hex && /^[\da-f]{6}$/i.test(hex)) colors.set(entry.name, hex);
  }
  const fonts = child(elements, "fontScheme");
  return {
    colors,
    major: at(fonts, "majorFont", "latin")?.attrs.typeface || undefined,
    minor: at(fonts, "minorFont", "latin")?.attrs.typeface || undefined,
  };
}

const SCHEME_ALIASES: Record<string, string> = { tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2" };
const PRESET_COLORS: Record<string, string> = { black: "000000", white: "FFFFFF", red: "FF0000", green: "008000", blue: "0000FF", yellow: "FFFF00", gray: "808080", grey: "808080" };

/** The CSS colour of a node holding a DrawingML colour (`solidFill`, `gs`, `fontRef`…). */
export function drawingColor(holder: XmlNode | undefined, theme: Theme, placeholder?: string): string | undefined {
  const node = holder?.children.find((entry) => /Clr$/.test(entry.name));
  if (!node) return undefined;
  const value = node.attrs.val ?? "";
  const hex = node.name === "srgbClr" ? value
    : node.name === "sysClr" ? node.attrs.lastClr
      : node.name === "prstClr" ? PRESET_COLORS[value]
        : value === "phClr" ? placeholder : theme.colors.get(SCHEME_ALIASES[value] ?? value);
  if (!hex || !/^[\da-f]{6}$/i.test(hex)) return undefined;
  let rgb = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16));
  let alpha = 1;
  for (const change of node.children) {
    const amount = (numberOf(change.attrs.val) ?? 100_000) / 100_000;
    if (change.name === "alpha") alpha = amount;
    else if (change.name === "shade") rgb = rgb.map((part) => part * amount);
    else if (change.name === "tint") rgb = rgb.map((part) => 255 - (255 - part) * amount);
    else if (change.name === "lumMod" || change.name === "lumOff") rgb = lighten(rgb, change.name === "lumMod" ? amount : 1, change.name === "lumOff" ? amount : 0);
  }
  const [red, green, blue] = rgb.map((part) => Math.round(Math.min(255, Math.max(0, part))));
  return alpha < 1 ? `rgba(${red}, ${green}, ${blue}, ${alpha})` : `rgb(${red}, ${green}, ${blue})`;
}

/** Scale and shift lightness, keeping hue and saturation. */
function lighten(rgb: number[], scale: number, shift: number): number[] {
  const [red = 0, green = 0, blue = 0] = rgb.map((part) => part / 255);
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const light = (high + low) / 2;
  const range = high - low;
  const saturation = range === 0 ? 0 : range / (1 - Math.abs(2 * light - 1));
  const hue = range === 0 ? 0 : high === red ? ((green - blue) / range + 6) % 6 : high === green ? (blue - red) / range + 2 : (red - green) / range + 4;
  const next = Math.min(1, Math.max(0, light * scale + shift));
  const chroma = (1 - Math.abs(2 * next - 1)) * saturation;
  const middle = chroma * (1 - Math.abs((hue % 2) - 1));
  const base = next - chroma / 2;
  const sector = [[chroma, middle, 0], [middle, chroma, 0], [0, chroma, middle], [0, middle, chroma], [middle, 0, chroma], [chroma, 0, middle]][Math.floor(hue) % 6] ?? [0, 0, 0];
  return sector.map((part) => (part + base) * 255);
}
