import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'
import { G } from '../hooks/glyphs'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { planSection, renderReplyPlan } from '../hooks/render'

const p = PALETTES.prism
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[] } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join('\n'))

const PLAN = '# Plan: Fix the double submit\n\n## Context\n\nA double click sends two orders.\n\n## Steps\n\n1. Verify the issue.\n2. Propose the fix.\n3. Review the diff.'

test('a reply that opens with `# Plan: title` is a plan section, heading to end', async () => {
  const blocks = parseMarkdown(PLAN)
  expect(planSection(blocks)).toEqual({ start: 0, end: blocks.length })
})

test('a sentence before the plan stays outside it', async () => {
  const blocks = parseMarkdown('Here is the plan.\n\n' + PLAN)
  expect(planSection(blocks)).toEqual({ start: 1, end: blocks.length })
})

test('the section ends at the next heading of its own level or above', async () => {
  const blocks = parseMarkdown('## Diagnosis\n\nThe handler runs twice.\n\n## Plan\n\n1. Verify.\n2. Fix.\n\n### Notes\n\nInside the plan.\n\n## Risks\n\nNone known.')
  const sec = planSection(blocks)!
  expect(blocks[sec.start]).toMatchObject({ kind: 'heading', level: 2 })
  expect(blocks[sec.end]).toMatchObject({ kind: 'heading', level: 2 })
  expect(sec.end - sec.start).toBe(4)
})

test('no plan section: a heading that only starts with the word, one too deep, one with nothing under it, a paragraph', async () => {
  expect(planSection(parseMarkdown('# Planning notes\n\nSome text.'))).toBeNull()
  expect(planSection(parseMarkdown('# Plans for the week\n\nSome text.'))).toBeNull()
  expect(planSection(parseMarkdown('### Plan\n\n1. A step.'))).toBeNull()
  expect(planSection(parseMarkdown('# Plan: Alone'))).toBeNull()
  expect(planSection(parseMarkdown('# Plan: First\n\n# Next\n\nText.'))).toBeNull()
  expect(planSection(parseMarkdown('Plan: do the thing.\n\n1. A step.'))).toBeNull()
})

test('up to two words before Plan still make a plan: `## Task plan` drew plain before 0.26.5', async () => {
  for (const h of ['## Task plan', '## The rollout plan', '# Implementation plan: Fix it', '## Task plan: Storybook CI', '## Plan - Ship it']) {
    expect(planSection(parseMarkdown(h + '\n\n1. A step.'))).toEqual({ start: 0, end: 2 })
  }
  expect(planSection(parseMarkdown('## Why we changed the plan\n\n1. A step.'))).toBeNull()
})

test('`Plan for <title>` is a plan: `**Plan for #2966 (no code yet)**` drew plain before 0.26.6', async () => {
  for (const h of ['## Plan for #2966 (no code yet)', '## Task plan for the week', '## Plan — Ship it', '## Plan:']) {
    expect(planSection(parseMarkdown(h + '\n\n1. A step.'))).toEqual({ start: 0, end: 2 })
  }
})

// the reply that drew plain, as Claude wrote it in a Base session
const BOLD = '**What Neil agreed with**\n- He split it.\n\n**Plan for #2966 (no code yet)**\n1. Create the branch.\n2. Add the helper.\n   - A nested note.\n\n**One decision for you**\nA job posted late shows the UTC date.\n\nThe full plan is in `notes/base-2966.md`.'

test('a bold line that names the plan opens the card; the next bold label or heading ends it', async () => {
  const blocks = parseMarkdown(BOLD)
  expect(planSection(blocks)).toEqual({ start: 2, end: 4 })
  for (const h of ['**Plan**', '**Plan:**', '**Plan**:', '**Task plan: Storybook CI**']) {
    expect(planSection(parseMarkdown(h + '\n\n1. A step.\n\n## Risks\n\nNone.'))).toEqual({ start: 0, end: 2 })
  }
})

test('no plan section: a bold plan word inside prose, a bold label that is not a plan', async () => {
  expect(planSection(parseMarkdown('**Plan** is to ship it today.\n\n1. A step.'))).toBeNull()
  expect(planSection(parseMarkdown('**Planning notes**\n\n1. A step.'))).toBeNull()
  expect(planSection(parseMarkdown('**Why we changed the plan**\n\n1. A step.'))).toBeNull()
})

test('a bold plan line takes the edge: `Plan · #2966 (no code yet) · 2 steps`, the label gone from the body', async () => {
  const blocks = parseMarkdown(BOLD)
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, planSection(blocks)!))
  const [edge, rest] = out.split(G.arcTR)
  expect(edge!.replace(/\n/g, '')).toContain(`Plan ${G.middot} #2966 (no code yet) ${G.middot} 2 steps`)
  expect(rest!.split(G.arcBL)[0]).not.toContain('Plan for')
  expect(rest!.split(G.arcBR)[1]).toContain('One decision for you')
})

test('a heading that only names the plan leaves no title: `## Plan` read `Plan · Plan` before 0.26.5', async () => {
  const edge = (h: string) => {
    const blocks = parseMarkdown(h + '\n\n1. One.\n2. Two.')
    return text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, planSection(blocks)!)).split(G.arcTR)[0]!.replace(/\n/g, '')
  }
  expect(edge('## Plan')).not.toContain(`Plan ${G.middot} Plan`)
  expect(edge('## Task plan')).not.toContain('Task')
  expect(edge('## Task plan: Storybook CI')).toContain(`Plan ${G.middot} Storybook CI ${G.middot} 2 steps`)
})

test('a plan reply draws the card: the title and the step count in the top edge, the plan inside', async () => {
  const blocks = parseMarkdown(PLAN)
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: true }, planSection(blocks)!))
  expect(out).toContain(G.arcTL)
  expect(out).toContain(G.arcBR)
  expect(out).toContain('Fix the double submit')
  expect(out).toContain('3 steps')
  expect(out).toContain('Verify the issue.')
  // the title leaves the body: it is in the edge alone
  expect(out.split('Fix the double submit').length).toBe(2)
})

test('text before and after the plan draws outside the card, in order', async () => {
  const blocks = parseMarkdown('Here is the plan.\n\n## Plan\n\n1. Verify.\n2. Fix.\n\n## Risks\n\nNone known.')
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, planSection(blocks)!))
  const at = (s: string) => out.indexOf(s)
  expect(at('Here is the plan.')).toBeGreaterThan(-1)
  expect(at('Here is the plan.')).toBeLessThan(at(G.arcTL))
  expect(at(G.arcBR)).toBeLessThan(at('Risks'))
  expect(at('None known.')).toBeGreaterThan(at('Risks'))
})

test('the step count is the numbered items; a checklist of checks under them is not more steps', async () => {
  const blocks = parseMarkdown('# Plan: Count\n\n1. One.\n2. Two.\n\n- [x] Checked\n- [ ] Not yet\n- [ ] Nor this')
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, planSection(blocks)!))
  expect(out).toContain('2 steps')
})

test('a plan that is only a checklist counts its tasks as the steps', async () => {
  const blocks = parseMarkdown('# Plan: Tasks\n\n- [x] One\n- [ ] Two\n- [ ] Three')
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, planSection(blocks)!))
  expect(out).toContain('3 steps')
})
