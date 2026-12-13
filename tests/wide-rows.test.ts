import { expect, test } from 'claude-code/testing'
import { parseMarkdown } from '../hooks/markdown'
import { quoteRows } from '../hooks/render'
import { cellWidth, chopRows } from '../hooks/width'

// CJK UNIFIED IDEOGRAPH-6F22, two cells wide
const HAN = String.fromCodePoint(0x6f22)

test('chopRows: a two-cell glyph never splits, so an odd width leaves a cell free on each row', async () => {
  expect(cellWidth(HAN)).toBe(2)
  // 37 cells hold 18 glyphs: 200 glyphs take 12 rows, not ceil(400 / 37) = 11
  expect(chopRows(HAN.repeat(200), 37)).toEqual({ rows: 12, last: 4 })
  expect(chopRows(HAN.repeat(200), 40)).toEqual({ rows: 10, last: 40 })
})

test('chopRows: plain ASCII fills every row', async () => {
  expect(chopRows('x'.repeat(66), 20)).toEqual({ rows: 4, last: 6 })
  expect(chopRows('x'.repeat(40), 20)).toEqual({ rows: 2, last: 20 })
})

test('a quote of wide text at an odd width counts the row the bar would miss', async () => {
  const [quote] = parseMarkdown('> ' + HAN.repeat(200))
  if (quote?.kind !== 'quote') throw new Error('no quote')
  // 41 columns: the measure is 39, the quote's text 37
  expect(quoteRows(quote.blocks, 39)).toBe(12)
})
