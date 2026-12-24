import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { installTheme } from '../hooks/install'

type Entry = { name: string; kind: 'file' | 'dir'; isLink?: boolean }
type Fake = { home?: string; config?: string;entries?: Entry[] | 'none'; writeFails?: boolean; deny?: boolean; setThrows?: boolean }

function engine(f: Fake, writes: [string, string][], sets: unknown[]): EngineInterface {
  return {
    env: { get: async (key: string) => (key === 'HOME' ? f.home : key === 'CLAUDE_CONFIG_DIR' ? f.config : undefined) },
    fs: {
      list: async () => {
        if (f.entries === 'none') throw new Error('no such directory')
        return f.entries ?? []
      },
      write: async (path: string, text: string) => {
        if (f.writeFails) throw new Error('read-only')
        writes.push([path, text])
      },
    },
    config: {
      set: async (row: unknown) => {
        if (f.setThrows) throw new Error('refused')
        sets.push(row)
        return { deny: f.deny }
      },
    },
  } as unknown as EngineInterface
}

test('installTheme writes one file under ~/.claude/themes and selects it', async () => {
  const writes: [string, string][] = []
  const sets: unknown[] = []
  const text = await installTheme(engine({ home: '/home/u' }, writes, sets), 'prism', undefined)
  expect(writes.map(w => w[0])).toEqual(['/home/u/.claude/themes/glass-prism.json'])
  expect(typeof JSON.parse(writes[0]?.[1] ?? '')).toBe('object')
  expect(sets).toEqual([{ key: 'theme', value: 'custom:glass-prism' }])
  expect(text).toBe('theme glass-prism on (~/.claude/themes/glass-prism.json)')
})

test('installTheme writes under CLAUDE_CONFIG_DIR where it is set, and nowhere when it is relative', async () => {
  const writes: [string, string][] = []
  const text = await installTheme(engine({ home: '/home/u', config: '/w/claude' }, writes, []), 'prism', undefined)
  expect(writes.map(w => w[0])).toEqual(['/w/claude/themes/glass-prism.json'])
  expect(text).toContain('(/w/claude/themes/glass-prism.json)')
  expect(await installTheme(engine({ home: '/home/u', config: 'rel' }, writes, []), 'prism', undefined)).toContain('no theme was written')
  expect(writes.length).toBe(1)
})

test('installTheme writes nothing without an absolute HOME', async () => {
  for (const home of [undefined, '', 'relative/home']) {
    const writes: [string, string][] = []
    const text = await installTheme(engine({ home }, writes, []), 'prism', undefined)
    expect(writes).toEqual([])
    expect(text).toBe('HOME is not set, so no theme was written')
  }
})

test('installTheme leaves a link or a folder under its file name alone', async () => {
  for (const hit of [{ name: 'glass-prism.json', kind: 'file' as const, isLink: true }, { name: 'glass-prism.json', kind: 'dir' as const }]) {
    const writes: [string, string][] = []
    const sets: unknown[] = []
    const text = await installTheme(engine({ home: '/home/u', entries: [hit] }, writes, sets), 'prism', undefined)
    expect(writes).toEqual([])
    expect(sets).toEqual([])
    expect(text).toContain('is not a regular file; nothing written')
  }
})

test('installTheme writes over its own regular file and makes the folder when there is none', async () => {
  for (const entries of [[{ name: 'glass-prism.json', kind: 'file' as const }], 'none' as const]) {
    const writes: [string, string][] = []
    await installTheme(engine({ home: '/home/u', entries }, writes, []), 'prism', undefined)
    expect(writes.length).toBe(1)
  }
})

test('installTheme says so when the write fails, and selects nothing', async () => {
  const sets: unknown[] = []
  const text = await installTheme(engine({ home: '/home/u', writeFails: true }, [], sets), 'prism', undefined)
  expect(text).toBe('could not write ~/.claude/themes/glass-prism.json')
  expect(sets).toEqual([])
})

test('installTheme names /theme when the engine refuses the select step', async () => {
  for (const f of [{ deny: true }, { setThrows: true }]) {
    const text = await installTheme(engine({ home: '/home/u', ...f }, [], []), 'prism', undefined)
    expect(text).toContain('pick glass-prism in /theme')
  }
})
