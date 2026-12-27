/**
 * Shell integration for the built-in terminal.
 *
 * zsh reads its startup files from ZDOTDIR, so a private directory whose files
 * hand straight over to the user's own is enough to add two hooks: one before a
 * command runs and one when its prompt returns. They print the standard OSC 133
 * marks (plus the command text as OSC 633;E), which the terminal view reads to
 * know what ran, what it printed and whether it failed. Other shells run
 * untouched; the view then simply knows less.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const handOver = (file) => `ZDOTDIR=$SOFIA_USER_ZDOTDIR
[[ -f $ZDOTDIR/${file} ]] && . $ZDOTDIR/${file}
SOFIA_USER_ZDOTDIR=$ZDOTDIR
`;

export const ZSH_FILES = {
  ".zshenv": `SOFIA_ZDOTDIR=$ZDOTDIR
${handOver(".zshenv")}ZDOTDIR=$SOFIA_ZDOTDIR
`,
  ".zprofile": `${handOver(".zprofile")}ZDOTDIR=$SOFIA_ZDOTDIR
`,
  // The user's directory stays in place from here on, so .zlogin and nested
  // shells see exactly what they would without Sofia.
  ".zshrc": `[[ $HISTFILE == $SOFIA_ZDOTDIR/* ]] && HISTFILE=$SOFIA_USER_ZDOTDIR/.zsh_history
${handOver(".zshrc")}unset SOFIA_USER_ZDOTDIR SOFIA_ZDOTDIR
__sofia_precmd() {
  local code=$?
  [[ -n $__sofia_ran ]] && print -n "\\e]133;D;$code\\a"
  __sofia_ran=
  print -n "\\e]133;A\\a"
}
__sofia_preexec() {
  __sofia_ran=1
  print -rn -- $'\\e]633;E;'"\${1//[[:cntrl:]]/ }"$'\\a\\e]133;C\\a'
}
precmd_functions=(__sofia_precmd $precmd_functions)
preexec_functions+=(__sofia_preexec)
`,
};

/** Arguments and environment for one interactive shell. */
export async function terminalShellLaunch({ shellPath, env, directory }) {
  if (process.platform === "win32") return { args: [], env };
  // A login shell: an app opened from the Dock inherits none of the PATH the
  // user's profile sets up.
  const args = ["-l"];
  if (path.basename(shellPath) !== "zsh") return { args, env };
  try {
    await mkdir(directory, { recursive: true });
    await Promise.all(Object.entries(ZSH_FILES).map(([name, text]) => writeFile(path.join(directory, name), text)));
  } catch {
    return { args, env };
  }
  return { args, env: { ...env, ZDOTDIR: directory, SOFIA_USER_ZDOTDIR: env.ZDOTDIR || env.HOME || "" } };
}
