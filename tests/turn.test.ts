// The turn's bookkeeping in register.ts: what a finished turn records, when
// glass notifies, and how a reply streams on the main screen.
import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { markerFor } from '../hooks/stream'
import type { GlassTurn } from '../types'

type Raise = Record<string, Record<string, (e: unknown) => Promise<unknown>>>
const usage = { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 1, output_tokens: 7 }
const end = (over: Record<string, unknown> = {}) => ({ turnId: 't1', answer: 'Done.', durationMs: 5000, isAborted: false, reason: 'answer', usage, ...over })

// the world beneath: a clock, a session with a cost, and what was notified
function world(on: On) {
  const clock = mock.clock(on, { now: 1_000_000 })
  const said: string[] = []
  const turns: GlassTurn[][] = []
  on('session.usage', (async () => ({ value: { cost: { usd: 1 } } })) as never)
  on('ui.notify', (async (_: unknown, e: { text: string }) => {
    said.push(e.text)
    return { value: { isSent: true } }
  }) as never)
  on('turn.start', (async (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId })) as never)
  on('turn.complete', (async (_: unknown, e: { answer: string }) => ({ text: e.answer })) as never)
  on('state.set', { plugin: 'glass', key: 'turns' } as never, ((_: unknown, e: { value: GlassTurn[] }, next: (e: unknown) => unknown) => {
    turns.push(e.value)
    return next(e)
  }) as never)
  return { clock, said, last: () => turns[turns.length - 1]?.at(-1) }
}

// a turn that runs one tool call per answer given
async function turn($: unknown, on: On, answers: { isError: boolean }[]) {
  const engine = $ as Raise
  let n = 0
  on('tool.call', (async () => ({ ...answers[n++]!, result: { stdout: 'x', stderr: '', interrupted: false } })) as never)
  await engine.turn!.start!({ turnId: 't1', text: 'go' })
  for (const _ of answers) await engine.tool!.call!({ tool: 'Bash', command: 'ls' }).catch(() => undefined)
  await engine.turn!.complete!(end())
}

test('a finished turn records its calls, its failures, its tokens and its answer', async ($, on) => {
  const w = world(on)
  await turn($, on, [{ isError: false }, { isError: true }, { isError: true }])
  const t = w.last()!
  expect([t.turnId, t.tools, t.failed, t.inTokens, t.cacheTokens, t.outTokens, t.costUsd, t.answer]).toEqual(['t1', 3, 2, 16, 5, 7, 0, 'Done.'])
})

test('a turn with failed calls notifies with their count', async ($, on) => {
  const w = world(on)
  await turn($, on, [{ isError: false }, { isError: true }])
  expect(w.said).toHaveLength(1)
  expect(w.said[0]).toContain('1 call failed')
})

test('a clean turn says nothing, and records no failure', async ($, on) => {
  const w = world(on)
  await turn($, on, [{ isError: false }])
  expect(w.said).toEqual([])
  expect(w.last()!.failed).toBe(0)
})

test('with notifications off a failed turn is recorded and not announced', { options: { notify: false } }, async ($, on) => {
  const w = world(on)
  await turn($, on, [{ isError: true }])
  expect(w.last()!.failed).toBe(1)
  expect(w.said).toEqual([])
})

// a subagent that runs for 12 seconds, inside a turn of the main loop or past it
async function agentRuns($: unknown, on: On, clock: { advance: (ms: number) => Promise<unknown> }, inTurn: boolean) {
  const engine = $ as Raise
  on('agent.spawn', (async () => ({ agentId: 'a1', model: 'm' })) as never)
  await engine.turn!.start!({ turnId: 't1', text: 'go' })
  await engine.agent!.spawn!({ prompt: 'p', description: 'Research the thing', subagentType: 'Explore' })
  if (!inTurn) await engine.turn!.complete!(end())
  await clock.advance(12_000)
  await engine.turn!.complete!(end({ agentId: 'a1', turnId: 'at1' }))
}

test('an agent that finishes after its turn is announced with its time', async ($, on) => {
  const w = world(on)
  await agentRuns($, on, w.clock, false)
  expect(w.said).toHaveLength(1)
  expect(w.said[0]).toContain('Research the thing')
  expect(w.said[0]).toContain('12s')
})

test('an agent that finishes inside a running turn is on screen already: nothing is said, no turn recorded', async ($, on) => {
  const w = world(on)
  await agentRuns($, on, w.clock, true)
  expect(w.said).toEqual([])
  expect(w.last()).toBeUndefined()
})

// ---- the reply as it streams ----------------------------------------------
const view = (isFullscreen: boolean) => ({ columns: 80, rows: 40, isFullscreen })
async function flush($: unknown, index: number, final: boolean, delta: string): Promise<string | undefined> {
  const r = (await ($ as Raise).classic!.MessageDisplay!({ turn_id: 't1', message_id: 'm1', index, final, delta })) as { displayContent?: string } | undefined
  return r?.displayContent
}
// any terminal row tells glass which renderer runs
async function seeLayout($: { ui: { mount: (x: never) => Promise<{ unmount: () => Promise<void> }> } }, isFullscreen: boolean) {
  const ui = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'AssistantMessage', viewport: view(isFullscreen), props: { text: 'before', isFirstOfReply: true } } as never)
  await ui.unmount()
}

test('main screen: a streaming reply shows a marker, its row stays empty until the last flush, then draws whole', async ($, on) => {
  world(on)
  on('classic.MessageDisplay', (async () => ({})) as never)
  await seeLayout($ as never, false)
  const row = () => $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'AssistantMessage', viewport: view(false), props: { text: markerFor(0), isFirstOfReply: true } } as never)
  expect(await flush($, 0, false, 'First line.\n')).toBe(markerFor(0))
  expect(await flush($, 1, false, 'Second line.\n')).toBe('')
  const early = await row()
  expect(await early.find({ type: 'Text', text: /First line/ })).toBeUndefined()
  await early.unmount()
  expect(await flush($, 2, true, 'Last line.')).toBe(markerFor(0))
  const done = await row()
  expect(await done.find({ type: 'Text', text: /First line[^]*Second line[^]*Last line/ })).toBeDefined()
  await done.unmount()
})

test('main screen: an interrupted reply draws what streamed once its turn ends', async ($, on) => {
  world(on)
  on('classic.MessageDisplay', (async () => ({})) as never)
  await seeLayout($ as never, false)
  await flush($, 0, false, 'Half a reply.\n')
  await ($ as unknown as Raise).turn!.complete!(end({ isAborted: true, reason: 'aborted' }))
  const row = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'AssistantMessage', viewport: view(false), props: { text: markerFor(0), isFirstOfReply: true } } as never)
  expect(await row.find({ type: 'Text', text: /Half a reply/ })).toBeDefined()
  await row.unmount()
})

test('fullscreen: a flush is left as the engine shows it', async ($, on) => {
  world(on)
  on('classic.MessageDisplay', (async () => ({})) as never)
  await seeLayout($ as never, true)
  expect(await flush($, 0, false, 'First line.\n')).toBeUndefined()
})
