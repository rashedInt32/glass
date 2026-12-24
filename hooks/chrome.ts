// Turn chrome, following SPEC.md "Turn chrome": the user row with its
// assistant header and dots line, the tool tree, the folded group, event
// rows and the background band. One glyph
// family (glyphs.ts), one ruler (width.ts), one hierarchy rule: bright for
// the live thing, `meta` for the done thing, `faint` for scaffolding,
// saturated color on marks only.
import type { Elements, RenderElement, RenderNode, UiPressArgument } from 'claude-code'

import type { GlassAgent, GlassCall, GlassServerTool, GlassTurn } from '../types'
import { DOTS, G } from './glyphs'
import { codeColor, highlightLine, langOf } from './highlight'
import type { State } from './highlight'
import { paintLine } from './output'
import type { Palette } from './palette'
import { PROSE_MAX, cut, measure } from './render'
import { shellSpans } from './shell'
import { shotBox } from './shot'
import type { Shot } from './shot'
import { THEME } from './theme'
import { cellWidth, clipPath, cutUnits, headBefore, mayCode } from './width'

type Table = Elements['terminal']
type Press = (e: UiPressArgument) => void

// the API bounds a Text string at this many characters
const MAX_TEXT = 10000
// and one drawing at 100000 in all: a prompt stops short of that
const PROMPT_MAX = 80_000

const EDIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit'])
export function isEditTool(name: string): boolean {
  return EDIT_TOOLS.has(name)
}

// `3:31 PM` in the machine's locale
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
export function clockTime(ms: number): string {
  return clock.format(ms)
}

export function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  // an hour on: `2h 05m`, so the clock's seven cells still hold it whole
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

// a tool's wall time: tenths under ten seconds, whole seconds after
export function fmtToolTime(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`
  return fmtDuration(ms)
}

export function fmtTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 10_000) return `${(n / 1000).toFixed(1)}k`
  if (n < 1e6) return `${Math.round(n / 1000)}k`
  return `${(n / 1e6).toFixed(1)}M`
}

// Empryo's rule: three decimals under a cent, two from there
export function fmtCost(usd: number): string {
  if (usd < 0.01) return `$${usd.toFixed(3)}`
  return `$${usd.toFixed(2)}`
}

// a Text string the API accepts: tab and newline are the only controls.
// The cut never splits a surrogate pair.
export function safeText(s: string, max = MAX_TEXT): string {
  const clean = s.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
  if (clean.length <= max) return clean
  let end = max - 1
  const last = clean.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end--
  return clean.slice(0, end) + G.ellipsis
}

// cut to `n` cells with an ellipsis
export function clip(s: string, n: number): string {
  if (cellWidth(s) <= n) return s
  // no room: nothing, not a lone ellipsis a cell past the edge
  if (n <= 0) return ''
  return headBefore(s, G.ellipsis, n) + G.ellipsis
}

// pad or cut to exactly `n` cells
function fit(s: string, n: number): string {
  const c = clip(s, n)
  return c + ' '.repeat(Math.max(0, n - cellWidth(c)))
}

// a path padded or cut to exactly `n` cells, cut in the middle so the file
// name stays: `hooks/...render.ts`, not `hooks/rend...`
function fitPath(s: string, n: number): string {
  const c = clipPath(s, n)
  return c + ' '.repeat(Math.max(0, n - cellWidth(c)))
}

// a row of air above a tree row, with the trunk drawn through it so the
// tree stays one line (the owner wants a blank between runs, 2026-10-03)
// Tree rows sit 2 cells in from each edge (owner's request, 2026-10-03:
// the right column was flush with the terminal's edge), the same 2 the
// prose measure leaves on the right.
const TREE_INSET = 2
function spaced(t: Table, p: Palette, row: RenderElement, air = true): RenderElement {
  return t.Box({ flexDirection: 'column', marginLeft: TREE_INSET, marginRight: TREE_INSET, children: air ? [t.Text({ color: p.faint, children: [G.pipe] }), row] : [row] })
}

// the session's directory: paths under it draw relative (`SPEC.md`, not
// the whole home path); set at session.start, empty draws paths whole
let cwd = ''
export function setCwd(dir: string): void {
  cwd = dir.replace(/\/+$/, '')
}
export function rel(path: string): string {
  return cwd && path.startsWith(cwd + '/') ? path.slice(cwd.length + 1) : path
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : one + 's'}`
const sep = ` ${G.middot} `

// ---- user row ------------------------------------------------------------

// How long the person was away before a prompt, for its rule: `45m later`,
// `3h later`, `2d later`; nothing under half an hour, where the two clock
// times already say it.
const AWAY_MIN_MS = 30 * 60_000
export function fmtAway(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || ms < AWAY_MIN_MS) return ''
  const m = Math.floor(ms / 60_000)
  if (m < 60) return `${m}m later`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h later` : `${Math.floor(h / 24)}d later`
}

export type TurnView = {
  turnId: string
  calls: GlassCall[]
  /** the finished turn, once it is */
  done: GlassTurn | null
}

export type UserRow = {
  text: string
  submittedAt: number | null
  /** when the turn for this prompt began; the assistant header follows once known */
  startedAt: number | null
  turn: TurnView | null
  columns: number
  /** ms from the last turn's end to this prompt; the rule names a long gap */
  awayMs?: number | null
  /** 0.5.0, gated on the live press retest: the turn's tree is folded */
  folded?: boolean
  /** a press folds or unfolds this turn's tree; none, no chevron */
  onFold?: Press | null
  /** a press copies the turn's answer; none, no Copy */
  onCopy?: Press | null
}

// the dots: one per call in call order, a space between every two; a dot in `ok` green once done, sized by its time
// (dotOf), a cross in `err` red when failed, hollow while running. Past
// DOTS_MAX calls the first DOTS_SHOWN draw and `+N` in `faint` stands for
// the rest, so the summary after them is never pushed off the row (45
// calls filled 80 columns with dots, 2026-10-06); the summary keeps every
// count, failures included.
const DOTS_MAX = 16
// A finished call's dot is as large as its time, so the line reads as the
// turn's timeline and the slow call stands out: small under a second,
// medium under five, large past that. A time not known takes the medium.
const DOT_STEPS = [1000, 5000]
function dotOf(ms: number | null): number {
  if (ms === null) return 1
  const i = DOT_STEPS.findIndex(step => ms < step)
  return i < 0 ? DOT_STEPS.length : i
}
const DOTS_SHOWN = 12
function dots(t: Table, p: Palette, calls: GlassCall[]): RenderNode[] {
  const out: RenderNode[] = []
  let prev: string | null = null
  const shown = calls.length > DOTS_MAX ? calls.slice(0, DOTS_SHOWN) : calls
  for (const c of shown) {
    // one cell between every mark: two large dots of one tool sat touching
    // and read as one overlapped shape (live 2026-12-13). Before 0.26.3 the
    // space stood between tools alone
    if (prev !== null) out.push(t.Text({ children: [' '] }))
    prev = c.tool
    const mark = c.status === 'running' ? G.hollow : c.status === 'failed' ? G.cross : DOTS[dotOf(c.ms)]!
    // a call as slow as SLOW_MS takes warn here as its tree row's time does
    const color = c.status === 'failed' ? p.err : c.status === 'ok' ? ((c.ms ?? 0) >= SLOW_MS ? p.warn : p.ok) : p.meta
    // the dot and its tree row light together under the pointer
    out.push(t.Text({ color, hover: { scope: callScope(c.id), backgroundColor: p.rowHover }, children: [mark] }))
  }
  if (shown.length < calls.length) out.push(t.Text({ color: p.faint, children: [` +${calls.length - shown.length}`] }))
  return out
}

// `Bash x3 . Read x2`: the tools in first-seen order with their counts
function toolCounts(calls: GlassCall[]): string {
  const counts = new Map<string, number>()
  for (const c of calls) counts.set(c.tool, (counts.get(c.tool) ?? 0) + 1)
  return [...counts].map(([tool, n]) => (n > 1 ? `${toolText(tool)} ${G.times}${n}` : toolText(tool))).join(sep)
}

// ---- tool names ----------------------------------------------------------

// MCP tools arrive as `mcp__<server>__<tool>`: the label drops `mcp__` and
// splits the rest, the server drawn once in `faint` before the name. Servers
// lose the prefixes Claude Code adds (`plugin_<plugin>_`, `claude_ai_`) and
// a trailing `_MCP`, and read in kebab case; a name's underscore runs fold
// to one, or to spaces under NAME_SPACES (owner's request, 2026-10-07:
// `mcp__figma__get_design_context` read as rules, not a name). The server
// was `meta` first, which read lighter than the faint subject on water.
const NAME_SPACES = false
export type ToolLabel = { server: string | null; name: string }
export function toolLabel(tool: string): ToolLabel {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool)
  if (!m) return { server: null, name: tool.replace(/_+/g, '_') }
  const server = m[1]!.replace(/^plugin_[^_]+_(?=.)/, '').replace(/^claude_ai_(?=.)/, '').replace(/(?<=.)_mcp$/i, '')
  const name = NAME_SPACES ? m[2]!.replace(/_+/g, ' ').trim() : m[2]!.replace(/_+/g, '_')
  return { server: server.toLowerCase().replace(/_+/g, '-'), name: name || m[2]! }
}
export function toolText(tool: string): string {
  const l = toolLabel(tool)
  return l.server ? `${l.server} ${l.name}` : l.name
}
function toolNodes(t: Table, p: Palette, tool: string, bold: boolean): RenderNode[] {
  const l = toolLabel(tool)
  const name = t.Text({ color: p.tool, ...(bold ? { weight: 'semibold' as const } : {}), children: [l.name] })
  return l.server ? [t.Text({ color: p.faint, children: [l.server + ' '] }), name] : [name]
}

// `<diamond> You . 01:11 PM`, the prompt under it at the measure, then after
// one blank row the assistant header `<fisheye> Claude . 01:14 PM` and the
// dots line: the one place a header can sit above both the tool rows and
// the reply, since the engine fixes the row order. Folded, the dots line
// reads the tool counts while the turn runs and the totals once it is
// done.
export function renderUserRow(t: Table, p: Palette, r: UserRow): RenderElement {
  const m = measure(r.columns)
  const away = fmtAway(r.awayMs)
  const stamp = (r.submittedAt === null ? '' : sep + clockTime(r.submittedAt)) + (away ? sep + away : '')
  const rows: RenderElement[] = [
    // a turn separator: one blank row, a faint rule the measure wide, one
    // more blank row, so a new prompt stands apart from the reply above
    // (owner's request, 2026-10-03)
    // the turn boundary is one titled rule: `<diamond> You . 3:20 PM ---`
    // to the measure, a blank row above it (proposal 7, 2026-10-04: it
    // replaces a bare rule with a blank row each side, two rows saved)
    t.Box({
      marginTop: 1,
      children: [
        t.Text({
          wrap: 'truncate-end',
          children: [
            // name and glyph in one color: a neutral bold name was tried
            // and the owner wanted the color back (2026-10-11)
            t.Text({ color: p.accentUser, weight: 'semibold', children: [G.diamond + ' You'] }),
            // the time, then the gap since the last turn when it is a long one
            ...(stamp ? [t.Text({ color: p.meta, children: [stamp] })] : []),
            t.Text({ color: p.faint, children: [' ' + G.rule.repeat(Math.max(1, m - cellWidth(G.diamond + ' You' + stamp) - 1))] }),
          ],
        }),
      ],
    }),
    // the prompt is prose: it stops at the reply's readable line
    t.Box({ marginLeft: 2, width: Math.min(m, PROSE_MAX), children: [t.Text({ wrap: 'wrap', children: cut(safeText(r.text, PROMPT_MAX)) })] }),
  ]
  if (r.startedAt !== null) {
    rows.push(
      t.Box({
        marginTop: 1,
        children: [
          t.Text({
            children: [
              t.Text({ color: p.accent, weight: 'semibold', children: [G.fisheye + ' Claude'] }),
              t.Text({ color: p.meta, children: [sep + clockTime(r.startedAt)] }),
            ],
          }),
        ],
      }),
    )
  }
  const v = r.turn
  if (v && v.calls.length > 0) rows.push(renderDotsLine(t, p, v, r))
  return t.Box({ flexDirection: 'column', children: rows })
}

// The dots line: the turn's calls as dots, then its summary, then the
// chevron and Copy when a handler is given. Drawn under the assistant
// header, or on the main screen in the row that ends the turn (0.23.0).
function renderDotsLine(t: Table, p: Palette, v: TurnView, r: Pick<UserRow, 'folded' | 'onFold' | 'onCopy'>): RenderElement {
  const summary: RenderNode[] = []
  if (v.done) {
    summary.push(plural(v.done.tools, 'action'))
    if (v.done.edits > 0) summary.push(sep + plural(v.done.edits, 'edit'))
    if (v.done.failed > 0) summary.push(sep, t.Text({ color: p.err, children: [`${v.done.failed} failed`] }))
    // the turn's totals, last, so a narrow row cuts them before the counts:
    // its wall time, the tokens it added (input not read from cache, plus
    // output) and what it cost. The record kept all three since 0.5.0 and
    // nothing drew them.
    const fresh = Math.max(0, v.done.inTokens - v.done.cacheTokens) + v.done.outTokens
    if (v.done.durationMs >= 1000) summary.push(sep + fmtDuration(v.done.durationMs))
    if (fresh > 0) summary.push(sep + fmtTokens(fresh) + ' tokens')
    if (v.done.costUsd !== null && v.done.costUsd > 0) summary.push(sep + fmtCost(v.done.costUsd))
  } else {
    summary.push(toolCounts(v.calls))
    const failed = v.calls.filter(c => c.status === 'failed').length
    if (failed > 0) summary.push(sep, t.Text({ color: p.err, children: [`${failed} failed`] }))
  }
  // dots as sibling Texts, so each can light its row (a Text nested in a
  // Text follows its hover group but cannot heat it)
  const left = t.Box({
    flexDirection: 'row',
    flexShrink: 1,
    children: [...dots(t, p, v.calls), t.Text({ children: ['  '] }), t.Box({ flexShrink: 1, children: [t.Text({ wrap: 'truncate-end', color: v.done ? p.meta : p.bold, children: summary })] })],
  })
  // 0.5.0: the chevron and Copy return as plain Buttons at the right end,
  // gated on the live press retest (the 0.2 and 0.3 Buttons never
  // received a press; 2.1.288 fixed button routing). /fold and /unfold
  // stay the keyboard route. Label only: no children, so the tree
  // validates on engines before 2.1.295.
  const controls: RenderNode[] = []
  if (r.onFold) controls.push(t.Button({ key: `fold:${v.turnId}`, label: r.folded ? G.right : G.down, plain: true, dimColor: true, hover: { backgroundColor: p.rowHover }, onPress: r.onFold }))
  if (r.onCopy && v.done) controls.push(...(controls.length ? ['  '] : []), t.Button({ key: `copy:${v.turnId}`, label: G.copy + ' Copy', plain: true, dimColor: true, hover: { backgroundColor: p.rowHover }, onPress: r.onCopy }))
  return t.Box({
    key: `dots:${v.turnId}`,
    flexDirection: 'row',
    marginLeft: 2,
    // the same right inset as the tree rows, so the buttons end where
    // the durations end
    marginRight: TREE_INSET,
    justifyContent: 'space-between',
    hover: { backgroundColor: p.rowHover },
    children: [
      t.Box({ flexDirection: 'row', flexShrink: 1, children: [left] }),
      ...(controls.length ? [t.Box({ flexDirection: 'row', flexShrink: 0, marginLeft: 2, children: controls })] : []),
    ],
  })
}

/**
 * The row that ends a turn on the main screen (0.23.0): one blank row, then
 * the dots line with the done summary. Under Claude Code's main-screen
 * renderer a change to a row already in scrollback reprints the whole turn,
 * so the dots line leaves the user row there and draws here, once, when the
 * turn ends. No chevron or Copy: the main screen turns no mouse mode on, so
 * a Button there is never pressed. The row is always two rows tall, a turn
 * without tools or not yet known included: it takes the place of the
 * spinner's two rows, and a frame that shrinks across the screen's bottom
 * edge reprints what is above it.
 */
export function renderTurnEnd(t: Table, p: Palette, v: TurnView | null): RenderElement {
  const line = v && v.done && v.calls.length > 0 ? renderDotsLine(t, p, v, {}) : t.Text({ children: [' '] })
  return t.Box({ flexDirection: 'column', marginTop: 1, children: [line] })
}

// ---- tool tree -----------------------------------------------------------

export type TreeRow = {
  tool_use_id: string
  tool: string
  input: unknown
  isRunning: boolean
  isErrored: boolean
  isInterrupted: boolean
  output?: unknown
}

// no `last`: knowing a turn's last call needs a subscription to the turn,
// so every row draws the tee and the trunk runs on (0.3.10)
export type TreeOptions = {
  /** wall time once known */
  durationMs: number | null
  /** a trunk row above; false inside a run of the same tool (2026-10-04) */
  air?: boolean
  /** while running: the clock's first cells (clockCells); a ticker blits the rest */
  clock?: string
  /** the `file:` link the row's path opens beside the chat (0.24.0); absent, plain */
  fileHref?: string
}

function str(args: Record<string, unknown>, k: string): string | null {
  return typeof args[k] === 'string' ? (args[k] as string) : null
}

// the subject of a row: a Bash command tokenized, live or done (the owner
// liked the colors on the done row, 2026-10-05); other subjects step down
// to faint once done
function subjectNodes(t: Table, p: Palette, tool: string, input: unknown, live: boolean, fileHref?: string): RenderNode[] {
  const args = (input ?? {}) as Record<string, unknown>
  const out: RenderNode[] = []
  const command = tool === 'Bash' ? str(args, 'command') : null
  if (command) {
    const text = safeText(command.replace(/\s*\n\s*/g, ' '), 400)
    const spans = shellSpans(text, true) ?? [{ text, kind: 'plain' as const }]
    for (const s of spans) out.push(s.kind === 'plain' ? s.text : t.Text({ color: p[s.kind], children: [s.text] }))
    return out
  }
  const path = str(args, 'file_path') ?? str(args, 'path') ?? str(args, 'notebook_path')
  const url = str(args, 'url')
  const other = str(args, 'pattern') ?? str(args, 'query') ?? str(args, 'description') ?? str(args, 'skill') ?? str(args, 'prompt') ?? str(args, 'command')
  // a done row steps everything after the name down to faint, paths included
  if (other && !path) out.push(t.Text({ ...(live ? {} : { color: p.faint }), children: [safeText(other.replace(/\s*\n\s*/g, ' '), 200)] }))
  if (path) {
    const drawn = t.Text({ color: live ? p.path : p.faint, children: [safeText(rel(path), 400)] })
    out.push(fileHref ? t.Link({ href: fileHref, children: [drawn] }) : drawn)
  }
  if (url) out.push(t.Text({ color: live ? p.url : p.faint, underline: live, children: [safeText(url, 400)] }))
  if (other && path) out.push(t.Text({ color: live ? p.meta : p.faint, children: [sep + safeText(other.replace(/\s*\n\s*/g, ' '), 200)] }))
  return out
}

// lines a Bash result holds, for the `. N lines` tail of a done row
function outputLines(output: unknown): number | null {
  if (!output || typeof output !== 'object') return null
  const o = output as { stdout?: unknown; stderr?: unknown }
  const text = [o.stdout, o.stderr].filter((s): s is string => typeof s === 'string' && s.trim() !== '').join('\n').replace(/\s+$/, '')
  return text === '' ? 0 : text.split('\n').length
}

// The connector and mark that open a tree row, in a box that never shrinks.
// A Text in a row shrinks with its siblings: when the subject overflows, the
// row squeezed the two-cell `o ` mark to one cell and the gap after it went
// (`oBash  cat > ...`, seen 2026-10-05). Only the subject truncates now.
function rowHead(t: Table, ...cells: RenderElement[]): RenderElement {
  return t.Box({ flexDirection: 'row', flexShrink: 0, children: cells })
}

// a done call this slow shows its time in `warn`: in a column of faint
// times, the one that cost the turn its minute reads at a glance
const SLOW_MS = 30_000

// `|- v Bash  git log --oneline . 3 lines                        0.8s`
// Connector `faint`, mark in its status color, the name in `tool` (bold
// while live), the subject truncating (ctrl+o has the whole call), the
// time at the right, in `warn` once slow. The row lights under the pointer.
export function renderTreeRow(t: Table, p: Palette, row: TreeRow, o: TreeOptions): RenderElement {
  const live = row.isRunning
  const failed = row.isErrored || row.isInterrupted
  const mark = live ? G.hollow : failed ? G.cross : G.tick
  // the tick in `ok`: a meta tick was tried and the owner wanted the green
  // back (2026-10-11)
  const markColor = live ? p.meta : failed ? p.err : p.ok
  const subject = subjectNodes(t, p, row.tool, row.input, live, o.fileHref)
  const tail: RenderNode[] = []
  if (!live && row.tool === 'Bash') {
    // the count only once the body folds: a three-line body is its own count
    const n = outputLines(row.output)
    if (n !== null && n > MAX_PAINTED_LINES) tail.push(t.Text({ color: p.faint, children: [sep + plural(n, 'line')] }))
  }
  // under a tenth of a second the time says nothing (`0.0s`): none
  const right = o.durationMs === null || o.durationMs < 100 ? '' : fmtToolTime(o.durationMs)
  return spaced(t, p, t.Box({
    key: `row:${row.tool_use_id}`,
    flexDirection: 'row',
    hover: { scope: callScope(row.tool_use_id), backgroundColor: p.rowHover },
    children: [
      rowHead(t, t.Text({ color: p.faint, children: [G.tee + G.rule + ' '] }), t.Text({ color: markColor, children: [mark + ' '] })),
      t.Box({
        flexGrow: 1,
        flexShrink: 1,
        children: [
          t.Text({
            wrap: 'truncate-end',
            children: [...toolNodes(t, p, row.tool, live), ...(subject.length ? ['  ', ...subject] : []), ...tail],
          }),
        ],
      }),
      ...(live && o.clock && 'Raster' in t
        ? [t.Box({ flexShrink: 0, marginLeft: 2, children: [t.Raster({ key: 'clock', columns: CLOCK_CELLS, rows: 1, cells: o.clock })] })]
        : right
          ? [t.Box({ flexShrink: 0, marginLeft: 2, children: [t.Text({ color: live ? p.meta : (o.durationMs ?? 0) >= SLOW_MS ? p.warn : p.faint, children: [right] })] })]
          : []),
    ],
  }), o.air ?? true)
}

// A tool the API ran inside the request (the advisor): no tool.call, no
// engine row, so the turn's record draws these after the reply (0.5.0).
// `|- v advisor  ran by the API                                   4.2s`
// Connector faint, the mark in meta (the engine ran nothing, so not ok's
// done), the name in `tool`, the note faint, the duration faint as on every
// finished row; none without an end time. Each row keeps its air row above.
export function renderServerToolRows(t: Table, p: Palette, tools: ReadonlyArray<GlassServerTool>): RenderElement {
  const rows = tools.map(s => {
    const right = s.endedAt === undefined || s.endedAt - s.startedAt < 100 ? '' : fmtToolTime(s.endedAt - s.startedAt)
    return spaced(t, p, t.Box({
      key: `server:${s.id}`,
      flexDirection: 'row',
      hover: { backgroundColor: p.rowHover },
      children: [
        rowHead(t, t.Text({ color: p.faint, children: [G.tee + G.rule + ' '] }), t.Text({ color: p.meta, children: [G.tick + ' '] })),
        t.Box({
          flexGrow: 1,
          flexShrink: 1,
          children: [t.Text({ wrap: 'truncate-end', children: [...toolNodes(t, p, safeText(s.name, 60), false), '  ', t.Text({ color: p.faint, children: ['ran by the API'] })] })],
        }),
        ...(right ? [t.Box({ flexShrink: 0, marginLeft: 2, children: [t.Text({ color: p.faint, children: [right] })] })] : []),
      ],
    }))
  })
  return t.Box({ flexDirection: 'column', children: rows })
}

// cells a body row leaves for the trunk column before its content
const TRUNK = 3
// painted output lines under a Bash row before the rest folds to a count
export const MAX_PAINTED_LINES = 3

// A body row under a tree row: the trunk down its left, `h` rows tall,
// the content indented under the row's mark.
function trunked(t: Table, p: Palette, h: number, content: RenderNode[]): RenderElement {
  return t.Box({
    flexDirection: 'row',
    marginLeft: TREE_INSET,
    marginRight: TREE_INSET,
    children: [
      t.Box({ width: TRUNK, flexShrink: 0, children: [t.Text({ color: p.faint, children: [Array(Math.max(1, h)).fill(G.pipe).join('\n')] })] }),
      t.Box({ flexGrow: 1, flexShrink: 1, flexDirection: 'column', children: content }),
    ],
  })
}

// characters of one output line kept: more than any terminal row shows
const OUTPUT_LINE_MAX = 1000

// a line as a terminal leaves it: a carriage return (a progress bar's
// `50%\r100%`) starts the line over, so only the last pass shows
function overstruck(line: string): string {
  const s = line.replace(/\r+$/, '')
  return s.slice(s.lastIndexOf('\r') + 1)
}

export type OutputOptions = {
  columns: number
  /** lines past this fold to a `faint` count */
  maxLines: number
}

// The engine's Bash result body, redrawn so the output can be painted (the
// engine strips escape codes from a rewritten result, so colors have to be
// Text) and so the trunk runs through it: one trunked row per line, the
// middle folded to `+N lines`. (The dentistry-symbol connector and the engine's own
// collapsed body for long output were the first design; both broke the
// tree's line, owner's request 2026-10-03.)
export function renderToolOutput(t: Table, p: Palette, lines: string[], o: OutputOptions = { columns: 80, maxLines: lines.length }): RenderElement {
  // past the limit the body folds around its last line: the first lines,
  // the count, then the line a run ends on, which for a test or a build is
  // the verdict (the first three lines alone hid it). Same rows, same count.
  const folds = lines.length > o.maxLines
  const head = folds ? lines.slice(0, Math.max(1, o.maxLines - 1)) : lines
  const tail = folds && o.maxLines >= 2 ? lines.slice(-1) : []
  // one row per output line, clipped: a long line no longer doubles the
  // body's height, and ctrl+o has the whole output (2026-10-04)
  // each line made a string the API takes: no control characters (a `\b`
  // or a bell refused the whole tree) and cut well past any terminal's
  // width, since the row clips anyway (a minified JSON line ran 16000)
  const row = (line: string) =>
    trunked(t, p, 1, [
      t.Text({
        wrap: 'truncate-end',
        children: paintLine(safeText(overstruck(line), OUTPUT_LINE_MAX)).map(s => (s.color ? t.Text({ color: p[s.color], children: [s.text] }) : t.Text({ color: p.meta, children: [s.text] }))),
      }),
    ])
  const rest = lines.length - head.length - tail.length
  const rows = [...head.map(row), ...(rest > 0 ? [trunked(t, p, 1, [t.Text({ color: p.faint, children: [G.ellipsis + ` +${plural(rest, 'line')}`] })])] : []), ...tail.map(row)]
  return t.Box({ flexDirection: 'column', children: rows })
}

// ---- an Edit's diff ------------------------------------------------------

export type Hunk = { oldStart: number; newStart: number; lines: string[] }

export type DiffOptions = {
  /** the file's path, for the highlighter's language */
  path: string
  /** the terminal's width */
  columns: number
  /** `Created` or `Deleted` before the path in the title; absent for an update */
  verb?: string
}

// rows a diff body draws before folding the rest into a count
const MAX_DIFF_ROWS = 200
const DIFF_MIN = 60

// the line a tool row's link opens at: a Read's offset, an Edit's first
// changed line (its patch's first hunk, past the context above the change)
export function toolLine(args: Record<string, unknown>, output: unknown): number | null {
  if (typeof args.offset === 'number' && args.offset > 1) return Math.floor(args.offset)
  const patch = (output as { structuredPatch?: unknown } | undefined)?.structuredPatch
  const h = Array.isArray(patch) ? (patch[0] as Partial<Hunk> | undefined) : undefined
  if (!h || typeof h.newStart !== 'number' || !Array.isArray(h.lines)) return null
  const lead = h.lines.findIndex(l => typeof l === 'string' && (l.startsWith('+') || l.startsWith('-')))
  return h.newStart + Math.max(0, lead)
}

// An Edit's `structuredPatch` as glass draws it, in place of the engine's
// own diff panel (owner's request, 2026-10-03, after Empryo's card): a
// rounded `faint` frame on the trunk column, sized to the hunks, one number column (the new
// number on a kept or added line, the old on a removed one) in `faint`,
// `+` in `ok` on an `addBg` row, `-` in `err` on a `delBg` row, the code
// painted by glass's highlighter, an ellipsis row between hunks.
export function renderDiff(t: Table, p: Palette, hunks: ReadonlyArray<Hunk>, o: DiffOptions): RenderElement {
  const lang = langOf(o.path)
  const last = Math.max(1, ...hunks.flatMap(h => [h.oldStart + h.lines.length, h.newStart + h.lines.length]))
  const digits = String(last).length
  type Piece = { text: string; color?: string }
  type Line = { kind: 'add' | 'del' | 'ctx' | 'note'; num: number | null; pieces: Piece[] }
  const lines: Line[] = []
  let widest = 0
  let total = 0
  let hidden = 0
  let add = 0
  let del = 0
  hunks.forEach((h, i) => {
    const state: State = { inBlock: false }
    // one context line before the first change and one after the last;
    // context between changes stays, and the numbers keep counting
    const changed = h.lines.map((l, k) => (l[0] === '+' || l[0] === '-' ? k : -1)).filter(k => k >= 0)
    const lo = changed.length ? changed[0]! - 1 : -Infinity
    const hi = changed.length ? changed[changed.length - 1]! + 1 : Infinity
    let k = -1
    if (i > 0 && total < MAX_DIFF_ROWS) lines.push({ kind: 'note', num: null, pieces: [{ text: G.ellipsis, color: p.faint }] })
    let old = h.oldStart
    let cur = h.newStart
    for (const raw of h.lines) {
      k++
      const head = raw[0]
      const kind = head === '+' ? 'add' : head === '-' ? 'del' : head === '\\' ? 'note' : 'ctx'
      const num = kind === 'del' ? old : cur
      if (kind === 'ctx' || kind === 'del') old++
      if (kind === 'ctx' || kind === 'add') cur++
      if (kind === 'add') add++
      if (kind === 'del') del++
      if (kind === 'ctx' && (k < lo || k > hi)) continue
      total++
      if (total > MAX_DIFF_ROWS) {
        hidden++
        continue
      }
      // tabs expand here: the engine and the terminal disagree on a tab's width
      const body = safeText(raw.slice(1), 2000).replace(/\t/g, '    ')
      widest = Math.max(widest, cellWidth(body))
      if (kind === 'note') {
        lines.push({ kind, num: null, pieces: [{ text: body, color: p.faint }] })
        continue
      }
      const pieces = highlightLine(body, lang, state).map(s => (s.kind === 'plain' ? { text: s.text } : { text: s.text, color: codeColor(p, s.kind) }))
      lines.push({ kind, num, pieces })
    }
  })
  if (hidden > 0) lines.push({ kind: 'note', num: null, pieces: [{ text: G.ellipsis + ` +${plural(hidden, 'line')}`, color: p.faint }] })

  const name = safeText(rel(o.path), 400)
  const counts = (add > 0 ? ` +${add}` : '') + (del > 0 ? ` -${del}` : '')
  const verb = o.verb ? o.verb + ' ' : ''
  const cap = Math.max(20, o.columns - 2 * TREE_INSET)
  const width = Math.min(cap, Math.max(DIFF_MIN, widest + digits + 3 + 4, cellWidth(verb + name + counts) + 8))
  // inside the frame: a border and a padding cell each side
  const inner = width - 4
  const gutter = digits + 3
  const room = Math.max(1, inner - gutter)

  // The frame is drawn by glass, row by row, so the file can sit in the top
  // border, `SPEC.md +1 -1` between the arcs (owner's pick, 2026-10-03; an absolute
  // title over a Box border is clipped by the engine). glass breaks every
  // code line at the room itself, so the engine never wraps inside the card
  // and each row carries its own two edges: no glyph column guesses a height.
  const edge = (s: string) => t.Text({ color: p.faint, children: [s] })
  const out: RenderElement[] = []
  const fixed = 3 + cellWidth(verb + counts) + 3
  const shown = o.path ? clipPath(name, Math.max(4, width - fixed)) : ''
  const titleW = o.path ? cellWidth(verb + shown + counts) + 1 : 0
  out.push(
    t.Text({
      children: [
        edge(G.arcTL + G.rule + (o.path ? ' ' : '')),
        ...(o.path
          ? [
              ...(verb ? [t.Text({ color: p.meta, children: [verb] })] : []),
              t.Text({ color: p.path, children: [shown] }),
              ...(add > 0 ? [' ', t.Text({ color: THEME.success, children: [`+${add}`] })] : []),
              ...(del > 0 ? [' ', t.Text({ color: THEME.error, children: [`-${del}`] })] : []),
              ' ',
            ]
          : []),
        edge(G.rule.repeat(Math.max(1, width - 3 - (o.path ? 1 : 0) - titleW)) + G.arcTR),
      ],
    }),
  )
  for (const l of lines) {
    // 0.5.0: the tints are the active theme's diff slots, so the card
    // matches the engine's own diff panels; 0.5.3: the marks take the
    // theme's success and error (the diff*Word slots are the engine's
    // word-level backgrounds, not text colors). A glass theme sets these to
    // the palette's addBg, delBg, ok and err.
    const bg = l.kind === 'add' ? THEME.diffAdded : l.kind === 'del' ? THEME.diffRemoved : undefined
    const mark = l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '
    const markColor = l.kind === 'add' ? THEME.success : l.kind === 'del' ? THEME.error : p.faint
    chunk(l.pieces, room).forEach((part, n) => {
      const used = part.reduce((w, x) => w + cellWidth(x.text), 0)
      const head: RenderNode[] =
        n === 0 && l.num !== null
          ? [t.Text({ color: bg ? p.meta : p.faint, children: [String(l.num).padStart(digits) + ' '] }), t.Text({ color: markColor, children: [mark + ' '] })]
          : [' '.repeat(gutter)]
      out.push(
        t.Box({
          flexDirection: 'row',
          children: [
            edge(G.pipe + ' '),
            t.Box({
              width: inner,
              flexShrink: 0,
              ...(bg ? { backgroundColor: bg } : {}),
              children: [
                t.Text({
                  wrap: 'truncate-end',
                  children: [...head, ...part.map(x => (x.color ? t.Text({ color: x.color, children: [x.text] }) : x.text)), ' '.repeat(Math.max(0, room - used))],
                }),
              ],
            }),
            edge(' ' + G.pipe),
          ],
        }),
      )
    })
  }
  out.push(edge(G.arcBL + G.rule.repeat(width - 2) + G.arcBR))
  // the card sits on the trunk column: its left edge is the trunk
  return t.Box({ marginLeft: TREE_INSET, marginRight: TREE_INSET, width, flexDirection: 'column', children: out })
}

// colored pieces cut into rows of at most `w` cells, by the engine's ruler
function chunk(pieces: ReadonlyArray<{ text: string; color?: string }>, w: number): { text: string; color?: string }[][] {
  const rows: { text: string; color?: string }[][] = [[]]
  let used = 0
  for (const piece of pieces) {
    let buf = ''
    // where the engine may draw a hidden character as its code, what a
    // piece takes depends on what stands before it (0.26.8): measured alone
    // a selector or a joiner was eight cells, and a line that fit its card
    // wrapped early
    const coded = mayCode(piece.text)
    for (const ch of cutUnits(piece.text)) {
      let cw = coded ? cellWidth(buf + ch) - cellWidth(buf) : cellWidth(ch)
      if (used + cw > w && used > 0) {
        if (buf) rows[rows.length - 1]!.push({ ...piece, text: buf })
        rows.push([])
        buf = ''
        used = 0
        // it opens a row now: what stood before it stays on the row above
        if (coded) cw = cellWidth(ch)
      }
      buf += ch
      used += cw
    }
    if (buf) rows[rows.length - 1]!.push({ ...piece, text: buf })
  }
  return rows
}

// ---- a Bash result that changed files ------------------------------------

export type ChangedFile = { filePath: string; hunks: Hunk[]; created?: true; deleted?: true }

export type BashResultOptions = {
  /** the painted body shows this many lines before folding the rest */
  maxLines: number
  moreFiles: number
  columns: number
}

// A Bash result whose command rewrote files: the output body as the
// standalone one draws (folded past `maxLines` to a `faint` count), then
// per file, after one trunked row of air, a header `Updated <path> +a -b` and the
// same rounded diff card an Edit gets (owner's request, 2026-10-03: the
// engine's own panel for these was the one pink thing left).
export function renderBashResult(t: Table, p: Palette, lines: string[], files: ReadonlyArray<ChangedFile>, o: BashResultOptions): RenderElement {
  const rows: RenderElement[] = []
  const air = () => trunked(t, p, 1, [t.Text({ children: [''] })])
  if (lines.length > 0) rows.push(renderToolOutput(t, p, lines, { columns: o.columns, maxLines: o.maxLines }))
  for (const f of files) {
    const verb = f.created ? 'Created' : f.deleted ? 'Deleted' : undefined
    rows.push(air())
    // the card's top border names the file; a change with no hunks keeps a header line
    if (f.hunks.length > 0) {
      rows.push(renderDiff(t, p, f.hunks, { path: f.filePath, columns: o.columns, ...(verb ? { verb } : {}) }))
      continue
    }
    rows.push(
      trunked(t, p, 1, [
        t.Text({
          wrap: 'truncate-end',
          children: [
            t.Text({ color: p.meta, children: [(verb ?? 'Updated') + ' '] }),
            t.Text({ color: p.path, children: [safeText(rel(f.filePath), 400)] }),
          ],
        }),
      ]),
    )
  }
  if (o.moreFiles > 0) {
    rows.push(air())
    rows.push(trunked(t, p, 1, [t.Text({ color: p.faint, children: [G.ellipsis + ` +${o.moreFiles} more file${o.moreFiles === 1 ? '' : 's'}`] })]))
  }
  return t.Box({ flexDirection: 'column', children: rows })
}

// ---- folded group --------------------------------------------------------

export type GroupCall = { tool: string; input?: unknown; isRunning: boolean; isErrored: boolean; isInterrupted: boolean }

export type GroupOptions = {
  isActive: boolean
  /** the row's key, which its hover tint needs; null draws it untinted */
  key: string | null
}

// `|- > Read x3  a.ts . b.ts [1 edit]`, all `faint`, the mark in `meta`; a
// failed count in `err`; a live group ends in an ellipsis. No fold button:
// a Button in a transcript row never received its press live (2026-10-03),
// so /expand opens every group. Each MCP server takes a line of its own,
// named once at its head, under one hover (owner's request, 2026-10-07).
export function renderGroupRow(t: Table, p: Palette, calls: ReadonlyArray<GroupCall>, o: GroupOptions): RenderElement {
  const runs = new Map<string, GroupCall[]>()
  for (const c of calls) {
    const server = toolLabel(c.tool).server ?? ''
    const run = runs.get(server)
    if (run) run.push(c)
    else runs.set(server, [c])
  }
  const lines = [...runs].map(([server, run]) => groupLine(t, p, server, run, o.isActive && (runs.size === 1 || run.some(c => c.isRunning))))
  return spaced(t, p, t.Box({
    ...(o.key ? { key: `group:${o.key}`, hover: { backgroundColor: p.rowHover } } : {}),
    flexDirection: 'column',
    children: lines,
  }))
}

function groupLine(t: Table, p: Palette, server: string, calls: GroupCall[], live: boolean): RenderElement {
  const edits = calls.filter(c => isEditTool(c.tool)).length
  const failed = calls.filter(c => c.isErrored || c.isInterrupted).length
  // what the run touched: the tools with counts, then each subject once
  const counts = new Map<string, number>()
  for (const c of calls) {
    const name = toolLabel(c.tool).name
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const tools = [...counts].map(([tool, n]) => (n > 1 ? `${tool} ${G.times}${n}` : tool)).join(sep)
  const subjects = [...new Set(calls.map(c => {
    const a = (c.input ?? {}) as Record<string, unknown>
    const s = str(a, 'file_path') ?? str(a, 'path') ?? str(a, 'pattern') ?? str(a, 'query') ?? str(a, 'url') ?? clip((str(a, 'command') ?? '').replace(/\s+/g, ' '), 60)
    return safeText(rel(s).replace(/\s+/g, ' '), 200)
  }).filter(s => s !== ''))]
  const parts: RenderNode[] = server ? [t.Text({ color: p.faint, children: [server + ' '] })] : []
  parts.push(t.Text({ color: p.tool, children: [tools] }))
  if (subjects.length) parts.push('  ' + subjects.join(sep))
  if (edits > 0) parts.push(sep + plural(edits, 'edit'))
  if (failed > 0) parts.push(sep, t.Text({ color: p.err, children: [`${failed} failed`] }))
  const tail = live ? sep + `${calls.filter(c => c.isRunning).length} running` + G.ellipsis : ''
  return t.Box({
    flexDirection: 'row',
    children: [
      rowHead(t, t.Text({ color: p.faint, children: [G.tee + G.rule + ' '] }), t.Text({ color: p.meta, children: [G.right + ' '] })),
      t.Box({ flexShrink: 1, children: [t.Text({ wrap: 'truncate-end', color: p.faint, children: [...parts, tail] })] }),
    ],
  })
}

// ---- events after the turn -----------------------------------------------

export type EventTask = { status?: string; durationMs?: number }

// a background task's notification as one tree row:
// `|- v Agent "Research Empryo" finished                         1m 12s`
// A Box with a hover style must carry a key, or the validator refuses the
// whole tree and the engine draws its own row. The key is the message's
// own id: two notifications with the same first line must not share one.
// Every event row draws the tee, as tree rows do: knowing the last needs a
// subscription to the session's messages.
export function renderEventRow(t: Table, p: Palette, id: string, text: string, task: EventTask | undefined, expanded = false): RenderElement {
  const linesAll = text.split('\n')
  const at = linesAll.findIndex(l => l.trim() !== '')
  const first = safeText(linesAll[at] ?? '', 400)
  const rest = expanded ? safeText(linesAll.slice(at + 1).join('\n').trim(), MAX_TEXT) : ''
  const status = (task?.status ?? '').toLowerCase()
  const failed = /fail|error|kill|cancel/.test(status)
  // under a tenth of a second the time says nothing, as on a tree row
  const right = typeof task?.durationMs === 'number' && task.durationMs >= 100 ? fmtToolTime(task.durationMs) : ''
  // `Agent "Count hook source lines" finished` draws as a tool row
  const agent = /^Agent "(.+)" \w+/.exec(first)
  const row = spaced(t, p, t.Box({
    key: `event:${id}`,
    flexDirection: 'row',
    hover: { backgroundColor: p.rowHover },
    children: [
      rowHead(t, t.Text({ color: p.faint, children: [G.tee + G.rule + ' '] }), t.Text({ color: failed ? p.err : p.ok, children: [(failed ? G.cross : G.tick) + ' '] })),
      t.Box({ flexGrow: 1, flexShrink: 1, children: [t.Text({ wrap: 'truncate-end', color: p.meta, children: agent ? [t.Text({ color: p.tool, children: ['Agent'] }), '  ' + agent[1]!] : [first] })] }),
      ...(right ? [t.Box({ flexShrink: 0, marginLeft: 2, children: [t.Text({ color: p.faint, children: [right] })] })] : []),
    ],
  }))
  if (rest === '') return row
  // the rest of the notification hangs off the trunk as a Bash body does,
  // one row per line, clipped (a body with no trunk sat off the column)
  const body = rest.split('\n').map(l => t.Text({ wrap: 'truncate-end', color: p.meta, children: [l] }))
  return t.Box({
    flexDirection: 'column',
    children: [row, trunked(t, p, body.length, body)],
  })
}

// a message another agent sent, folded: `|- . Message from @Explore` in
// `private`; no key hint at the right (0.5.3: the hint line and the group
// rows gave theirs up, this was the last)
export function renderMessageRow(t: Table, p: Palette, name: string): RenderElement {
  return spaced(t, p, t.Box({
    key: `message:${name}`,
    flexDirection: 'row',
    hover: { backgroundColor: p.rowHover },
    children: [
      rowHead(t, t.Text({ color: p.faint, children: [G.tee + G.rule + ' '] }), t.Text({ color: p.faint, children: [G.ring + ' '] })),
      t.Box({ flexGrow: 1, flexShrink: 1, children: [t.Text({ wrap: 'truncate-end', color: p.private, children: [`Message from @${safeText(name, 80)}`] })] }),
    ],
  }))
}

// ---- background band -----------------------------------------------------

const BAND_ROWS = 5
// the narrowest frame the band draws: what its closed strip needs with no
// face and no time. It held 40, so under 44 columns the band ran past the
// terminal's right edge
const BAND_MIN = 30
const COL_NAME = 20
const COL_MODEL = 22
const COL_STAGE = 14
const COL_TOKENS = 8
// the view and back labels are one width, so a row is the band wide either way
const VIEW_LABEL = 'view'
const BACK_LABEL = 'back'
const VIEW_CELLS = 1 + VIEW_LABEL.length

// `view` on an agent's row, `back` on the one in view: a plain dim Button in
// a keyed Box, as the chevron is (a hover with no keyed Box around it makes
// the engine refuse the tree)
function viewButton(t: Table, p: Palette, agentId: string, inView: boolean, onPress: () => void): RenderElement {
  const key = `band:view:${agentId}`
  return t.Box({ key, children: [t.Button({ key, label: inView ? BACK_LABEL : VIEW_LABEL, plain: true, dimColor: true, hover: { backgroundColor: p.rowHover }, onPress })] })
}

export type BandOptions = {
  agents: GlassAgent[]
  now: number
  columns: number
  open: boolean
  onToggle: Press | null
  /** the slash command that lists tasks, when the session has one */
  tasksCommand: string | null
  /**
   * 0.10.0: opens an agent's transcript in the main view (`$.ui.view`,
   * engine 2.1.300); absent or null, no row draws a button
   */
  onView?: ((agentId: string) => void) | null
  /** the agent whose transcript is in view (`e.props.view.agentId`), if any */
  viewing?: string | null
  /** returns to the main conversation; the row in view draws `back` */
  onBack?: (() => void) | null
}

// the agent's face: eyes level while it thinks, lowered while it reads
function face(a: GlassAgent): string {
  const eye = G.disc
  const mouth = a.stage.startsWith('thinking') ? G.smile : G.down
  return `(${eye}${mouth}${eye})`
}

function shortModel(model: string): string {
  return model.replace(/^claude-/, '').replace(/-\d{8}$/, '')
}

// A rounded frame the band's width, the title in its top edge and the
// oldest agent's elapsed time at the right; one row per live agent, newest
// last, five at most and `+N more`; the bottom edge carries the hint.
// Closed, one strip: the title, the faces, the newest agent's stage.
export function renderBand(t: Table, p: Palette, o: BandOptions): RenderElement {
  const { agents, now } = o
  // the engine draws its `[-]` collapse mark over the band's top-right
  // cells; the frame stops four short of it (2026-10-04)
  const w = Math.max(BAND_MIN, o.columns - 4)
  const oldest = agents.reduce((n, a) => Math.min(n, a.startedAt), now)
  const elapsed = fmtDuration(Math.max(0, now - oldest))
  // the chevron's hover tint needs a keyed Box around it: without one the
  // engine refuses the whole tree and draws nothing, so the band was
  // invisible from 0.5.2 to 0.5.3 (found in the debug log, 2026-10-12)
  const chevron = o.onToggle
    ? t.Box({ key: 'band:chevron', children: [t.Button({ key: 'band:toggle', label: o.open ? G.down : G.right, plain: true, dimColor: true, hover: { backgroundColor: p.rowHover }, onPress: o.onToggle })] })
    : t.Text({ color: p.accent, children: [o.open ? G.down : G.right] })
  const title = t.Text({
    children: [
      t.Text({ color: p.accent, children: [G.dotted + ' '] }),
      t.Text({ color: p.accent, weight: 'semibold', children: ['background'] }),
      t.Text({ color: p.meta, children: [sep] }),
      t.Text({ color: p.accent, weight: 'semibold', children: [String(agents.length)] }),
      ' ',
    ],
  })

  if (!o.open) {
    // `- o background . 3 v - (o_o) (o_o)  Research Empryo . thinking... ----- 1m 25s -`
    // the fill is measured from the strings around it, so the strip is
    // exactly the band wide
    const newest = agents[agents.length - 1]!
    const lead = `${G.rule} `
    const titleStr = `${G.dotted} background${sep}${agents.length} `
    const mid = ` ${G.rule} `
    const fixedWith = (faces: string, time: string) => cellWidth(lead + titleStr) + 1 + cellWidth(mid + faces) + 2 + 1 + cellWidth(time + G.rule)
    // a strip too narrow for the time drops it, as the open band's edge does
    const time = w - fixedWith('', ` ${elapsed} `) >= 1 ? ` ${elapsed} ` : ' '
    const fixedFor = (faces: string) => fixedWith(faces, time)
    // a narrow terminal drops the oldest faces, all of them if it must, so
    // 16 cells stay for the name and the fill; the name then takes what is
    // left but one
    let shown = agents.slice(-BAND_ROWS)
    while (shown.length > 0 && w - fixedFor(shown.map(face).join(' ')) < 16) shown = shown.slice(1)
    const faces = shown.map(face).join(' ')
    const fixed = fixedFor(faces)
    const room = w - fixed
    const name = clip(`${a11(newest.description)}${sep}${newest.stage}`, room >= 16 ? room - 8 : Math.max(0, room - 1))
    const fill = Math.max(1, w - fixed - cellWidth(name))
    return t.Box({
      flexDirection: 'row',
      width: w,
      children: [
        t.Text({ color: p.accent, children: [lead] }),
        title,
        chevron,
        t.Text({ color: p.accent, children: [mid] }),
        t.Text({ color: p.warn, children: [faces] }),
        t.Text({ color: p.meta, children: [`  ${name} `] }),
        t.Text({ color: p.accent, children: [G.rule.repeat(fill)] }),
        t.Text({ color: p.meta, children: [time] }),
        t.Text({ color: p.accent, children: [G.rule] }),
      ],
    })
  }

  // the top edge: arc, rule, the title, rules to the elapsed time, arc
  // (a frame too narrow for the time drops it, so the edge never runs long)
  const topBase = cellWidth(`${G.arcTL}${G.rule} ${G.dotted} background${sep}${agents.length} `) + 1 + 1 + cellWidth(`${G.rule}${G.arcTR}`)
  const timeText = w - topBase - cellWidth(` ${elapsed} `) >= 1 ? ` ${elapsed} ` : ''
  const topUsed = topBase + cellWidth(timeText)
  const top = t.Box({
    flexDirection: 'row',
    children: [
      t.Text({ color: p.accent, children: [G.arcTL + G.rule + ' '] }),
      title,
      chevron,
      t.Text({ color: p.accent, children: [' ' + G.rule.repeat(Math.max(1, w - topUsed))] }),
      ...(timeText ? [t.Text({ color: p.meta, children: [timeText] })] : []),
      t.Text({ color: p.accent, children: [G.rule + G.arcTR] }),
    ],
  })
  // the frame and the model column stay accent: a faint frame was tried
  // and the owner wanted the color back (2026-10-11)
  const edge = (s: string) => t.Text({ color: p.accent, children: [s] })
  const inner = w - 4
  const shown = agents.slice(-BAND_ROWS)
  const more = agents.length - shown.length
  const cols = bandColumns(inner, o.onView ? VIEW_CELLS : 0)
  const rows = shown.map(a => {
    const modelText = `${shortModel(a.model)}${a.effort ? sep + a.effort : ''}`
    const inView = o.viewing === a.agentId
    const onView = o.onView
    const press = inView ? () => o.onBack?.() : () => onView?.(a.agentId)
    return t.Box({
      flexDirection: 'row',
      children: [
        edge(G.pipe + ' '),
        t.Text({
          children: [
            t.Text({ color: p.warn, children: [G.diamond + ' ' + face(a) + ' '] }),
            t.Text({ color: inView ? p.accent : p.bold, weight: 'semibold', children: [fit(a11(a.description), cols.name)] }),
            ' ',
            t.Text({ color: p.accent, children: [fit(modelText, cols.model)] }),
            ' ',
            t.Text({ color: p.meta, children: [fit(a.stage, cols.stage)] }),
            ' ',
            t.Text({ color: p.meta, children: [fit(a.tokens > 0 ? fmtTokens(a.tokens) : '', cols.tokens)] }),
            ' ',
            t.Text({ color: p.faint, children: [fitPath(rel(a.file), cols.file)] }),
          ],
        }),
        ...(onView ? [t.Text({ children: [' '] }), viewButton(t, p, a.agentId, inView, press)] : []),
        edge(' ' + G.pipe),
      ],
    })
  })
  if (more > 0) {
    rows.push(
      t.Box({
        flexDirection: 'row',
        children: [edge(G.pipe + ' '), t.Text({ color: p.faint, children: [fit(`  +${more} more`, inner)] }), edge(' ' + G.pipe)],
      }),
    )
  }
  const hint = 'They outlive this turn'
  const cmd = o.tasksCommand ? `/${o.tasksCommand}` : ''
  // the note goes first on a narrow frame; the command stays
  const bottomBase = 2 + 1 + (cmd ? cellWidth(cmd) + 2 : 0) + 2
  const hintText = w - bottomBase - cellWidth(hint) - 1 >= 1 ? hint + ' ' : ''
  const bottomUsed = bottomBase + cellWidth(hintText)
  const bottom = t.Box({
    flexDirection: 'row',
    children: [
      t.Text({ color: p.accent, children: [G.arcBL + G.rule + ' '] }),
      ...(hintText ? [t.Text({ color: p.faint, children: [hintText] })] : []),
      t.Text({ color: p.accent, children: [G.rule.repeat(Math.max(1, w - bottomUsed))] }),
      ...(cmd ? [t.Text({ color: p.meta, children: [` ${cmd} `] })] : []),
      t.Text({ color: p.accent, children: [G.rule + G.arcBR] }),
    ],
  })
  return t.Box({ flexDirection: 'column', width: w, children: [top, ...rows, bottom] })
}

// A band row's column widths inside `inner` cells: the diamond, a space,
// the five-cell face and a space (8), then name, model, stage, tokens and
// file with one space after each of the first four. The file takes what is
// left; on a narrow terminal the model gives up cells first, then the
// name, the tokens column, the stage, and the name and model again, so a
// row never outgrows its frame.
function bandColumns(inner: number, extra = 0): { name: number; model: number; stage: number; tokens: number; file: number } {
  const c = { name: COL_NAME, model: COL_MODEL, stage: COL_STAGE, tokens: COL_TOKENS }
  let over = 8 + 4 + extra + c.name + c.model + c.stage + c.tokens - inner
  const give = (k: keyof typeof c, min: number) => {
    const d = Math.max(0, Math.min(over, c[k] - min))
    c[k] -= d
    over -= d
  }
  give('model', 8)
  give('name', 8)
  give('tokens', 0)
  give('stage', 6)
  give('model', 1)
  give('name', 1)
  return { ...c, file: Math.max(0, -over) }
}

// a description as one printable line
function a11(s: string): string {
  return safeText(s.replace(/\s+/g, ' ').trim(), 120)
}

// A backgrounded Agent's result, in place of the engine's body (its corner
// bracket broke the trunk, 2026-10-04): one trunked line in `faint`.
export function renderAgentLaunch(t: Table, p: Palette, remote: boolean): RenderElement {
  const text = remote ? `running remotely${sep}/tasks` : `running in the background${sep}${G.arrowDown} to manage`
  return trunked(t, p, 1, [t.Text({ color: p.faint, wrap: 'truncate-end', children: [text] })])
}

// A Bash command that printed nothing, in place of the engine's body (its
// corner bracket broke the trunk, 2026-10-06): one trunked line in `faint`.
export function renderNoOutput(t: Table, p: Palette): RenderElement {
  return trunked(t, p, 1, [t.Text({ color: p.faint, wrap: 'truncate-end', children: ['(No output)'] })])
}

// A loaded skill, in place of the engine's body (its corner bracket sat off
// the trunk, 2026-10-09): one trunked line in `faint`, with the engine's
// tool count and model where it gives them. A forked skill draws as an
// Agent's launch.
export function renderSkillLoad(t: Table, p: Palette, output: unknown): RenderElement {
  const o = (output && typeof output === 'object' ? output : {}) as { status?: unknown; background?: unknown; allowedTools?: unknown; model?: unknown }
  if (o.status === 'forked') return o.background === true ? renderAgentLaunch(t, p, false) : trunked(t, p, 1, [t.Text({ color: p.faint, children: ['done'] })])
  const parts = ['skill loaded']
  if (Array.isArray(o.allowedTools) && o.allowedTools.length > 0) parts.push(`${plural(o.allowedTools.length, 'tool')} allowed`)
  if (typeof o.model === 'string' && o.model !== '') parts.push(safeText(o.model, 80))
  return trunked(t, p, 1, [t.Text({ color: p.faint, wrap: 'truncate-end', children: [parts.join(sep)] })])
}

// rows a screenshot takes at most: enough to read a page, short enough to
// keep the turn's tree on one screen
const SHOT_ROWS_MAX = 24
// columns a screenshot takes at most, so a wide terminal does not blow it up
const SHOT_COLS_MAX = 100

// The cells an MCP screenshot takes under its row: aspect kept, at most
// SHOT_COLS_MAX wide and SHOT_ROWS_MAX (or 60% of the screen) tall.
export function shotCells(shot: Shot, columns: number, rows: number): { columns: number; rows: number } {
  const room = Math.max(10, Math.min(SHOT_COLS_MAX, columns - 2 * TREE_INSET - TRUNK))
  return shotBox(shot.width, shot.height, room, Math.max(6, Math.min(SHOT_ROWS_MAX, Math.floor(rows * 0.6))))
}

// An MCP screenshot, in place of the engine's text body: the picture on the
// trunk (0.6.0), the engine's Image, whose `alt` shows where it cannot draw.
export function renderShot(t: Table, p: Palette, shot: Shot, box: { columns: number; rows: number }): RenderElement {
  return trunked(t, p, box.rows, [t.Image({ source: shot.source, columns: box.columns, rows: box.rows, alt: `screenshot ${shot.width}x${shot.height}` })])
}

// A failed non-Bash call's error, in place of the engine's body (its corner
// bracket broke the trunk, 2026-10-06): the reason's first line in `err`,
// the rest a `faint` count; ctrl+o has it whole.
export function renderToolError(t: Table, p: Palette, text: string): RenderElement {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l !== '')
  const rows = [trunked(t, p, 1, [t.Text({ color: p.err, wrap: 'truncate-end', children: [safeText(lines[0] ?? 'Error', 400)] })])]
  if (lines.length > 1) rows.push(trunked(t, p, 1, [t.Text({ color: p.faint, children: [G.ellipsis + ` +${plural(lines.length - 1, 'line')}`] })]))
  return t.Box({ flexDirection: 'column', children: rows })
}

// ---- live clock ----------------------------------------------------------

/** the hover group a call's dot and its tree row share */
export function callScope(id: string): string {
  return ('glass:' + id).slice(0, 64)
}

/** cells the running row's clock takes: `12m 04s` at most */
export const CLOCK_CELLS = 7
// 99h 59m 59s, the longest time seven cells hold
const CLOCK_MAX_MS = ((99 * 60 + 59) * 60 + 59) * 1000

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function base64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0
    const n = (a << 16) | (b << 8) | c
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '='
    out += i + 2 < bytes.length ? B64[n & 63]! : '='
  }
  return out
}

// A Raster's cells for the elapsed time, right-aligned in CLOCK_CELLS: each
// cell a [codePoint, fg, bg] triplet of little-endian u32, the background
// the terminal's own (bit 24 alone). ASCII digits and letters only.
export function clockCells(ms: number, fg: string): string {
  // past 99h 59m the clock holds there: `100h 00m` is a cell too wide
  const text = fmtDuration(Math.min(Math.max(0, ms), CLOCK_MAX_MS)).padStart(CLOCK_CELLS)
  const color = /^#[0-9a-f]{6}$/i.test(fg) ? parseInt(fg.slice(1), 16) : 0x01000000
  const words = new Uint32Array(CLOCK_CELLS * 3)
  for (let i = 0; i < CLOCK_CELLS; i++) {
    words[i * 3] = text.charCodeAt(i)
    words[i * 3 + 1] = color
    words[i * 3 + 2] = 0x01000000
  }
  return base64(new Uint8Array(words.buffer))
}

// ---- the hint line under the prompt ----------------------------------------

// The engine's hint, its key reminders dropped (owner's request, 2026-10-04:
// keep the line under the prompt clean): `(shift+tab to cycle)` and
// `<left arrow> for agents` go. The vim mode comes first, wherever the engine
// put it (live: `<mode> . -- INSERT --`), then the permission mode. Null when
// the hint has neither and nothing was dropped (`? for shortcuts`), so the
// engine keeps its own line.
export function cleanHint(hint: string): { vim: string; rest: string } | null {
  const dropped = hint
    .replace(/\s*\((?:shift|ctrl|alt|meta)\+[a-z]+ to cycle\)/gi, '')
    .replace(new RegExp('\\s*' + G.middot + '?\\s*' + G.arrowLeft + '\\s*for agents', 'g'), '')
  const vimMatch = /--\s*[A-Z]+\s*--/.exec(dropped)
  const vim = vimMatch ? vimMatch[0] : ''
  const sepRe = new RegExp('^[\\s' + G.middot + ']+|[\\s' + G.middot + ']+$', 'g')
  const rest = (vim ? dropped.replace(vim, ' ') : dropped).replace(new RegExp('\\s*' + G.middot + '\\s*' + G.middot + '\\s*', 'g'), ' ' + G.middot + ' ').replace(sepRe, '')
  const changed = dropped !== hint
  if (!changed && !vim && !MODE_RE.test(rest)) return null
  return { vim, rest }
}

const MODE_RE = /mode on|accept edits on|plan mode/i

// the vim mode in `accentUser` (the person's own color: typing is theirs),
// the permission mode in the active theme's own slot for it (0.5.0: the
// engine's panels and glass agree under any theme): plan `planMode`,
// accepting edits `autoAccept`, auto and bypass `warning`; anything else `meta`.
// In shell mode (after `!`) the line is `! for shell mode` in `bashBorder`,
// as the engine draws it: the color of the `!` in the prompt box (0.24.0;
// meta grey hid the cue)
export function renderHint(t: Table, p: Palette, h: { vim: string; rest: string }, shell = false): RenderElement {
  const modeColor = shell
    ? THEME.bashBorder
    : /auto|bypass/i.test(h.rest)
      ? THEME.warning
      : /plan/i.test(h.rest)
        ? THEME.planMode
        : /accept/i.test(h.rest)
          ? THEME.autoAccept
          : p.meta
  return t.Text({
    wrap: 'truncate-end',
    children: [
      ...(h.vim ? [t.Text({ color: /INSERT/.test(h.vim) ? p.accentUser : p.meta, children: [h.vim] })] : []),
      ...(h.vim && h.rest ? ['  '] : []),
      ...(h.rest ? [t.Text({ color: modeColor, children: [h.rest] })] : []),
    ],
  })
}
