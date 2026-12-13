import { expect, test } from 'claude-code/testing'

import { promptForRow } from '../hooks/rows'
import type { GlassPrompt } from '../types'

const prompt = (text: string, submittedAt: number): GlassPrompt => ({ text, submittedAt, startedAt: submittedAt + 1, turnId: `t${submittedAt}` })

test('two prompts with the same text keep one row each', async () => {
  const bound = new Map<string, number>()
  const first = [prompt('yes', 3)]
  expect(promptForRow(bound, 'row-a', 'yes', first)?.turnId).toBe('t3')
  // four turns on, the same word again: a new row, a new prompt
  const both = [prompt('yes', 3), prompt('other', 5), prompt('yes', 7)]
  expect(promptForRow(bound, 'row-b', 'yes', both)?.turnId).toBe('t7')
  // the first row redraws on that write and still finds its own turn
  expect(promptForRow(bound, 'row-a', 'yes', both)?.turnId).toBe('t3')
  expect(promptForRow(bound, 'row-b', 'yes', both)?.turnId).toBe('t7')
})

test('a row whose prompt left the history draws without a turn, never with another row\'s', async () => {
  const bound = new Map<string, number>()
  promptForRow(bound, 'row-a', 'yes', [prompt('yes', 3)])
  promptForRow(bound, 'row-b', 'yes', [prompt('yes', 3), prompt('yes', 7)])
  expect(promptForRow(bound, 'row-a', 'yes', [prompt('yes', 7)])).toBe(null)
})

test('a row with no id, or a text never submitted, behaves as before', async () => {
  const bound = new Map<string, number>()
  const list = [prompt('yes', 3), prompt('yes', 7)]
  expect(promptForRow(bound, undefined, 'yes', list)?.turnId).toBe('t7')
  expect(promptForRow(bound, 'row-a', 'never', list)).toBe(null)
  expect(bound.size).toBe(0)
})

test('the bindings are capped: the oldest row goes first', async () => {
  const bound = new Map<string, number>()
  for (let i = 0; i < 600; i++) promptForRow(bound, `row-${i}`, `p${i}`, [prompt(`p${i}`, i)])
  expect(bound.size).toBe(512)
  expect(bound.has('row-0')).toBe(false)
  expect(bound.has('row-599')).toBe(true)
})
