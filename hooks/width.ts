// Terminal cell widths, mirroring the engine's ruler: Claude Code lays out
// with Bun.stringWidth(s, { ambiguousIsNarrow: true }). Every width in the
// mod (table columns, heading rules, ordered gutters) goes through this so
// the tree and the layout engine agree per glyph. Standalone: the hook
// environment has no Bun. ASCII-only source; glyphs come from code points.
//
// The rules below were read off Bun 1.3 (2026-10-07, /tmp probe against
// Bun.stringWidth): a grapheme is summed per code point, marks (Mn, Me)
// and the invisible formats (ZWJ, ZWNJ, bidi marks, BOM, tags) count 0, a
// VS16 lifts a one-cell Emoji-property base (digits, #, *, (c), the
// text-default symbols) to 2, a keycap is 1, a flag pair is 1, a ZWJ
// sequence counts its head, and a jamo vowel or tail after a head counts 0.
// Where the engine departs from Bun it wins: a spacing mark (Mc, the vowel
// signs of Bengali, Devanagari, Tamil), the Thai and Lao SARA AM and the
// halfwidth voiced marks take a cell, as the terminal draws them (read off
// the engine's own tables on 2.1.346, 2026-12-12; Bun counts them 0).
const cp = (n: number) => String.fromCodePoint(n)
const VS16 = 0xfe0f
const ZWJ = 0x200d
const KEYCAP = 0x20e3
const SGR = new RegExp(cp(0x1b) + '\\[[0-9;]*m', 'g')
// a spacing mark (Mc) is not here: it takes a cell (see the head comment)
const MARK = /^[\p{Mn}\p{Me}]$/u
const EMOJI = /^\p{Emoji}$/u
const EMOJI_PRESENTATION = /^\p{Emoji_Presentation}$/u

const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null

// East Asian Wide and Fullwidth ranges the Emoji_Presentation property does
// not already cover (assigned code points; Bun follows EastAsianWidth.txt)
const WIDE: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x115f],
  [0x2329, 0x232a],
  [0x2e80, 0x303e],
  [0x3041, 0x3247],
  [0x3250, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4c6],
  [0xa960, 0xa97c],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6b],
  [0xff01, 0xff60],
  [0xffe0, 0xffe6],
  [0x16fe0, 0x16fe4],
  [0x17000, 0x187f7],
  [0x18800, 0x18cd5],
  [0x18d00, 0x18d08],
  [0x1aff0, 0x1affe],
  [0x1b000, 0x1b122],
  [0x1b132, 0x1b132],
  [0x1b150, 0x1b152],
  [0x1b155, 0x1b155],
  [0x1b164, 0x1b167],
  [0x1b170, 0x1b2fb],
  [0x1f200, 0x1f202],
  [0x1f210, 0x1f23b],
  [0x1f240, 0x1f248],
  [0x1f250, 0x1f251],
  [0x1f260, 0x1f265],
  [0x20000, 0x2fffd],
  [0x30000, 0x3fffd],
]

function isWide(c: number): boolean {
  return WIDE.some(([lo, hi]) => c >= lo && c <= hi)
}

// the format characters Bun counts as nothing; the other Cf (a soft hyphen,
// a word joiner, the bidi controls) take a cell there. The Thai and Lao
// SARA AM and the halfwidth voiced marks sit in Bun's zero table, but the
// engine gives them a cell, so they are not here.
function isInvisible(c: number): boolean {
  return (c >= 0x200b && c <= 0x200f) || c === 0xfeff || (c >= 0xe0000 && c <= 0xe007f)
}

const isRegional = (c: number) => c >= 0x1f1e6 && c <= 0x1f1ff
const isModifier = (c: number) => c >= 0x1f3fb && c <= 0x1f3ff
// a jamo vowel or tail: one cell alone, none after a head or a syllable
const isJamoTail = (c: number) => (c >= 0x1160 && c <= 0x11ff) || (c >= 0xd7b0 && c <= 0xd7ff)

function codePointWidth(c: number): number {
  if (c < 0x20 || (c >= 0x7f && c < 0xa0)) return 0
  if (isInvisible(c) || isModifier(c)) return 0
  const s = cp(c)
  if (MARK.test(s)) return 0
  if (EMOJI_PRESENTATION.test(s) || isWide(c)) return 2
  return 1
}

function graphemeWidth(g: string): number {
  const points = [...g].map(ch => ch.codePointAt(0)!)
  const head = points[0]
  if (head === undefined) return 0
  if (points.includes(KEYCAP)) return 1
  if (isRegional(head)) return 1
  let n = 0
  for (let i = 0; i < points.length; i++) {
    const c = points[i]!
    if (c === ZWJ) break
    let w = codePointWidth(c)
    // a selector lifts a one-cell Emoji-property base to the emoji form
    if (w === 1 && points[i + 1] === VS16 && EMOJI.test(cp(c))) w = 2
    if (i > 0 && isJamoTail(c)) w = 0
    n += w
  }
  return n
}

// Hidden characters (0.26.8). Engine 2.1.353 draws a character nobody can
// see as its code, `<U+200B>`, in a mod's Text too, so the ruler measures
// the text as it is drawn: each such character spelled out. Before, a table
// cell `p` ZWSP `q` counted 2 cells against the 10 drawn, and every column
// after it shifted. The set and the cases left alone were read off
// 2.1.354's own output (2026-12-23, vanilla hidden Rex panes with
// CLAUDE_CODE_SHOW_HIDDEN_CHARACTERS=1, about 160 samples, each one a row
// of tests/hidden-chars.test.ts):
//  - marked: the C1 controls, the soft hyphen, the grapheme joiner, the
//    zero-width and bidi formats, the Hangul fillers, the variation
//    selectors, the BOM, the interlinear marks and the tag block (HIDDEN).
//    A no-break, em or ideographic space is not, nor a private-use glyph,
//    an unassigned code point or an Arabic number sign.
//  - a joiner is left alone after a letter or mark of a script that shapes
//    with it; the non-joiner also before one, when a letter, mark or digit
//    comes first (`a` ZWNJ beh). The two keep a list each: both stay in Arabic,
//    Syriac, the Indic scripts, Tibetan, Myanmar and Khmer; ZWJ alone in
//    Tifinagh; ZWNJ alone in N'Ko and Mongolian. After Latin, Cyrillic,
//    Greek, Hebrew, Thai, Lao, Thaana, Han, Hangul, a digit of any script,
//    a space or another joiner it is marked.
//  - a zero-width space is left where Khmer, Thai, Lao and Myanmar break
//    their words with it: a run of up to three after a letter of those
//    scripts and before another, a space or the end of the line, or at the
//    start of a word of theirs
//  - in an emoji: ZWJ between two pictographs (not after a VS15), a VS15
//    or VS16 after a pictograph or its skin tone, a VS16 between a keycap's
//    base and its cap, the tags of
//    the three flags Unicode recommends (England, Scotland, Wales). A
//    selector after a digit, a letter, Han or a plain symbol (`+`, an
//    arrow, a euro sign) is marked, and so are any other flag's tags.
//  - a Mongolian selector is left after a Mongolian letter, a Khmer
//    inherent vowel after a Khmer one
// One case is known to differ: the engine leaves a selector in a math
// variant (U+2268 U+FE00) and glass counts it, the rule behind it unknown
// (`=` U+FE00 and `0` U+FE00 are marked).
const HIDDEN =
  /[\u0080-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\u{1107f}\u{13430}-\u{1343f}\u{16fe4}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e0fff}]/u
const HIDDEN_EACH = new RegExp(HIDDEN.source, 'gu')
const ZWSP = 0x200b
const ZWNJ = 0x200c
const VS15 = 0xfe0e
const WORD = /^[\p{L}\p{M}]$/u
const WORD_OR_DIGIT = /^[\p{L}\p{M}\p{N}]$/u
const ANY_MARK = /^\p{M}$/u
// the scripts both joiners shape: by Script_Extensions, so a mark the
// script shares (an Arabic fatha) counts as its own
const BOTH_JOIN =
  '\\p{scx=Arab}\\p{scx=Syrc}\\p{scx=Deva}\\p{scx=Beng}\\p{scx=Guru}\\p{scx=Gujr}\\p{scx=Orya}\\p{scx=Taml}\\p{scx=Telu}\\p{scx=Knda}\\p{scx=Mlym}\\p{scx=Sinh}\\p{scx=Tibt}\\p{scx=Mymr}\\p{scx=Khmr}'
const JOINED = new RegExp(`^[${BOTH_JOIN}\\p{scx=Tfng}]$`, 'u')
const PARTED = new RegExp(`^[${BOTH_JOIN}\\p{scx=Nkoo}\\p{scx=Mong}]$`, 'u')
// the scripts that break their words with a zero-width space
const SPACED = /^[\p{sc=Khmr}\p{sc=Thai}\p{sc=Laoo}\p{sc=Mymr}]$/u
const PICTO = /^\p{Extended_Pictographic}$/u
// what may sit between a pictograph and the ZWJ after it: a skin tone, a VS16
const PICTO_END = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f]$/u
// what a text or emoji selector may follow: a pictograph, or its skin tone
const VS_BASE = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}]$/u
const KEYCAP_BASE = /^[#*0-9]$/
const MONGOLIAN = /^\p{sc=Mong}$/u
const KHMER = /^\p{sc=Khmr}$/u
// the black flag and the tags that spell gbeng, gbsct or gbwls, then the end tag
const TAG_FLAG = /^\u{1f3f4}\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f}(?![\u{e0020}-\u{e007f}])/u
const isTag = (c: number | undefined) => c !== undefined && c >= 0xe0020 && c <= 0xe007f

let hiddenShown = false

/**
 * Whether the engine draws a hidden character as its code; `showsHidden`
 * answers it and register tells the ruler at `session.start`. Off, the
 * ruler measures as it did before 0.26.8.
 */
export function setHiddenShown(on: boolean): void {
  hiddenShown = on
}

const truthy = (v: string | undefined): boolean | undefined => {
  const s = (v ?? '').trim().toLowerCase()
  if (s === '1' || s === 'true' || s === 'yes' || s === 'on') return true
  if (s === '0' || s === 'false' || s === 'no' || s === 'off') return false
  return undefined
}

/**
 * Does this session's engine draw hidden characters as codes? There is no
 * call to ask it, so the answer is read off what switches it (measured on
 * 2.1.354, 2026-12-23, but for the two the changelog names): on from
 * 2.1.353; `show`, CLAUDE_CODE_SHOW_HIDDEN_CHARACTERS, forces it either
 * way (`1` measured over the keys below, `0` the changelog's); off when a
 * `quiet` key is set to anything, a `0` too
 * (CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, DISABLE_TELEMETRY,
 * DO_NOT_TRACK); off on a third-party provider (`provider`, the
 * CLAUDE_CODE_USE_ keys, the changelog's). An engine whose version can't be
 * read is taken for a current one.
 */
export function showsHidden(
  version: string | undefined,
  show: string | undefined,
  quiet: ReadonlyArray<string | undefined>,
  provider: ReadonlyArray<string | undefined> = [],
): boolean {
  const v = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? '')
  if (v) {
    const [major, minor, patch] = [Number(v[1]), Number(v[2]), Number(v[3])]
    if (major < 2 || (major === 2 && (minor < 1 || (minor === 1 && patch < 353)))) return false
  }
  return truthy(show) ?? !(quiet.some(q => q !== undefined && q !== '') || provider.some(q => truthy(q) === true))
}

// the code point that ends at `i`, as a string ('' at the start)
function before(s: string, i: number): string {
  if (i <= 0) return ''
  const low = s.charCodeAt(i - 1)
  if (low >= 0xdc00 && low <= 0xdfff && i >= 2) {
    const high = s.charCodeAt(i - 2)
    if (high >= 0xd800 && high <= 0xdbff) return s.slice(i - 2, i)
  }
  return s.charAt(i - 1)
}

// the code point that starts at `i`, as a string ('' at the end)
function at(s: string, i: number): string {
  const c = s.codePointAt(i)
  return c === undefined ? '' : cp(c)
}

const isBreak = (ch: string) => ch === ' ' || ch === '\t' || ch === '\n' || ch === cp(0xa0)
// a letter of a script that breaks its words with a zero-width space
const isSpacedBase = (ch: string) => ch !== '' && SPACED.test(ch) && !ANY_MARK.test(ch)

// is the zero-width space at `i` one a Khmer, Thai, Lao or Myanmar word break?
function spaceLeft(s: string, i: number): boolean {
  let a = i
  while (a > 0 && s.charCodeAt(a - 1) === ZWSP) a--
  let b = i + 1
  while (s.charCodeAt(b) === ZWSP) b++
  if (b - a > 3) return false
  const next = at(s, b)
  let j = a
  let prev = before(s, j)
  // at the start of a word: one of theirs has to follow
  if (prev === '' || isBreak(prev)) return isSpacedBase(next)
  // back over the letter's own marks (the Khmer inherent vowels are hidden
  // characters themselves and end the walk)
  while (prev !== '' && ANY_MARK.test(prev) && SPACED.test(prev) && prev !== cp(0x17b4) && prev !== cp(0x17b5)) {
    j -= prev.length
    prev = before(s, j)
  }
  if (!isSpacedBase(prev)) return false
  return next === '' || next === '\r' || isBreak(next) || isSpacedBase(next)
}

// does the engine leave the hidden character `m`, at `i` in `s`, as it is?
function leftAlone(s: string, i: number, m: string): boolean {
  const c = m.codePointAt(0)!
  if (c === ZWSP) return spaceLeft(s, i)
  const prev = before(s, i)
  const next = at(s, i + m.length)
  if (c === ZWJ || c === ZWNJ) {
    if (c === ZWJ) return (WORD.test(prev) && JOINED.test(prev)) || (PICTO_END.test(prev) && PICTO.test(next))
    // the non-joiner also stays before a letter it parts from the one before
    return (WORD.test(prev) && PARTED.test(prev)) || (WORD_OR_DIGIT.test(prev) && WORD.test(next) && PARTED.test(next))
  }
  if (c === VS15 || c === VS16) {
    if (VS_BASE.test(prev)) return true
    return c === VS16 && KEYCAP_BASE.test(prev) && next === cp(KEYCAP)
  }
  if (c >= 0x180b && c <= 0x180f) return MONGOLIAN.test(prev)
  if (c === 0x17b4 || c === 0x17b5) return KHMER.test(prev)
  if (isTag(c)) {
    // back over the run of tags to the flag they would spell
    let j = i
    while (j >= 2 && isTag(s.codePointAt(j - 2))) j -= 2
    return j >= 2 && TAG_FLAG.test(s.slice(j - 2))
  }
  return false
}

// `s` as the engine draws it: a hidden character it marks spelled as its code
function drawn(s: string): string {
  if (!hiddenShown || !HIDDEN.test(s)) return s
  return s.replace(HIDDEN_EACH, (m: string, i: number, all: string) =>
    leftAlone(all, i, m) ? m : '<U+' + m.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0') + '>',
  )
}

/** Could the engine draw a character of `s` as its code? Never with the display off. */
export function mayCode(s: string): boolean {
  return hiddenShown && HIDDEN.test(s)
}

/**
 * The pieces of `s` a cut may fall between: its code points, as every cut
 * always took them. Where the engine may draw a code they are whole
 * grapheme clusters: a selector or a joiner cut from its base is drawn as
 * one, so a cut that fell inside a keycap or a ZWJ emoji counted eight
 * cells it would lose again a code point later.
 */
export function cutUnits(s: string): string[] {
  if (!segmenter || !mayCode(s)) return [...s]
  return Array.from(segmenter.segment(s), g => g.segment)
}

// printable ASCII: one cell a character, so no segmenter. Most prose is
// this, and since engine 2.1.339 runs a mod's code with no JIT the
// segmenter cost the live box ~6 ms a flush (0.24.0)
const ASCII = /^[\x20-\x7e]*$/

/** cells `s` takes on the terminal, SGR escapes ignored */
export function cellWidth(s: string): number {
  const stripped = s.replace(SGR, '')
  if (ASCII.test(stripped)) return stripped.length
  const clean = drawn(stripped)
  if (segmenter) {
    let n = 0
    for (const { segment } of segmenter.segment(clean)) n += graphemeWidth(segment)
    return n
  }
  let n = 0
  for (const ch of clean) n += graphemeWidth(ch)
  return n
}

/**
 * The rows a word wider than the line takes when it is chopped at `width`,
 * and the cells on its last row. A two-cell glyph never splits, so at an odd
 * width a row of them leaves a cell free: cells / width came up a row short.
 */
export function chopRows(s: string, width: number): { rows: number; last: number } {
  const stripped = s.replace(SGR, '')
  const w = Math.max(1, Math.floor(width))
  if (ASCII.test(stripped)) return { rows: Math.max(1, Math.ceil(stripped.length / w)), last: stripped.length === 0 ? 0 : stripped.length % w || w }
  const clean = drawn(stripped)
  let rows = 1
  let col = 0
  const place = (g: number) => {
    if (col > 0 && col + g > w) {
      rows++
      col = 0
    }
    col += g
  }
  if (segmenter) for (const { segment } of segmenter.segment(clean)) place(graphemeWidth(segment))
  else for (const ch of clean) place(graphemeWidth(ch))
  return { rows, last: col }
}

// HORIZONTAL ELLIPSIS, U+2026, as glyphs.ts has it (width.ts stays standalone)
const ELLIPSIS = cp(0x2026)

// A word break is a code at the end of a cut and none once its next letter
// is in, so where the engine may draw codes a cut that stops fitting can fit
// again a piece later: by at most a run of three breaks, nine cells each.
const CODE_SLACK = 27

/**
 * The longest tail of `s` that fits `n` cells with `lead` (an ellipsis)
 * before it, the lead not included: `headBefore` from the other end.
 */
function tailAfter(s: string, lead: string, n: number): string {
  const coded = mayCode(s)
  const room = n - cellWidth(lead)
  const chars = cutUnits(s)
  let out = ''
  let best = ''
  for (let i = chars.length - 1; i >= 0; i--) {
    out = chars[i] + out
    const over = coded ? cellWidth(lead + out) - n : cellWidth(out) - room
    if (over <= 0) best = out
    else if (!coded || over > CODE_SLACK) break
  }
  return best
}

// The halves of a cut, joined. Where the engine may draw codes the join can
// add one neither half had: a zero-width space that ended a Thai word, or
// began one, stands beside the ellipsis now. The head gives pieces back,
// then the tail, until the whole fits.
function joinCut(s: string, head: string, mid: string, tail: string, n: number): string {
  if (!mayCode(s)) return head + mid + tail
  let h = head
  let t = tail
  while (cellWidth(h + mid + t) > n) {
    if (h !== '') h = cutUnits(h).slice(0, -1).join('')
    else if (t !== '') t = cutUnits(t).slice(1).join('')
    else break
  }
  return h + mid + t
}

/** cut to `n` cells in the middle: the head and the tail stay, an ellipsis between */
export function clipMiddle(s: string, n: number): string {
  if (cellWidth(s) <= n) return s
  if (n <= 0) return ''
  const head = Math.ceil((n - 1) / 2)
  // each half measured with the ellipsis beside it, the whole checked joined
  return joinCut(s, headBefore(s, ELLIPSIS, head + 1), ELLIPSIS, tailAfter(s, ELLIPSIS, n - head), n)
}

/**
 * The longest head of `s` that fits `n` cells with `tail` (an ellipsis)
 * after it, the tail not included. The tail is measured with the text only
 * where the engine may draw a code, since what follows a hidden character
 * can make it one; anywhere else the tail's own cells come off `n`, as the
 * cuts always counted.
 */
export function headBefore(s: string, tail: string, n: number): string {
  const coded = mayCode(s)
  const room = n - cellWidth(tail)
  let out = ''
  let best = ''
  for (const ch of cutUnits(s)) {
    out += ch
    const over = coded ? cellWidth(out + tail) - n : cellWidth(out) - room
    if (over <= 0) best = out
    else if (!coded || over > CODE_SLACK) break
  }
  return best
}

/** a path cut to `n` cells, its file name kept whole when it fits: `hooks/...render.ts` */
export function clipPath(s: string, n: number): string {
  if (cellWidth(s) <= n) return s
  const base = s.slice(s.lastIndexOf('/') + 1)
  if (base === s || cellWidth(base) + 2 > n) return clipMiddle(s, n)
  return joinCut(s, headBefore(s, ELLIPSIS + '/', n - cellWidth(base)), ELLIPSIS + '/', base, n)
}
