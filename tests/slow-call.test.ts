import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { renderTreeRow } from '../hooks/chrome'
import { PALETTES } from '../hooks/palette'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[]; color?: string } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const all = (node: RenderNode, type: string): Node[] =>
  typeof node === 'string' ? [] : [...((node as unknown as Node).type === type ? [node as unknown as Node] : []), ...((node as unknown as Node).props.children ?? []).flatMap(k => all(k, type))]
const row = { tool_use_id: 'a', tool: 'Bash', input: { command: 'bun test' }, isRunning: false, isErrored: false, isInterrupted: false }
const timeColor = (ms: number, shown: string) => all(renderTreeRow(t, p, row, { durationMs: ms }), 'Text').find(n => text(n as unknown as RenderNode) === shown)?.props.color

test('a call that took half a minute or more shows its time in warn', async () => {
  expect(timeColor(72_000, '1m 12s')).toBe(p.warn)
  expect(timeColor(30_000, '30s')).toBe(p.warn)
})

test('a quick call keeps its faint time', async () => {
  expect(timeColor(800, '0.8s')).toBe(p.faint)
  expect(timeColor(29_400, '29s')).toBe(p.faint)
})
