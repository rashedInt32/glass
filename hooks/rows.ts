// Which prompt record a user row draws. A row finds its prompt by text, and
// two prompts may share one (`yes`, `continue`): the newest match gave both
// rows the later turn's time, header, dots, fold and Copy. Each row is bound
// to one record the first time it draws, by the row's own id, and keeps it.
import type { GlassPrompt } from '../types'

// rows remembered; past this the oldest binding goes
const ROWS_MAX = 512

/**
 * The prompt record for the row `rowId` showing `text`. `bound` maps a row to
 * its record's `submittedAt` and is written on a row's first draw: the newest
 * record with that text no other row holds. A bound row whose record left the
 * history gets null, never another row's record. A row with no id takes the
 * newest match, as every row did before.
 */
export function promptForRow(bound: Map<string, number>, rowId: string | undefined, text: string, prompts: ReadonlyArray<GlassPrompt>): GlassPrompt | null {
  const matches = prompts.filter(p => p.text === text)
  const newest = matches[matches.length - 1] ?? null
  if (!rowId) return newest
  const at = bound.get(rowId)
  if (at !== undefined) return matches.find(p => p.submittedAt === at) ?? null
  const held = new Set(bound.values())
  const mine = [...matches].reverse().find(p => !held.has(p.submittedAt)) ?? newest
  if (!mine) return null
  bound.set(rowId, mine.submittedAt)
  if (bound.size > ROWS_MAX) bound.delete(bound.keys().next().value!)
  return mine
}

// replies whose gutter-mark choice is remembered
const MARKS_MAX = 256

/**
 * Whether the reply `text` draws gutter marks: the choice made at its first
 * draw (`now`, from the prompt of the turn then running), kept for its
 * redraws. One flag for every reply meant a resize or a /fold redrew old
 * replies with the newest prompt's choice.
 */
export function marksFor(seen: Map<string, boolean>, text: string, now: boolean): boolean {
  const kept = seen.get(text)
  if (kept !== undefined) return kept
  seen.set(text, now)
  if (seen.size > MARKS_MAX) seen.delete(seen.keys().next().value!)
  return now
}

// finished turns kept for their rows' redraws
const TURNS_MAX = 64

/**
 * The turn a user row draws under its header: its calls and, once done, its
 * record. `load` reads the `calls` and `turns` state, and a read inside a
 * render hook subscribes the row: every tool call wrote `calls` twice and so
 * redrew the user row of every turn kept. So the main screen, which draws no
 * dots line in this row, never loads; and a finished turn loads once and is
 * kept in `kept`, so its row stops subscribing.
 */
export async function turnForRow<T extends { done: unknown }>(turnId: string | null, fullscreen: boolean | undefined, kept: Map<string, T>, load: () => Promise<T>): Promise<T | null> {
  if (!turnId || fullscreen === false) return null
  const have = kept.get(turnId)
  if (have) return have
  const view = await load()
  if (view.done) {
    kept.set(turnId, view)
    if (kept.size > TURNS_MAX) kept.delete(kept.keys().next().value!)
  }
  return view
}
