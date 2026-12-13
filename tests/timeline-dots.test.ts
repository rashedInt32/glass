import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { renderTurnEnd } from '../hooks/chrome'
import { BARS, G } from '../hooks/glyphs'
import { PALETTES } from '../hooks/palette'
import { cellWidth } from '../hooks/width'
import type { GlassCall } from '../types'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[]; color?: string } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const all = (node: RenderNode, type: string): Node[] =>
  typeof node === 'string' ? [] : [...((node as unknown as Node).type === type ? [node as unknown as Node] : []), ...((node as unknown as Node).props.children ?? []).flatMap(k => all(k, type))]
const done = { turnId: 't1', durationMs: 0, tools: 0, edits: 0, failed: 0, inTokens: 0, cacheTokens: 0, outTokens: 0, costUsd: null, lastToolId: null, answer: '', startedAt: 0, finishedAt: 0 }
const line = (calls: GlassCall[]) => renderTurnEnd(t, p, { turnId: 't1', calls, done: { ...done, tools: calls.length } })

test('the eight bars are one cell each, shortest first', async () => {
  expect(BARS.length).toBe(8)
  expect(BARS.map(b => b.codePointAt(0))).toEqual([0x2581, 0x2582, 0x2583, 0x2584, 0x2585, 0x2586, 0x2587, 0x2588])
  for (const b of BARS) expect(cellWidth(b)).toBe(1)
})

test('a finished call is a bar as tall as its time; a failed one keeps its cross', async () => {
  const tree = line([
    { id: 'a', tool: 'Read', status: 'ok', ms: 200 },
    { id: 'b', tool: 'Bash', status: 'ok', ms: 30_000 },
    { id: 'c', tool: 'Edit', status: 'failed', ms: 100 },
    { id: 'd', tool: 'Edit', status: 'ok', ms: 900 },
  ])
  expect(text(tree).startsWith(`${BARS[0]} ${BARS[5]} ${G.cross}${BARS[1]}  4 actions`)).toBe(true)
  const colorOf = (glyph: string) => all(tree, 'Text').find(n => text(n as unknown as RenderNode) === glyph)?.props.color
  expect(colorOf(BARS[5]!)).toBe(p.ok)
  expect(colorOf(G.cross)).toBe(p.err)
})

test('the scale is steps of time, from a blink to minutes', async () => {
  const bar = (ms: number | null) => text(line([{ id: 'a', tool: 'Bash', status: 'ok', ms }])).slice(0, 1)
  expect([null, 0, 299, 300, 999, 1000, 2999, 3000, 9999, 10_000, 29_999, 30_000, 59_999, 60_000, 179_999, 180_000, 3_600_000].map(bar)).toEqual(
    [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7].map(i => BARS[i]!),
  )
})

test('a running call is still the hollow ring', async () => {
  const tree = renderTurnEnd(t, p, { turnId: 't1', calls: [{ id: 'a', tool: 'Bash', status: 'running', ms: null }], done: { ...done, tools: 1 } })
  expect(text(tree).startsWith(G.hollow)).toBe(true)
})
