import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { renderToolOutput } from '../hooks/chrome'
import { G } from '../hooks/glyphs'
import { PALETTES } from '../hooks/palette'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[] } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
// each trunked row's text, the trunk glyph dropped
const rows = (el: RenderElement) => ((el as unknown as Node).props.children ?? []).map(r => text(r).replace(G.pipe, ''))

test('a folded body keeps its last line: the verdict of a test run', async () => {
  const out = renderToolOutput(t, p, ['bun test v1.3.2', 'tests/chrome.test.ts:', 'case one', 'case two', 'case three', '214 pass  0 fail'], { columns: 80, maxLines: 3 })
  expect(rows(out)).toEqual(['bun test v1.3.2', 'tests/chrome.test.ts:', `${G.ellipsis} +3 lines`, '214 pass  0 fail'])
})

test('the fold takes the same four rows as before, and hides as many lines', async () => {
  const out = renderToolOutput(t, p, ['a', 'b', 'c', 'd'], { columns: 80, maxLines: 3 })
  expect(rows(out)).toEqual(['a', 'b', `${G.ellipsis} +1 line`, 'd'])
})

test('a body within the limit, or drawn whole, has no fold', async () => {
  expect(rows(renderToolOutput(t, p, ['a', 'b', 'c'], { columns: 80, maxLines: 3 }))).toEqual(['a', 'b', 'c'])
  expect(rows(renderToolOutput(t, p, ['a', 'b', 'c', 'd', 'e'], { columns: 80, maxLines: Infinity }))).toEqual(['a', 'b', 'c', 'd', 'e'])
})
