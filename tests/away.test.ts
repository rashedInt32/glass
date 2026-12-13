import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { fmtAway, renderUserRow } from '../hooks/chrome'
import { G } from '../hooks/glyphs'
import { PALETTES } from '../hooks/palette'
import { cellWidth } from '../hooks/width'
import type { GlassPrompt } from '../types'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[] } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const MIN = 60_000

test('time away reads in minutes, hours, then days, and not at all under half an hour', async () => {
  expect([0, 29 * MIN, 30 * MIN, 59 * MIN, 60 * MIN, 3 * 60 * MIN + 59 * MIN, 24 * 60 * MIN, 50 * 60 * MIN].map(fmtAway)).toEqual(['', '', '30m later', '59m later', '1h later', '3h later', '1d later', '2d later'])
  expect(fmtAway(null)).toBe('')
  expect(fmtAway(undefined)).toBe('')
})

test('the user rule names the gap after its time, and still ends at the measure', async () => {
  const rule = (awayMs: number | null) => text((renderUserRow(t, p, { text: 'hello', submittedAt: 0, startedAt: null, turn: null, columns: 80, awayMs }) as unknown as Node).props.children![0]!)
  const away = rule(3 * 60 * MIN)
  expect(away).toContain(` ${G.middot} 3h later ${G.rule}`)
  expect(cellWidth(away)).toBe(cellWidth(rule(null)))
  expect(rule(10 * MIN)).not.toContain('later')
})

test('mounted: a prompt submitted hours after the last turn draws the gap', async ($, on) => {
  const prompt: GlassPrompt = { text: 'back again', submittedAt: 5 * 60 * MIN, startedAt: null, turnId: null, awayMs: 4 * 60 * MIN }
  on('state.get', { plugin: 'glass', key: 'prompts' } as never, async () => ({ value: { value: [prompt], version: 1 } }) as never)
  const ui = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'UserMessage', props: { text: 'back again', origin: { kind: 'composer' }, isExpanded: false } })
  expect(await ui.find({ type: 'Text', text: /4h later/ })).toBeDefined()
  await ui.unmount()
})
