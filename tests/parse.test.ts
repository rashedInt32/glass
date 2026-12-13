import { expect, test } from 'claude-code/testing'

import { G } from '../hooks/glyphs'
import { inlineText, parseMarkdown } from '../hooks/markdown'
import { paintLine } from '../hooks/output'
import { quoteRows } from '../hooks/render'
import { pathLike } from '../hooks/paths'
import { needsAttention, writeIntent } from '../hooks/prose'
import { proseSpans, shellSpans } from '../hooks/shell'
import { cellWidth } from '../hooks/width'
import { cleanHint } from '../hooks/chrome'

const cp = (n: number) => String.fromCodePoint(n)

test('printable ASCII measures as its length, as the segmenter would (0.24.0 fast path)', async () => {
  for (const s of ['', ' ', 'hooks/stream.ts:20', 'MK01 Lighthouses guide ships.', '~`5ms` {a} [b] |c| ^_^ \\ ~']) expect(cellWidth(s)).toBe(s.length)
  // SGR is still stripped first; a tab or wide text leaves the fast path
  expect(cellWidth('\x1b[31mred\x1b[0m')).toBe(3)
  expect(cellWidth('a\u4e2db')).toBe(4)
  expect(cellWidth('caf\u00e9')).toBe(4)
})

test('cellWidth mirrors the engine ruler on the glyphs the mod draws', async () => {
  const cases: Array<[string, number]> = [
    ['cmd', 3],
    ['hooks/render.ts:88', 18],
    [cp(0x2705) + ' done', 7],
    [cp(0x274c) + ' fail', 7],
    [cp(0x4e2d) + cp(0x6587), 4],
    ['e' + cp(0x301), 1],
    [G.tee + G.rule + ' ' + G.tick, 4],
    [G.check + ' task', 6],
    [G.ring + ' sub', 5],
    [G.rule.repeat(5), 5],
    [G.mark + ' quote', 7],
    // the engine's reply bullet and Nerd Font pill caps, in replies glass draws
    [cp(0x23fa) + ' next', 6],
    [cp(0xe0b6) + 'x' + cp(0xe0b4), 3],
    [cp(0x1b) + '[38;2;1;2;3m' + 'ab' + cp(0x1b) + '[39m', 2],
  ]
  for (const [s, want] of cases) expect(cellWidth(s)).toBe(want)
})

test('every glyph survived into the module as one code point', async () => {
  for (const g of Object.values(G)) expect([...g].length).toBe(1)
})

test('a Bottom line card forms on its head line and keeps rows while streaming', async () => {
  const b = parseMarkdown('**Bottom line**\nVerified: x\nIss')[0]
  expect(b?.kind).toBe('callout')
  if (b?.kind !== 'callout') return
  expect(b.rows.map(r => r.label)).toEqual(['Verified', ''])
  expect(inlineText(b.rows[1]!.inlines)).toBe('Iss')
})

test('a title-only Bottom line takes the list under it as rows', async () => {
  const b = parseMarkdown('**Bottom line**\n\n- **Verified:** a\n- Issue: b\n- Fix: c')[0]
  expect(b?.kind).toBe('callout')
  if (b?.kind !== 'callout') return
  expect(b.rows.map(r => r.label)).toEqual(['Verified', 'Issue', 'Fix'])
})

test('tables start under a paragraph, keep raw text, and need matching cell counts', async () => {
  const blocks = parseMarkdown('intro\n| a | b |\n|---|---|\n| 1 | 2 |\n\nx | y\n---')
  expect(blocks.map(b => b.kind)).toEqual(['paragraph', 'table', 'paragraph', 'rule'])
  const table = blocks[1]
  if (table?.kind !== 'table') return
  expect(table.raw).toBe('| a | b |\n|---|---|\n| 1 | 2 |')
})

test('control characters and CRLF never reach the tree', async () => {
  const blocks = parseMarkdown('a\r\nb' + cp(0x07) + 'c')
  expect(blocks.map(b => (b.kind === 'paragraph' ? inlineText(b.inlines) : b.kind))).toEqual(['a\nbc'])
})

test('a fence info string with attributes still yields the language', async () => {
  const b = parseMarkdown('```ts title=x\ncode\n```')[0]
  expect(b?.kind).toBe('code')
  if (b?.kind === 'code') expect(b.lang).toBe('ts')
})

test('the shell tokenizer keeps command color across a newline after &&', async () => {
  const spans = shellSpans('git add .\n&& git commit -m "x"', true) ?? []
  const cmds = spans.filter(s => s.kind === 'cmd').map(s => s.text)
  expect(cmds).toEqual(['git', 'git'])
})

test('prose commands paint only with evidence', async () => {
  const paint = (s: string) => proseSpans(s).map(x => `${x.kind}:${s.slice(x.start, x.end)}`)
  expect(paint('then run git push --follow-tags to publish')).toEqual(['cmd:git', 'sub:push', 'flag:--follow-tags'])
  expect(paint('make sure the build passes')).toEqual([])
  expect(paint('go ahead and open it')).toEqual([])
  expect(paint('run git status in a sentence.')).toEqual([])
  expect(paint('Ran git status')).toEqual(['cmd:git', 'sub:status'])
  expect(paint('use cd ~/src and ls -la.')).toEqual(['cmd:cd', 'path:~/src', 'cmd:ls', 'flag:-la'])
  // English words that are also commands: a bare number is the sentence
  expect(paint('three agents that each sleep 5 seconds.')).toEqual([])
  expect(paint('3,336 total lines of code across 13 files.')).toEqual([])
  expect(paint('Ran sleep 5')).toEqual(['cmd:sleep', 'num:5'])
  expect(paint('then sleep 5 && echo one')).toEqual(['cmd:sleep', 'num:5', 'op:&&', 'cmd:echo'])
  expect(paint('open the file with code -r .')).toEqual(['cmd:code', 'flag:-r'])
})

test('paragraphs that need the reader are recognized', async () => {
  expect(needsAttention('Do you want me to keep the tests?')).toBe(true)
  expect(needsAttention('Run the migration before you deploy.')).toBe(true)
  expect(needsAttention('I did not verify the dark theme.')).toBe(true)
  expect(needsAttention('The parser handles tables and quotes.')).toBe(false)
  expect(writeIntent('can you draft an email to the team')).toBe(true)
  expect(writeIntent('fix the failing test')).toBe(false)
})

test('paths anywhere: rooted, known extension or dotfile, with a line suffix', async () => {
  expect(pathLike('src/main.rs:42:7')).toEqual({ path: 'src/main.rs', lineno: ':42:7' })
  expect(pathLike('README.md')).toEqual({ path: 'README.md', lineno: '' })
  expect(pathLike('.gitignore')).toEqual({ path: '.gitignore', lineno: '' })
  expect(pathLike('~/.config/app.toml')).toEqual({ path: '~/.config/app.toml', lineno: '' })
  expect(pathLike('and/or')).toBe(null)
  expect(pathLike('e.g.')).toBe(null)
})

test('tool output lines paint git codes, commands, paths, numbers, status words', async () => {
  const colored = (line: string) => paintLine(line).filter(s => s.color).map(s => `${s.color}:${s.text}`)
  expect(colored('M hooks/render.ts')).toEqual(['warn:M', 'path:hooks/render.ts'])
  expect(colored('?? docs/demo.png')).toEqual(['comment:?', 'comment:?', 'path:docs/demo.png'])
  expect(colored('tmux new-session -s main')).toEqual(['cmd:tmux', 'sub:new-session', 'flag:-s', 'sub:main'])
  expect(colored('test result: FAILED. 12 passed; 3 failed; finished in 0.16s')).toEqual([
    'err:FAILED', 'num:12', 'ok:passed', 'num:3', 'err:failed', 'num:0.16s',
  ])
  // a zero count is no alarm (tests/output-zero.test.ts)
  expect(colored('test result: ok. 12 passed; 0 failed; finished in 0.16s')).toEqual(['ok:ok', 'num:12', 'ok:passed', 'num:0', 'num:0.16s'])
  expect(colored('warning: unused at src/main.rs:120:9')).toEqual(['warn:warning', 'path:src/main.rs', 'num::120:9'])
})

test('a text-default symbol loses its emoji selector so widths agree', async () => {
  const warn = String.fromCodePoint(0x26a0) + String.fromCodePoint(0xfe0f)
  const check = String.fromCodePoint(0x2705)
  const b = parseMarkdown(`${warn} check and ${check} done`)[0]
  expect(b?.kind === 'paragraph' ? inlineText(b.inlines) : '').toBe(`${String.fromCodePoint(0x26a0)} check and ${check} done`)
})

test('the sandbox knows the local time zone for the footer clock', async () => {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone
  expect(typeof zone).toBe('string')
  expect(zone.length).toBeGreaterThan(0)
})

test('prose-like code is not painted as a command', async () => {
  expect(shellSpans('RenderElement')).toBe(null)
  expect(shellSpans('shell.ts')).toBe(null)
  expect(shellSpans('npm run dev')?.map(s => s.kind)).toEqual(['cmd', 'plain', 'sub', 'plain', 'sub'])
})

test('a quote bar covers every row: wrapped paragraph, blank, list items', async () => {
  const blocks = parseMarkdown('> one two three four five six\n>\n> - a\n> - b')
  expect(blocks[0]?.kind).toBe('quote')
  if (blocks[0]?.kind !== 'quote') return
  // inner measure 12: the paragraph wraps to 3 rows, a blank, two items
  expect(quoteRows(blocks[0].blocks, 14)).toBe(6)
  // wide enough: 1 row, a blank, two items
  expect(quoteRows(blocks[0].blocks, 80)).toBe(4)
})

test('a quote bar is as tall as each kind of fence draws', async () => {
  const bar = (lang: string, code: string[]) => {
    const blocks = parseMarkdown(['> ```' + lang, ...code.map(l => '> ' + l), '> ```'].join('\n'))
    if (blocks[0]?.kind !== 'quote') throw new Error('expected a quote')
    return quoteRows(blocks[0].blocks, 60)
  }
  const ten = Array.from({ length: 10 }, (_, i) => `const a${i} = ${i}`)
  const box = [cp(0x250c) + cp(0x2500).repeat(4) + cp(0x2510), cp(0x2502) + ' ab ' + cp(0x2502), cp(0x2514) + cp(0x2500).repeat(4) + cp(0x2518)]
  // short code: no header row
  expect(bar('ts', ['const a = 1', 'const b = 2'])).toBe(2)
  // long code: the header row, then a row per line
  expect(bar('ts', ten)).toBe(11)
  // a diagram: its rows, no header, even past 8 lines
  expect(bar('', [...box, ...box, ...box, ...box])).toBe(12)
  // a diagram wider than the card is cut, so still one row a line
  expect(bar('', [cp(0x250c) + cp(0x2500).repeat(90) + cp(0x2510), cp(0x2514) + cp(0x2500).repeat(90) + cp(0x2518)])).toBe(2)
  // a code line wider than the card wraps: 120 cells at 56 is 3 rows
  expect(bar('ts', ['x'.repeat(120), 'const b = 2'])).toBe(4)
  // an indent counts toward the wrap: 6 + 52 cells is past 56
  expect(bar('ts', [' '.repeat(6) + 'y'.repeat(52)])).toBe(2)
  // an empty fence still draws a row
  expect(bar('ts', [])).toBe(1)
})

test('mounted: the quote bar is one glyph column as tall as the quote', async $ => {
  const ui = await $.ui.mount({
    plugin: 'glass',
    surface: 'terminal',
    component: 'AssistantMessage',
    props: { text: '> one two\n>\n> - a\n> - b', isFirstOfReply: true },
  })
  // a paragraph row, a blank, two list rows: four marks joined by newlines
  const bar = await ui.find({ type: 'Text', text: new RegExp(`^(${G.mark}\\n){3}${G.mark}$`) })
  expect(bar).toBeDefined()
  await ui.unmount()
})

test("an apostrophe inside a word is English, not a quote: diff card's stays prose", async () => {
  const painted = (l: string) => paintLine(l).filter(s => s.color && s.color !== 'num')
  expect(painted("0.3.9: the diff card's frame row by row, at the card's room")).toEqual([])
  expect(painted("0.3.8: the diff card's title; 0.3.7's border title")).toEqual([])
  expect(shellSpans("grep -n 'a b' x.ts")?.some(s => s.kind === 'str' && s.text === "'a b'")).toBe(true)
})

test('the hint line drops its key reminders and keeps the vim and permission modes', async () => {
  const left = String.fromCodePoint(0x2190)
  const mid = String.fromCodePoint(0xb7)
  const auto = String.fromCodePoint(0x23f5, 0x23f5) + ' auto mode on'
  expect(cleanHint(`-- INSERT -- ${auto} (shift+tab to cycle) ${mid} ${left} for agents`)).toEqual({ vim: '-- INSERT --', rest: auto })
  expect(cleanHint(`${auto} (shift+tab to cycle)`)).toEqual({ vim: '', rest: auto })
  // nothing to drop: the engine keeps its own line
  // live order: the mode first, the vim mode after a middot
  expect(cleanHint(`${auto} ${mid} -- INSERT --`)).toEqual({ vim: '-- INSERT --', rest: auto })
  expect(cleanHint(`${auto} (shift+tab to cycle) ${mid} -- INSERT -- ${mid} ${left} for agents`)).toEqual({ vim: '-- INSERT --', rest: auto })
  expect(cleanHint('? for shortcuts')).toBeNull()
  expect(cleanHint('esc to interrupt')).toBeNull()
})

test('0.4.22: the width ruler follows Bun on marks, selectors, keycaps, jamo and the wide ranges', async () => {
  const cps = (...n: number[]) => String.fromCodePoint(...n)
  // Indic sums per code point: a conjunct is two cells, not one grapheme
  expect(cellWidth(cps(0x928, 0x94d, 0x92e))).toBe(2)
  expect(cellWidth(cps(0x938, 0x94d, 0x924, 0x947))).toBe(2)
  // a selector lifts an Emoji-property base only: a digit yes, a letter no
  expect(cellWidth('5' + cps(0xfe0f))).toBe(2)
  expect(cellWidth('a' + cps(0xfe0f))).toBe(1)
  expect(cellWidth(cps(0x26a0, 0xfe0f))).toBe(2)
  // a keycap is one cell, a flag pair one, a skin tone adds nothing
  expect(cellWidth('#' + cps(0xfe0f, 0x20e3))).toBe(1)
  expect(cellWidth(cps(0x1f1fa, 0x1f1f8))).toBe(1)
  expect(cellWidth(cps(0x1f44d, 0x1f3fd))).toBe(2)
  // a jamo tail after its head is nothing; alone it is a cell
  expect(cellWidth(cps(0x1100, 0x1161, 0x11a8))).toBe(2)
  expect(cellWidth(cps(0x1161))).toBe(1)
  // the soft hyphen and the word joiner take a cell in Bun; the zero-width space does not
  expect(cellWidth('a' + cps(0xad) + 'b')).toBe(3)
  expect(cellWidth('a' + cps(0x200b) + 'b')).toBe(2)
  // wide ranges the old table missed: vertical forms, small forms, kana supplement, jamo extended-A
  for (const c of [0xfe10, 0xfe50, 0x1b000, 0xa960, 0x1f200, 0x17000]) expect(cellWidth(cps(c))).toBe(2)
  for (const c of [0xff00, 0x3248, 0xa4cf, 0x4dc0]) expect(cellWidth(cps(c))).toBe(1)
})

test('0.4.22: a fence typed under a list item is the item\'s block, not inline code', async () => {
  const ordered = parseMarkdown('1. Install:\n   ```bash\n   npm i\n\n   npm test\n   ```\n2. Run it')[0]
  if (ordered?.kind !== 'list') throw new Error('expected a list')
  expect(ordered.items.length).toBe(2)
  expect(inlineText(ordered.items[0]!.inlines)).toBe('Install:')
  expect(ordered.items[0]!.blocks).toEqual([{ kind: 'code', lang: 'bash', source: 'npm i\n\nnpm test' }])
  expect(ordered.items[1]!.blocks).toBeUndefined()
  const bullets = parseMarkdown('- Note:\n  ~~~\n  x\n  ~~~\n- Done')[0]
  if (bullets?.kind !== 'list') throw new Error('expected a list')
  expect(bullets.items[0]!.blocks).toEqual([{ kind: 'code', lang: '', source: 'x' }])
  expect(inlineText(bullets.items[1]!.inlines)).toBe('Done')
  // a fence at the margin still ends the list, as before
  const split = parseMarkdown('- a\n```\nx\n```\n- b')
  expect(split.map(b => b.kind)).toEqual(['list', 'code', 'list'])
})

test('0.4.22: an image is its link without the bang; a link keeps its title out of the text', async () => {
  const image = parseMarkdown('See ![diagram](https://x.com/a.png) here')
  if (image[0]?.kind !== 'paragraph') throw new Error('expected a paragraph')
  expect(image[0].inlines).toEqual([
    { kind: 'text', text: 'See ' },
    { kind: 'link', text: 'diagram', href: 'https://x.com/a.png' },
    { kind: 'text', text: ' here' },
  ])
  const titled = parseMarkdown('See [docs](https://x.com "Docs") now')
  if (titled[0]?.kind !== 'paragraph') throw new Error('expected a paragraph')
  expect(titled[0].inlines).toEqual([
    { kind: 'text', text: 'See ' },
    { kind: 'link', text: 'docs', href: 'https://x.com' },
    { kind: 'text', text: ' now' },
  ])
  // a lone bang before text that is not a link stays
  const bang = parseMarkdown('Wow! [not](a link')
  if (bang[0]?.kind !== 'paragraph') throw new Error('expected a paragraph')
  expect(inlineText(bang[0].inlines)).toBe('Wow! [not](a link')
})

test('0.4.22: paths with router brackets, new extensions, any case, and the conventional names', async () => {
  expect(pathLike('app/[id]/page.tsx')?.path).toBe('app/[id]/page.tsx')
  expect(pathLike('app/(auth)/layout.tsx')?.path).toBe('app/(auth)/layout.tsx')
  // unbalanced brackets are prose, as is a bracket with no slash
  expect(pathLike('foo(bar.js')).toBeNull()
  expect(pathLike('[x].ts')).toBeNull()
  for (const f of ['main.vue', 'x.svelte', 'a.mdx', 'infra.tf', 'index.jsonc', 'file.PNG', 'run.ps1']) expect(pathLike(f)?.path).toBe(f)
  expect(pathLike('Makefile')?.path).toBe('Makefile')
  expect(pathLike('Dockerfile')?.path).toBe('Dockerfile')
  expect(pathLike('makefile')).toBeNull()
  expect(pathLike('and/or')).toBeNull()
  expect(pathLike('e.g.')).toBeNull()
})

test('0.5.2: nesting is the rank of the indent, numbers right-align, a card under an item gets air', async () => {
  // three spaces under `1.` is one level down, four spaces under `-` is still one
  const l = parseMarkdown('1. a\n   - b\n   - c\n10. d\n    - e')[0]
  if (l?.kind !== 'list') throw new Error('expected a list')
  expect(l.items.map(it => it.depth)).toEqual([0, 1, 1, 0, 1])
  const deep = parseMarkdown('- a\n    - b\n        - c\n  - d')[0]
  if (deep?.kind !== 'list') throw new Error('expected a list')
  expect(deep.items.map(it => it.depth)).toEqual([0, 1, 2, 1])
  // a quote's row count follows the renderer: one row per item, one blank
  // each side of a card under an item
  const q = parseMarkdown('> 1. Install:\n>    ```\n>    npm i\n>    ```\n> 2. Run')[0]
  if (q?.kind !== 'quote') throw new Error('expected a quote')
  expect(quoteRows(q.blocks, 80)).toBe(5)
})

test('0.24.0: a table indented under a list item is the item\'s block', async () => {
  // no blank line, as replies usually type it: the item keeps its text, the
  // table is its block, the next item is still an item
  const tight = parseMarkdown('- item one\n  | a | b |\n  |---|---|\n  | 1 | 2 |\n- item two')
  expect(tight.map(b => b.kind)).toEqual(['list'])
  const list = tight[0]
  if (list?.kind !== 'list') throw new Error('expected a list')
  expect(list.items.map(it => inlineText(it.inlines))).toEqual(['item one', 'item two'])
  const table = list.items[0]!.blocks?.[0]
  if (table?.kind !== 'table') throw new Error('expected a table under the item')
  expect(table.header.map(inlineText)).toEqual(['a', 'b'])
  expect(table.rows.map(r => r.map(inlineText))).toEqual([['1', '2']])
  // the raw text (the too-wide fallback) loses the item's indent
  expect(table.raw).toBe('| a | b |\n|---|---|\n| 1 | 2 |')
  expect(list.items[1]!.blocks).toBeUndefined()
  // a blank line before and after, under a numbered item: one list, as before
  // the table split it into list, table, list
  const loose = parseMarkdown('1. First step\n\n   | Col | Val |\n   |-----|-----|\n   | a   | 1   |\n\n2. Second step')
  expect(loose.map(b => b.kind)).toEqual(['list'])
  if (loose[0]?.kind !== 'list') throw new Error('expected a list')
  expect(loose[0].items.map(it => it.marker)).toEqual(['1.', '2.'])
  expect(loose[0].items[0]!.blocks?.map(b => b.kind)).toEqual(['table'])
  // a nested item gets the table it has under it
  const nested = parseMarkdown('- a\n  - b\n    | x | y |\n    |---|---|\n    | 1 | 2 |')[0]
  if (nested?.kind !== 'list') throw new Error('expected a list')
  expect(nested.items[0]!.blocks).toBeUndefined()
  expect(nested.items[1]!.blocks?.map(b => b.kind)).toEqual(['table'])
})

test('0.24.0: what a table under an item leaves alone', async () => {
  // a table at the margin still ends the list
  expect(parseMarkdown('- a\n| x | y |\n|---|---|\n| 1 | 2 |').map(b => b.kind)).toEqual(['list', 'table'])
  // streaming: the header before its separator arrives is the item's text
  const early = parseMarkdown('- item\n  | a | b |')[0]
  if (early?.kind !== 'list') throw new Error('expected a list')
  expect(inlineText(early.items[0]!.inlines)).toBe('item\n| a | b |')
  expect(early.items[0]!.blocks).toBeUndefined()
  // an item with a pipe in it ends the rows: it is the next item, not a row
  const piped = parseMarkdown('- a\n  | x |\n  |---|\n  | 1 |\n- b | c')[0]
  if (piped?.kind !== 'list') throw new Error('expected a list')
  expect(piped.items.map(it => inlineText(it.inlines))).toEqual(['a', 'b | c'])
  const t0 = piped.items[0]!.blocks?.[0]
  if (t0?.kind !== 'table') throw new Error('expected a table')
  expect(t0.rows.length).toBe(1)
  // a cell count that does not match the separator stays the item's text
  const odd = parseMarkdown('- a\n  | x | y |\n  |---|\n- b')[0]
  if (odd?.kind !== 'list') throw new Error('expected a list')
  expect(odd.items[0]!.blocks).toBeUndefined()
  // top-level tables are unchanged, rows that look like items included
  const top = parseMarkdown('| a | b |\n|---|---|\n| 1 | 2 |\n- x | y')
  expect(top.map(b => b.kind)).toEqual(['table'])
  if (top[0]?.kind !== 'table') throw new Error('expected a table')
  expect(top[0].rows.length).toBe(2)
})

test('0.24.0: a spacing mark takes a cell, as the engine counts it', async () => {
  const cps = (...n: number[]) => String.fromCodePoint(...n)
  // read off the engine's own tables on 2.1.346, each pair four times
  expect(cellWidth(cps(0x995, 0x9be).repeat(4))).toBe(8) // Bengali ka + aa sign (Mc)
  expect(cellWidth(cps(0xb95, 0xbca).repeat(4))).toBe(8) // Tamil ka + o sign (Mc)
  expect(cellWidth(cps(0xe17, 0xe33).repeat(4))).toBe(8) // Thai tho + SARA AM
  expect(cellWidth(cps(0xff76, 0xff9e).repeat(4))).toBe(8) // halfwidth ka + voiced mark
  expect(cellWidth(cps(0xeb3))).toBe(1) // Lao SARA AM
  expect(cellWidth(cps(0xff9f))).toBe(1) // halfwidth semi-voiced mark
  // a nonspacing mark and a virama still count nothing
  expect(cellWidth(cps(0x915, 0x941).repeat(4))).toBe(4)
  expect(cellWidth(cps(0x915, 0x94d, 0x937).repeat(4))).toBe(8)
  // the two lines the live A/B measured: the engine boxed them at 18 and 10
  expect(cellWidth(cps(0x986, 0x9ae, 0x9bf, 0x20, 0x9ac, 0x9be, 0x982, 0x9b2, 0x9be, 0x9af, 0x9bc, 0x20, 0x997, 0x9be, 0x9a8, 0x20, 0x997, 0x9be, 0x987))).toBe(18)
  expect(cellWidth(cps(0x928, 0x92e, 0x938, 0x94d, 0x924, 0x947, 0x20, 0x926, 0x941, 0x928, 0x93f, 0x92f, 0x93e))).toBe(10)
})
