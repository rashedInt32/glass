// Hidden characters (0.26.8). Engine 2.1.353 draws a character nobody can
// see as its code, `<U+200B>`, inside a mod's Text too, so the ruler has to
// count what is drawn. Every sample below is what 2.1.354 itself drew in a
// vanilla hidden Rex pane with CLAUDE_CODE_SHOW_HIDDEN_CHARACTERS=1
// (2026-12-23): a `hid` code point came out as its code, the rest as written.
import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { clip, renderDiff } from '../hooks/chrome'
import { G } from '../hooks/glyphs'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { renderReply } from '../hooks/render'
import { cellWidth, chopRows, clipMiddle, cutUnits, setHiddenShown, showsHidden } from '../hooks/width'

const cp = (n: number) => String.fromCodePoint(n)
const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[] } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const all = (node: RenderNode, type: string): Node[] =>
  typeof node === 'string' ? [] : [...((node as unknown as Node).type === type ? [node as unknown as Node] : []), ...((node as unknown as Node).props.children ?? []).flatMap(k => all(k, type))]

const J = 0x200d
const N = 0x200c
const Z = 0x200b
type Hid = { hid: number }
type Item = number | Hid
const hid = (c: number): Hid => ({ hid: c })
const code = (c: number) => '<U+' + c.toString(16).toUpperCase().padStart(4, '0') + '>'
const raw = (items: Item[]) => items.map(i => cp(typeof i === 'number' ? i : i.hid)).join('')
const asDrawn = (items: Item[]) => items.map(i => (typeof i === 'number' ? cp(i) : code(i.hid))).join('')

// the cells the engine's drawing takes: the drawn text on the plain ruler
const drawnCells = (items: Item[]) => {
  setHiddenShown(false)
  const n = cellWidth(asDrawn(items))
  setHiddenShown(true)
  return n
}

const A = 0x61
const B = 0x62

// `a` X `b`: every one of these came out as its code
const MARKED = [
  0x80, 0x81, 0x85, 0x91, 0x9f, 0xad, 0x34f, 0x61c, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180b, 0x180e, 0x180f, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x2028, 0x2029,
  0x202a, 0x202e, 0x2060, 0x2061, 0x2064, 0x2065, 0x2066, 0x2069, 0x206a, 0x206f, 0x3164, 0xfe00, 0xfe0e, 0xfe0f, 0xfeff, 0xffa0, 0xfff0, 0xfff8, 0xfff9, 0xfffb,
  0x1107f, 0x13430, 0x16fe4, 0x1bca0, 0x1d173, 0xe0001, 0xe0020, 0xe0041, 0xe0100, 0xe0fff,
]

// `a` X `b`: these came out as written (spaces, private use, unassigned,
// braille blank, object replacement, the Arabic number signs, a musical null)
const PLAIN = [0xa0, 0x2003, 0x3000, 0xe0b0, 0xf101, 0x378, 0x2800, 0xfffc, 0x600, 0x6dd, 0x70f, 0x8e2, 0x110bd, 0x1d159]

const SEQUENCES: Record<string, Item[]> = {
  // emoji: the joiners, selectors and tags that make the glyph stay
  family: [0x1f468, J, 0x1f469, J, 0x1f467],
  heart: [0x2764, 0xfe0f],
  keycap: [0x31, 0xfe0f, 0x20e3],
  starKeycap: [0x2a, 0xfe0f, 0x20e3],
  textFace: [0x263a, 0xfe0e],
  rainbowFlag: [0x1f3f3, 0xfe0f, J, 0x1f308],
  englandFlag: [0x1f3f4, 0xe0067, 0xe0062, 0xe0065, 0xe006e, 0xe0067, 0xe007f],
  scotlandFlag: [0x1f3f4, 0xe0067, 0xe0062, 0xe0073, 0xe0063, 0xe0074, 0xe007f],
  copyright: [0xa9, 0xfe0f],
  copyrightText: [0xa9, 0xfe0e],
  information: [0x2139, 0xfe0f],
  doubleBang: [0x203c, 0xfe0f],
  wavyDash: [0x3030, 0xfe0f],
  skinTone: [0x1f469, 0x1f3fd, J, 0x1f4bb],
  skinToneSelector: [0x1f44d, 0x1f3fd, 0xfe0f],
  faceText: [0x1f600, 0xfe0e],
  faceEmoji: [0x1f600, 0xfe0f],
  // ...and where they do not
  textFlagJoiner: [0x1f3f3, 0xfe0e, hid(J), 0x1f308],
  faceThenLetter: [0x1f600, hid(J), A],
  faceNon: [0x1f600, hid(N), 0x78],
  heartThenLetter: [0x2764, hid(J), 0x78],
  faceSpace: [0x1f600, hid(Z), 0x1f600],
  secondSelector: [0x2764, 0xfe0f, hid(0xfe0f)],
  digitSelector: [0x31, hid(0xfe0f)],
  hashSelector: [0x23, hid(0xfe0f)],
  starSelector: [0x2a, hid(0xfe0f)],
  plusSelector: [0x2b, hid(0xfe0f)],
  dollarSelector: [0x24, hid(0xfe0f)],
  euroSelector: [0x20ac, hid(0xfe0f)],
  arrowSelector: [0x2192, hid(0xfe0e)],
  equalsSelector: [0x3d, hid(0xfe00)],
  zeroSelector: [0x30, hid(0xfe00)],
  hanSelector: [0x4e2d, hid(0xfe00)],
  hanIdeographicSelector: [0x845b, hid(0xe0100)],
  californiaFlag: [0x1f3f4, hid(0xe0075), hid(0xe0073), hid(0xe0063), hid(0xe0061), hid(0xe007f)],
  faceTags: [0x1f600, hid(0xe0067), hid(0xe007f)],
  brokenFlag: [0x1f3f4, hid(0xe0067), 0x78, hid(0xe0067)],
  // a script that shapes with the joiner keeps it after its letters and marks
  devanagari: [0x915, 0x94d, J, 0x937],
  devanagariNon: [0x915, 0x94d, N, 0x937],
  devanagariEnd: [0x915, 0x94d, J],
  devanagariSpace: [0x915, 0x94d, N, 0x20, 0x937],
  devanagariNoVirama: [0x915, J, 0x937],
  devanagariVowel: [0x915, 0x93f, J, 0x78],
  bengaliNukta: [0x995, 0x9bc, 0x9cd, J, 0x9b7],
  tamil: [0xb95, 0xbcd, J, 0xbb7],
  gurmukhi: [0xa15, 0xa4d, J, 0xa37],
  gujarati: [0xa95, 0xacd, J, 0xab7],
  oriya: [0xb15, 0xb4d, J, 0xb37],
  telugu: [0xc15, 0xc4d, J, 0xc37],
  kannada: [0xc95, 0xccd, J, 0xcb7],
  sinhala: [0xd9a, 0xdca, J, 0xdba],
  sinhalaNon: [0xd9a, 0xdca, N, 0xdba],
  malayalam: [0xd15, 0xd4d, J, 0xd37],
  persian: [0x645, 0x6cc, N, 0x62e, 0x648],
  alef: [0x627, N, 0x628],
  heh: [0x647, N, 0x627],
  arabicJoiner: [0x628, J, 0x628],
  arabicMark: [0x628, 0x64e, N, 0x628],
  arabicEnd: [0x628, N],
  latinThenArabic: [A, N, 0x628],
  cyrillicThenArabic: [0x44f, N, 0x628],
  digitThenArabic: [0x31, N, 0x628],
  latinThenDevanagari: [A, N, 0x915],
  latinThenTamil: [A, N, 0xb95],
  latinThenKhmerLetter: [A, N, 0x1780],
  latinThenTibetan: [A, N, 0xf40],
  latinThenSyriac: [A, N, 0x712],
  latinThenMongolian: [A, N, 0x1820],
  latinThenNko: [A, N, 0x7ca],
  devanagariThenMongolian: [0x915, N, 0x1820],
  arabicTwoNon: [0x647, N, hid(N), 0x627],
  latinTwoNon: [A, hid(N), hid(N), 0x628],
  arabicSelector: [0x628, hid(0xfe0f)],
  arabicThenLatin: [0x628, N, A],
  syriac: [0x712, N, 0x712],
  tibetan: [0xf40, J, 0xf40],
  khmer: [0x1780, N, 0x1780],
  myanmar: [0x1000, N, 0x1000],
  // each joiner keeps a list of its own
  tifinaghJoiner: [0x2d30, J, 0x2d30],
  tifinaghNon: [0x2d30, hid(N), 0x2d30],
  latinThenTifinagh: [A, hid(J), 0x2d30],
  mongolianNon: [0x1820, N, 0x1820],
  mongolianJoiner: [0x1820, hid(J), 0x1820],
  nkoNon: [0x7ca, N, 0x7ca],
  nkoJoiner: [0x7ca, hid(J), 0x7ca],
  mongolianSelector: [0x1820, 0x180b],
  mongolianVowelSeparator: [0x1820, 0x180e, 0x1820],
  // everywhere else a joiner comes out as its code
  latinJoiner: [A, hid(J), B],
  latinNon: [A, hid(N), B],
  latin1: [0xe9, hid(J), 0xe9],
  latinAccent: [A, 0x301, hid(J), B],
  cyrillic: [0x44f, hid(J), 0x44f],
  greek: [0x3b1, hid(J), 0x3b1],
  hebrew: [0x5d0, hid(J), 0x5d0],
  hebrewNon: [0x5d0, hid(N), 0x5d0],
  han: [0x4e2d, hid(J), 0x4e2d],
  thai: [0xe01, hid(J), 0xe01],
  thaiNon: [0xe01, hid(N), 0xe01],
  laoNon: [0xe81, hid(N), 0xe81],
  thaana: [0x780, hid(J), 0x780],
  hangul: [0xd55c, hid(J), 0xd55c],
  digits: [0x31, hid(J), 0x32],
  arabicDigits: [0x663, hid(N), 0x663],
  devanagariDigits: [0x967, hid(J), 0x967],
  spaceThenArabic: [0x78, 0x20, hid(N), 0x628],
  arabicThenSpace: [0x628, 0x20, hid(N), 0x78],
  alone: [0x78, 0x20, hid(J), 0x20, 0x78],
  twoJoiners: [0x915, J, hid(J), 0x937],
  // a zero-width space breaks the words of Khmer, Thai, Lao and Myanmar
  khmerBreak: [0x1780, Z, 0x1780],
  thaiBreak: [0xe01, Z, 0xe01],
  laoBreak: [0xe81, Z, 0xe81],
  myanmarBreak: [0x1000, Z, 0x1000],
  thaiThenMyanmar: [0xe01, Z, 0x1000],
  khmerThenSpace: [0x1780, Z, 0x20, 0x78],
  thaiThenNoBreakSpace: [0xe01, Z, 0xa0, 0x78],
  thaiAtTheEnd: [0xe01, Z],
  khmerTwo: [0x1780, Z, Z, 0x1780],
  khmerThree: [0x1780, Z, Z, Z, 0x1780],
  khmerAfterMark: [0x1780, 0x17b6, Z, 0x1780],
  khmerAfterSpace: [0x78, 0x20, Z, 0x1780],
  khmerAtTheStart: [Z, 0x1780],
  // ...and nowhere else
  khmerFour: [0x1780, hid(Z), hid(Z), hid(Z), hid(Z), 0x1780],
  khmerThenBracket: [0x1780, hid(Z), 0x5d],
  latinThenKhmer: [A, hid(Z), 0x1780],
  thaiThenLatin: [0xe01, hid(Z), A],
  // a Khmer inherent vowel stays after its letter; the space after it does not
  khmerInherent: [0x1780, 0x17b4, hid(Z), 0x1780],
  // the rest keep no exception
  filler: [hid(0x115f), 0x1161],
  hangulFiller: [0xd55c, hid(0x3164), 0xd55c],
  bom: [hid(0xfeff), 0x78],
  wordJoiner: [A, hid(0x2060), B],
  leftToRightMark: [A, hid(0x200e), B],
  arabicSoftHyphen: [0x628, hid(0xad), 0x628],
  arabicWordJoiner: [0x628, hid(0x2060), 0x628],
  arabicRightToLeftMark: [0x628, hid(0x200f), 0x628],
}
// Not here, because glass differs: the engine left the selector of a math
// variant (U+2268 U+FE00) and glass counts its code; the rule is unknown.

test('a column holding a hidden character is as wide as the engine draws it', async () => {
  setHiddenShown(true)
  const src = ['| raw | note |', '| --- | --- |', `| p${cp(Z)}q | has-zwsp |`, '| pq | plain |'].join('\n')
  const tree = renderReply(t, parseMarkdown(src), p, { columns: 80, marks: false })
  const texts = all(tree, 'Text').map(n => text(n as unknown as RenderNode))
  const rule = texts.find(s => s.startsWith(G.rule))!
  // live the engine drew the cell as p<U+200B>q, ten cells; glass ruled three
  expect(rule.split('  ')[0]!.length).toBe(10)
  // the short cell pads to the column, so `plain` starts under `has-zwsp`
  const short = texts.find(s => s.startsWith('pq'))!
  expect(short).toBe('pq' + ' '.repeat(8) + '  ')
})

test('a hidden character counts the cells of its code: eight, nine past U+FFFF', async () => {
  setHiddenShown(true)
  for (const c of MARKED) expect(`${code(c)} ${cellWidth('a' + cp(c) + 'b')}`).toBe(`${code(c)} ${2 + (c > 0xffff ? 9 : 8)}`)
})

test('a space, a private-use glyph and an unassigned code point are not hidden characters', async () => {
  for (const c of PLAIN) {
    setHiddenShown(false)
    const plain = cellWidth('a' + cp(c) + 'b')
    setHiddenShown(true)
    expect(`${code(c)} ${cellWidth('a' + cp(c) + 'b')}`).toBe(`${code(c)} ${plain}`)
  }
})

test('joiners, selectors, tags and spaces: left where the engine leaves them, counted where it marks them', async () => {
  setHiddenShown(true)
  for (const [name, items] of Object.entries(SEQUENCES)) expect(`${name} ${cellWidth(raw(items))}`).toBe(`${name} ${drawnCells(items)}`)
})

test('off, the ruler measures as before: an engine that draws no codes', async () => {
  setHiddenShown(false)
  expect(cellWidth('a' + cp(Z) + 'b')).toBe(2)
  expect(cellWidth('a' + cp(0xad) + 'b')).toBe(3)
  expect(cellWidth('p' + cp(0xfeff) + 'q')).toBe(2)
  expect(cutUnits('1' + cp(0xfe0f) + cp(0x20e3))).toEqual(['1', cp(0xfe0f), cp(0x20e3)])
})

test('the chopped rows and the middle cut count a code too', async () => {
  setHiddenShown(true)
  // xx<U+200B>yy is twelve cells: two rows of eight, four on the last
  expect(chopRows('xx' + cp(Z) + 'yy', 8)).toEqual({ rows: 2, last: 4 })
  // a cut never returns more cells than it was given
  const cut = clipMiddle('abc' + cp(Z) + 'defghij' + cp(0xe9), 12)
  expect(cellWidth(cut) <= 12).toBe(true)
  setHiddenShown(false)
  expect(chopRows('xx' + cp(Z) + 'yy', 8)).toEqual({ rows: 1, last: 4 })
})

// The cuts walked a string one code point at a time, and a selector or a
// joiner measured without its base, or before its second half, is a code:
// eight cells that are gone again a code point later. So a cut stopped
// inside every keycap and ZWJ emoji near it, and a diff line with an emoji
// wrapped early (found in review, before any release).
test('a cut keeps an emoji whole where the engine may draw codes', async () => {
  const coder = 'Fix ' + cp(0x1f9d1) + cp(J) + cp(0x1f4bb) + ' login flow'
  const step = 'Step 1' + cp(0xfe0f) + cp(0x20e3) + ' of the migration plan'
  const notes = 'the long session store notes ' + cp(0x2764) + cp(0xfe0f) + ' ok'
  setHiddenShown(false)
  const off = [clip(coder, 13), clip(step, 14), clipMiddle(notes, 16)]
  setHiddenShown(true)
  expect([clip(coder, 13), clip(step, 14), clipMiddle(notes, 16)]).toEqual(off)
  expect(off[0]).toBe('Fix ' + cp(0x1f9d1) + cp(J) + cp(0x1f4bb) + ' login' + G.ellipsis)
  // a cut that has to fall on the emoji drops it whole, not its second half
  expect(clip(coder, 6)).toBe('Fix ' + G.ellipsis)
})

// A cut measures two halves and joins them at an ellipsis, and the join can
// make a code: the zero-width space that ended a Thai word now stands before
// the ellipsis. The halves give text back until the whole fits (a 200,000
// string fuzz found cuts up to twelve cells over, before any release).
test('a cut fits its cells when the join makes a code', async () => {
  setHiddenShown(true)
  const thai = cp(0xe01) + cp(Z) + cp(0xe01) + cp(Z) + cp(0xe01) + cp(Z) + 'abcdefgh'
  expect(cellWidth(thai)).toBe(3 + 8 + 8)
  for (let n = 1; n <= 18; n++) {
    expect(`clip ${n} ${cellWidth(clip(thai, n)) <= n}`).toBe(`clip ${n} true`)
    expect(`middle ${n} ${cellWidth(clipMiddle(thai, n)) <= n}`).toBe(`middle ${n} true`)
  }
  // the break before another Thai letter is no code, so it costs nothing
  expect(clip(thai, 4)).toBe(cp(0xe01) + cp(Z) + cp(0xe01) + cp(Z) + cp(0xe01) + G.ellipsis)
})

test('a diff line with an emoji fills its card as before', async () => {
  const rows = (line: string) => ((renderDiff(t, p, [{ oldStart: 1, newStart: 1, lines: [line] }], { path: 'a.md', columns: 120 }) as unknown as Node).props.children ?? []).length
  const samples = [
    '+' + cp(0x26a0) + cp(0xfe0f) + 'x'.repeat(44),
    '+' + cp(0x628) + cp(N) + cp(0x628) + 'x'.repeat(58),
    '+' + raw(SEQUENCES.englandFlag!) + 'x'.repeat(58),
    '+' + cp(0x1780) + cp(Z) + cp(0x1780) + 'x'.repeat(58),
  ]
  for (const line of samples) {
    setHiddenShown(false)
    const off = rows(line)
    setHiddenShown(true)
    expect(rows(line)).toBe(off)
    expect(off).toBe(3)
  }
  // a code the engine does draw still takes its cells: 150 x fill two rows
  // of a 72-cell card, and seven codes more push the line onto a third
  setHiddenShown(true)
  expect(rows('+' + 'x'.repeat(140))).toBe(rows('+' + 'x'.repeat(84) + cp(Z).repeat(7)))
  setHiddenShown(false)
})

// Second review round, before any release: a diff line that wrapped at a
// joiner still waiting for its letter carried the width it had on the row
// above into the new row, and the middle cut measured its tail without the
// ellipsis, so it gave the whole head back to pay for a word break.
test('a diff row that wraps at a pending joiner is as wide as its card', async () => {
  setHiddenShown(true)
  const lines = [
    '+' + 'x'.repeat(99) + 'a' + cp(N) + cp(0x628) + cp(0xfe0f) + 'y'.repeat(107) + ' tail',
    '+' + 'x'.repeat(107) + cp(0xe01) + cp(Z) + 'a' + 'y'.repeat(120),
  ]
  for (const line of lines) {
    const card = renderDiff(t, p, [{ oldStart: 1, newStart: 1, lines: [line] }], { path: 'notes.txt', columns: 120 })
    const widths = ((card as unknown as Node).props.children ?? []).map(r => cellWidth(text(r)))
    expect(widths.length > 3).toBe(true)
    expect([...new Set(widths)].length).toBe(1)
  }
})

test('a middle cut keeps what fits beside the ellipsis', async () => {
  setHiddenShown(true)
  const word = (a: number) => cp(a) + cp(a + 1) + cp(a + 2)
  const thai = [0xe01, 0xe07, 0xe0a, 0xe14, 0xe17, 0xe1a, 0xe1e, 0xe21].map(word).join(cp(Z))
  expect(cellWidth(thai)).toBe(24)
  for (let n = 6; n <= 23; n++) expect(`${n} ${cellWidth(clipMiddle(thai, n))}`).toBe(`${n} ${n}`)
})

test('showsHidden: on from 2.1.353, the switch forces it, a quiet key or a provider turns it off', async () => {
  // measured on 2.1.354: default settings on; a quiet key off, set to 1 or to 0; the switch at 1 on over them
  expect(showsHidden('2.1.354', undefined, [])).toBe(true)
  expect(showsHidden('2.1.354', undefined, ['1', undefined, undefined])).toBe(false)
  expect(showsHidden('2.1.354', undefined, [undefined, '0', undefined])).toBe(false)
  expect(showsHidden('2.1.354', undefined, [undefined, undefined, '1'])).toBe(false)
  expect(showsHidden('2.1.354', '1', ['1', '1', '1'])).toBe(true)
  // an unset or empty key is not a key
  expect(showsHidden('2.1.354', '', [undefined, '', undefined])).toBe(true)
  // the changelog's: 0 turns it off, and so does a third-party provider
  expect(showsHidden('2.1.354', '0', [])).toBe(false)
  expect(showsHidden('2.1.354', undefined, [], ['1'])).toBe(false)
  expect(showsHidden('2.1.354', undefined, [], ['0', undefined, ''])).toBe(true)
  expect(showsHidden('2.1.354', '1', [], ['true'])).toBe(true)
  // an engine before the change draws no codes, whatever the switch says
  expect(showsHidden('2.1.352', '1', [])).toBe(false)
  expect(showsHidden('2.1.331', undefined, [])).toBe(false)
  expect(showsHidden('2.1.353', undefined, [])).toBe(true)
  expect(showsHidden('2.2.0', undefined, [])).toBe(true)
  expect(showsHidden('3.0.1', undefined, [])).toBe(true)
  // a version nobody could read is taken for a current engine
  expect(showsHidden(undefined, undefined, [])).toBe(true)
  expect(showsHidden('dev', undefined, ['1'])).toBe(false)
})
