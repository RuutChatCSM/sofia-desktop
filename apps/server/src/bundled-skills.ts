import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Word, Excel, PowerPoint and PDF: work anyone may ask for, on any computer. */
export const BUNDLED_SKILLS = ["docx-official", "xlsx-official", "pptx-official", "pdf-official"] as const;

/** Beside the packaged server, or in the repository while developing. */
function candidates(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  return [
    process.env.SOFIA_BUNDLED_SKILLS_DIR?.trim() ?? "",
    join(here, "..", "document-skills"),
    join(here, "..", "..", "document-skills"),
    join(here, "..", "..", "..", "document-skills"),
    join(here, "..", "..", "..", ".sofia", "skills"),
  ].filter(Boolean);
}

/** One root per skill, so nothing else beside them is picked up. */
export function bundledSkillRoots(directories: readonly string[] = candidates()): string[] {
  const directory = directories.find((path) => BUNDLED_SKILLS.every((skill) => existsSync(join(path, skill, "SKILL.md"))));
  return directory ? BUNDLED_SKILLS.map((skill) => join(directory, skill)) : [];
}
