import type { EngineInterface } from 'claude-code'

import { toolLine } from './chrome'
import type { FileLink } from './render'

// file links (0.24.0): the engine's click-to-view width floor, stats one
// reply may start, and the cache's cap
const LINK_COLUMNS = 110
const FILE_STATS_MAX = 40
const FILE_CACHE_MAX = 2048

// File links (0.24.0): a file path in a reply or a tool row opens in the
// engine's file viewer beside the chat (click-to-view, engine 2.1.335). The
// engine offers it in fullscreen, outside VS Code, in a git working copy, at
// 110 columns or more; glass links on the same terms, and only a path that
// stats as a file. `isFile` caches the stats; a miss stays false until the
// next turn, when a Write may have made it.
/** where the session runs, told by register at `session.start` */
export const place = { inRepo: false, inVsCode: false, sessionDir: '', home: '' }
const isFile = new Map<string, boolean>()
export function linkable(e: { surface?: string; viewport?: { isFullscreen?: boolean; columns?: number } }): boolean {
  return e.surface === 'terminal' && e.viewport?.isFullscreen === true && place.inRepo && !place.inVsCode && (e.viewport?.columns ?? 0) >= LINK_COLUMNS
}
// a path as the viewer opens it: absolute, normalized, URL-encoded. A path
// with `#`, `?` or `%` stays plain rather than be guessed at
function fileUrl(path: string): { path: string; href: string } | null {
  if (/[#?%\n]/.test(path)) return null
  const abs = path.startsWith('/') ? path : path.startsWith('~/') ? (place.home ? place.home + path.slice(1) : '') : place.sessionDir ? `${place.sessionDir}/${path}` : ''
  if (abs === '') return null
  try {
    const url = new URL('file://' + abs)
    return { path: decodeURIComponent(url.pathname), href: url.href }
  } catch {
    return null
  }
}
const lineHash = (line: number | null) => (line && line > 0 ? `#L${line}` : '')
// what the cache knows: an href, or null with an unseen path put in `missed`
export function linkFrom(missed: Set<string>): FileLink {
  return (path, line) => {
    const url = fileUrl(path)
    if (!url) return null
    const known = isFile.get(url.path)
    if (known === undefined) missed.add(url.path)
    return known ? url.href + lineHash(line) : null
  }
}
// stats the paths (at most FILE_STATS_MAX), true when any is a file
export async function statFiles($: EngineInterface, paths: Iterable<string>): Promise<boolean> {
  if (isFile.size > FILE_CACHE_MAX) isFile.clear()
  const list = [...paths].slice(0, FILE_STATS_MAX)
  const found = await Promise.all(list.map(async path => {
    const file = await $.fs.stat(path).then(st => st.kind === 'file', () => false)
    isFile.set(path, file)
    return file
  }))
  return found.includes(true)
}
// a done tool row's path, as subjectNodes draws it: a Read opens at its
// offset, an Edit at its first changed line
export async function toolHref($: EngineInterface, input: unknown, output: unknown): Promise<string | null> {
  const args = (input ?? {}) as Record<string, unknown>
  const raw = [args.file_path, args.path, args.notebook_path].find((v): v is string => typeof v === 'string' && v !== '')
  const url = raw ? fileUrl(raw) : null
  if (!url) return null
  if (!isFile.has(url.path)) await statFiles($, [url.path])
  return isFile.get(url.path) ? url.href + lineHash(toolLine(args, output)) : null
}

// a path missing last turn may be there now
export function forgetMisses(): void {
  for (const [path, file] of isFile) if (!file) isFile.delete(path)
}
