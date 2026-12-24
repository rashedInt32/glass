import type { Elements, EngineInterface, RenderElement } from 'claude-code'

import { renderShot, shotCells } from './chrome'
import type { Palette } from './palette'
import { CONVERTIBLE, hashOf, namedIn, readPath, shotFromPng } from './shot'
import type { Picture, Shot } from './shot'

// Screenshots draw outside tmux only (0.6.0): inside it the engine's text
// body stays, unless CLAUDE_CODE_FORCE_TERMINAL_IMAGES vouches that pictures
// reach the terminal. sluice passes the engine's kitty codes through as they
// are, so pictures draw there (live, 2026-10-28).
// the `screenshots` option (0.7.0): off, every screenshot row keeps the
// engine's text body, in tmux and out; follows /config live. Off unless
// turned on (0.17.1): a devtools run takes a screenshot a step, and drawn
// they buried the turn's result.
/** what decides whether pictures draw, kept by register: `on`, the option */
export const pictures = { on: false, inTmux: false, home: '' }
export const picturesDraw = () => pictures.on && !pictures.inTmux
export const isOn = (v: unknown) => v === true || v === 'true'

// Pictures Claude looked at (0.8.0): MCP screenshots in any format, and
// image files it read. `pictures.home` and the person's recent prompts tell which
// files they fed Claude themselves; those are never drawn back.
// as many prompts as `$.session.messages()` hands back: a picture named
// long ago stays the person's
const PROMPTS_MAX = 4096
// prompt origins no person typed (PromptOrigin)
export const MACHINE_ORIGINS = new Set(['task-notification', 'peer', 'peer-send-message', 'projects-relay', 'coordinator', 'observer', 'observer-activity', 'auto-continuation'])
const READ_PATHS_MAX = 8192

// What tells a Read picture the person fed Claude from one Claude found, per
// load: a reload starts empty and reads the conversation again.
export type PictureMemory = {
  prompts: string[]
  // each Read's file, by its tool_use_id: the ToolResult row carries no
  // input, so the row learns its path here (tool.call, a ToolUse or
  // ToolGroup row, or the conversation)
  readPaths: Map<string, string>
  history: Promise<boolean> | null
  loaded: boolean
}
export const pictureMemory = (): PictureMemory => ({ prompts: [], readPaths: new Map(), history: null, loaded: false })
export function notePrompt(m: PictureMemory, text: string) {
  m.prompts.push(text)
  if (m.prompts.length > PROMPTS_MAX) m.prompts.shift()
}
export function noteRead(m: PictureMemory, id: unknown, input: unknown) {
  const path = readPath(input)
  if (typeof id !== 'string' || path === '') return
  m.readPaths.set(id, path)
  if (m.readPaths.size > READ_PATHS_MAX) m.readPaths.delete(m.readPaths.keys().next().value!)
}
export const isNamed = (m: PictureMemory, path: string) => namedIn(m.prompts, path, pictures.home)
// The conversation so far, read before the first Read picture draws: a
// resumed session's prompts and reads, which no prompt.submit or tool.call
// of this load saw. Every user message counts as named, a task
// notification's too: that only keeps a picture back. When the read fails,
// no Read picture draws, and the next draw reads again. A draw waits on the
// read HISTORY_MS at most: past that its picture keeps the engine's row and
// a later draw finds the read done.
const HISTORY_MS = 2000
export function loadHistory($: EngineInterface, m: PictureMemory): Promise<boolean> {
  if (m.loaded) return Promise.resolve(true)
  m.history ??= Promise.resolve().then(() => $.session.messages()).then(messages => {
    for (const msg of messages) {
      if (msg.role === 'user' && msg.text !== '') notePrompt(m, msg.text)
      for (const u of msg.toolUses) if (u.tool === 'Read') noteRead(m, u.tool_use_id, u.input)
    }
    m.loaded = true
    return true
  }, () => {
    m.history = null
    return false
  })
  // where the clock cannot sleep (the test kit), the draw waits for the read
  const waited = $.clock.sleep(HISTORY_MS).then(() => false, () => new Promise<never>(() => {}))
  return Promise.race([m.history, waited])
}
// whether a Read's picture may draw: its file is known and the person did
// not name it
export async function readDraws($: EngineInterface, m: PictureMemory, path: string | undefined): Promise<boolean> {
  return (await loadHistory($, m)) && path !== undefined && path !== '' && !isNamed(m, path)
}

// A picture's body, or null where the engine's stays.
export async function pictureBody($: EngineInterface, t: Elements['terminal'], p: Palette, pic: Picture, columns: number, rows: number): Promise<RenderElement | null> {
  if (!picturesDraw()) return null
  const shot = await shotFor($, pic)
  return shot ? renderShot(t, p, shot, shotCells(shot, columns, rows)) : null
}

// A PNG draws as it is; any other picture, or one over 2 MiB, is converted
// once to a PNG with macOS `sips` and kept for the session's redraws. Where
// that fails (no sips: Linux) the engine's text row stays. The key is the
// bytes Claude read, never the file's path: a file read twice may hold two
// pictures (a screenshot taken again to the same path).
const converted = new Map<string, Promise<Shot | null>>()
const CONVERTED_MAX = 64
// One conversion at a time: two started together after a reload lost one
// `$.process.run` result, and that row waited on it for good (live,
// 2026-10-28). One that has not finished in CONVERT_MS frees the queue and
// leaves the cache, so the next draw tries again; one that failed stays
// failed (no sips: Linux).
let convertQueue: Promise<unknown> = Promise.resolve()
const CONVERT_MS = 8000
const TIMED_OUT: unique symbol = Symbol('timed out')
export async function shotFor($: EngineInterface, pic: Picture): Promise<Shot | null> {
  if (pic.mime === 'image/png') {
    const shot = shotFromPng(pic.data)
    if (shot) return shot
  }
  if (!CONVERTIBLE.test(pic.mime)) return null
  const key = hashOf(pic.data)
  let job = converted.get(key)
  if (!job) {
    // the budget starts when the job does, not while it waits its turn;
    // where the clock cannot sleep (the test kit), nothing times out
    const run = convertQueue.then(() => Promise.race([
      convertPicture($, pic.data, key).catch(() => null),
      $.clock.sleep(CONVERT_MS).then((): typeof TIMED_OUT => TIMED_OUT, () => new Promise<never>(() => {})),
    ]))
    convertQueue = run.catch(() => undefined)
    job = run.then(shot => {
      if (shot !== TIMED_OUT) return shot
      converted.delete(key)
      return null
    })
    converted.set(key, job)
    if (converted.size > CONVERTED_MAX) converted.delete(converted.keys().next().value!)
  }
  return job
}

// A private folder for converted pictures, made once per load: per user,
// mode 700, owned by this user and not a link; files a day old go.
let shotDirJob: Promise<string | null> | null = null
function shotDir($: EngineInterface): Promise<string | null> {
  shotDirJob ??= $.process.run(['sh', '-c', [
    'base="${TMPDIR:-/tmp}"; base="${base%/}"; d="$base/glass-pictures-$(id -u)"',
    'mkdir -m 700 -p "$d" 2>/dev/null',
    '[ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ] || exit 1',
    'find "$d" -type f -mtime +1 -delete 2>/dev/null; printf "%s" "$d"',
  ].join('\n')]).then(r => (r.exitCode === 0 && r.stdout.startsWith('/') ? r.stdout.trim() : null), () => null)
  return shotDirJob
}

// the most a converted PNG may weigh on disk to draw as bytes
const PNG_BYTES_MAX = 2 * 1024 * 1024
async function convertPicture($: EngineInterface, data: string, name: string): Promise<Shot | null> {
  const dir = await shotDir($)
  if (!dir) return null
  const out = `${dir}/${name}.png`
  // converted before, by this load or an earlier one (a resume, a reload):
  // the name is the bytes' own, so the PNG is the same; read it back
  if (await $.fs.stat(out).then(s => s.kind === 'file' && s.size <= PNG_BYTES_MAX, () => false)) {
    const { base64 } = (await $.fs.read(out, { as: 'bytes' })) as { base64: string }
    const shot = shotFromPng(base64)
    if (shot) return shot
  }
  // Each run writes its own scratch files: a run that timed out keeps going,
  // and its retry, or another session converting the same bytes, must not
  // rewrite the source under its sips (a truncated read draws grey).
  const run = `${dir}/${name}.${Math.random().toString(36).slice(2, 10)}`
  try {
    return await convertRun($, data, `${run}.src`, `${run}.part.png`, out)
  } finally {
    await $.process.run(['rm', '-f', `${run}.src`, `${run}.part.png`]).catch(() => undefined)
  }
}

async function convertRun($: EngineInterface, data: string, input: string, part: string, out: string): Promise<Shot | null> {
  // from the bytes Claude read, never the file on disk, which may have
  // changed since; through stdin, which takes any size (argv stops near 1 MiB)
  const w = await $.process.run(['sh', '-c', 'base64 -D > "$0"', input], { stdin: data })
  if (w.exitCode !== 0) return null
  // the longest side, so every retry shrinks: `-Z` alone would also blow a
  // small picture up
  const g = await $.process.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', input])
  const sides = [...g.stdout.matchAll(/pixel(?:Width|Height): (\d+)/g)].map(m => Number(m[1]))
  if (g.exitCode !== 0 || sides.length !== 2) return null
  const longest = Math.max(...sides)
  // as it is first, then smaller while the PNG weighs over 2 MiB; written
  // under the part name and moved into place once it draws, so a read of
  // `out` (another session's) never sees half a PNG
  for (const scale of [1, 0.75, 0.5, 0.35]) {
    const side = Math.max(1, Math.round(longest * scale))
    const r = await $.process.run(['sips', '-s', 'format', 'png', ...(scale < 1 ? ['-Z', String(side)] : []), input, '--out', part])
    if (r.exitCode !== 0) return null
    // past the limit the bytes cannot draw: shrink without reading them
    const size = await $.fs.stat(part).then(s => s.size, () => Infinity)
    if (size > PNG_BYTES_MAX) continue
    const { base64 } = (await $.fs.read(part, { as: 'bytes' })) as { base64: string }
    const shot = shotFromPng(base64)
    if (!shot) return null
    await $.process.run(['mv', '-f', part, out]).catch(() => undefined)
    return shot
  }
  return null
}
