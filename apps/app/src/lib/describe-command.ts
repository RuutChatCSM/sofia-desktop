/**
 * Say what a long command did, for people who don't read code.
 *
 * Only commands nobody reads at a glance are translated: inline scripts,
 * installs, conversions, and long chains over documents. A short command stays
 * as it is, because it is the clearest description of itself. Nothing here
 * guesses: the words come from file names and calls that are in the command.
 */
type Phrase = { past: string; present: string }

const READABLE_LENGTH = 90
const DOCUMENT = /(?:[\w@%+=:,./~-]|\\ )*[\w)-]\.(?:docx?|xlsx?|xlsm|pptx?|pdf|csv|tsv|od[tsp]|pages|numbers|key|md|txt|png|jpe?g|gif|webp|svg|html?|mp[34]|mov|wav)\b/gi
const TEMPORARY = /^(?:\/private)?\/(?:tmp|var\/folders)\//
const INLINE_SCRIPT = /\b(?:python3?|node|ruby|perl|bun|deno)\b[^\n|&;]*(?:<<-?\s*['"]?\w+|\s-[ce]\s)/
const SCRIPT_FILE = /(?:cat|tee)\s*>+\s*(\S+\.(?:py|[cm]?[jt]s|rb|sh))/
const WRITES = /\.(?:save|to_excel|to_csv|to_pdf|write_(?:text|bytes)|savefig)\(|\bopen\([^)\n]*,\s*['"][wa]|writeFile(?:Sync)?\(|\bDocument\(\)|\bPresentation\(\)|\bWorkbook\(/
const INSTALL = /\b(?:pip3?|uv pip|npm|pnpm|yarn|bun|brew|apt(?:-get)?)\s+(?:install|add|i)\b([^&|;\n]*)/

const phrase = (verb: [string, string], rest: string): Phrase => ({ past: `${verb[0]} ${rest}`, present: `${verb[1]} ${rest}` })

function listed(names: readonly string[]): string {
  const [first, second] = names
  if (names.length === 1) return first ?? ""
  if (names.length === 2) return `${first} and ${second}`
  return `${first}, ${second} and ${names.length - 2} more`
}

/** The person's own files in a command, by name; scratch copies don't count. */
function documents(command: string): string[] {
  const names = new Set<string>()
  for (const [path] of command.matchAll(DOCUMENT)) {
    if (TEMPORARY.test(path) || /^https?:/.test(path) || path.startsWith("%")) continue
    names.add((path.split("/").pop() ?? path).replaceAll("\\ ", " "))
  }
  return [...names]
}

export function describeCommand(command: string): Phrase | null {
  const install = INSTALL.exec(command)
  if (install && !/\n/.test(command.trim())) {
    const packages = (install[1] ?? "").split(/\s+/).filter((word) => /^[@\w][\w@./-]*$/.test(word))
    if (packages.length) return phrase(["Installed", "Installing"], listed(packages))
  }
  const files = documents(command)
  if (/\b(?:soffice|libreoffice)\b/.test(command)) {
    return phrase(["Checked how", "Checking how"], files.length ? `${listed(files)} ${files.length === 1 ? "looks" : "look"}` : "the documents look")
  }
  if (/\bpdfto(?:ppm|cairo)\b/.test(command)) return phrase(["Looked over", "Looking over"], files.length ? listed(files) : "the finished pages")

  const inline = INLINE_SCRIPT.test(command)
  const script = SCRIPT_FILE.exec(command)?.[1]
  if (!inline && !script && command.length <= READABLE_LENGTH && !command.includes("\n")) return null
  if (inline || script) {
    if (files.length) return WRITES.test(command) ? phrase(["Worked on", "Working on"], listed(files)) : phrase(["Read", "Reading"], listed(files))
    if (script && !TEMPORARY.test(script)) return phrase(["Wrote", "Writing"], script.split("/").pop() ?? script)
    return phrase(["Ran", "Running"], "a short script")
  }
  return files.length ? phrase(["Looked through", "Looking through"], listed(files)) : null
}
