import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { G } from '../hooks/glyphs'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { quoteRows, renderReply } from '../hooks/render'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[]; width?: number; wrap?: string; marginRight?: number } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const all = (node: RenderNode, type: string): Node[] =>
  typeof node === 'string' ? [] : [...((node as unknown as Node).type === type ? [node as unknown as Node] : []), ...((node as unknown as Node).props.children ?? []).flatMap(k => all(k, type))]

const LONG = 'preview atom, command registration, a branch in AbovePrompt, a reset in turn.start'
const WIDE = ['| File | Change | Risk |', '| --- | --- | --- |', `| \`register.ts\` | ${LONG} | Medium. A tall strip on the main screen could print twice |`].join('\n')

test('a cell too wide for its column wraps: no text is cut', async () => {
  const tree = renderReply(t, parseMarkdown(WIDE), p, { columns: 80, marks: false })
  const drawn = text(tree)
  expect(drawn).toContain(LONG)
  expect(drawn).toContain('could print twice')
  expect(drawn).not.toContain(G.ellipsis)
  expect(all(tree, 'Markdown').length).toBe(0)
})

test('a wrapping table gives each cell a box its column wide, inside the measure', async () => {
  const tree = renderReply(t, parseMarkdown(WIDE), p, { columns: 80, marks: false })
  const cells = all(tree, 'Box').filter(b => typeof b.props.width === 'number' && (b.props.children ?? []).length === 1 && (b.props.children![0] as unknown as Node).props?.wrap === 'wrap' && text(b as unknown as RenderNode).includes('Medium'))
  expect(cells.length).toBe(1)
  // three columns per row: the widths and the two-cell gaps fit 80 - 2 - 2
  const row = all(tree, 'Box').find(b => (b.props.children ?? []).length === 3 && (b.props.children as unknown as Node[]).every(k => k.type === 'Box' && typeof k.props.width === 'number'))!
  const widths = (row.props.children as unknown as Node[]).map(k => k.props.width!)
  expect(widths.reduce((a, w) => a + w, 0) + 4 <= 76).toBe(true)
  expect((row.props.children as unknown as Node[]).map(k => k.props.marginRight ?? 0)).toEqual([2, 2, 0])
})

test('a wrapping table counts its wrapped rows for the quote bar', async () => {
  const rows = quoteRows(parseMarkdown(WIDE), 78)
  // header, rule, and a body row several lines tall
  expect(rows).toBeGreaterThan(3)
})

test('a table that fits is drawn as before: one Text per cell, no boxes', async () => {
  const tree = renderReply(t, parseMarkdown('| a | b |\n| --- | --- |\n| one | two |'), p, { columns: 80, marks: false })
  expect(all(tree, 'Box').some(b => (b.props.children ?? []).some(k => typeof k !== 'string' && (k as unknown as Node).props.wrap === 'wrap' && text(k) === 'one'))).toBe(false)
  expect(quoteRows(parseMarkdown('| a | b |\n| --- | --- |\n| one | two |'), 80)).toBe(3)
})

test('mounted: a wrapping table validates on the terminal', async $ => {
  const ui = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'AssistantMessage', props: { text: WIDE, isFirstOfReply: true }, viewport: { columns: 80, rows: 40 } } as never)
  expect(await ui.find({ type: 'Text', text: /Medium\. A tall strip/ })).toBeDefined()
  await ui.unmount()
})
