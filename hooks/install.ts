// Writing a palette's theme file to ~/.claude/themes (0.5.0), apart from
// register.ts so a test can hand it a stand-in engine.
import type { EngineInterface } from 'claude-code'
import { PALETTES } from './palette'
import type { PaletteName } from './palette'
import { configDir } from './paths'
import { grounded, themeFileName, themeFor, themeJson, themeSetting } from './theme'

// Writes a palette's theme to ~/.claude/themes/glass-<palette>.json and
// selects it (0.5.0). The one file glass writes outside its own folder:
// the directory comes from HOME or CLAUDE_CONFIG_DIR, the name from the closed palette list, the
// content is serialised from hex-checked values. An existing entry under
// that name that is not a regular file (a link, a directory) is left alone.
// The owner's own theme files are never touched. Returns the line to show.
// The engine prefixes a command's answer with the plugin's name, so the
// lines carry none. The engine's `theme` row takes only its built-in names
// from a plugin (seen 2.1.296: `takes one of: auto, dark, light, ...`), so
// the select step is tried and, when refused, the answer names the one
// settings.json line that selects a custom theme.
export async function installTheme($: EngineInterface, name: PaletteName, ground: unknown): Promise<string> {
  const home = await $.env.get('HOME')
  if (!home || !home.startsWith('/')) return 'HOME is not set, so no theme was written'
  const config = configDir(home, await $.env.get('CLAUDE_CONFIG_DIR'))
  if (!config) return 'CLAUDE_CONFIG_DIR is not an absolute path, so no theme was written'
  const dir = `${config}/themes`
  const file = themeFileName(name)
  const shown = `${config === `${home}/.claude` ? '~/.claude' : config}/themes/${file}`
  try {
    const hit = (await $.fs.list(dir)).find(x => x.name === file)
    if (hit && (hit.isLink || hit.kind !== 'file')) return `${shown} is not a regular file; nothing written`
  } catch {
    // no themes directory yet: the write creates it
  }
  try {
    await $.fs.write(`${dir}/${file}`, themeJson(themeFor(grounded(PALETTES[name], ground), name)))
  } catch {
    return `could not write ${shown}`
  }
  const setting = themeSetting(name)
  const byHand = `wrote ${shown}. A plugin cannot select a custom theme, so pick glass-${name} in /theme.`
  try {
    const r = await $.config.set({ key: 'theme', value: setting })
    if (r.deny) return byHand
  } catch {
    return byHand
  }
  return `theme glass-${name} on (${shown})`
}
