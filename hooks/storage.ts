// /storage (0.19.0): the desktop app's storage page for the terminal.
//
// `/storage` prints how much disk Claude Code holds: transcripts by project,
// the installed CLI versions, plugins, file history and Claude's worktrees.
// It answers with no model turn.
//
// `/storage clean [days]` finds what is safe to clear: sessions idle for
// `days` (30 by default), CLI versions no live process runs, and Claude
// worktrees (under <repo>/.claude/worktrees) with no uncommitted changes,
// no ignored file beyond what an install or a build makes again,
// on a branch, and not locked by a live session. It asks in the engine's own dialog which groups to clear, and
// deletes nothing unless the person picks one.
//
// The mod API has no delete call, so removal runs `rm` and `git worktree` by
// argument vector (no shell). Every rm target passes `isSafeTarget` first:
// a session file or folder named by a session id under the transcripts or
// file-history root, or a version folder under the versions root. A
// project's `memory/` folder is never a target. Nor is a session open in any
// terminal, and what the scan found is looked at again after the dialog,
// which may have stood open for hours.
import type { EngineInterface } from 'claude-code'

export const DEFAULT_DAYS = 30
const DAY_MS = 86_400_000
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const VERSION = /^\d+\.\d+\.\d+$/
const RM_BATCH = 200
const TOP_PROJECTS = 8

export type Roots = {
  home: string
  /** ~/.claude, or CLAUDE_CONFIG_DIR */
  config: string
  /** ~/.claude/projects */
  projects: string
  /** ~/.claude/file-history */
  history: string
  /** ~/.claude/sessions: `<pid>.json` per open session */
  open: string
  /** ~/.claude.json, which names the projects; inside a CLAUDE_CONFIG_DIR */
  settings: string
  /** ~/.local/share/claude/versions */
  versions: string
  /** ~/.local/state/claude/locks: `<version>#<pid>.lock` per live process */
  locks: string
}

export type Session = {
  project: string
  id: string
  bytes: number
  mtimeMs: number
  /** the transcript, its folder and its file-history folder, those that exist */
  paths: string[]
}

export type Project = { name: string; label: string; bytes: number; sessions: number }

export type Version = { name: string; path: string; bytes: number; current: boolean }

export type Worktree = { repo: string; path: string; bytes: number; clean: boolean; missing: boolean }

export type Snapshot = {
  now: number
  currentSession: string
  /** the sessions open in any terminal; null where that cannot be told */
  openSessions: readonly string[] | null
  configBytes: number
  pluginsBytes: number
  historyBytes: number
  projects: Project[]
  sessions: Session[]
  versions: Version[]
  worktrees: Worktree[]
}

export type Plan = {
  days: number
  sessions: Session[]
  versions: Version[]
  worktrees: Worktree[]
}

export function rootsFor(home: string, config = `${home}/.claude`): Roots {
  return {
    home,
    config,
    projects: `${config}/projects`,
    history: `${config}/file-history`,
    open: `${config}/sessions`,
    settings: config === `${home}/.claude` ? `${home}/.claude.json` : `${config}/.claude.json`,
    versions: `${home}/.local/share/claude/versions`,
    locks: `${home}/.local/state/claude/locks`,
  }
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

/** `du -sk` output -> bytes by path */
export function parseDu(stdout: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const line of stdout.split('\n')) {
    const tab = line.indexOf('\t')
    if (tab < 1) continue
    const kb = Number(line.slice(0, tab))
    if (Number.isFinite(kb)) out.set(line.slice(tab + 1), kb * 1024)
  }
  return out
}

/** the engine's project folder name for a working directory */
export function projectDirName(cwd: string): string {
  return cwd.replace(/[^A-Za-z0-9]/g, '-')
}

/** `[clean] [days]` -> what the command was asked */
export function parseArgs(args: string): { clean: boolean; days: number } | { error: string } {
  const words = args.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return { clean: false, days: DEFAULT_DAYS }
  if (words[0] !== 'clean' || words.length > 2) return { error: 'Usage: /storage, or /storage clean [days]' }
  if (words.length === 1) return { clean: true, days: DEFAULT_DAYS }
  const days = Number(words[1])
  if (!Number.isInteger(days) || days < 1) return { error: 'days must be a whole number of 1 or more' }
  return { clean: true, days }
}

/** a path rm may touch: named by a session id or version under its own root */
export function isSafeTarget(path: string, roots: Roots): boolean {
  if (path.includes('/../') || path.endsWith('/..')) return false
  const under = (root: string) => (path.startsWith(root + '/') ? path.slice(root.length + 1).split('/') : null)
  const inProjects = under(roots.projects)
  if (inProjects) {
    const [project, name, ...rest] = inProjects
    return Boolean(project) && rest.length === 0 && name !== undefined && SESSION_ID.test(name.replace(/\.jsonl$/, ''))
  }
  const inHistory = under(roots.history)
  if (inHistory) return inHistory.length === 1 && SESSION_ID.test(inHistory[0] ?? '')
  const inVersions = under(roots.versions)
  if (inVersions) return inVersions.length === 1 && VERSION.test(inVersions[0] ?? '')
  return false
}

export function planFrom(snap: Snapshot, days: number): Plan {
  const cutoff = snap.now - days * DAY_MS
  const open = snap.openSessions
  return {
    days,
    // an open session may sit idle past the cutoff: its files are still in use
    sessions: open === null ? [] : snap.sessions.filter(s => s.mtimeMs < cutoff && s.id !== snap.currentSession && !open.includes(s.id)),
    versions: snap.versions.filter(v => !v.current),
    worktrees: snap.worktrees.filter(w => w.clean || w.missing),
  }
}

const sum = (xs: readonly { bytes: number }[]) => xs.reduce((n, x) => n + x.bytes, 0)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function rows(pairs: ReadonlyArray<[string, string]>, indent = '  '): string[] {
  const wide = Math.max(...pairs.map(([, size]) => size.length))
  return pairs.map(([label, size]) => `${indent}${size.padStart(wide)}  ${label}`)
}

export function reportText(snap: Snapshot, days = DEFAULT_DAYS): string {
  const transcripts = sum(snap.projects)
  const versions = sum(snap.versions)
  const worktrees = sum(snap.worktrees)
  const other = Math.max(0, snap.configBytes - transcripts - snap.pluginsBytes - snap.historyBytes)
  const total = snap.configBytes + versions + worktrees
  const plan = planFrom(snap, days)
  const lines = [`Claude Code uses ${formatBytes(total)} on this computer.`, '']
  lines.push(
    ...rows([
      [`Transcripts, ${plural(snap.sessions.length, 'session')} in ${plural(snap.projects.length, 'project')}`, formatBytes(transcripts)],
      [`CLI versions, ${snap.versions.length} installed`, formatBytes(versions)],
      ['Plugins', formatBytes(snap.pluginsBytes)],
      ['File history', formatBytes(snap.historyBytes)],
      [`Worktrees, ${snap.worktrees.length} under .claude/worktrees`, formatBytes(worktrees)],
      ['Everything else in the config folder',formatBytes(other)],
    ]),
  )
  const top = [...snap.projects].sort((a, b) => b.bytes - a.bytes).slice(0, TOP_PROJECTS)
  if (top.length) {
    lines.push('', 'Largest projects')
    lines.push(...rows(top.map(p => [`${p.label} (${plural(p.sessions, 'session')})`, formatBytes(p.bytes)] as [string, string])))
  }
  const freeable = sum(plan.sessions) + sum(plan.versions) + sum(plan.worktrees)
  lines.push('')
  if (freeable > 0) {
    const parts = [
      plan.sessions.length ? `${plural(plan.sessions.length, 'session')} idle ${days}+ days` : '',
      plan.versions.length ? plural(plan.versions.length, 'old CLI version') : '',
      plan.worktrees.length ? plural(plan.worktrees.length, 'unused worktree') : '',
    ].filter(Boolean)
    lines.push(`${formatBytes(freeable)} can be cleared: ${parts.join(', ')}.`, 'Run /storage clean to choose what goes. /storage clean 14 counts sessions idle 14+ days.')
  } else {
    lines.push('Nothing to clear.')
  }
  return lines.join('\n')
}

/** the dialog's options, no commas so a multi-select answer splits cleanly */
export function choicesFor(plan: Plan): { key: 'sessions' | 'versions' | 'worktrees'; label: string }[] {
  const out: { key: 'sessions' | 'versions' | 'worktrees'; label: string }[] = []
  if (plan.sessions.length) out.push({ key: 'sessions', label: `${plural(plan.sessions.length, 'session')} idle ${plan.days}+ days (${formatBytes(sum(plan.sessions))})` })
  if (plan.versions.length) out.push({ key: 'versions', label: `${plural(plan.versions.length, 'old CLI version')} (${formatBytes(sum(plan.versions))})` })
  if (plan.worktrees.length) out.push({ key: 'worktrees', label: `${plural(plan.worktrees.length, 'unused worktree')} (${formatBytes(sum(plan.worktrees))})` })
  return out
}

// ---- gathering --------------------------------------------------------------

async function du($: EngineInterface, paths: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (let i = 0; i < paths.length; i += 500) {
    const chunk = paths.slice(i, i + 500)
    // du exits 1 when one path is missing; the rest still print. -l: GNU du
    // prints nothing for a path nested under an earlier argument without it
    const r = await $.process.run(['du', '-skl', ...chunk], { timeoutMs: 60_000 }).catch(() => undefined)
    if (r) for (const [k, v] of parseDu(r.stdout)) out.set(k, v)
  }
  return out
}

async function list($: EngineInterface, path: string) {
  return $.fs.list(path).catch(() => [])
}

async function knownRepos($: EngineInterface, roots: Roots): Promise<string[]> {
  try {
    const json = JSON.parse(await $.fs.read(roots.settings)) as { projects?: Record<string, unknown> }
    return Object.keys(json.projects ?? {})
  } catch {
    return []
  }
}

/** `<version>#<pid>.lock` names -> versions whose pid is alive */
export function lockedVersions(names: readonly string[], alive: ReadonlySet<string>): string[] {
  const out = new Set<string>()
  for (const name of names) {
    const m = /^(\d+\.\d+\.\d+)#(\d+)\.lock$/.exec(name)
    if (m?.[1] && m[2] && alive.has(m[2])) out.add(m[1])
  }
  return [...out]
}

// every live pid, not `ps -p <list>`: macOS ps prints nothing at all when one
// pid in the list is out of range, as a stale record's may be. Null: ps failed
async function livePids($: EngineInterface): Promise<Set<string> | null> {
  const r = await $.process.run(['ps', '-axo', 'pid='], { timeoutMs: 10_000 }).catch(() => undefined)
  return r?.exitCode === 0 ? new Set(r.stdout.split(/\s+/).filter(Boolean)) : null
}

/**
 * The sessions open in any terminal: the engine keeps `<pid>.json` for each,
 * naming its session. A record whose process is gone is stale. Null where a
 * live process's record cannot be read: which session it holds is unknown, so
 * the caller clears none.
 */
export async function openSessions($: EngineInterface, roots: Roots): Promise<string[] | null> {
  const pids = (await list($, roots.open)).map(e => /^(\d+)\.json$/.exec(e.name)?.[1]).filter((p): p is string => Boolean(p))
  if (!pids.length) return []
  // ps failing: count every record as live
  const alive = (await livePids($)) ?? new Set(pids)
  const out: string[] = []
  for (const pid of pids) {
    if (!alive.has(pid)) continue
    const file = `${roots.open}/${pid}.json`
    try {
      const id = (JSON.parse(await $.fs.read(file)) as { sessionId?: unknown } | null)?.sessionId
      if (typeof id !== 'string' || !SESSION_ID.test(id)) return null
      out.push(id)
    } catch {
      // a session that ended since the listing took its record with it
      if (await $.fs.exists(file).catch(() => true)) return null
    }
  }
  return out
}

async function liveLockedVersions($: EngineInterface, roots: Roots): Promise<string[]> {
  const names = (await list($, roots.locks)).map(e => e.name)
  const pids = [...new Set(names.map(n => /#(\d+)\.lock$/.exec(n)?.[1]).filter((p): p is string => Boolean(p)))]
  if (!pids.length) return []
  // ps failing: count every lock as live, so no locked version is offered
  return lockedVersions(names, (await livePids($)) ?? new Set(pids))
}

// what an install or a build makes again. Any other ignored file may be the
// person's own (local settings, a database, notes), and `git worktree remove`
// deletes ignored files without refusing
const REGENERABLE = new Set(['node_modules', '.DS_Store', '__pycache__', '.next', '.turbo', '.cache', '.venv', 'dist', 'build', 'target', 'coverage'])

/** `git status --porcelain --ignored=matching -z` output -> removing the worktree loses nothing */
export function worktreeClean(stdout: string): boolean {
  for (const entry of stdout.split('\0')) {
    if (!entry) continue
    // a changed or untracked file; a rename's second field lands here too
    if (!entry.startsWith('!! ')) return false
    const name = entry.slice(3).replace(/\/$/, '').split('/').pop() ?? ''
    if (!REGENERABLE.has(name)) return false
  }
  return true
}

// git failing or timing out reads as not clean
async function isClean($: EngineInterface, path: string): Promise<boolean> {
  const s = await $.process.run(['git', '-C', path, 'status', '--porcelain', '--ignored=matching', '-z'], { timeoutMs: 10_000 }).catch(() => undefined)
  return s?.exitCode === 0 && worktreeClean(s.stdout)
}

async function worktreesOf($: EngineInterface, repo: string, sessionCwd: string): Promise<Omit<Worktree, 'bytes'>[]> {
  const r = await $.process.run(['git', '-C', repo, 'worktree', 'list', '--porcelain'], { timeoutMs: 10_000 }).catch(() => undefined)
  if (!r || r.exitCode !== 0) return []
  const out: Omit<Worktree, 'bytes'>[] = []
  for (const block of r.stdout.split('\n\n')) {
    const path = /^worktree (.+)$/m.exec(block)?.[1]
    if (!path || !path.includes('/.claude/worktrees/')) continue
    // the session's own worktree is in use
    if (sessionCwd === path || sessionCwd.startsWith(path + '/')) continue
    // locked: the engine locks every worktree a live session or agent uses,
    // and git refuses to remove one. Detached: its commits may sit on no
    // branch (a checkout of a sha, a rebase stopped partway), and removing
    // the worktree drops the only ref to them
    if (/^(locked|detached)\b/m.test(block)) continue
    const missing = /^prunable/m.test(block) || !(await $.fs.exists(path))
    const clean = !missing && (await isClean($, path))
    out.push({ repo, path, clean, missing })
  }
  return out
}

export async function gather($: EngineInterface, roots: Roots): Promise<Snapshot> {
  const now = await $.clock.now()
  const currentSession = await $.session.id().catch(() => '')
  const sessionCwd = await $.session.cwd().catch(() => '')
  const repos = await knownRepos($, roots)
  const labelOf = new Map(repos.map(r => [projectDirName(r), r.startsWith(roots.home + '/') ? '~' + r.slice(roots.home.length) : r]))

  // sessions: <project>/<id>.jsonl, <project>/<id>/, file-history/<id>/
  const projectDirs = (await list($, roots.projects)).filter(e => e.kind === 'dir')
  const historyIds = new Set((await list($, roots.history)).filter(e => e.kind === 'dir').map(e => e.name))
  const sessions: Session[] = []
  const sizePaths: string[] = []
  for (const dir of projectDirs) {
    const entries = await list($, `${roots.projects}/${dir.name}`)
    const dirs = new Set(entries.filter(e => e.kind === 'dir').map(e => e.name))
    for (const e of entries) {
      if (e.kind !== 'file' || !e.name.endsWith('.jsonl')) continue
      const id = e.name.slice(0, -6)
      if (!SESSION_ID.test(id)) continue
      const paths = [`${roots.projects}/${dir.name}/${e.name}`]
      if (dirs.has(id)) paths.push(`${roots.projects}/${dir.name}/${id}`)
      if (historyIds.has(id)) paths.push(`${roots.history}/${id}`)
      sizePaths.push(...paths.slice(1))
      sessions.push({ project: dir.name, id, bytes: e.size, mtimeMs: e.mtimeMs, paths })
    }
  }

  // versions in use: the one ~/.local/bin/claude leads to, this session's, and
  // every version a live process holds a lock on. The updater moves the
  // symlink under running sessions, so the symlink alone misses older ones
  const inUse = new Set<string>()
  const linked = await $.fs.stat(`${roots.home}/.local/bin/claude`, { resolve: true }).catch(() => undefined)
  // by name: realPath resolves /tmp to /private/tmp and the like
  const linkedName = linked?.realPath?.split('/').pop()
  if (linkedName) inUse.add(linkedName)
  const own = await $.session.version().catch(() => undefined)
  if (own?.version) inUse.add(own.version)
  for (const v of await liveLockedVersions($, roots)) inUse.add(v)
  const versionDirs = (await list($, roots.versions)).filter(e => VERSION.test(e.name))
  const versionPaths = versionDirs.map(e => `${roots.versions}/${e.name}`)

  // worktrees: each known repo with a .claude/worktrees folder
  // by git's own path: one repo can sit under two keys (/tmp and /private/tmp,
  // a repo and its subfolder), and each lists the same worktrees
  const byPath = new Map<string, Omit<Worktree, 'bytes'>>()
  for (const repo of repos) {
    if (!(await $.fs.exists(`${repo}/.claude/worktrees`))) continue
    for (const w of await worktreesOf($, repo, sessionCwd)) if (!byPath.has(w.path)) byPath.set(w.path, w)
  }
  const candidates = [...byPath.values()]

  const projectPaths = projectDirs.map(d => `${roots.projects}/${d.name}`)
  const top = [roots.config, `${roots.config}/plugins`, roots.history]
  const sizes = await du($, [...top, ...projectPaths, ...sizePaths, ...versionPaths, ...candidates.filter(w => !w.missing).map(w => w.path)])
  const size = (p: string) => sizes.get(p) ?? 0

  for (const s of sessions) for (const p of s.paths.slice(1)) s.bytes += size(p)
  const count = new Map<string, number>()
  for (const s of sessions) count.set(s.project, (count.get(s.project) ?? 0) + 1)

  return {
    now,
    currentSession,
    openSessions: await openSessions($, roots),
    configBytes: size(roots.config),
    pluginsBytes: size(`${roots.config}/plugins`),
    historyBytes: size(roots.history),
    projects: projectDirs.map(d => ({ name: d.name, label: labelOf.get(d.name) ?? d.name, bytes: size(`${roots.projects}/${d.name}`), sessions: count.get(d.name) ?? 0 })),
    sessions,
    versions: versionDirs.map(e => {
      const path = `${roots.versions}/${e.name}`
      // a version entry may be the binary itself
      return { name: e.name, path, bytes: size(path) || e.size, current: inUse.has(e.name) }
    }),
    worktrees: candidates.map(w => ({ ...w, bytes: w.missing ? 0 : size(w.path) })),
  }
}

// ---- clearing ---------------------------------------------------------------

/** removes the safe paths; answers those refused or still there */
async function rm($: EngineInterface, paths: readonly string[], roots: Roots): Promise<Set<string>> {
  const safe = paths.filter(p => isSafeTarget(p, roots))
  const left = new Set(paths.filter(p => !isSafeTarget(p, roots)))
  for (let i = 0; i < safe.length; i += RM_BATCH) {
    const batch = safe.slice(i, i + RM_BATCH)
    const r = await $.process.run(['rm', '-rf', '--', ...batch], { timeoutMs: 120_000 }).catch(() => undefined)
    if (r?.exitCode === 0) continue
    // one path failing fails the call while the rest still go: ask the disk
    for (const p of batch) if (await $.fs.exists(p).catch(() => true)) left.add(p)
  }
  return left
}

// the sessions of a plan that are still idle: none opened, and no transcript
// written to, since the scan
async function stillIdle($: EngineInterface, sessions: readonly Session[], roots: Roots): Promise<Session[]> {
  const open = await openSessions($, roots)
  if (open === null) return []
  const out: Session[] = []
  for (const s of sessions) {
    if (open.includes(s.id)) continue
    const st = await $.fs.stat(s.paths[0]!).catch(() => undefined)
    if (st && st.mtimeMs <= s.mtimeMs) out.push(s)
  }
  return out
}

export async function clear($: EngineInterface, plan: Plan, keys: ReadonlySet<string>, roots: Roots): Promise<string> {
  const done: string[] = []
  const problems: string[] = []
  if (keys.has('sessions') && plan.sessions.length) {
    const idle = await stillIdle($, plan.sessions, roots)
    const kept = plan.sessions.length - idle.length
    if (kept) problems.push(`kept ${plural(kept, 'session')}: open now, or changed since the scan`)
    const left = await rm($, idle.flatMap(s => s.paths), roots)
    const gone = idle.filter(s => !s.paths.some(p => left.has(p)))
    if (gone.length) done.push(`${plural(gone.length, 'session')} (${formatBytes(sum(gone))})`)
    if (gone.length < idle.length) problems.push(`some session files could not be removed (${plural(idle.length - gone.length, 'session')})`)
  }
  if (keys.has('versions') && plan.versions.length) {
    const locked = await liveLockedVersions($, roots)
    const unused = plan.versions.filter(v => !locked.includes(v.name))
    const kept = plan.versions.length - unused.length
    if (kept) problems.push(`kept ${plural(kept, 'CLI version')}: in use now`)
    const left = await rm($, unused.map(v => v.path), roots)
    const gone = unused.filter(v => !left.has(v.path))
    if (gone.length) done.push(`${plural(gone.length, 'old CLI version')} (${formatBytes(sum(gone))})`)
    if (gone.length < unused.length) problems.push(`some versions could not be removed (${unused.length - gone.length})`)
  }
  if (keys.has('worktrees') && plan.worktrees.length) {
    let removed = 0
    for (const w of plan.worktrees) {
      // no --force: git refuses a worktree that changed since the scan; its
      // branch stays. A missing one goes the same way, its entry alone: a
      // bare `worktree prune` would drop every prunable worktree in the repo.
      // Git does not refuse for an ignored file, so the scan's check runs
      // again here, right before the removal
      if (!w.missing && !(await isClean($, w.path))) {
        problems.push(`kept ${w.path}: it holds changes or files git ignores`)
        continue
      }
      const r = await $.process.run(['git', '-C', w.repo, 'worktree', 'remove', w.path], { timeoutMs: 60_000 }).catch(() => undefined)
      if (r?.exitCode === 0) removed += 1
      else problems.push(`git kept ${w.path}${r?.stderr ? ': ' + r.stderr.trim().split('\n')[0] : ''}`)
    }
    if (removed) done.push(`${plural(removed, 'worktree')} (branches kept)`)
  }
  const lines = [done.length ? `Cleared ${done.join(', ')}.` : 'Nothing cleared.']
  if (problems.length) lines.push(...problems.map(p => `  ${p}`))
  return lines.join('\n')
}
