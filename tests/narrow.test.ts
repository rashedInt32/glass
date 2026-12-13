import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { renderPlan } from '../hooks/render'
import { cellWidth } from '../hooks/width'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[]; width?: number } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))

test('the plan card stays inside a narrow terminal: its inset each side, its edges the card wide', async () => {
  const blocks = parseMarkdown('# Plan: Alpha in hex colours\n\n## Steps\n\n1. Read the loader\n2. Use alpha')
  for (const columns of [43, 40, 36, 30]) {
    const card = renderPlan(t, blocks, p, { columns, file: 'plans/alpha.md' }) as unknown as Node
    expect(card.props.width).toBe(columns - 4)
    const [top, , bottom] = card.props.children!
    expect(cellWidth(text(top!))).toBe(columns - 4)
    expect(cellWidth(text(bottom!))).toBe(columns - 4)
  }
})
