import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { clear, gather, rootsFor, worktreeClean } from '../hooks/storage'
import type { Plan } from '../hooks/storage'

const WT = '/r/.claude/worktrees/a'
const LIST = `worktree /r\nHEAD 1\nbranch refs/heads/main\n\nworktree ${WT}\nHEAD 2\nbranch refs/heads/a\n`

type Run = { exitCode: number; stdout: string; stderr: string }

// git as it answers: a plain status prints no ignored file, one asked for
// them prints `!! path` entries
function fake(ignored: string, ran: string[][]): EngineInterface {
  const run = async (argv: string[]): Promise<Run> => {
    ran.push(argv)
    const ok = (stdout: string) => ({ exitCode: 0, stdout, stderr: '' })
    if (argv[0] === 'git' && argv.includes('list')) return ok(LIST)
    if (argv[0] === 'git' && argv.includes('status')) return ok(argv.some(a => a.startsWith('--ignored')) ? ignored : '')
    return ok('')
  }
  return {
    clock: { now: async () => 1_000 },
    session: { id: async () => 's', cwd: async () => '/elsewhere', version: async () => ({ version: '1.0.0' }) },
    fs: {
      list: async () => [],
      read: async () => JSON.stringify({ projects: { '/r': {} } }),
      exists: async () => true,
      stat: async () => { throw new Error('none') },
    },
    process: { run },
  } as unknown as EngineInterface
}

test('worktreeClean: nothing, or only what an install or a build makes again', async () => {
  expect(worktreeClean('')).toBe(true)
  expect(worktreeClean('!! node_modules/\0')).toBe(true)
  expect(worktreeClean('!! pkg/node_modules/\0!! .DS_Store\0')).toBe(true)
})

test('worktreeClean: an ignored file of the person\'s own, an untracked or a changed file is not clean', async () => {
  expect(worktreeClean('!! notes.local\0')).toBe(false)
  expect(worktreeClean('!! node_modules/\0!! data/local.db\0')).toBe(false)
  expect(worktreeClean('?? new.ts\0')).toBe(false)
  expect(worktreeClean(' M old.ts\0')).toBe(false)
  expect(worktreeClean('R  new.ts\0old.ts\0')).toBe(false)
})

test('a worktree holding a file git ignores is not offered: git would remove it without a word', async () => {
  const snap = await gather(fake('!! notes.local\0', []), rootsFor('/home/u'))
  expect(snap.worktrees.map(w => [w.path, w.clean])).toEqual([[WT, false]])
})

test('a worktree holding only node_modules is still offered', async () => {
  const snap = await gather(fake('!! node_modules/\0', []), rootsFor('/home/u'))
  expect(snap.worktrees.map(w => [w.path, w.clean])).toEqual([[WT, true]])
})

test('clear looks again: a worktree that gained an ignored file since the scan stays', async () => {
  const ran: string[][] = []
  const plan: Plan = { days: 30, sessions: [], versions: [], worktrees: [{ repo: '/r', path: WT, bytes: 1, clean: true, missing: false }] }
  const text = await clear(fake('!! notes.local\0', ran), plan, new Set(['worktrees']), rootsFor('/home/u'))
  expect(ran.some(a => a.includes('remove'))).toBe(false)
  expect(text).toContain('Nothing cleared.')
  expect(text).toContain(WT)
})

test('clear removes a clean worktree, never with --force', async () => {
  const ran: string[][] = []
  const plan: Plan = { days: 30, sessions: [], versions: [], worktrees: [{ repo: '/r', path: WT, bytes: 1, clean: true, missing: false }] }
  const text = await clear(fake('', ran), plan, new Set(['worktrees']), rootsFor('/home/u'))
  const removes = ran.filter(a => a.includes('remove'))
  expect(removes).toEqual([['git', '-C', '/r', 'worktree', 'remove', WT]])
  expect(text).toContain('1 worktree')
})
