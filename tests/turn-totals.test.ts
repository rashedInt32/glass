import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { renderTurnEnd } from '../hooks/chrome'
import { G } from '../hooks/glyphs'
import { PALETTES } from '../hooks/palette'
import type { GlassCall, GlassTurn } from '../types'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[] } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))

const calls: GlassCall[] = [
  { id: 'a', tool: 'Read', status: 'ok', ms: 200 },
  { id: 'b', tool: 'Bash', status: 'ok', ms: 30_000 },
  { id: 'c', tool: 'Edit', status: 'failed', ms: 100 },
  { id: 'd', tool: 'Edit', status: 'ok', ms: 900 },
]
const turn = (over: Partial<GlassTurn>): GlassTurn => ({ turnId: 't1', durationMs: 38_000, tools: 4, edits: 1, failed: 1, inTokens: 912_000, cacheTokens: 900_000, outTokens: 400, costUsd: 0.08, lastToolId: 'd', answer: '', startedAt: 0, finishedAt: 38_000, ...over })
const s = ` ${G.middot} `

test('a finished turn ends its summary with its time, its new tokens and its cost', async () => {
  const line = text(renderTurnEnd(t, p, { turnId: 't1', calls, done: turn({}) }))
  // 912k in, 900k of it read from cache: 12k new, plus 400 out
  expect(line).toContain(`4 actions${s}1 edit${s}1 failed${s}38s${s}12k tokens${s}$0.08`)
})

test('a total with nothing to say is left out', async () => {
  const line = text(renderTurnEnd(t, p, { turnId: 't1', calls, done: turn({ durationMs: 400, inTokens: 0, cacheTokens: 0, outTokens: 0, costUsd: null, failed: 0 }) }))
  expect(line).toContain(`4 actions${s}1 edit`)
  expect(line.endsWith('1 edit')).toBe(true)
})
