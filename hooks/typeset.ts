// Typeset prose (the `typography` option): straight quotes become curly, an
// apostrophe its own glyph, three dots an ellipsis, a spaced `->` an arrow.
// Prose only: code spans, fences, link labels, and what shell.ts reads as a
// command in running text all stay as typed, so anything a reader may copy
// into a shell is the bytes Claude wrote. The pass runs on the parsed
// blocks, before drawing, so every row estimate (the quote bar, the card
// edges) measures the text that is drawn. Copy takes the stored answer,
// which is never typeset.
import type { Block, Inline, ListItem } from './markdown'
import { proseSpans } from './shell'

const cp = (n: number) => String.fromCodePoint(n)
const LDQ = cp(0x201c)
const RDQ = cp(0x201d)
const LSQ = cp(0x2018)
const RSQ = cp(0x2019)
const DOTS = cp(0x2026)
const RARR = cp(0x2192)
const LARR = cp(0x2190)

// A pair opens after a space, an opening parenthesis or the start, and
// closes before a space, sentence punctuation or the end: `x="y"` and
// `{"a": 1}` are code and match neither. One pair holds 300 characters at
// most, so a stray quote never reaches a far one.
const DOUBLE_RE = /(^|[\s(])"(\S(?:[^"]{0,300}\S)?)"(?=$|[\s.,;!?)])/g
const SINGLE_RE = /(^|[\s(])'(\S(?:[^']{0,300}\S)?)'(?=$|[\s.,;!?)])/g
const APOSTROPHE_RE = /(\p{L})'(?=\p{L})/gu
// three dots that end a word or a clause: not a spread (`...args`), a range
// (`a...b`) or a path (`src/.../x`)
const DOTS_RE = /(?<![./])\.\.\.(?![./\w])/g

export function typesetText(s: string): string {
  if (!/["']|\.\.\.| -> | <- /.test(s)) return s
  return s
    .replace(DOTS_RE, DOTS)
    .replace(/ -> /g, ` ${RARR} `)
    .replace(/ <- /g, ` ${LARR} `)
    .replace(DOUBLE_RE, (_, lead: string, body: string) => lead + LDQ + body + RDQ)
    .replace(SINGLE_RE, (_, lead: string, body: string) => lead + LSQ + body + RSQ)
    .replace(APOSTROPHE_RE, `$1${RSQ}`)
}

// a text run: typeset between the spans shell.ts reads as a command
function typesetProse(text: string): string {
  let out = ''
  let pos = 0
  for (const s of proseSpans(text)) {
    if (s.start > pos) out += typesetText(text.slice(pos, s.start))
    out += text.slice(s.start, s.end)
    pos = s.end
  }
  return out + typesetText(text.slice(pos))
}

function typesetInlines(inlines: Inline[]): Inline[] {
  return inlines.map((n): Inline => {
    if (n.kind === 'text') return { kind: 'text', text: typesetProse(n.text) }
    if (n.kind === 'bold' || n.kind === 'italic' || n.kind === 'strike') return { kind: n.kind, children: typesetInlines(n.children) }
    return n
  })
}

const typesetItem = (it: ListItem): ListItem => ({ ...it, inlines: typesetInlines(it.inlines), ...(it.blocks ? { blocks: typeset(it.blocks) } : {}) })

export function typeset(blocks: Block[]): Block[] {
  return blocks.map((b): Block => {
    switch (b.kind) {
      case 'paragraph':
      case 'heading':
        return { ...b, inlines: typesetInlines(b.inlines) }
      case 'list':
        return { ...b, items: b.items.map(typesetItem) }
      case 'quote':
        return { ...b, blocks: typeset(b.blocks) }
      case 'table':
        return { ...b, header: b.header.map(typesetInlines), rows: b.rows.map(r => r.map(typesetInlines)) }
      case 'callout':
        return { ...b, rows: b.rows.map(r => ({ ...r, inlines: typesetInlines(r.inlines) })) }
      default:
        return b
    }
  })
}
