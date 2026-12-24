// A small markdown reader for assistant replies. It covers what the mod
// draws itself: paragraphs, headings, lists, fences, rules, tables, quotes
// and the Bottom line callout (plus the prompt tip card). Raw html is kept for the engine's own
// Markdown element. Streaming-safe: unclosed markup stays literal, and a
// callout, once its head line is seen, stays a callout as rows arrive.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'bold' | 'italic' | 'strike'; children: Inline[] }
  // `label`: the label's own inlines when it carries markup (`[`a.ts`](a.ts)`);
  // `text` is always its plain text
  | { kind: 'link'; text: string; href: string; label?: Inline[] }

// `blocks`: fences (0.4.22), tables (0.24.0) and paragraphs indented under
// the item, drawn under its text
export type ListItem = { depth: number; marker: string; task?: 'todo' | 'done'; inlines: Inline[]; blocks?: Block[] }
export type CalloutRow = { label: string; inlines: Inline[] }
export type Align = 'left' | 'center' | 'right'
export type Alert = 'note' | 'tip' | 'important' | 'warning' | 'caution'

export type Block =
  | { kind: 'paragraph'; inlines: Inline[] }
  | { kind: 'heading'; level: number; inlines: Inline[] }
  | { kind: 'code'; lang: string; source: string }
  | { kind: 'list'; items: ListItem[] }
  | { kind: 'rule' }
  | { kind: 'raw'; text: string }
  | { kind: 'quote'; blocks: Block[] }
  // align: null where the separator names none (`---`), so a numeric column can right-align
  | { kind: 'table'; header: Inline[][]; align: (Align | null)[]; rows: Inline[][][]; raw: string }
  // tone 'tip': the prompt tip card (0.18.0), Why / Try rows in the mark color
  // alert: a GitHub alert (`> [!WARNING]`): the same card, no label column,
  // title and bar in the kind's color
  | { kind: 'callout'; title: string; rows: CalloutRow[]; tone?: 'tip'; alert?: Alert }

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const TASK_RE = /^\[([ xX])\]\s+(.*)$/
// a closing run of `#` needs a space before it: `## Why C#` keeps its `#`
const HEADING_RE = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/
const RULE_RE = /^\s*([-*_])(\s*\1){2,}\s*$/
const TABLE_SEP_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/
// the info string may carry attributes after the language: ```ts title=x
const FENCE_RE = /^(\s{0,3})(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/
// a fence indented under a list item, any depth
const ITEM_FENCE_RE = /^(\s+)(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/
// text indented under a list item: two spaces or a tab at least
const ITEM_TEXT_RE = /^(?: {2,}|\t)\s*\S/
const QUOTE_RE = /^\s*>\s?(.*)$/
const RAW_START_RE = /^\s*<[a-zA-Z!/]/
// `**Bottom line**`, `**Bottom line**:` and `**Bottom line:**`
const CALLOUT_HEAD_RE = /^\*\*(Bottom line):?\*\*:?\s*$/i
// a quote opening `**<glyph> Prompt tip:** reason`; the glyph is optional and
// any one symbol, so this file stays ASCII
const TIP_HEAD_RE = /^\*\*(?:\S+\s+)?(Prompt tip):?\*\*:?\s*(.*)$/i
const CALLOUT_ROW_RE = /^(?:[-*+]\s+)?\*{0,2}(Verified|Issue|Fix)\s*:?\*{0,2}\s*:?\s+(.*)$/

// U+FE0F after a symbol that is not an emoji by default (U+26A0 and kin)
const TEXT_SYMBOL_VS16 = new RegExp('(\\P{Emoji_Presentation})' + String.fromCodePoint(0xfe0f), 'gu')

export function parseMarkdown(input: string): Block[] {
  // the API allows only tab and newline as control characters in a Text;
  // anything else would get the whole tree refused
  const text = input
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    // a variation selector that turns a text-default symbol into an emoji
    // makes the terminal draw it 2 cells while the engine counts 1, and the
    // next character is drawn over: keep the symbol, drop the selector
    .replace(TEXT_SYMBOL_VS16, '$1')
  const lines = text.split('\n')
  const blocks: Block[] = []
  let i = 0
  // a header line followed by a separator with the same cell count
  const isTableStart = (idx: number) => {
    const l = lines[idx]
    const sep = lines[idx + 1]
    return l !== undefined && sep !== undefined && l.includes('|') && TABLE_SEP_RE.test(sep) && splitRow(sep).length === splitRow(l).length
  }
  // a table indented under a list item; one at the margin ends the list
  const isItemTable = (idx: number) => /^\s/.test(lines[idx] ?? '') && isTableStart(idx)
  const startsBlock = (idx: number) => {
    const l = lines[idx]!
    return (
      FENCE_RE.test(l) || HEADING_RE.test(l) || LIST_RE.test(l) || RULE_RE.test(l) || QUOTE_RE.test(l) || RAW_START_RE.test(l) || isTableStart(idx)
    )
  }

  while (i < lines.length) {
    const line = lines[i]!
    if (line.trim() === '') {
      i++
      continue
    }
    const fence = FENCE_RE.exec(line)
    if (fence) {
      const marks = fence[2]!
      const close = new RegExp(`^\\s{0,3}\\${marks[0]}{${marks.length},}\\s*$`)
      const body: string[] = []
      i++
      while (i < lines.length && !close.test(lines[i]!)) body.push(lines[i++]!)
      i++
      blocks.push({ kind: 'code', lang: fence[3] ?? '', source: body.join('\n') })
      continue
    }
    const heading = HEADING_RE.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1]!.length, inlines: parseInline(heading[2]!) })
      i++
      continue
    }
    if (RULE_RE.test(line)) {
      blocks.push({ kind: 'rule' })
      i++
      continue
    }
    if (isTableStart(i)) {
      const table = readTable(lines, i, false)
      blocks.push(table.block)
      i = table.next
      continue
    }
    if (QUOTE_RE.test(line)) {
      const inner: string[] = []
      // a line with no `>` goes on with the quote only as paragraph text: a
      // heading, a list or a fence right under it is its own block (it drew
      // inside the quote bar)
      while (i < lines.length && lines[i]!.trim() !== '' && (QUOTE_RE.test(lines[i]!) || !startsBlock(i))) inner.push(lines[i++]!.replace(QUOTE_RE, '$1'))
      blocks.push(tipBlock(inner) ?? alertBlock(inner) ?? { kind: 'quote', blocks: parseMarkdown(inner.join('\n')) })
      continue
    }
    if (RAW_START_RE.test(line)) {
      const raw: string[] = []
      while (i < lines.length && lines[i]!.trim() !== '') raw.push(lines[i++]!)
      blocks.push({ kind: 'raw', text: raw.join('\n') })
      continue
    }
    if (LIST_RE.test(line)) {
      const items: { depth: number; marker: string; text: string; blocks: Block[] }[] = []
      // nesting is the rank of an item's indent among the indents seen so
      // far, not floor(spaces / 2): `1. a` then `   - b` (three spaces, the
      // width of `1. `) is one level down, as CommonMark reads it
      const indents: number[] = []
      while (i < lines.length) {
        const l = lines[i]!
        if (l.trim() === '') {
          // a blank inside an item's fence is the fence's; otherwise the
          // list goes on only into another item, or into a fence or a table
          // indented under the item
          if (i + 1 < lines.length && (LIST_RE.test(lines[i + 1]!) || ITEM_FENCE_RE.test(lines[i + 1]!) || isItemTable(i + 1) || ITEM_TEXT_RE.test(lines[i + 1]!)) && items.length > 0) {
            i++
            continue
          }
          break
        }
        const m = LIST_RE.exec(l)
        const fence = items.length > 0 ? ITEM_FENCE_RE.exec(l) : null
        if (m) {
          const indent = m[1]!.replace(/\t/g, '    ').length
          while (indents.length > 0 && indent < indents[indents.length - 1]!) indents.pop()
          if (indents.length === 0 || indent > indents[indents.length - 1]!) indents.push(indent)
          items.push({ depth: indents.length - 1, marker: m[2]!, text: m[3]!, blocks: [] })
        } else if (fence) {
          // a fence typed under the item (`1. Run:` then an indented block):
          // its lines lose the item's indent and draw as a card under the
          // text, not as inline code with newlines in it (0.4.22)
          const indent = fence[1]!.length
          const marks = fence[2]!
          const close = new RegExp(`^\\s*\\${marks[0]}{${marks.length},}\\s*$`)
          const body: string[] = []
          i++
          while (i < lines.length && !close.test(lines[i]!)) {
            const row = lines[i++]!
            body.push(row.slice(Math.min(indent, row.length - row.trimStart().length)))
          }
          items[items.length - 1]!.blocks.push({ kind: 'code', lang: fence[3] ?? '', source: body.join('\n') })
        } else if (items.length > 0 && isItemTable(i)) {
          // a table typed under the item draws as a table under its text, as
          // the engine's own renderer does since 2.1.341 (0.24.0); before,
          // its rows ran into the item's text as raw pipes
          const table = readTable(lines, i, true)
          items[items.length - 1]!.blocks.push(table.block)
          i = table.next
          continue
        } else if (ITEM_TEXT_RE.test(l) && items.length > 0 && (lines[i - 1] ?? '').trim() === '') {
          // a paragraph typed under the item after a blank line (`1. Step`,
          // a blank, `   Why.`) draws under its text; it used to end the
          // list, so `2.` started a new one and the numbers lost their column
          const para: string[] = []
          while (i < lines.length && ITEM_TEXT_RE.test(lines[i]!) && !LIST_RE.test(lines[i]!) && !ITEM_FENCE_RE.test(lines[i]!) && !isItemTable(i)) para.push(lines[i++]!.trim())
          items[items.length - 1]!.blocks.push({ kind: 'paragraph', inlines: parseInline(para.join('\n')) })
          continue
        } else if (/^\s+\S/.test(l) && items.length > 0) {
          items[items.length - 1]!.text += '\n' + l.trim()
        } else {
          break
        }
        i++
      }
      blocks.push({
        kind: 'list',
        items: items.map(it => {
          const task = TASK_RE.exec(it.text)
          const blocks = it.blocks.length ? { blocks: it.blocks } : {}
          if (!task) return { depth: it.depth, marker: it.marker, inlines: parseInline(it.text), ...blocks }
          return {
            depth: it.depth,
            marker: it.marker,
            task: task[1] === ' ' ? 'todo' : 'done',
            inlines: parseInline(task[2]!),
            ...blocks,
          }
        }),
      })
      continue
    }
    const para: string[] = [line]
    i++
    while (i < lines.length && lines[i]!.trim() !== '' && !startsBlock(i)) para.push(lines[i++]!)
    blocks.push(paragraphBlock(para))
  }
  return mergeCallouts(blocks)
}

// A table from its header line at `start`: rows run to a blank line or a
// line with no pipe. Under a list item a row also stops at the next item,
// and the raw text loses the item's indent, so the engine's Markdown (the
// fallback for a table too wide to draw) reads it as a table.
function readTable(lines: string[], start: number, inItem: boolean): { block: Block; next: number } {
  const header = splitRow(lines[start]!)
  const align = splitRow(lines[start + 1]!).map(alignOf)
  let i = start + 2
  const rows: Inline[][][] = []
  while (i < lines.length && lines[i]!.trim() !== '' && lines[i]!.includes('|') && !(inItem && LIST_RE.test(lines[i]!))) {
    rows.push(splitRow(lines[i++]!).map(parseInline))
  }
  const raw = lines.slice(start, i).map(l => (inItem ? l.trim() : l)).join('\n')
  return { block: { kind: 'table', header: header.map(parseInline), align, rows, raw }, next: i }
}

// `| a | b |` -> ['a', 'b']; a `\|` inside a cell stays a pipe
function splitRow(line: string): string[] {
  const cells = line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map(c => c.trim().replace(/\\\|/g, '|'))
  return cells
}

function alignOf(sep: string): Align | null {
  const left = sep.startsWith(':')
  const right = sep.endsWith(':')
  if (left && right) return 'center'
  if (right) return 'right'
  return left ? 'left' : null
}

// a callout row: labelled once `Label:` has arrived, a blank label before
function calloutRow(line: string): CalloutRow {
  const m = CALLOUT_ROW_RE.exec(line)
  return m ? { label: m[1]!, inlines: parseInline(m[2]!) } : { label: '', inlines: parseInline(line) }
}

// A list item as a callout row, from its own inlines: the label is a bold
// `**Fix:**` or the item's opening `Fix:`, and what follows keeps its code
// spans and links. (The item was flattened to text and parsed again, so a
// code span lost its color and `a*b*c` inside one drew an italic `b`.)
const ROW_LABEL_RE = /^(Verified|Issue|Fix)\s*:?$/
const ROW_LEAD_RE = /^(Verified|Issue|Fix)\s*:?\s+/
function calloutRowOf(inlines: Inline[]): CalloutRow {
  const head = inlines[0]
  const rest = inlines.slice(1)
  const kept = (nodes: Inline[]) => nodes.filter(n => n.kind !== 'text' || n.text !== '')
  if (head?.kind === 'bold') {
    const m = ROW_LABEL_RE.exec(inlineText(head.children).trim())
    const next = rest[0]
    if (m) return { label: m[1]!, inlines: kept(next?.kind === 'text' ? [{ kind: 'text', text: next.text.replace(/^\s*:?\s*/, '') }, ...rest.slice(1)] : rest) }
  }
  if (head?.kind === 'text') {
    const m = ROW_LEAD_RE.exec(head.text)
    if (m) return { label: m[1]!, inlines: kept([{ kind: 'text', text: head.text.slice(m[0].length) }, ...rest]) }
  }
  return { label: '', inlines }
}

// Monotonic: once the head line reads **Bottom line**, the block is a card
// for the rest of the stream, whatever the rows look like so far
function paragraphBlock(lines: string[]): Block {
  const head = CALLOUT_HEAD_RE.exec(lines[0]!)
  if (head) return { kind: 'callout', title: head[1]!, rows: lines.slice(1).map(calloutRow) }
  return { kind: 'paragraph', inlines: parseInline(lines.join('\n')) }
}

// The prompt tip: a quote whose first line is the tip head. The reason is
// the Why row, every later line is the Try row (the rewritten prompt).
// Monotonic like the Bottom line: the head alone is already a card.
function tipBlock(inner: string[]): Block | null {
  const head = TIP_HEAD_RE.exec(inner[0]!.trim())
  if (!head) return null
  const body = [head[2]!, ...inner.slice(1)].map(l => l.trim()).filter(l => l !== '')
  const rows: CalloutRow[] = []
  if (body.length > 0) rows.push({ label: 'Why', inlines: parseInline(body[0]!) })
  if (body.length > 1) rows.push({ label: 'Try', inlines: parseInline(body.slice(1).join(' ')) })
  return { kind: 'callout', title: head[1]!, rows, tone: 'tip' }
}

// A GitHub alert: a quote whose first line is `[!NOTE]`, `[!TIP]`,
// `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]`. Its paragraphs are the card's
// rows. A body with a list or a fence stays a quote, the tag a bold title:
// a card row holds prose only.
const ALERT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i
function alertBlock(inner: string[]): Block | null {
  const m = ALERT_RE.exec(inner[0]!.trim())
  if (!m) return null
  const alert = m[1]!.toLowerCase() as Alert
  const title = alert[0]!.toUpperCase() + alert.slice(1)
  const body = parseMarkdown(inner.slice(1).join('\n'))
  const rows: CalloutRow[] = []
  for (const b of body) {
    if (b.kind !== 'paragraph') return { kind: 'quote', blocks: [{ kind: 'paragraph', inlines: [{ kind: 'bold', children: [{ kind: 'text', text: title }] }] }, ...body] }
    rows.push({ label: '', inlines: b.inlines })
  }
  return { kind: 'callout', title, alert, rows }
}

// `**Bottom line**` as a title-only card followed by a list: the list items
// are its rows
function mergeCallouts(blocks: Block[]): Block[] {
  const out: Block[] = []
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!
    const next = blocks[i + 1]
    if (b.kind === 'callout' && b.tone !== 'tip' && !b.alert && b.rows.length === 0 && next?.kind === 'list') {
      out.push({ kind: 'callout', title: b.title, rows: next.items.map(it => calloutRowOf(it.inlines)) })
      i++
      continue
    }
    out.push(b)
  }
  return out
}

export function inlineText(inlines: Inline[]): string {
  return inlines
    .map(n => (n.kind === 'text' || n.kind === 'code' || n.kind === 'link' ? n.text : inlineText(n.children)))
    .join('')
}

// sticky: matched at `lastIndex`, so a long run is never copied per bracket
// one pair of parentheses may sit inside (`.../Foo_(bar)`); a closing one
// with no opener is the sentence's
const URL_RE = /https?:\/\/(?:[^\s<>()]|\([^\s<>()]*\))+/y
// `[label](href)` and `[label](href "title")`; the title is not drawn
const MD_LINK_RE = /\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/y

export function parseInline(src: string): Inline[] {
  const out: Inline[] = []
  let buf = ''
  const flush = () => {
    if (buf) out.push({ kind: 'text', text: buf })
    buf = ''
  }
  const n = src.length
  const dead: Dead = new Map()
  let i = 0
  while (i < n) {
    const c = src[i]!
    if (c === '\\' && i + 1 < n && '`*_~[]\\'.includes(src[i + 1]!)) {
      buf += src[i + 1]
      i += 2
      continue
    }
    if (c === '`') {
      let run = 1
      while (src[i + run] === '`') run++
      const ticks = '`'.repeat(run)
      const close = src.indexOf(ticks, i + run)
      if (close >= 0) {
        flush()
        let code = src.slice(i + run, close)
        if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ')) code = code.slice(1, -1)
        out.push({ kind: 'code', text: code })
        i = close + run
        continue
      }
    }
    if (src.startsWith('**', i) || src.startsWith('__', i) || src.startsWith('~~', i)) {
      const d = src.slice(i, i + 2)
      // a pair with a space after it opens nothing (`x ** 2`)
      const close = i + 2 < n && !/\s/.test(src[i + 2]!) ? findClose(src, i + 2, d, dead) : -1
      if (close >= 0) {
        flush()
        out.push({ kind: d === '~~' ? 'strike' : 'bold', children: parseInline(src.slice(i + 2, close)) })
        i = close + 2
        continue
      }
      // a pair nothing closes stays as typed, both characters: left to the
      // single-delimiter branch, its second star read as an empty italic and
      // the pair vanished (`x ** 2` drew `x  2`, a glob lost its `**`)
      buf += d
      i += 2
      continue
    }
    if ((c === '*' || c === '_') && i + 1 < n && !/\s/.test(src[i + 1]!) && (c === '*' || i === 0 || !/\w/.test(src[i - 1]!))) {
      const close = findClose(src, i + 1, c, dead)
      if (close >= 0) {
        flush()
        out.push({ kind: 'italic', children: parseInline(src.slice(i + 1, close)) })
        i = close + 1
        continue
      }
    }
    // a link, or an image `![alt](src)`, which a terminal shows as the link
    // its alt text names (the bang drew as text before 0.4.22)
    if (c === '[' || (c === '!' && src[i + 1] === '[')) {
      const at = c === '!' ? i + 1 : i
      MD_LINK_RE.lastIndex = at
      const m = MD_LINK_RE.exec(src)
      if (m) {
        flush()
        // the label is markdown too: its backticks and stars are markup, not
        // text. A label holding a link of its own (a URL as the label) stays
        // plain, so no link nests in another
        const label = parseInline(m[1]!)
        const nested = label.some(x => x.kind === 'link')
        const plain = nested || label.every(x => x.kind === 'text')
        out.push({ kind: 'link', text: nested ? m[1]! : inlineText(label), href: m[2]!, ...(plain ? {} : { label }) })
        i = at + m[0].length
        continue
      }
    }
    if (c === 'h') {
      URL_RE.lastIndex = i
      const m = URL_RE.exec(src)
      if (m) {
        // sentence punctuation after a bare URL belongs to the sentence
        const url = m[0].replace(/[.,;:!?]+$/, '')
        flush()
        out.push({ kind: 'link', text: url, href: url })
        i += url.length
        continue
      }
    }
    buf += c
    i++
  }
  flush()
  return out
}

// the closing delimiter: not preceded by a space, and for `_` not followed
// by a word character
// `dead` holds, per pair, where a search in this `src` ran to the end and
// found none: any later one finds none either. Without it a paragraph of
// unclosed stars searched to its end from each of them, for each of them
// (8 KB took three seconds).
type Dead = Map<string, number>
function findClose(src: string, from: number, d: string, dead: Dead): number {
  if (from >= (dead.get(d) ?? Infinity)) return -1
  let j = src.indexOf(d, from)
  while (j >= 0) {
    // an italic steps over the bold inside it (`*use **only** this*`): the
    // first star of the pair is not its close
    if (d.length === 1 && src[j + 1] === d) {
      const end = findClose(src, j + 2, d + d, dead)
      j = src.indexOf(d, end >= 0 ? end + 2 : j + 2)
      continue
    }
    // `**bold *nested***`: the bold closes on the last two of the three stars
    if (d === '**' && src[j + 2] === '*') j += 1
    const after = src[j + d.length]
    if (!/\s/.test(src[j - 1]!) && (d[0] !== '_' || after === undefined || !/\w/.test(after))) return j
    j = src.indexOf(d, j + 1)
  }
  // a single star steps over pairs, so where it starts decides what it sees
  if (d.length === 2) dead.set(d, Math.min(from, dead.get(d) ?? Infinity))
  return -1
}
