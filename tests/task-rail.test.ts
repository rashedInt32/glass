import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { G } from '../hooks/glyphs'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { quoteRows, renderReply } from '../hooks/render'
import { cellWidth } from '../hooks/width'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[]; color?: string } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const all = (node: RenderNode, type: string): Node[] =>
  typeof node === 'string' ? [] : [...((node as unknown as Node).type === type ? [node as unknown as Node] : []), ...((node as unknown as Node).props.children ?? []).flatMap(k => all(k, type))]
const draw = (md: string) => renderReply(t, parseMarkdown(md), p, { columns: 100, marks: false })

const FIVE = '- [x] Read the palette file\n- [x] Read the register file\n- [ ] Write the renderer\n- [ ] Run the tests\n- [ ] Check it live'

test('a checklist with work done opens with a progress rail', async () => {
  const tree = draw(FIVE)
  const rail = G.railDone.repeat(8) + G.railLeft.repeat(12)
  expect(text(tree).startsWith(rail + '  2 of 5')).toBe(true)
  expect(cellWidth(rail)).toBe(20)
  const texts = all(tree, 'Text')
  expect(texts.some(n => n.props.color === p.ok && text(n as unknown as RenderNode) === G.railDone.repeat(8))).toBe(true)
  expect(texts.some(n => n.props.color === p.faint && text(n as unknown as RenderNode) === G.railLeft.repeat(12))).toBe(true)
})

test('the rail is full only when every task is done, and never empty once one is', async () => {
  expect(text(draw('- [x] a\n- [x] b\n- [x] c'))).toContain(G.railDone.repeat(20) + '  3 of 3')
  const one = text(draw('- [x] a\n' + Array.from({ length: 49 }, (_, i) => `- [ ] t${i}`).join('\n')))
  expect(one.startsWith(G.railDone + G.railLeft.repeat(19) + '  1 of 50')).toBe(true)
  const most = text(draw(Array.from({ length: 49 }, (_, i) => `- [x] t${i}`).join('\n') + '\n- [ ] last'))
  expect(most.startsWith(G.railDone.repeat(19) + G.railLeft + '  49 of 50')).toBe(true)
})

test('no rail with nothing checked, with under three tasks, or on a plain list', async () => {
  for (const md of ['- [ ] a\n- [ ] b\n- [ ] c', '- [x] a\n- [ ] b', '- a\n- b\n- c']) expect(text(draw(md))).not.toContain(G.railDone)
})

test('the quote bar counts the rail row', async () => {
  expect(quoteRows(parseMarkdown(FIVE), 80)).toBe(6)
  expect(quoteRows(parseMarkdown('- [ ] a\n- [ ] b\n- [ ] c'), 80)).toBe(3)
})

test('in a list that opens with numbered steps, the rail sits above the first task, not above the steps', async () => {
  const out = text(draw('1. One.\n2. Two.\n\n- [x] Checked\n- [ ] Not yet\n- [ ] Nor this'))
  expect(out.indexOf('Two.')).toBeLessThan(out.indexOf('1 of 3'))
  expect(out.indexOf('1 of 3')).toBeLessThan(out.indexOf('Checked'))
})
