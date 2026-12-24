// What a refusal leaves behind: a denied call is a failed one, a denied
// option change changes nothing.
import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { GlassCall } from '../types'

// a turn is running, so its calls are recorded; answers the last `calls` write
function turnState(on: On) {
  let now: Record<string, GlassCall[]> = {}
  on('state.get', { plugin: 'glass', key: 'liveTurn' } as never, async () => ({ value: { value: 'turn-1', version: 1 } }) as never)
  on('state.set', { plugin: 'glass', key: 'calls' } as never, ((_: unknown, e: { value: Record<string, GlassCall[]> }, next: (e: unknown) => unknown) => {
    now = e.value
    return next(e)
  }) as never)
  return () => now['turn-1'] ?? []
}

test('a refused tool call is recorded as failed, an answered one as ok', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const calls = turnState(on)
  let deny = true
  on('tool.call', (async () => (deny ? { deny: 'not allowed' } : { isError: false, result: { stdout: 'ok', stderr: '', interrupted: false } })) as never)
  await Promise.resolve($.tool.call({ tool: 'Bash', command: 'ls' } as never)).catch(() => undefined)
  expect(calls().map(c => c.status)).toEqual(['failed'])
  deny = false
  await Promise.resolve($.tool.call({ tool: 'Bash', command: 'ls' } as never)).catch(() => undefined)
  expect(calls().map(c => c.status)).toEqual(['failed', 'ok'])
})

test('a refused option change leaves the option as it was, a written one applies', async ($, on) => {
  let deny = true
  on('config.set', (async (_: unknown, e: { value: unknown }) => (deny ? { deny: 'locked' } : { value: e.value })) as never)
  const draws = async (): Promise<boolean> => {
    const ui = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'AssistantMessage', props: { text: 'Wait for it...', isFirstOfReply: true } } as never)
    const straight = (await ui.find({ type: 'Text', text: /it\.\.\./ })) !== undefined
    await ui.unmount()
    return straight
  }
  expect(await draws()).toBe(false)
  await Promise.resolve($.config.set({ key: 'glass.typography', value: false } as never)).catch(() => undefined)
  expect(await draws()).toBe(false)
  deny = false
  await $.config.set({ key: 'glass.typography', value: false } as never)
  expect(await draws()).toBe(true)
})
