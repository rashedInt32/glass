import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { renderUserRow } from '../hooks/chrome'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { markdownParts, renderReply } from '../hooks/render'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Props = { text?: string; children?: RenderNode[] }
const strings = (n: RenderNode): string[] => {
  if (typeof n === 'string') return [n]
  const { text, children } = (n as unknown as { props: Props }).props
  return [...(text === undefined ? [] : [text]), ...(children ?? []).flatMap(strings)]
}

test('a prompt past 10000 characters draws whole, in strings the API takes', async () => {
  const text = 'a'.repeat(25_000) + 'THE END'
  const all = strings(renderUserRow(t, p, { text, submittedAt: 0, startedAt: null, turn: null, columns: 80 }))
  expect(all.join('')).toContain(text)
  expect(all.every(s => s.length <= 10_000)).toBe(true)
})

test('a raw block past 10000 characters keeps its end', async () => {
  const raw = ['<div>', ...Array.from({ length: 400 }, (_, i) => `row ${i} ${'x'.repeat(40)}`), '</div>'].join('\n')
  const all = strings(renderReply(t, parseMarkdown(raw), p, { columns: 80, marks: false }))
  expect(all.join('\n')).toBe(raw)
  expect(all.every(s => s.length <= 10_000)).toBe(true)
})

test('a table too long for one element opens each piece with its header, every row once', async () => {
  const head = ['| a | b |', '| --- | --- |']
  const rows = Array.from({ length: 600 }, (_, i) => `| ${i} | ${'y'.repeat(30)} |`)
  const parts = markdownParts([...head, ...rows].join('\n'), true)
  expect(parts.length).toBeGreaterThan(1)
  for (const s of parts) {
    expect(s.startsWith(head.join('\n') + '\n')).toBe(true)
    expect(s.length).toBeLessThanOrEqual(10_000)
  }
  expect(parts.flatMap(s => s.split('\n').slice(2))).toEqual(rows)
})

test('one line longer than a piece is cut, nothing lost', async () => {
  const parts = markdownParts('z'.repeat(23_456))
  expect(parts.join('')).toBe('z'.repeat(23_456))
  expect(parts.every(s => s.length <= 10_000)).toBe(true)
})
