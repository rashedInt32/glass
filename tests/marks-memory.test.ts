import { expect, test } from 'claude-code/testing'

import { marksFor } from '../hooks/rows'

test('a reply keeps the gutter-mark choice it was first drawn with', async () => {
  const seen = new Map<string, boolean>()
  // drawn while the prompt asked a question: marks on
  expect(marksFor(seen, 'Should I tag it?', true)).toBe(true)
  // the next prompt asks for writing; the old reply redraws on a resize
  expect(marksFor(seen, 'Should I tag it?', false)).toBe(true)
  // the writing reply itself is drawn without marks, and stays so
  expect(marksFor(seen, 'Dear team, shall we?', false)).toBe(false)
  expect(marksFor(seen, 'Dear team, shall we?', true)).toBe(false)
})

test('the memory is capped: the oldest reply goes first', async () => {
  const seen = new Map<string, boolean>()
  for (let i = 0; i < 300; i++) marksFor(seen, `reply ${i}`, true)
  expect(seen.size).toBe(256)
  expect(seen.has('reply 0')).toBe(false)
})
