import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { renderTurnEnd } from '../hooks/chrome'
import { DOTS, G } from '../hooks/glyphs'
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

test('the three dots are one cell each, smallest first', async () => {
  expect(DOTS.map(d => d.codePointAt(0))).toEqual([0x2219, 0x2022, 0x25cf])
  for (const d of DOTS) expect(cellWidth(d)).toBe(1)
})

test('a finished call is a dot as large as its time; a failed one keeps its cross', async () => {
  const tree = line([
    { id: 'a', tool: 'Read', status: 'ok', ms: 200 },
    { id: 'b', tool: 'Bash', status: 'ok', ms: 6_000 },
    { id: 'c', tool: 'Edit', status: 'failed', ms: 100 },
    { id: 'd', tool: 'Edit', status: 'ok', ms: 1_500 },
  ])
  expect(text(tree).startsWith(`${DOTS[0]} ${DOTS[2]} ${G.cross} ${DOTS[1]}  4 actions`)).toBe(true)
  const colorOf = (glyph: string) => all(tree, 'Text').find(n => text(n as unknown as RenderNode) === glyph)?.props.color
  expect(colorOf(DOTS[0]!)).toBe(p.ok)
  expect(colorOf(DOTS[2]!)).toBe(p.ok)
  expect(colorOf(G.cross)).toBe(p.err)
})

test('three sizes: under a second, under five, longer; a time not known is the middle one', async () => {
  const dot = (ms: number | null) => text(line([{ id: 'a', tool: 'Bash', status: 'ok', ms }])).slice(0, 1)
  expect([0, 999, 1000, 4999, 5000, 29_999, 30_000, 3_600_000].map(dot)).toEqual([0, 0, 1, 1, 2, 2, 2, 2].map(i => DOTS[i]!))
  expect(dot(null)).toBe(DOTS[1]!)
})

test('a call of thirty seconds or more is the large dot in warn, as its tree row time is', async () => {
  const colorOf = (ms: number) => all(line([{ id: 'a', tool: 'Bash', status: 'ok', ms }]), 'Text').find(n => text(n as unknown as RenderNode) === DOTS[2])?.props.color
  expect(colorOf(29_999)).toBe(p.ok)
  expect(colorOf(30_000)).toBe(p.warn)
})

test('a running call is still the hollow ring', async () => {
  const tree = renderTurnEnd(t, p, { turnId: 't1', calls: [{ id: 'a', tool: 'Bash', status: 'running', ms: null }], done: { ...done, tools: 1 } })
  expect(text(tree).startsWith(G.hollow)).toBe(true)
})

// live 2026-12-13: two large dots of one tool sat with no cell between and
// read as one overlapped shape, a yellow one and a green one
test('every mark has one space after it, calls of the same tool included', async () => {
  const tree = line([
    { id: 'a', tool: 'Read', status: 'ok', ms: 100 },
    { id: 'b', tool: 'Bash', status: 'ok', ms: 40_000 },
    { id: 'c', tool: 'Bash', status: 'ok', ms: 8_000 },
  ])
  expect(text(tree).startsWith(`${DOTS[0]} ${DOTS[2]} ${DOTS[2]}  3 actions`)).toBe(true)
})
