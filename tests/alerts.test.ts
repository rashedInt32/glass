import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { G } from '../hooks/glyphs'
import { parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { quoteRows, renderReply } from '../hooks/render'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[]; color?: string } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const all = (node: RenderNode, type: string): Node[] =>
  typeof node === 'string' ? [] : [...((node as unknown as Node).type === type ? [node as unknown as Node] : []), ...((node as unknown as Node).props.children ?? []).flatMap(k => all(k, type))]

test('a GitHub alert is a callout titled by its kind, not a quote with a tag', async () => {
  expect(parseMarkdown('> [!WARNING]\n> This deletes every idle session.')).toEqual([
    { kind: 'callout', title: 'Warning', alert: 'warning', rows: [{ label: '', inlines: [{ kind: 'text', text: 'This deletes every idle session.' }] }] },
  ])
  expect(parseMarkdown('> [!note]\n> One.\n>\n> Two.')[0]).toEqual({
    kind: 'callout',
    title: 'Note',
    alert: 'note',
    rows: [
      { label: '', inlines: [{ kind: 'text', text: 'One.' }] },
      { label: '', inlines: [{ kind: 'text', text: 'Two.' }] },
    ],
  })
})

test('an alert draws its title and bar in the kind color, and never its tag', async () => {
  const colors = { note: p.accent, tip: p.ok, important: p.fix, warning: p.warn, caution: p.err }
  for (const [kind, color] of Object.entries(colors)) {
    const tree = renderReply(t, parseMarkdown(`> [!${kind.toUpperCase()}]\n> Read this.`), p, { columns: 100, marks: false })
    const drawn = text(tree)
    expect(drawn).not.toContain('[!')
    expect(drawn).toContain('Read this.')
    const title = kind[0]!.toUpperCase() + kind.slice(1)
    expect(all(tree, 'Text').some(n => n.props.color === color && text(n as unknown as RenderNode) === title)).toBe(true)
    expect(all(tree, 'Text').some(n => n.props.color === color && text(n as unknown as RenderNode) === G.mark)).toBe(true)
  }
})

test('an alert in a quote counts its title and its rows', async () => {
  // quote > alert with two one-line rows: a title row and two body rows
  expect(quoteRows(parseMarkdown('> [!NOTE]\n> One.\n>\n> Two.'), 80)).toBe(3)
})

test('an alert with a list inside stays a quote, its tag a bold title', async () => {
  const b = parseMarkdown('> [!TIP]\n> - one\n> - two')[0]!
  expect(b.kind).toBe('quote')
  expect(b.kind === 'quote' ? b.blocks.map(x => x.kind) : []).toEqual(['paragraph', 'list'])
})

test('a tag that is not an alert kind stays a quote', async () => {
  expect(parseMarkdown('> [!WHATEVER]\n> text')[0]!.kind).toBe('quote')
})
