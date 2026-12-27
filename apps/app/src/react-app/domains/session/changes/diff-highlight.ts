import { bundledLanguages, codeToTokensWithThemes, type BundledLanguage, type SpecialLanguage } from "shiki";

/**
 * Syntax highlighting for diffs and open files.
 *
 * Reuses the app's existing highlighter (shiki) rather than growing a second one,
 * but tokenises each side of a hunk *as a whole* so multi-line constructs — block
 * comments, template strings, JSX — read correctly, then splits the tokens back
 * into rows for the viewer. Highlighting is progressive: until it resolves the
 * viewer renders the plain text, so the diff is never wrong, only uncoloured.
 */
/** Extensions the highlighter doesn't know by that name, or knows as something else. */
const LANGUAGE_BY_EXTENSION: Record<string, BundledLanguage | SpecialLanguage> = {
  h: "c", cc: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", m: "objective-c", mm: "objective-cpp",
  ru: "ruby", rake: "ruby", gemspec: "ruby", podspec: "ruby", jbuilder: "ruby", builder: "ruby",
  pyi: "python", pyw: "python", ipynb: "json",
  ex: "elixir", exs: "elixir", heex: "elixir", pl: "perl", pm: "perl", sol: "solidity", ml: "ocaml",
  gradle: "groovy", sbt: "scala", kts: "kotlin",
  htm: "html", xhtml: "html", svg: "xml", plist: "xml", xsd: "xml", csproj: "xml", storyboard: "xml", xib: "xml",
  webmanifest: "json", geojson: "json", har: "json", map: "json",
  env: "dotenv", cfg: "ini", properties: "ini", editorconfig: "ini", tfvars: "terraform", conf: "ini",
  bashrc: "bash", zshrc: "bash", profile: "bash", ksh: "bash", patch: "diff",
  txt: "text",
};

/** Files whose name says what they are. */
const LANGUAGE_BY_NAME: Record<string, BundledLanguage> = {
  gemfile: "ruby", rakefile: "ruby", capfile: "ruby", guardfile: "ruby", vagrantfile: "ruby", podfile: "ruby", fastfile: "ruby", brewfile: "ruby", ".irbrc": "ruby", ".pryrc": "ruby",
  dockerfile: "dockerfile", containerfile: "dockerfile", makefile: "makefile", gnumakefile: "makefile", justfile: "just",
  "cmakelists.txt": "cmake", jenkinsfile: "groovy", "nginx.conf": "nginx", codeowners: "codeowners",
  "cargo.lock": "toml", "poetry.lock": "toml", "uv.lock": "toml", pipfile: "toml", "composer.lock": "json", "flake.lock": "json", "yarn.lock": "yaml",
  ".gitconfig": "ini", ".npmrc": "ini", ".babelrc": "json", ".prettierrc": "json", ".eslintrc": "json",
};

const LANGUAGE_BY_INTERPRETER: ReadonlyArray<[RegExp, BundledLanguage]> = [
  [/\b(ba|z|k|da)?sh\b/, "bash"], [/\bfish\b/, "fish"], [/\bruby\b/, "ruby"], [/\bpython/, "python"],
  [/\b(node|bun)\b/, "javascript"], [/\b(deno|tsx|ts-node)\b/, "typescript"], [/\bperl\b/, "perl"], [/\bphp\b/, "php"],
];

function isBundled(name: string): name is BundledLanguage {
  return Object.hasOwn(bundledLanguages, name);
}

/**
 * Shiki language id for a path. A file whose name gives nothing away can still
 * say what runs it on its first line; anything else is plain text, not a guess.
 */
export function languageForPath(path: string, source = ""): BundledLanguage | SpecialLanguage {
  const name = path.toLowerCase().split(/[\\/]/).pop() ?? "";
  if (Object.hasOwn(LANGUAGE_BY_NAME, name)) return LANGUAGE_BY_NAME[name];
  if (/^\.env(\.|$)/.test(name)) return "dotenv";
  if (/^(docker|container)file\./.test(name)) return "dockerfile";
  if (name.includes(".")) {
    const extension = name.split(".").pop() ?? "";
    if (Object.hasOwn(LANGUAGE_BY_EXTENSION, extension)) return LANGUAGE_BY_EXTENSION[extension];
    if (isBundled(extension)) return extension;
  }
  const interpreter = /^#!(.*)/.exec(source)?.[1];
  return (interpreter && LANGUAGE_BY_INTERPRETER.find(([pattern]) => pattern.test(interpreter))?.[1]) || "text";
}

/** The same pair the chat uses. `light-dark()` follows the app's colour scheme, so nothing is redrawn when it changes. */
const THEMES = { light: "github-light", dark: "github-dark" } as const;

/** Longer files stay plain, so opening one never stalls the window. */
export const MAX_COLOURED_LENGTH = 200_000;

export type HighlightedToken = { text: string; color?: string };
/** One line of tokens. */
export type HighlightedLine = HighlightedToken[];

export async function highlightCode(code: string, path: string): Promise<HighlightedLine[]> {
  const plain = (): HighlightedLine[] => code.split("\n").map((line) => [{ text: line }]);
  if (!code) return [];
  try {
    const lang = languageForPath(path, code);
    if (lang === "text") return plain();
    const tokens = await codeToTokensWithThemes(code, { lang, themes: THEMES });
    return tokens.map((line) =>
      line.map(({ content, variants: { light, dark } }) => ({
        text: content,
        ...(light.color && dark.color ? { color: `light-dark(${light.color}, ${dark.color})` } : {}),
      })),
    );
  } catch {
    // An unknown language, or a shiki failure: uncoloured text is still correct.
    return plain();
  }
}

/**
 * One side of a hunk as plain source, in row order: context and deletions for the
 * old side, context and additions for the new. The viewer walks its rows against
 * these in the same order, so a token line always belongs to the line it is drawn
 * beside.
 */
export function hunkSideText(hunk: { lines: ReadonlyArray<{ type: "context" | "add" | "delete"; text: string }> }, side: "old" | "new"): string {
  const rows = hunk.lines.filter((line) => (side === "old" ? line.type !== "add" : line.type !== "delete"));
  return rows.map((line) => line.text).join("\n");
}
