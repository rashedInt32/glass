// Draws a parsed reply as an element tree, following SPEC.md: full-width
// prose, one rhythm rule, color-only inline code, two content-fit tinted
// cards, one glyph family (see glyphs.ts), one width ruler (see width.ts).
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { G } from './glyphs'
import { codeColor, highlight } from './highlight'
import { inlineText } from './markdown'
import type { Alert, Align, Block, CalloutRow, Inline, ListItem } from './markdown'
import type { Palette } from './palette'
import { bareWord, isUrl, pathLike } from './paths'
import { isPrivateNote, needsAttention } from './prose'
import { proseSpans, shellSpans } from './shell'
import type { SpanKind } from './shell'
import { THEME } from './theme'
import { cellWidth, chopRows, headBefore } from './width'

type Table = Elements['terminal']

type Ctx = {
  t: Table
  p: Palette
  /** the prose measure in cells */
  m: number
  /** a color for plain prose, when the block mutes it (a quote's `meta`) */
  tone?: string
  /** the link a path opens, null for none (RenderOptions.fileLink) */
  link?: FileLink
}

/**
 * The `file:` link a path in a reply opens, with `#L<line>` when it names a
 * line; null leaves the path plain. A click opens the file beside the chat
 * where Claude Code can show it (0.24.0).
 */
export type FileLink = (path: string, line: number | null) => string | null

export type RenderOptions = {
  /** the first text block of a reply: keeps a blank row above */
  first?: boolean
  columns: number
  /** gutter marks beside paragraphs that need the reader; off when the prompt asked for writing */
  marks: boolean
  /** a compaction summary (0.5.0): one faint ` . summary` row closes the reply, as the engine's own mark reads */
  summary?: boolean
  /** paths in prose and inline code become links (0.24.0); absent, none do */
  fileLink?: FileLink
}

const LABEL_WIDTH = 8
const LABEL_COLOR: Record<string, keyof Palette> = {
  Verified: 'verified',
  Issue: 'issue',
  Fix: 'fix',
}
// the prompt tip's labels are three wide, so its column is too
const TIP_LABEL_WIDTH = 3
const labelWidth = (tone?: 'tip') => (tone === 'tip' ? TIP_LABEL_WIDTH : LABEL_WIDTH)
// a GitHub alert's title and bar: the palette's color for that kind of news
const ALERT_COLOR: Record<Alert, keyof Palette> = { note: 'accent', tip: 'ok', important: 'fix', warning: 'warn', caution: 'err' }
// the cells a callout row spends before its text: the bar, a pad, then the
// label column and its gap; an alert has no labels
const calloutLead = (tone?: 'tip', alert?: Alert) => (alert ? 2 : 2 + labelWidth(tone) + 2)

// the API bounds a Text or Code string at this many characters
const MAX_TEXT = 10000

// A run as strings the API takes: past MAX_TEXT characters it goes as
// several, side by side in the same Text, so it draws the same. A cut
// never splits a surrogate pair.
export function cut(s: string): string[] {
  if (s.length <= MAX_TEXT) return [s]
  const out: string[] = []
  for (let i = 0; i < s.length; ) {
    let end = Math.min(s.length, i + MAX_TEXT)
    const last = s.charCodeAt(end - 1)
    if (end < s.length && last >= 0xd800 && last <= 0xdbff) end--
    out.push(s.slice(i, end))
    i = end
  }
  return out
}

// Markdown the engine draws, as pieces it takes: past MAX_TEXT characters it
// is parted between lines, one element under the other (it was cut there and
// the rest was lost). A table's later pieces open with its header and rule
// again, or their rows would read as text.
export function markdownParts(text: string, table = false): string[] {
  if (text.length <= MAX_TEXT) return [text]
  const lines = text.split('\n')
  const head = table ? lines.slice(0, 2).join('\n') + '\n' : ''
  // a header too long to repeat is not repeated
  const again = head.length < MAX_TEXT / 2 ? head : ''
  const out: string[] = []
  let part: string | null = null
  for (const line of lines) {
    if (part === null) part = line
    else if (part.length + 1 + line.length <= MAX_TEXT) part += '\n' + line
    else {
      out.push(part)
      part = again + line
    }
    // one line longer than a piece holds is cut inside
    if (part.length > MAX_TEXT) {
      const pieces = cut(part)
      part = pieces.pop()!
      out.push(...pieces)
    }
  }
  if (part) out.push(part)
  return out
}
function engineMarkdown(t: Table, text: string, table = false): RenderElement {
  const parts = markdownParts(text, table).map(s => t.Markdown({ text: s }))
  return parts.length === 1 ? parts[0]! : t.Box({ flexDirection: 'column', children: parts })
}

// a tinted card never gets narrower than this
const CARD_MIN = 60
// how far H2 steps from the heading color toward `meta`
const H2_STEP = 0.4
// a table column squeezed to fit never gets narrower than this
const COL_MIN = 4
// a table cell that reads as a number: an optional approximation mark, sign
// or currency mark, digits with separators, then a percent, a multiplier or
// a short unit, with a per-unit tail (`1.5k`, `12ms`, `3GB`, `4.5MB/s`, `~2x`)
const NUMERIC_RE = new RegExp(
  '^[~<>' + String.fromCodePoint(0x2248) + ']?[-+]?[$' + String.fromCodePoint(0xa3, 0x20ac) + ']?\\d[\\d.,]*(?:%|' + String.fromCodePoint(0xd7) + '|[A-Za-z' + String.fromCodePoint(0xb5) + ']{1,4}(?:/[A-Za-z]{1,3})?)?$',
)
// a cell that stands for no value: it decides nothing, as an empty cell does
// not (one dash in a column of numbers flipped the whole column left)
const PLACEHOLDER_RE = new RegExp('^(?:-|' + String.fromCodePoint(0x2013) + '|' + String.fromCodePoint(0x2014) + '|n/a|N/A|\\?|' + String.fromCodePoint(0x2026) + ')$')

// a color `k` of the way from `a` to `b`; a non-hex color stays `a`
function blend(a: string, b: string, k: number): string {
  const hex = /^#[0-9a-f]{6}$/i
  if (!hex.test(a) || !hex.test(b)) return a
  const ch = (s: string, i: number) => parseInt(s.slice(1 + 2 * i, 3 + 2 * i), 16)
  return '#' + [0, 1, 2].map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * k).toString(16).padStart(2, '0')).join('')
}

// inside backticks a path needs a slash or a `:line` suffix:
// `hooks/render.ts:88`, `src/main.rs`, `~/.zshrc`; not `shell.ts`
const PATH_RE = /^(?:~|\.{1,2})?[\w.-]*(?:\/[\w.-]+)+\/?(?::\d+(?::\d+)?)?$|^[\w.-]+\.\w+:\d+(?::\d+)?$/

export function measure(columns: number): number {
  return Math.max(20, columns - 2)
}

// Prose stops at a readable line: on a wide terminal a paragraph ran the
// whole window, 168 cells at 170 columns. Paragraphs, list text, Bottom line
// rows and the prompt wrap here; a code card or a table still takes the
// measure, since code wants its width. The plan card's own cap is the same.
export const PROSE_MAX = 100
const prose = (m: number) => Math.min(m, PROSE_MAX)

// the words of a run of inlines: code spans and link targets left out, so a
// `?` in `foo?.bar` or in a URL's query never marks the paragraph (0.4.22)
function proseText(inlines: Inline[]): string {
  return inlines
    .map(n => (n.kind === 'text' ? n.text : n.kind === 'code' || n.kind === 'link' ? ' ' : proseText(n.children)))
    .join('')
}

// cells a run of inlines takes once drawn
function inlineWidth(inlines: Inline[]): number {
  return inlines.reduce((n, node) => {
    switch (node.kind) {
      case 'text':
      case 'link':
      case 'code':
        return n + cellWidth(node.text)
      default:
        return n + inlineWidth(node.children)
    }
  }, 0)
}

// a card hugs its content: the widest row plus padding, floored, capped
function cardWidth(m: number, content: number): number {
  return Math.min(m, Math.max(CARD_MIN, content))
}

export function renderReply(t: Table, blocks: Block[], p: Palette, o: RenderOptions): RenderElement {
  const c: Ctx = { t, p, m: measure(o.columns), ...(o.fileLink ? { link: o.fileLink } : {}) }
  const rows: RenderElement[] = []
  let prev: Block['kind'] | null = null
  blocks.forEach((b, i) => {
    const el = renderBlock(c, b)
    // one rhythm rule: a blank above every block except the first and any
    // text block right under a heading; the reply's first block keeps a
    // blank, so it never sits glued to the tool rows above. No bullet: the
    // assistant header under the user row carries it. A card, a table or a
    // Bottom line keeps its blank under a heading: a tint or a second bold
    // row glued to the heading read as one crowded block.
    // A heading under a heading keeps its blank too: `# Title` over
    // `## Section` read as one two-line heading.
    const tight = prev === 'heading' && b.kind !== 'code' && b.kind !== 'table' && b.kind !== 'callout' && b.kind !== 'heading'
    const marginTop = i === 0 ? (o.first ? 1 : 0) : tight ? 0 : 1
    // a paragraph that asks something of the reader gets a gutter mark in
    // the two cells every other block leaves blank
    const marked = o.marks && b.kind === 'paragraph' && !isPrivateNote(inlineText(b.inlines)) && needsAttention(proseText(b.inlines))
    if (marked) {
      rows.push(
        t.Box({
          flexDirection: 'row',
          marginTop,
          children: [t.Text({ color: p.mark, children: [G.mark + ' '] }), t.Box({ flexDirection: 'column', flexGrow: 1, flexShrink: 1, children: [el] })],
        }),
      )
    } else {
      rows.push(t.Box({ flexDirection: 'column', marginLeft: 2, marginTop, children: [el] }))
    }
    prev = b.kind
  })
  // a compaction summary ends on its own faint mark, as the engine's does
  if (o.summary) rows.push(t.Box({ flexDirection: 'column', marginLeft: 2, children: [t.Text({ color: p.faint, children: [G.middot + ' summary'] })] }))
  return t.Box({ flexDirection: 'column', children: rows })
}

export type PlanOptions = {
  columns: number
  /** the plan's file as the top edge names it; none, no name */
  file?: string
  /** paths in the plan become links, as in a reply */
  fileLink?: FileLink
}

// the card sits on the tree's trunk column, as the diff card does
const PLAN_INSET = 2
// a plan is prose: its card stops at a readable line on a wide terminal
const PLAN_MAX = 100
// (it held 40, so with its inset the card ran past the edge under 44 columns)
const PLAN_MIN = 24

// a blank row sits above a block, except right under a heading (the reply's rhythm rule)
function gapAbove(prev: Block | undefined, b: Block): number {
  if (!prev) return 0
  return prev.kind === 'heading' && b.kind !== 'code' && b.kind !== 'table' && b.kind !== 'callout' && b.kind !== 'heading' ? 0 : 1
}

// cut to `n` cells with an ellipsis; no room, nothing
function clipEnd(s: string, n: number): string {
  if (cellWidth(s) <= n) return s
  if (n <= 1) return ''
  return headBefore(s, G.ellipsis, n) + G.ellipsis
}

// The plan Claude wrote in plan mode, once approved, as a card (0.25.0,
// owner's request after Empryo's plan box): a rounded frame in the theme's
// `planMode` color, `Plan . <its title> . N steps` in the top edge and the
// plan's file at the right, the plan's own blocks inside drawn as a reply's
// are. The plan's opening heading is the title and leaves the body. The
// frame is glass's, row by row: the side edges are one glyph per row, the
// row count from the same estimate the quote bar stands on.
export function renderPlan(t: Table, blocks: Block[], p: Palette, o: PlanOptions): RenderElement {
  const width = Math.min(PLAN_MAX, Math.max(PLAN_MIN, o.columns - 2 * PLAN_INSET))
  // inside the frame: a border and a padding cell each side
  const inner = width - 4
  const c: Ctx = { t, p, m: inner, ...(o.fileLink ? { link: o.fileLink } : {}) }
  // the opening heading, or a bold line that names the plan (0.26.6): a
  // bold `**Context**` opening a plan file stays in the body
  const first = blocks.length > 1 ? blocks[0]! : null
  const headText = first?.kind === 'heading' ? inlineText(first.inlines).trim() : first ? boldPlanLine(first) : null
  const body = headText !== null ? blocks.slice(1) : blocks
  const name = headText ? planTitle(headText) : ''
  // a step is a numbered item at the top of a list; a plan with none counts
  // its task items. Both together counted a checklist of checks as more
  // steps: eight steps and five checks read `13 steps` (0.26.2)
  const topItems = (keep: (it: ListItem) => boolean) => body.reduce((n, b) => n + (b.kind === 'list' ? b.items.filter(it => it.depth === 0 && keep(it)).length : 0), 0)
  const steps = topItems(it => it.task === undefined && /^\d/.test(it.marker)) || topItems(it => it.task !== undefined)
  const height = Math.max(1, body.reduce((n, b, i) => n + gapAbove(body[i - 1], b) + blockRows(b, inner), 0))

  // the top edge: arc, rule, the title, rules to the file, rule, arc
  const sep = ` ${G.middot} `
  const count = steps > 0 ? `${sep}${steps} ${steps === 1 ? 'step' : 'steps'}` : ''
  const fixed = cellWidth(`${G.arcTL}${G.rule} Plan${count} `) + cellWidth(`${G.rule}${G.arcTR}`)
  // the file goes first when the edge is short, then the title's end
  let file = o.file ?? ''
  if (file && width - fixed - cellWidth(file) - 2 < 12) file = ''
  const fileW = file ? cellWidth(file) + 2 : 0
  const title = name ? clipEnd(name, width - fixed - fileW - cellWidth(sep) - 2) : ''
  const titleW = title ? cellWidth(sep + title) : 0
  const fill = Math.max(1, width - fixed - fileW - titleW)
  const edge = (s: string) => t.Text({ color: THEME.planMode, children: [s] })
  const top = t.Text({
    children: [
      edge(G.arcTL + G.rule + ' '),
      t.Text({ color: THEME.planMode, weight: 'semibold', children: ['Plan'] }),
      ...(title ? [t.Text({ color: p.meta, children: [sep] }), t.Text({ weight: 'semibold', ...(p.heading ? { color: p.heading } : {}), children: [title] })] : []),
      ...(count ? [t.Text({ color: p.meta, children: [count] })] : []),
      ' ',
      edge(G.rule.repeat(fill)),
      ...(file ? [' ', t.Text({ color: p.path, children: [file] }), ' '] : []),
      edge(G.rule + G.arcTR),
    ],
  })
  const side = (s: string) => t.Box({ width: 2, flexShrink: 0, children: [edge(Array(height).fill(s).join('\n'))] })
  return t.Box({
    marginLeft: PLAN_INSET,
    marginRight: PLAN_INSET,
    width,
    flexDirection: 'column',
    children: [
      top,
      t.Box({
        flexDirection: 'row',
        children: [
          side(G.pipe + ' '),
          t.Box({
            flexDirection: 'column',
            width: inner,
            flexShrink: 0,
            children: body.map((b, i) => t.Box({ flexDirection: 'column', marginTop: gapAbove(body[i - 1], b), children: [renderBlock(c, b)] })),
          }),
          side(' ' + G.pipe),
        ],
      }),
      edge(G.arcBL + G.rule.repeat(width - 2) + G.arcBR),
    ],
  })
}

// A plan written in a reply, with no plan mode (0.26.2, owner's request:
// "it doesn't get the border design"): a heading of level 1 or 2, or a bold
// line alone (0.26.6), that names a plan, with at least one block under it.
// A heading's section runs to the next heading of its own level or above,
// so `## Risks` after `## Plan` stays outside the card; a bold line's runs
// to the next heading, callout or bold label, the way a reader sees
// `**One decision for you**` close it.
// Naming a plan (0.26.7, after 98 labels from the owner's own replies: one
// wording at a time kept missing, `Plan (waiting for your go)`, `#123 fix
// plan`): `plan` is the label's head noun, with up to two words before it
// and nothing after it but a title, an aside or a clause on when it runs.
// `What changed in the plan`, `Changes the plan needs`, `How I plan to
// work`, `Planning notes` and `Plan checks` talk about a plan; they are not
// one.
// a word before `plan`, an issue tag counts (`#123 fix plan`); a
// preposition does not (`Changes to plan`)
const PLAN_WORD = String.raw`(?!(?:in|on|to|from|of|since|beyond|about|into|versus|vs)\s)[#\p{L}\p{N}][\p{L}\p{N}'\u2019#-]*`
// a question opens a talk about the plan: `What the fix plan covers`
const PLAN_LEAD = String.raw`(?!(?:what|how|why|which|when|where|who)\b)(?:${PLAN_WORD}\s+){0,2}plan`
// after `plan`: nothing or a colon, a title after a colon or dash, an aside
// in brackets or after a comma, or a clause (`for <title>`, `if you say go`)
const PLAN_TAIL = String.raw`(?:\s*:?|\s*[:\u2013\u2014-]\s*\S.*|\s*[,(].*|\s+(?:for|once|if|until|when|before|after|and|to|of)\s+\S.*)`
const PLAN_HEAD_RE = new RegExp(`^${PLAN_LEAD}${PLAN_TAIL}$`, 'iu')
const PLAN_LEAD_RE = new RegExp(`^${PLAN_LEAD}`, 'iu')
// The card's title from the plan's label. The edge already reads `Plan`, so
// a label that only names the plan (`Plan`, `Task plan`) leaves none; `##
// Plan` showed the word `Plan` twice (0.26.5). A name with a number keeps
// it (`#123 fix plan`, `Part 1 plan`). A title after a colon, dash
// or `for` stands alone; an aside on a bare `Plan` loses its comma or
// brackets; any other label stays whole (`Release plan if you say go`).
// A plan file's own heading (`# Fix the double submit`) is the title as is.
export function planTitle(label: string): string {
  const s = label.trim().replace(/\s*:$/, '')
  const lead = PLAN_HEAD_RE.test(s) ? PLAN_LEAD_RE.exec(s) : null
  if (!lead) return s
  const rest = s.slice(lead[0].length)
  if (!rest.trim()) return /\p{N}/u.test(s) ? s : ''
  const sep = /^\s*(?:[:\u2013\u2014-]|for\s)\s*/iu.exec(rest)
  if (sep) return rest.slice(sep[0].length).trim()
  if (!/^(?:(?:the|a|my|our|this)\s+)?plan$/iu.test(lead[0])) return s
  const aside = rest.replace(/^\s*,?\s*/, '').trim()
  return /^\([^()]*\)$/.test(aside) ? aside.slice(1, -1).trim() : aside
}
// a paragraph that opens on a bold line, the rest on the lines below:
// `**One decision for you**\nA job posted...`. Its bold text, and whether the
// line stands alone; null for any other block
function boldLabel(b: Block): { text: string; alone: boolean } | null {
  if (b.kind !== 'paragraph' || b.inlines[0]?.kind !== 'bold') return null
  const rest = inlineText(b.inlines.slice(1))
  if (!/^[ \t]*:?[ \t]*(?:\n|$)/.test(rest)) return null
  return { text: inlineText(b.inlines[0].children).trim(), alone: rest.trim() === '' || rest.trim() === ':' }
}
// a paragraph that is only a bold line naming the plan: `**Plan**`,
// `**Plan:**`, `**Plan for #123**`. Its text, or null
function boldPlanLine(b: Block): string | null {
  const l = boldLabel(b)
  return l?.alone && PLAN_HEAD_RE.test(l.text) ? l.text : null
}
// Every plan section in a reply, in order (0.26.7: a reply with `## #123
// fix plan` then `## #123 test plan` carded only the first). A plan head
// with nothing under it is skipped, and the search goes on past it.
export function planSections(blocks: Block[]): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  for (let i = 0; i < blocks.length; i++) {
    const head = blocks[i]!
    if (!((head.kind === 'heading' && head.level <= 2 && PLAN_HEAD_RE.test(inlineText(head.inlines).trim())) || boldPlanLine(head) !== null)) continue
    const ends = head.kind === 'heading'
      ? (b: Block) => b.kind === 'heading' && b.level <= head.level
      : (b: Block) => b.kind === 'heading' || b.kind === 'callout' || boldLabel(b) !== null
    const next = blocks.findIndex((b, j) => j > i && ends(b))
    const end = next < 0 ? blocks.length : next
    if (end - i > 1) {
      out.push({ start: i, end })
      i = end - 1
    }
  }
  return out
}
// the first plan section, or null
export function planSection(blocks: Block[]): { start: number; end: number } | null {
  return planSections(blocks)[0] ?? null
}

// The reply around its plans: what stands between them draws as a reply
// does, each plan as the card ExitPlanMode's result gets.
export function renderReplyPlan(t: Table, blocks: Block[], p: Palette, o: RenderOptions, secs: { start: number; end: number }[]): RenderElement {
  const children: RenderElement[] = []
  let at = 0
  for (const sec of secs) {
    const before = blocks.slice(at, sec.start)
    if (before.length) children.push(renderReply(t, before, p, { ...o, first: at === 0 ? o.first : true, summary: false }))
    const card = renderPlan(t, blocks.slice(sec.start, sec.end), p, { columns: o.columns, ...(o.fileLink ? { fileLink: o.fileLink } : {}) })
    children.push(t.Box({ flexDirection: 'column', marginTop: before.length || at > 0 || o.first ? 1 : 0, children: [card] }))
    at = sec.end
  }
  const after = blocks.slice(at)
  if (after.length) children.push(renderReply(t, after, p, { ...o, first: true }))
  return t.Box({ flexDirection: 'column', children })
}

function renderBlock(c: Ctx, b: Block): RenderElement {
  const { t, p, m } = c
  switch (b.kind) {
    case 'paragraph': {
      // Claude's own planning note, drawn italic in a quiet color so the
      // real answer stands out
      if (isPrivateNote(inlineText(b.inlines))) {
        return t.Box({ width: prose(m), children: [t.Text({ wrap: 'wrap', italic: true, color: p.private, children: cut(inlineText(b.inlines)) })] })
      }
      return t.Box({ width: prose(m), children: [t.Text({ wrap: 'wrap', children: renderInlines(c, b.inlines) })] })
    }
    case 'heading':
      return t.Text({
        weight: 'semibold',
        // H2 one step under H1, toward `meta`, so section levels survive a
        // long reply; with no heading color (the light pair) both take the
        // terminal's text color, since its hex is unknown to blend from
        color: b.level >= 3 ? p.heading3 : b.level === 2 && p.heading ? blend(p.heading, p.meta, H2_STEP) : p.heading,
        children: renderInlines(c, b.inlines),
      })
    case 'code':
      return renderFence(c, b.lang, b.source)
    case 'list':
      return renderList(c, b.items)
    case 'rule':
      return t.Text({ color: p.rule, children: [G.rule.repeat(Math.min(m, CARD_MIN))] })
    case 'raw':
      return engineMarkdown(t, b.text)
    case 'quote':
      return renderQuote(c, b.blocks)
    case 'table':
      return renderTable(c, b.header, b.align, b.rows, b.raw)
    case 'callout':
      return renderCallout(c, b.title, b.rows, b.tone, b.alert)
  }
}

// a fence with no language (or a plain-text one) whose rows are mostly
// arrows, box-drawing, block or shape glyphs, or their ASCII stand-ins, is
// a picture, not code
const DIAGRAM_LANGS = new Set(['', 'text', 'txt', 'ascii', 'diagram'])

function isDrawingGlyph(code: number): boolean {
  return (code >= 0x2190 && code <= 0x21ff) || (code >= 0x2500 && code <= 0x25ff)
}

// the same pictures drawn in plain ASCII: a corner or tree branch (`+--`,
// `|--`, `` `-- ``), a line into a corner (`--+`), a two-dash arrow (`-->`,
// `<==`), a row boxed at both ends, or a connector row of `|`, `v`, `^`.
// One dash is code's (`->`, `=>`), so it never counts, nor a corner after a
// `+` (a diffstat's `+++---`)
const ASCII_DRAWN = [
  /(?<!\+)[+|`\\][-=]{2,}/,
  /[-=]{2,}[+|]/,
  /<[-=]{2,}|[-=]{2,}>/,
  /^\s*\|.*\|\s*$/,
  /^[\s|v^]*[|v^][\s|v^]*$/,
]

function isDrawnRow(row: string): boolean {
  return [...row].some(ch => isDrawingGlyph(ch.codePointAt(0)!)) || ASCII_DRAWN.some(re => re.test(row))
}

function isDiagram(lang: string, source: string): boolean {
  if (!DIAGRAM_LANGS.has(lang.toLowerCase())) return false
  const rows = source.split('\n').filter(l => l.trim() !== '')
  const drawn = rows.filter(isDrawnRow).length
  return rows.length > 0 && drawn * 2 >= rows.length
}

// what a fence draws, worked out once for renderFence and blockRows so the
// quote bar cannot drift from the card (0.4.0 dropped the short header in
// renderFence alone, and the bar ran a row long until 0.4.9)
interface FenceShape {
  code: string
  lines: string[]
  diagram: boolean
  gutter: boolean // the numbered gutter and the header row, past 8 lines
  digits: number
  width: number // the card, padding included
}

function fenceShape(lang: string, source: string, m: number): FenceShape {
  // tabs expand here: the terminal jumps a tab without painting the card's
  // tint, and the engine counts it as one cell (as renderDiff does)
  const code = source.replace(/\n$/, '').replace(/\t/g, '    ')
  const lines = code === '' ? [] : code.split('\n')
  const diagram = isDiagram(lang, code)
  const gutter = !diagram && lines.length > 8
  const digits = String(lines.length).length
  const widest = Math.max(0, ...lines.map(cellWidth))
  const header = cellWidth(lang) + (gutter ? cellWidth(`${lines.length} lines`) + 2 : 0)
  const width = cardWidth(m, Math.max(widest + (gutter ? digits + 2 : 0), header) + 2)
  return { code, lines, diagram, gutter, digits, width }
}

// rows a fence draws: the header, then a row per line, more where a code
// line wraps (its indent counts, the engine keeps leading spaces); a
// diagram's rows are cut, never wrapped
function fenceRows(s: FenceShape): number {
  const text = s.width - 2 - (s.gutter ? s.digits + 2 : 0)
  const wrapped = (l: string) => wrappedLines([{ kind: 'text', text: l.replace(/^ +/, i => 'x'.repeat(i.length)) }], text)
  const body = s.diagram ? s.lines.length : s.lines.reduce((n, l) => n + wrapped(l), 0)
  return (s.gutter ? 1 : 0) + Math.max(1, body)
}

// tinted card sized to its code: dim language left and line count right in
// the header row, glass's own highlighter below, a gutter once long. A
// diagram draws as typed: no header or gutter, rows cut at the card edge,
// since a wrapped row breaks every box and arrow below it
function renderFence(c: Ctx, lang: string, source: string): RenderElement {
  const { t, p } = c
  const { code, lines: codeLines, diagram, gutter, digits, width } = fenceShape(lang, source, c.m)
  const lines = codeLines.length
  const children: RenderElement[] = []
  // a short fence has no header row: the highlighter colors by the
  // language and the code says what it is (proposal 14, 2026-10-04)
  if (gutter) {
    children.push(
      t.Box({
        flexDirection: 'row',
        children: [
          t.Text({ color: p.faint, children: [lang ? lang.toUpperCase() : ''] }),
          t.Box({ flexGrow: 1, children: [] }),
          t.Text({ color: p.faint, children: [`${lines} lines`] }),
        ],
      }),
    )
  }
  // the body is glass's own highlighter (hooks/highlight.ts), one row per
  // line, the gutter in `faint` once over 8 lines: the engine's `Code`
  // paints with a theme the owner rejected (2026-10-03)
  highlight(code, lang.toLowerCase()).forEach((spans, i) => {
    // a blank line is one space, so its row is drawn: a Text with no text
    // may measure no rows at all, and the card would lose its blank lines
    const body = t.Text({
      wrap: diagram ? 'truncate-end' : 'wrap',
      children: spans.length === 0 ? [' '] : spans.flatMap((s): RenderNode[] => (s.kind === 'plain' ? cut(s.text) : [t.Text({ color: codeColor(p, s.kind), children: cut(s.text) })])),
    })
    children.push(
      gutter
        ? t.Box({
            flexDirection: 'row',
            children: [
              t.Text({ color: p.faint, children: [String(i + 1).padStart(digits) + '  '] }),
              t.Box({ flexGrow: 1, flexShrink: 1, children: [body] }),
            ],
          })
        : body,
    )
  })
  return t.Box({
    flexDirection: 'column',
    width,
    backgroundColor: p.blockBg,
    paddingLeft: 1,
    paddingRight: 1,
    children,
  })
}


// where each item sits: a child hangs off its parent's text column, so
// under `1. Install` the ring lands under the `I`, as CommonMark renderers
// and Claude Desktop draw it (`depth * 2` put it under the period); ordered
// markers pad to the widest at their own depth
type ListLayout = { indent: number[]; numWidth: number[] }
function listLayout(items: ListItem[]): ListLayout {
  const numWidth: number[] = []
  for (const it of items) {
    if (/^\d/.test(it.marker) && !it.task) numWidth[it.depth] = Math.max(numWidth[it.depth] ?? 0, cellWidth(it.marker))
  }
  const cols: number[] = []
  const marks: number[] = []
  const indent = items.map(it => {
    const d = it.depth
    const col = d === 0 ? 0 : (cols[d - 1] ?? 0) + (marks[d - 1] ?? 2)
    cols[d] = col
    marks[d] = itemMarker(it, numWidth[d] ?? 0)
    return col
  })
  return { indent, numWidth: Array.from(numWidth, n => n ?? 0) }
}

// A checklist's progress: tasks done of all its tasks, any depth. None for
// a list with under three tasks or nothing checked yet: a rail that reads
// `0 of 3` says only what the empty boxes say.
const RAIL_CELLS = 20
function taskProgress(items: ListItem[]): { done: number; total: number } | null {
  const tasks = items.filter(it => it.task !== undefined)
  const done = tasks.filter(it => it.task === 'done').length
  return tasks.length >= 3 && done > 0 ? { done, total: tasks.length } : null
}

// `<heavy rule><dashes>  2 of 5`: the done part in `ok`, the rest `faint`.
// One cell at least once a task is done, and never full until all are.
function renderRail(c: Ctx, done: number, total: number): RenderElement {
  const { t, p } = c
  const cells = done === total ? RAIL_CELLS : Math.min(RAIL_CELLS - 1, Math.max(1, Math.round((done / total) * RAIL_CELLS)))
  return t.Text({
    children: [
      t.Text({ color: p.ok, children: [G.railDone.repeat(cells)] }),
      t.Text({ color: p.faint, children: [G.railLeft.repeat(RAIL_CELLS - cells)] }),
      t.Text({ color: p.meta, children: [`  ${done} of ${total}`] }),
    ],
  })
}

function renderList(c: Ctx, items: ListItem[]): RenderElement {
  const { t, p, m } = c
  const progress = taskProgress(items)
  const firstTask = items.findIndex(it => it.task !== undefined)
  const { indent, numWidth } = listLayout(items)
  const marker = (it: ListItem): RenderElement => {
    // a done task is the one list mark that gets a color, as in tidepool
    if (it.task === 'done') return t.Text({ color: p.ok, children: [G.check + ' '] })
    if (it.task === 'todo') return t.Text({ color: p.bullet, children: [G.box + ' '] })
    // numbers right-aligned, so `9.` and `10.` end on one column
    if (/^\d/.test(it.marker)) return t.Text({ color: p.orderedNum, children: [it.marker.padStart(numWidth[it.depth] ?? 0) + ' '] })
    return t.Text({ color: p.bullet, children: [(it.depth > 0 ? G.ring : G.dot) + ' '] })
  }
  const row = (it: ListItem, i: number, air: boolean) =>
    t.Box({
      flexDirection: 'row',
      // nested items end at the measure like everything else
      width: Math.max(10, prose(m) - indent[i]!),
      marginLeft: indent[i],
      ...(air ? { marginTop: 1 } : {}),
      children: [
        marker(it),
        t.Box({
          flexGrow: 1,
          flexShrink: 1,
          children: [t.Text({ wrap: 'wrap', children: renderInlines(c, it.inlines) })],
        }),
      ],
    })
  return t.Box({
    flexDirection: 'column',
    // the rail sits right above the first task: a list that opens with
    // numbered steps and ends in a checklist had it over the steps (0.26.2)
    children: items.flatMap((it, i) => (progress && i === firstTask ? [renderRail(c, progress.done, progress.total), item(it, i)] : [item(it, i)])),
  })
  function item(it: ListItem, i: number): RenderElement {
    {
      // zero rows between items, except one each side of a card under an
      // item: text touching a tint read as a glitch
      const air = i > 0 && (items[i - 1]!.blocks?.length ?? 0) > 0
      if (!it.blocks?.length) return row(it, i, air)
      // a fence typed under the item sits under its text, at the text's
      // left edge, as wide as the item's text at most (0.4.22)
      const under = indent[i]! + itemMarker(it, numWidth[it.depth] ?? 0)
      const inner = { ...c, m: Math.max(10, m - under) }
      return t.Box({
        flexDirection: 'column',
        children: [row(it, i, air), ...it.blocks.map(b => t.Box({ marginLeft: under, marginTop: 1, children: [renderBlock(inner, b)] }))],
      })
    }
  }
}

// cells an item's marker takes before its text
function itemMarker(it: ListItem, numWidth: number): number {
  return /^\d/.test(it.marker) && !it.task ? numWidth + 1 : 2
}

// A quote: a thin continuous bar down the left edge, one quarter-block
// glyph per row of the quote (the row count estimated from the same
// wrapping the engine applies), a space, then the inner blocks at `M - 2`
// with a blank row between them. No tint.
function renderQuote(c: Ctx, blocks: Block[]): RenderElement {
  const { t, p, m } = c
  // quoted prose keeps the prose color: a `meta` step was tried and the
  // owner wanted the color back (2026-10-11); `tone` stays for a block
  // that may want it later
  const inner = { ...c, m: m - 2 }
  const height = quoteRows(blocks, m)
  return t.Box({
    flexDirection: 'row',
    children: [
      t.Box({ width: 2, flexShrink: 0, children: [t.Text({ color: p.quoteBar, children: [Array(height).fill(G.mark).join('\n')] })] }),
      t.Box({
        flexDirection: 'column',
        flexGrow: 1,
        flexShrink: 1,
        width: m - 2,
        rowGap: 1,
        children: blocks.map(b => renderBlock(inner, b)),
      }),
    ],
  })
}

// rows a quote takes at measure `m`: its blocks at `m - 2`, a blank between
export function quoteRows(blocks: Block[], m: number): number {
  const w = m - 2
  const rows = blocks.reduce((n, b) => n + blockRows(b, w), 0) + Math.max(0, blocks.length - 1)
  return Math.max(1, rows)
}

// rows a block takes at measure `m`, mirroring what renderBlock draws
function blockRows(b: Block, m: number): number {
  switch (b.kind) {
    case 'paragraph':
      return wrappedLines(b.inlines, prose(m))
    case 'heading':
      return wrappedLines(b.inlines, m)
    case 'code':
      return fenceRows(fenceShape(b.lang, b.source, m))
    case 'list': {
      const { indent, numWidth } = listLayout(b.items)
      return (taskProgress(b.items) ? 1 : 0) + b.items.reduce((n, it, i) => {
        const marker = itemMarker(it, numWidth[it.depth] ?? 0)
        const width = Math.max(10, prose(m) - indent[i]!) - marker
        const air = i > 0 && (b.items[i - 1]!.blocks?.length ?? 0) > 0 ? 1 : 0
        const under = (it.blocks ?? []).reduce((k, inner) => k + 1 + blockRows(inner, Math.max(10, m - indent[i]! - marker)), 0)
        return n + air + wrappedLines(it.inlines, width) + under
      }, 0)
    }
    case 'rule':
      return 1
    case 'raw':
      return wrappedLines([{ kind: 'text', text: b.text }], m)
    case 'quote':
      return quoteRows(b.blocks, m)
    case 'table':
      // a table too wide even squeezed is the engine's Markdown, estimated as raw is
      return tableRows(b.header, b.align, b.rows, m) ?? wrappedLines([{ kind: 'text', text: b.raw }], m)
    case 'callout': {
      // an alert with no body yet is its title alone
      if (b.alert && b.rows.length === 0) return 1
      const lead = calloutLead(b.tone, b.alert)
      const rowWidth = (r: CalloutRow) => lead + inlineWidth(r.inlines) + 1
      const width = cardWidth(prose(m), Math.max(0, ...b.rows.map(rowWidth)))
      const textWidth = width - lead - 1
      return 1 + Math.max(1, b.rows.reduce((n, r) => n + wrappedLines(r.inlines, textWidth), 0))
    }
  }
}

// each column's width: its widest cell, header included
function tableWidths(header: Inline[][], rows: Inline[][][], trails: (number[] | null)[]): number[] {
  return Array.from({ length: header.length }, (_, col) =>
    Math.max(1, inlineWidth(header[col] ?? []), ...rows.map((r, i) => inlineWidth(r[col] ?? []) + (trails[col]?.[i] ?? 0))),
  )
}

// `42`, `-3`, `1.5k`, `$12`, `80%`, `12ms`; an empty or placeholder cell does not decide
function numericColumn(rows: Inline[][][], col: number): boolean {
  const cells = rows.map(r => inlineText(r[col] ?? []).trim()).filter(x => x !== '' && !PLACEHOLDER_RE.test(x))
  return cells.length > 0 && cells.every(x => NUMERIC_RE.test(x))
}

// a numeric cell: its whole part with any sign or currency mark, its
// fraction with the point, its unit
const DECIMAL_RE = /^(\D*\d[\d,]*)(\.\d+)?(\D.*)?$/
// Per column, the cells to leave after each row's number so the decimal
// points line up (`1.2`, `12.25` and `340` in one column); null where the
// column is not numbers of one unit, or the markdown names its side. A
// placeholder or an empty cell takes none: it sits at the right edge.
function decimalTrails(align: (Align | null)[], rows: Inline[][][], cols: number): (number[] | null)[] {
  return Array.from({ length: cols }, (_, col) => {
    if (align[col] != null || !numericColumn(rows, col)) return null
    let unit: string | null = null
    let mixed = false
    const fracs = rows.map(r => {
      const x = inlineText(r[col] ?? []).trim()
      if (x === '' || PLACEHOLDER_RE.test(x)) return -1
      const m = DECIMAL_RE.exec(x)
      const u = m?.[3] ?? ''
      if (!m || (unit !== null && unit !== u)) mixed = true
      unit = u
      return (m?.[2] ?? '').length
    })
    const widest = Math.max(0, ...fracs)
    if (mixed || fracs.every(f => f < 0 || f === widest)) return null
    return fracs.map(f => (f < 0 ? 0 : widest - f))
  })
}

// the column widths glass draws the table with at measure `m`, two cells
// kept free: too wide, the widest column gives up a cell at a time down to
// COL_MIN; null when even that does not fit. The quote bar asks the same
// question renderTable does.
function tableColumns(header: Inline[][], align: (Align | null)[], rows: Inline[][][], m: number): number[] | null {
  const widths = tableWidths(header, rows, decimalTrails(align, rows, header.length))
  const room = m - 2 - 2 * (header.length - 1)
  let over = widths.reduce((a, w) => a + w, 0) - room
  while (over > 0) {
    const widest = widths.indexOf(Math.max(...widths))
    if ((widths[widest] ?? 0) <= COL_MIN) return null
    widths[widest]!--
    over--
  }
  return widths
}

// rows the table draws at measure `m`: the header, its rule, then each row
// as tall as its tallest cell once wrapped to its column; null where glass
// does not draw it
function tableRows(header: Inline[][], align: (Align | null)[], rows: Inline[][][], m: number): number | null {
  const widths = tableColumns(header, align, rows, m)
  if (!widths) return null
  const tall = (cells: Inline[][]) => Math.max(1, ...widths.map((w, i) => wrappedLines(cells[i] ?? [], w)))
  return tall(header) + 1 + rows.reduce((n, r) => n + tall(r), 0)
}

// row-separator table: bold header, one rule, two-cell gaps, no verticals;
// numeric columns right-align unless the markdown says otherwise, on the
// decimal point when they share a unit (decimalTrails); a table
// wider than the measure squeezes its widest columns and the cells past
// their column wrap inside it, styling kept (they were cut in the middle,
// so a sentence lost its middle words); it falls back to the engine's
// renderer only when no squeeze is enough
function renderTable(c: Ctx, header: Inline[][], align: (Align | null)[], rows: Inline[][][], raw: string): RenderElement {
  const { t, p } = c
  const cols = header.length
  const widths = tableColumns(header, align, rows, c.m)
  if (!widths) return engineMarkdown(t, raw, true)
  const trails = decimalTrails(align, rows, cols)
  // a squeezed table: each cell sits in a box its column wide and wraps
  // there. A table that fits keeps one padded Text per cell, as before.
  const wraps = tableWidths(header, rows, trails).some((w, i) => w > (widths[i] ?? 0))
  // worked out once per column, not once per cell
  const sides: Align[] = Array.from({ length: cols }, (_, col) => align[col] ?? (numericColumn(rows, col) ? 'right' : 'left'))
  // `row`: the body row's index, -1 for the header
  const cell = (inlines: Inline[], col: number, row: number): RenderElement => {
    const isHeader = row < 0
    // the cells kept after a number, so its point sits under the others'
    const trail = isHeader ? 0 : (trails[col]?.[row] ?? 0)
    const pad = Math.max(0, (widths[col] ?? 0) - inlineWidth(inlines) - trail)
    const a: Align = sides[col] ?? 'left'
    // the header sits where its column's cells do, so `Count` ends over its numbers
    const last = col === cols - 1
    // the last column never pads to its right, nor to its left when empty
    const left = last && inlineWidth(inlines) === 0 ? 0 : a === 'right' ? pad : a === 'center' ? Math.floor(pad / 2) : 0
    const right = last ? 0 : pad - left + trail
    if (wraps) {
      return t.Box({
        width: widths[col] ?? 0,
        flexShrink: 0,
        ...(last ? {} : { marginRight: 2 }),
        children: [t.Text({ wrap: 'wrap', ...(isHeader ? { weight: 'semibold' as const, color: p.bold } : {}), children: [' '.repeat(left), ...renderInlines(c, inlines)] })],
      })
    }
    return t.Text({
      ...(isHeader ? { weight: 'semibold' as const, color: p.bold } : {}),
      children: [' '.repeat(left), ...renderInlines(c, inlines), ' '.repeat(right) + (last ? '' : '  ')],
    })
  }
  const line = (cells: Inline[][], row: number) =>
    t.Box({
      flexDirection: 'row',
      children: Array.from({ length: cols }, (_, col) => cell(cells[col] ?? [], col, row)),
    })
  return t.Box({
    flexDirection: 'column',
    children: [
      line(header, -1),
      t.Text({ color: p.rule, children: [widths.map(w => G.rule.repeat(w)).join('  ')] }),
      ...rows.map((r, i) => line(r, i)),
    ],
  })
}

// lines a run of inlines takes when wrapped at `width`, the way the engine
// wraps: at spaces, a word wider than the line broken across lines
function wrappedLines(inlines: Inline[], width: number): number {
  if (width < 1) return 1
  let lines = 0
  for (const raw of inlineText(inlines).split('\n')) {
    lines++
    let col = 0
    for (const word of raw.split(' ')) {
      const w = cellWidth(word)
      if (w === 0 && col === 0) continue
      const need = col === 0 ? w : col + 1 + w
      if (need <= width) {
        col = need
      } else if (w > width) {
        // a word wider than the line starts on a fresh line and is chopped
        if (col > 0) lines++
        const chopped = chopRows(word, width)
        lines += chopped.rows - 1
        col = chopped.last
      } else {
        lines++
        col = w
      }
    }
  }
  return lines
}

// The Bottom line card. The title sits above the card as a plain bold line;
// only the labelled rows live inside, sized to the longest row. A thin
// continuous bar down the left edge: a quarter-block glyph on every row of
// the card, the row count computed from the same wrapping the engine
// applies. Compact: no padding and no blank rows; the colored label column
// keeps the rows apart.
// tone 'tip' (0.18.0) is the prompt tip: same card, the palette's `mark`
// gold for the title, bar and labels so it never reads as a Bottom line,
// and the Try row (the rewritten prompt) italic in `ok`: the better
// version. `accentUser` was 0.18.0; prism's is coral, beside its error red.
// A GitHub alert (`alert`) is the same card with no label column: its title
// is the kind (`Warning`), title and bar in that kind's color, each
// paragraph a row. With no body yet it is the title alone.
function renderCallout(c: Ctx, title: string, rows: CalloutRow[], tone?: 'tip', alert?: Alert): RenderElement {
  const { t, p } = c
  const tip = tone === 'tip'
  const lw = labelWidth(tone)
  const bar = alert ? p[ALERT_COLOR[alert]]! : tip ? p.mark : p.calloutBar
  if (alert && rows.length === 0) return t.Text({ weight: 'semibold', color: bar, children: [title] })
  const lead = calloutLead(tone, alert)
  const rowWidth = (r: CalloutRow) => lead + inlineWidth(r.inlines) + 1
  const width = cardWidth(prose(c.m), Math.max(0, ...rows.map(rowWidth)))
  const textWidth = width - lead - 1
  const lines = rows.map(r => wrappedLines(r.inlines, textWidth))
  // each row's wrapped lines; the title is outside the card
  const height = Math.max(1, lines.reduce((n, l) => n + l, 0))
  const labelColor = (r: CalloutRow) => (tip ? (r.label === 'Try' ? p.ok : p.mark) : p[LABEL_COLOR[r.label] ?? 'calloutText'])
  const rowText = (r: CalloutRow) =>
    tip && r.label === 'Try'
      ? t.Text({ color: p.ok, italic: true, wrap: 'wrap', children: renderInlines({ ...c, tone: p.ok }, r.inlines) })
      : t.Text({ color: p.calloutText, wrap: 'wrap', children: renderInlines(c, r.inlines) })
  const card = t.Box({
    flexDirection: 'row',
    width,
    backgroundColor: p.blockBg,
    children: [
      t.Box({ width: 1, children: [t.Text({ color: bar, children: [Array(height).fill(G.mark).join('\n')] })] }),
      t.Box({
        flexDirection: 'column',
        flexGrow: 1,
        flexShrink: 1,
        paddingLeft: 1,
        children: rows.map(r =>
          t.Box({
            flexDirection: 'row',
            children: [
              // a fixed-width box, so a long row never squeezes the label column
              ...(alert
                ? []
                : [
                    t.Box({
                      width: lw + 2,
                      flexShrink: 0,
                      children: [t.Text({ weight: 'semibold', color: labelColor(r), children: [r.label.padEnd(lw) + '  '] })],
                    }),
                  ]),
              t.Box({
                flexGrow: 1,
                flexShrink: 1,
                paddingRight: 1,
                children: [rowText(r)],
              }),
            ],
          }),
        ),
      }),
    ],
  })
  return t.Box({
    flexDirection: 'column',
    children: [t.Text({ weight: 'semibold', color: bar, children: [tip ? G.pencil + ' ' + title : title] }), card],
  })
}

function renderInlines(c: Ctx, inlines: Inline[]): RenderNode[] {
  const { t, p } = c
  return inlines.flatMap((n): RenderNode[] => {
    switch (n.kind) {
      case 'text':
        return c.tone ? [t.Text({ color: c.tone, children: renderProse(c, n.text) })] : renderProse(c, n.text)
      case 'bold':
        // bold keeps its own color inside a muted block
        return [t.Text({ weight: 'semibold', color: p.bold, children: renderInlines({ ...c, tone: undefined }, n.children) })]
      case 'italic':
        return [t.Text({ italic: true, children: renderInlines(c, n.children) })]
      case 'strike':
        return [t.Text({ strikethrough: true, children: renderInlines(c, n.children) })]
      case 'link':
        return [renderLink(c, n.text, n.href, n.label)]
      case 'code':
        return [renderCode(c, n.text)]
    }
  })
}

// Prose outside backticks, painted: command
// spans once there is evidence (`git push --follow-tags`, never `make
// sure`), then paths and URLs anywhere (`README.md`, `~/.zshrc`,
// `src/main.rs:42` with its line number in the number color).
function renderProse(c: Ctx, text: string): RenderNode[] {
  const { t, p } = c
  const out: RenderNode[] = []
  const spans = proseSpans(text)
  let pos = 0
  const colored = (s: string, kind: SpanKind): RenderNode[] => (kind === 'plain' ? cut(s) : [t.Text({ color: p[kind], children: cut(s) })])
  for (const s of spans) {
    if (s.start > pos) out.push(...renderWords(c, text.slice(pos, s.start)))
    out.push(...colored(text.slice(s.start, s.end), s.kind))
    pos = s.end
  }
  if (pos < text.length) out.push(...renderWords(c, text.slice(pos)))
  return out
}

// paths and URLs in a run of plain prose
function renderWords(c: Ctx, text: string): RenderNode[] {
  if (!/[/.@]/.test(text)) return cut(text)
  const { t, p } = c
  const out: RenderNode[] = []
  let buf = ''
  const flush = () => {
    if (buf) out.push(...cut(buf))
    buf = ''
  }
  for (const part of text.split(/(\s+)/)) {
    const { lead, word, tail } = bareWord(part)
    if (!word) {
      buf += part
      continue
    }
    if (isUrl(word)) {
      buf += lead
      flush()
      out.push(t.Text({ color: p.url, underline: true, children: cut(word) }))
      buf += tail
      continue
    }
    const path = pathLike(word)
    if (path) {
      buf += lead
      flush()
      const drawn = [t.Text({ color: p.path, children: cut(path.path) }), ...(path.lineno ? [t.Text({ color: p.num, children: [path.lineno] })] : [])]
      const href = c.link?.(path.path, lineOf(path.lineno)) ?? null
      if (href) out.push(t.Link({ href, children: drawn }))
      else out.push(...drawn)
      buf += tail
      continue
    }
    buf += part
  }
  flush()
  return out
}

// A link: its label underlined in the URL color, a Link when the href is one
// the element takes. A label with markup draws its own inlines. An href that
// names a file (`hooks/render.ts#L42`) is a path: the path color, and the
// file viewer's link where file links are on, as the same path typed bare is.
function renderLink(c: Ctx, label: string, href: string, inlines?: Inline[]): RenderElement {
  const { t, p } = c
  // no file links inside the label: a Link never nests in a Link
  const body = inlines ? renderInlines({ t, p, m: c.m }, inlines) : cut(label)
  const safe = safeHref(href)
  if (safe) return t.Link({ href: safe, children: [t.Text({ color: p.url, underline: true, children: body })] })
  const file = fileTarget(href)
  if (!file) return t.Text({ color: p.url, underline: true, children: body })
  const drawn = t.Text({ color: p.path, children: body })
  const to = c.link?.(file.path, file.line) ?? null
  return to ? t.Link({ href: to, children: [drawn] }) : drawn
}

// the file an href names, with its line (`#L42` or `:42`); null for an
// anchor, another scheme, or a query
function fileTarget(href: string): { path: string; line: number | null } | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith('file://')) return null
  const [raw = '', frag = ''] = href.replace(/^file:\/\//, '').split('#')
  if (raw === '' || /[\s?%]/.test(raw)) return null
  const colon = /^(.+?):(\d+)(?::\d+)?$/.exec(raw)
  const hash = /^L(\d+)/.exec(frag)
  const line = hash ? Number(hash[1]) : colon ? Number(colon[2]) : null
  return { path: colon ? colon[1]! : raw, line: line !== null && line > 0 ? line : null }
}

// the Link element refuses the whole tree on a bad href, so be strict
function safeHref(href: string): string | null {
  try {
    const u = new URL(href)
    const ok = u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === 'localhost')
    if (!ok || u.username || u.password || u.href.length > 2048) return null
    if (!/^[\x21-\x7e]+$/.test(u.href)) return null
    return u.href
  } catch {
    return null
  }
}

// Inline code is color only, as Claude Desktop and the Codex TUI draw it:
// shell tokens in their kind colors, paths in the path color underlined,
// anything else in the code color. No tint, no padding. A span that is a
// URL whole is a link like any other, so a wrapped one stays one click
// (0.15.3: the engine's own renderer does this since 2.1.302).
function renderCode(c: Ctx, code: string): RenderElement {
  const { t, p } = c
  if (!/\s/.test(code) && safeHref(code)) return renderLink(c, code, code)
  const spans = shellSpans(code)
  if (spans) {
    return t.Text({
      children: spans.flatMap((s): RenderNode[] => (s.kind === 'plain' ? cut(s.text) : [t.Text({ color: p[s.kind], children: cut(s.text) })])),
    })
  }
  if (PATH_RE.test(code)) {
    const drawn = t.Text({ color: p.path, children: cut(code) })
    const path = c.link ? pathLike(code) : null
    const href = path ? c.link!(path.path, lineOf(path.lineno)) : null
    return href ? t.Link({ href, children: [drawn] }) : drawn
  }
  return t.Text({ color: p.code, children: cut(code) })
}

// `:42` or `:42:7` after a path: the line, else null
function lineOf(lineno: string): number | null {
  const n = parseInt(lineno.slice(1), 10)
  return Number.isFinite(n) && n > 0 ? n : null
}
