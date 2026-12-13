import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement } from 'claude-code'

import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { renderPlan, renderReply } from '../hooks/render'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { props: { children: Node[]; marginTop?: number } }

test('a heading right under a heading keeps a blank row; text under a heading stays tight', async () => {
  const reply = renderReply(t, parseMarkdown('# Plan\n\n## Context\n\nText under it.'), p, { columns: 100, marks: false }) as unknown as Node
  expect(reply.props.children.map(r => r.props.marginTop ?? 0)).toEqual([0, 1, 0])
})

test('the plan card spaces two headings the same way', async () => {
  const card = renderPlan(t, parseMarkdown('# Plan: x\n\n## Steps\n\n### First\n\nDo it.'), p, { columns: 100 }) as unknown as Node
  const body = card.props.children[1]!.props.children[1]!
  expect(body.props.children.map(r => r.props.marginTop ?? 0)).toEqual([0, 1, 0])
})
