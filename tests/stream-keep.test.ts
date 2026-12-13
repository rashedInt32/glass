import { expect, test } from 'claude-code/testing'
import { StreamStore, markerFor } from '../hooks/stream'

test('a long session keeps every reply: the 65th message does not blank the first', async () => {
  // a turn with tool calls streams several messages, so 64 came quickly, and
  // a resize then redrew the oldest replies as empty rows
  const s = new StreamStore()
  const first = s.add('msg-0', 'The first reply.\n')
  for (let n = 1; n <= 300; n++) s.add(`msg-${n}`, `Reply ${n}.\n`)
  expect(s.textFor(markerFor(first))).toBe('The first reply.\n')
})

test('the store is bounded by the text it holds, oldest first, and never drops the newest', async () => {
  const s = new StreamStore(100)
  const a = s.add('msg-a', 'a'.repeat(60))
  const b = s.add('msg-b', 'b'.repeat(60))
  expect(s.textFor(markerFor(a))).toBeUndefined()
  expect(s.textFor(markerFor(b))).toBe('b'.repeat(60))
  // one reply larger than the whole budget still draws
  const c = s.add('msg-c', 'c'.repeat(500))
  expect(s.textFor(markerFor(b))).toBeUndefined()
  expect(s.textFor(markerFor(c))).toBe('c'.repeat(500))
})

test('a reply that grows past the budget pushes out older ones, not itself', async () => {
  const s = new StreamStore(100)
  const a = s.add('msg-a', 'a'.repeat(40))
  const b = s.add('msg-b', 'b'.repeat(40))
  s.add('msg-b', 'b'.repeat(40))
  expect(s.textFor(markerFor(a))).toBeUndefined()
  expect(s.textFor(markerFor(b))).toBe('b'.repeat(80))
})
