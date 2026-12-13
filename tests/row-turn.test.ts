import { expect, test } from 'claude-code/testing'

import { turnForRow } from '../hooks/rows'
import type { TurnView } from '../hooks/chrome'
import type { GlassTurn } from '../types'

const done: GlassTurn = { turnId: 't1', durationMs: 1, tools: 1, edits: 0, failed: 0, inTokens: 0, cacheTokens: 0, outTokens: 0, costUsd: null, lastToolId: null, answer: 'a', startedAt: 0, finishedAt: 1 }
const loader = (view: () => TurnView) => {
  const counter = { reads: 0, load: async () => (counter.reads++, view()) }
  return counter
}

test('on the main screen a user row reads no turn state: it draws no dots line there', async () => {
  const l = loader(() => ({ turnId: 't1', calls: [], done }))
  expect(await turnForRow('t1', false, new Map(), l.load)).toBe(null)
  expect(l.reads).toBe(0)
})

test('a running turn is read on every draw; a finished one once, then kept', async () => {
  const kept = new Map<string, TurnView>()
  let finished = false
  const l = loader(() => ({ turnId: 't1', calls: [{ id: 'a', tool: 'Read', status: 'ok', ms: 5 }], done: finished ? done : null }))
  expect((await turnForRow('t1', true, kept, l.load))?.done).toBe(null)
  expect((await turnForRow('t1', true, kept, l.load))?.done).toBe(null)
  expect(l.reads).toBe(2)
  finished = true
  expect((await turnForRow('t1', true, kept, l.load))?.done).toEqual(done)
  // the row's later draws subscribe to nothing: no read
  expect((await turnForRow('t1', true, kept, l.load))?.calls.length).toBe(1)
  expect(l.reads).toBe(3)
})

test('a row with no turn yet reads nothing; an unknown renderer reads, as fullscreen does', async () => {
  const l = loader(() => ({ turnId: 't1', calls: [], done: null }))
  expect(await turnForRow(null, true, new Map(), l.load)).toBe(null)
  expect(l.reads).toBe(0)
  expect(await turnForRow('t1', undefined, new Map(), l.load)).toEqual({ turnId: 't1', calls: [], done: null })
})

test('kept turns are capped: the oldest goes first', async () => {
  const kept = new Map<string, TurnView>()
  for (let i = 0; i < 80; i++) await turnForRow(`t${i}`, true, kept, async () => ({ turnId: `t${i}`, calls: [], done: { ...done, turnId: `t${i}` } }))
  expect(kept.size).toBe(64)
  expect(kept.has('t0')).toBe(false)
})
