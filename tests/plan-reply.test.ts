import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'
import { G } from '../hooks/glyphs'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { planSection, planSections, planTitle, renderReplyPlan } from '../hooks/render'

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

test('`Plan for <title>` is a plan: `**Plan for #123 (no code yet)**` drew plain before 0.26.6', async () => {
  for (const h of ['## Plan for #123 (no code yet)', '## Task plan for the week', '## Plan — Ship it', '## Plan:']) {
    expect(planSection(parseMarkdown(h + '\n\n1. A step.'))).toEqual({ start: 0, end: 2 })
  }
})

// the shape of a reply that drew plain: bold labels, no headings
const BOLD = '**What the reviewer agreed with**\n- They split it.\n\n**Plan for #123 (no code yet)**\n1. Create the branch.\n2. Add the helper.\n   - A nested note.\n\n**One decision for you**\nA job posted late shows the UTC date.\n\nThe full plan is in `notes/123.md`.'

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

test('a bold plan line takes the edge: `Plan · #123 (no code yet) · 2 steps`, the label gone from the body', async () => {
  const blocks = parseMarkdown(BOLD)
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, [planSection(blocks)!]))
  const [edge, rest] = out.split(G.arcTR)
  expect(edge!.replace(/\n/g, '')).toContain(`Plan ${G.middot} #123 (no code yet) ${G.middot} 2 steps`)
  expect(rest!.split(G.arcBL)[0]).not.toContain('Plan for')
  expect(rest!.split(G.arcBR)[1]).toContain('One decision for you')
})

test('a heading that only names the plan leaves no title: `## Plan` read `Plan · Plan` before 0.26.5', async () => {
  const edge = (h: string) => {
    const blocks = parseMarkdown(h + '\n\n1. One.\n2. Two.')
    return text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, [planSection(blocks)!])).split(G.arcTR)[0]!.replace(/\n/g, '')
  }
  expect(edge('## Plan')).not.toContain(`Plan ${G.middot} Plan`)
  expect(edge('## Task plan')).not.toContain('Task')
  expect(edge('## Task plan: Storybook CI')).toContain(`Plan ${G.middot} Storybook CI ${G.middot} 2 steps`)
})

test('a plan reply draws the card: the title and the step count in the top edge, the plan inside', async () => {
  const blocks = parseMarkdown(PLAN)
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: true }, [planSection(blocks)!]))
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
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, [planSection(blocks)!]))
  const at = (s: string) => out.indexOf(s)
  expect(at('Here is the plan.')).toBeGreaterThan(-1)
  expect(at('Here is the plan.')).toBeLessThan(at(G.arcTL))
  expect(at(G.arcBR)).toBeLessThan(at('Risks'))
  expect(at('None known.')).toBeGreaterThan(at('Risks'))
})

test('the step count is the numbered items; a checklist of checks under them is not more steps', async () => {
  const blocks = parseMarkdown('# Plan: Count\n\n1. One.\n2. Two.\n\n- [x] Checked\n- [ ] Not yet\n- [ ] Nor this')
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, [planSection(blocks)!]))
  expect(out).toContain('2 steps')
})

test('a plan that is only a checklist counts its tasks as the steps', async () => {
  const blocks = parseMarkdown('# Plan: Tasks\n\n- [x] One\n- [ ] Two\n- [ ] Three')
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, [planSection(blocks)!]))
  expect(out).toContain('3 steps')
})

// 0.26.7: labels shaped like the 98 found in the owner's own replies. A
// plan names itself; a label that talks about a plan does not
const PLANS = [
  'Plan', 'Plan:', 'The plan', 'Fix plan', 'Revised plan', 'Proposed plan:', 'Option B plan', 'Part 1 plan',
  'Plan (waiting for your go)', 'Plan, waiting on your go', 'Plan (no code until you say go):', 'Plan once you say go',
  'Fix plan (awaiting your go)', '#123 fix plan', '#123 plan: toolbar overflows on mobile', 'Fix plan, one package, 5 files',
  'Port plan, other repo, 5 files', 'Plan (read-only, no code changes)', 'The plan, as tasks:', 'Push plan, waiting for your yes',
  'Plan, without an upgrade:', 'Rough plan and things to raise', 'Release plan if you say go', 'Proposed plan, in order of payoff',
  'Combined plan (no code yet)', 'Plan for the week', 'Fix plan for #123', 'The plan for our code', 'Plan — Ship it', 'Plan to fix the header',
]
const NOT_PLANS = [
  'Planning notes', 'Plans for the week', 'The plans', 'Not planned', 'Code: none planned', 'Plan checks', 'Plan changes',
  'What changed in the plan', 'What this changes in the plan', 'What the fix plan covers', 'What this means for the plan',
  'How I plan to work', 'How this changes my plan', 'Why we changed the plan', 'Changes the plan needs', 'Changes to plan',
  'One change from the plan', 'Shipped from the plan:', 'Drift since the plan', 'Gaps in the team plan', 'Things the plan must cover',
  "The team's plan versus the old one:", 'Main finding: the plan has a gap', 'The plan in short', 'Test plan with results',
  'Also, the approved plan no longer fits.', '.claude/plan/status.md', 'What I plan to build once I have them',
]

test('every plan-shaped label opens the card, as a heading and as a bold line (0.26.7)', async () => {
  const miss = PLANS.filter(l => !planSection(parseMarkdown(`## ${l}\n\n1. A step.`)) || !planSection(parseMarkdown(`**${l}**\n1. A step.`)))
  expect(miss).toEqual([])
})

test('a label that talks about a plan draws plain, as a heading and as a bold line (0.26.7)', async () => {
  const hit = NOT_PLANS.filter(l => planSection(parseMarkdown(`## ${l}\n\n1. A step.`)) || planSection(parseMarkdown(`**${l}**\n1. A step.`)))
  expect(hit).toEqual([])
})

test("the card's title: a bare name leaves none, a title or an aside stands alone, any other label stays whole (0.26.7)", async () => {
  const cases: [string, string][] = [
    ['Plan', ''], ['Task plan', ''], ['Revised plan:', ''], ['Plan: Fix it', 'Fix it'], ['Task plan: Storybook CI', 'Storybook CI'],
    ['Plan for #123 (no code yet)', '#123 (no code yet)'], ['Plan — Ship it', 'Ship it'], ['Plan (waiting for your go)', 'waiting for your go'],
    ['Plan, waiting on your go', 'waiting on your go'], ['The plan, as tasks:', 'as tasks'], ['#123 fix plan', '#123 fix plan'],
    ['Release plan if you say go', 'Release plan if you say go'], ['Fix the double submit', 'Fix the double submit'],
  ]
  expect(cases.map(([l]) => [l, planTitle(l)])).toEqual(cases)
})

test('two plans in one reply take a card each; the text between them draws as a reply (0.26.7)', async () => {
  const blocks = parseMarkdown('## Done\n\nThe audit ran.\n\n## #123 fix plan\n\n1. Fix it.\n\n## #123 test plan\n\n1. Test it.\n2. Check it.\n\n## Before any code\n\nOne question.')
  expect(planSections(blocks)).toEqual([{ start: 2, end: 4 }, { start: 4, end: 6 }])
  const out = text(renderReplyPlan(t, blocks, p, { first: true, columns: 90, marks: false }, planSections(blocks))).replace(/\n/g, '')
  expect(out.split(G.arcTL).length).toBe(3)
  expect(out).toContain(`Plan ${G.middot} #123 test plan ${G.middot} 2 steps`)
  expect(out.split(G.arcBR)[2]).toContain('Before any code')
})

test('a plan head with nothing under it is skipped; a later plan still takes the card (0.26.7)', async () => {
  expect(planSections(parseMarkdown('## Plan\n\n## Revised plan\n\n1. A step.'))).toEqual([{ start: 1, end: 3 }])
})
