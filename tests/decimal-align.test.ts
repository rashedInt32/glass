import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { G } from '../hooks/glyphs'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { renderReply } from '../hooks/render'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[] } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
// the table's rows as text, trailing spaces dropped
const tableRows = (md: string) => {
  const reply = renderReply(t, parseMarkdown(md), p, { columns: 100, marks: false }) as unknown as Node
  const table = ((reply.props.children![0] as unknown as Node).props.children![0] as unknown as Node).props.children!
  return table.map(r => text(r).replace(/\s+$/, ''))
}
const r = (n: number) => G.rule.repeat(n)

test('a column of plain numbers lines up on the decimal point', async () => {
  expect(tableRows('| run | time | size |\n| --- | --- | --- |\n| a | 1.2 | 100 |\n| b | 12.25 | 3.5 |\n| c | 340 | 12.125 |')).toEqual([
    'run    time     size',
    `${r(3)}  ${r(6)}  ${r(7)}`,
    'a      1.2   100',
    'b     12.25    3.5',
    'c    340      12.125',
  ])
})

test('a shared unit keeps the alignment; a placeholder decides nothing', async () => {
  expect(tableRows('| run | time | note |\n| --- | --- | --- |\n| a | 1.2s | x |\n| b | 12.25s | x |\n| c | - | x |')).toEqual([
    'run    time  note',
    `${r(3)}  ${r(6)}  ${r(4)}`,
    'a     1.2s   x',
    'b    12.25s  x',
    'c         -  x',
  ])
})

test('mixed units stay right-aligned, as before', async () => {
  expect(tableRows('| run | time | note |\n| --- | --- | --- |\n| a | 1.2s | x |\n| b | 340ms | x |')).toEqual([
    'run   time  note',
    `${r(3)}  ${r(5)}  ${r(4)}`,
    'a     1.2s  x',
    'b    340ms  x',
  ])
})

test('a column the markdown aligns itself is left alone', async () => {
  expect(tableRows('| run | time |\n| --- | :--- |\n| a | 1.2 |\n| b | 12.25 |')).toEqual(['run  time', `${r(3)}  ${r(5)}`, 'a    1.2', 'b    12.25'])
})
