import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { renderUserRow } from '../hooks/chrome'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { PROSE_MAX, quoteRows, renderReply } from '../hooks/render'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[]; width?: number; backgroundColor?: string } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const all = (node: RenderNode, type: string): Node[] =>
  typeof node === 'string' ? [] : [...((node as unknown as Node).type === type ? [node as unknown as Node] : []), ...((node as unknown as Node).props.children ?? []).flatMap(k => all(k, type))]
const boxOf = (tree: RenderNode, needle: string) => all(tree, 'Box').filter(b => typeof b.props.width === 'number' && text(b as unknown as RenderNode).includes(needle)).sort((a, b) => text(a as unknown as RenderNode).length - text(b as unknown as RenderNode).length)[0]!

const LONG = 'word '.repeat(60).trim()

test('prose stops at a readable line on a wide terminal, and runs the window on a narrow one', async () => {
  expect(PROSE_MAX).toBe(100)
  expect(boxOf(renderReply(t, parseMarkdown(LONG), p, { columns: 170, marks: false }), 'word').props.width).toBe(100)
  expect(boxOf(renderReply(t, parseMarkdown(LONG), p, { columns: 80, marks: false }), 'word').props.width).toBe(78)
  expect(boxOf(renderReply(t, parseMarkdown('- ' + LONG), p, { columns: 170, marks: false }), 'word').props.width).toBe(100)
})

test('a code card and a table still take the width they need', async () => {
  const code = 'x'.repeat(150)
  const card = all(renderReply(t, parseMarkdown('```\n' + code + '\n```'), p, { columns: 170, marks: false }), 'Box').find(b => b.props.backgroundColor === p.blockBg)!
  expect(card.props.width).toBe(152)
  const wide = '| a | b |\n| --- | --- |\n| ' + 'y'.repeat(70) + ' | ' + 'z'.repeat(70) + ' |'
  expect(text(renderReply(t, parseMarkdown(wide), p, { columns: 170, marks: false }))).toContain('y'.repeat(70) + '  ' + 'z'.repeat(70))
})

test('the quote bar counts prose at the capped width', async () => {
  // 60 five-cell words: 299 cells; at 100 per row that is 3 rows, at 168 it was 2
  expect(quoteRows(parseMarkdown(LONG), 170)).toBe(3)
})

test('the prompt in the user row takes the same cap; its rule still runs the window', async () => {
  const row = renderUserRow(t, p, { text: LONG, submittedAt: null, startedAt: null, turn: null, columns: 170 })
  expect(boxOf(row, 'word').props.width).toBe(100)
})
