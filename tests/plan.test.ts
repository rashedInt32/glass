// The approved plan's card (0.25.0): a frame glass draws row by row, so
// every edge row must be the card's width and the side edges as tall as
// the body, or the frame breaks.
import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { G } from '../hooks/glyphs'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { renderPlan } from '../hooks/render'
import { cellWidth } from '../hooks/width'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']

type Node = { type: string; props: { children?: RenderNode[]; width?: number } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const kids = (node: RenderNode): RenderNode[] => (node as unknown as Node).props.children ?? []

const PLAN = ['# Plan: Alpha in hex colours', '', '## Steps', '', '1. Read `#rrggbbaa` in the loader', '2. Use alpha for popups', '3. Mirror the palette', '', 'Then check every theme still loads.'].join('\n')

// the card's parts: the top edge, the left edge, the body, the right edge, the bottom edge
function parts(card: RenderElement) {
  const [top, mid, bottom] = kids(card)
  const [left, body, right] = kids(mid!)
  return { width: (card as unknown as Node).props.width!, top: text(top!), left: text(left!), body: body!, right: text(right!), bottom: text(bottom!) }
}

test('plan card: the opening heading is the title, numbered items are the steps, the file sits at the right', () => {
  const c = parts(renderPlan(t, parseMarkdown(PLAN), p, { columns: 100, file: 'plans/alpha.md' }))
  expect(c.top.startsWith(`${G.arcTL}${G.rule} Plan ${G.middot} Alpha in hex colours ${G.middot} 3 steps `)).toBe(true)
  expect(c.top.endsWith(` plans/alpha.md ${G.rule}${G.arcTR}`)).toBe(true)
  // the title left the body
  expect(text(c.body).includes('Alpha in hex colours')).toBe(false)
  expect(text(c.body).includes('Mirror the palette')).toBe(true)
})

test('plan card: every edge row is the card wide, the sides one glyph per body row', () => {
  for (const columns of [44, 60, 80, 100, 200]) {
    const c = parts(renderPlan(t, parseMarkdown(PLAN), p, { columns, file: 'plans/alpha.md' }))
    expect(c.width).toBe(Math.min(100, columns - 4))
    expect(cellWidth(c.top)).toBe(c.width)
    expect(cellWidth(c.bottom)).toBe(c.width)
    expect((c.body as unknown as Node).props.width).toBe(c.width - 4)
    expect(c.left).toBe(c.right.split('\n').map(() => `${G.pipe} `).join('\n'))
  }
  // heading, three items glued under it, a blank, one paragraph row
  const c = parts(renderPlan(t, parseMarkdown(PLAN), p, { columns: 100 }))
  expect(c.left.split('\n').length).toBe(6)
  expect(c.right.split('\n').every(r => r === ` ${G.pipe}`)).toBe(true)
})

test('plan card: a narrow edge drops the file, then cuts the title; a plan with no heading is just Plan', () => {
  const narrow = parts(renderPlan(t, parseMarkdown(PLAN), p, { columns: 44, file: 'plans/a-long-plan-file-name.md' }))
  expect(narrow.top.includes('a-long-plan-file-name')).toBe(false)
  expect(narrow.top.includes(G.ellipsis)).toBe(true)
  expect(cellWidth(narrow.top)).toBe(40)
  const bare = parts(renderPlan(t, parseMarkdown('- look at the loader\n- then the site'), p, { columns: 80 }))
  expect(bare.top.startsWith(`${G.arcTL}${G.rule} Plan ${G.rule}`)).toBe(true)
  // a lone heading stays in the body: a card with no rows reads as broken
  const lone = parts(renderPlan(t, parseMarkdown('# Only a title'), p, { columns: 80 }))
  expect(text(lone.body)).toBe('Only a title')
})
