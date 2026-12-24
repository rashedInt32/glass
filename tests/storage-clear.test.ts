import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { clear, rootsFor } from '../hooks/storage'
import type { Plan, Session } from '../hooks/storage'

const roots = rootsFor('/home/u')
const ID = '01234567-89ab-cdef-0123-456789abcdef'
const P = `${roots.projects}/-home-u-app`

// the disk as clear asks about it: `open` maps a pid to its session record,
// `left` says which paths outlive a failed rm, `mtimeMs` is every
// transcript's, `alive` is what ps prints (it fails without)
type Disk = { open?: Record<string, string>; left?: (path: string) => boolean; mtimeMs?: number; alive?: string; locks?: string[] }
function engine(ran: string[][], exitCode = 0, d: Disk = {}): EngineInterface {
  const files = (xs: string[]) => xs.map(name => ({ name, kind: 'file' }))
  return {
    fs: {
      list: async (path: string) => (path === roots.open ? files(Object.keys(d.open ?? {}).map(pid => `${pid}.json`)) : path === roots.locks ? files(d.locks ?? []) : []),
      read: async (path: string) => d.open?.[path.slice(roots.open.length + 1, -5)] ?? '',
      stat: async () => ({ kind: 'file', size: 1, mtimeMs: d.mtimeMs ?? 0 }),
      exists: async (path: string) => d.left?.(path) ?? true,
    },
    process: {
      run: async (argv: string[]) => {
        if (argv[0] === 'ps') return { exitCode: d.alive === undefined ? 1 : 0, stdout: d.alive ?? '', stderr: '' }
        ran.push(argv)
        return { exitCode, stdout: '', stderr: '' }
      },
    },
  } as unknown as EngineInterface
}

const session = (paths: string[]): Session => ({ project: '-home-u-app', id: ID, bytes: 2048, mtimeMs: 0, paths })
const plan = (over: Partial<Plan>): Plan => ({ days: 30, sessions: [], versions: [], worktrees: [], ...over })

test('clear hands rm a session\'s transcript, folder and file history, by argument vector', async () => {
  const ran: string[][] = []
  const paths = [`${P}/${ID}.jsonl`, `${P}/${ID}`, `${roots.history}/${ID}`]
  const text = await clear(engine(ran), plan({ sessions: [session(paths)] }), new Set(['sessions']), roots)
  expect(ran).toEqual([['rm', '-rf', '--', ...paths]])
  expect(text).toBe('Cleared 1 session (2 KB).')
})

test('clear never hands rm a memory folder, a project folder, a root or a path that climbs out', async () => {
  const ran: string[][] = []
  const bad = [`${P}/memory`, P, roots.projects, roots.config, '/', `${P}/../../${ID}`, `/etc/${ID}`, `${roots.history}/${ID}/../..`]
  const text = await clear(engine(ran), plan({ sessions: [session([`${P}/${ID}.jsonl`, ...bad])] }), new Set(['sessions']), roots)
  expect(ran).toEqual([['rm', '-rf', '--', `${P}/${ID}.jsonl`]])
  expect(text).toContain('some session files could not be removed')
})

test('clear runs nothing for a group that was not picked', async () => {
  const ran: string[][] = []
  const full = plan({
    sessions: [session([`${P}/${ID}.jsonl`])],
    versions: [{ name: '2.1.0', path: `${roots.versions}/2.1.0`, bytes: 1024, current: false }],
    worktrees: [{ repo: '/r', path: '/r/.claude/worktrees/a', bytes: 1, clean: true, missing: false }],
  })
  expect(await clear(engine(ran), full, new Set(), roots)).toBe('Nothing cleared.')
  expect(ran).toEqual([])
})

test('clear removes a version folder under the versions root, and no other path named like one', async () => {
  const ran: string[][] = []
  const versions = [
    { name: '2.1.0', path: `${roots.versions}/2.1.0`, bytes: 1024, current: false },
    { name: '2.1.0', path: '/usr/local/2.1.0', bytes: 1024, current: false },
    { name: 'latest', path: `${roots.versions}/latest`, bytes: 1024, current: false },
  ]
  const text = await clear(engine(ran), plan({ versions }), new Set(['versions']), roots)
  expect(ran).toEqual([['rm', '-rf', '--', `${roots.versions}/2.1.0`]])
  expect(text).toContain('some versions could not be removed')
})

test('clear splits a long list into rm calls of 200 and reports a failed one', async () => {
  const ran: string[][] = []
  const hex = (n: number) => n.toString(16).padStart(12, '0')
  const sessions = Array.from({ length: 450 }, (_, n) => session([`${P}/01234567-89ab-cdef-0123-${hex(n)}.jsonl`]))
  const text = await clear(engine(ran, 1), plan({ sessions }), new Set(['sessions']), roots)
  expect(ran.map(a => a.length - 3)).toEqual([200, 200, 50])
  expect(text).toContain('some session files could not be removed')
})

const OTHER = 'fedcba98-7654-3210-fedc-ba9876543210'
const two = () => plan({ sessions: [session([`${P}/${ID}.jsonl`]), { ...session([`${P}/${OTHER}.jsonl`]), id: OTHER }] })
const record = (sessionId: string) => JSON.stringify({ sessionId })
const old = () => plan({ versions: [{ name: '2.1.0', path: `${roots.versions}/2.1.0`, bytes: 1024, current: false }] })

test('clear says nothing was cleared when rm fails and the files are still there', async () => {
  expect(await clear(engine([], 1), two(), new Set(['sessions']), roots)).toBe('Nothing cleared.\n  some session files could not be removed (2 sessions)')
  expect(await clear(engine([], 1), old(), new Set(['versions']), roots)).toBe('Nothing cleared.\n  some versions could not be removed (1)')
})

test('clear counts only the sessions a failed rm did remove', async () => {
  const text = await clear(engine([], 1, { left: path => path.includes(OTHER) }), two(), new Set(['sessions']), roots)
  expect(text).toBe('Cleared 1 session (2 KB).\n  some session files could not be removed (1 session)')
})

test('clear keeps a session opened in another terminal while the dialog stood; a stale record keeps none', async () => {
  const ran: string[][] = []
  const text = await clear(engine(ran, 0, { open: { 41: record(OTHER), 42: record(ID) }, alive: '  1\n 41\n' }), two(), new Set(['sessions']), roots)
  expect(ran).toEqual([['rm', '-rf', '--', `${P}/${ID}.jsonl`]])
  expect(text).toContain('kept 1 session:')
})

test('clear keeps every session it cannot vouch for: ps failing, or a live record that names none', async () => {
  const unknown: Disk[] = [{ open: { 41: record(ID), 42: record(OTHER) } }, { open: { 41: '{' }, alive: '41' }, { open: { 41: record('x') }, alive: '41' }]
  for (const d of unknown) {
    const ran: string[][] = []
    expect(await clear(engine(ran, 0, d), two(), new Set(['sessions']), roots)).toContain('kept 2 sessions:')
    expect(ran).toEqual([])
  }
})

test('clear keeps a session written to since the scan, and a version locked since', async () => {
  const ran: string[][] = []
  expect(await clear(engine(ran, 0, { mtimeMs: 5 }), two(), new Set(['sessions']), roots)).toContain('kept 2 sessions:')
  expect(await clear(engine(ran, 0, { locks: ['2.1.0#41.lock'], alive: '41' }), old(), new Set(['versions']), roots)).toContain('kept 1 CLI version:')
  expect(ran).toEqual([])
})

test('a missing worktree goes by its own entry, with no status check and no prune', async () => {
  const ran: string[][] = []
  const worktrees = [{ repo: '/r', path: '/r/.claude/worktrees/gone', bytes: 0, clean: false, missing: true }]
  await clear(engine(ran), plan({ worktrees }), new Set(['worktrees']), roots)
  expect(ran).toEqual([['git', '-C', '/r', 'worktree', 'remove', '/r/.claude/worktrees/gone']])
})
