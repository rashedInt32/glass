import { expect, test } from 'claude-code/testing'
import type { Elements, RenderElement, RenderNode } from 'claude-code'

import { parseInline, parseMarkdown } from '../hooks/markdown'
import { PALETTES } from '../hooks/palette'
import { renderReply } from '../hooks/render'

const p = PALETTES.tidepool
const el = (type: string) => (props: Record<string, unknown>) => ({ type, props }) as unknown as RenderElement
const t = { Box: el('Box'), Text: el('Text'), Button: el('Button'), Link: el('Link'), Code: el('Code'), Markdown: el('Markdown') } as unknown as Elements['terminal']
type Node = { type: string; props: { children?: RenderNode[]; href?: string; color?: string } }
const text = (node: RenderNode): string => (typeof node === 'string' ? node : ((node as unknown as Node).props.children ?? []).map(text).join(''))
const all = (node: RenderNode, type: string): Node[] =>
  typeof node === 'string' ? [] : [...((node as unknown as Node).type === type ? [node as unknown as Node] : []), ...((node as unknown as Node).props.children ?? []).flatMap(k => all(k, type))]

test('a link label is parsed: its backticks are markup, not text', async () => {
  expect(parseInline('[`render.ts`](hooks/render.ts)')).toEqual([{ kind: 'link', text: 'render.ts', href: 'hooks/render.ts', label: [{ kind: 'code', text: 'render.ts' }] }])
  // a plain label carries no parsed copy
  expect(parseInline('[docs](https://example.com)')).toEqual([{ kind: 'link', text: 'docs', href: 'https://example.com' }])
})

test('a URL keeps one pair of parentheses, in a link and bare', async () => {
  expect(parseInline('[Foo](https://en.wikipedia.org/wiki/Foo_(bar))')).toEqual([{ kind: 'link', text: 'Foo', href: 'https://en.wikipedia.org/wiki/Foo_(bar)' }])
  expect(parseInline('see https://en.wikipedia.org/wiki/Foo_(bar) now')[1]).toEqual({ kind: 'link', text: 'https://en.wikipedia.org/wiki/Foo_(bar)', href: 'https://en.wikipedia.org/wiki/Foo_(bar)' })
})

test('a bare URL inside parentheses leaves the closing one to the sentence', async () => {
  expect(parseInline('(see https://example.com/a)')).toEqual([
    { kind: 'text', text: '(see ' },
    { kind: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
    { kind: 'text', text: ')' },
  ])
})

test('a markdown link to a file opens it where file links are on, at its line', async () => {
  const fileLink = (path: string, line: number | null) => (path === 'hooks/render.ts' ? `file:///repo/hooks/render.ts${line ? `#L${line}` : ''}` : null)
  const on = renderReply(t, parseMarkdown('See [the renderer](hooks/render.ts#L42) and [`render.ts`](hooks/render.ts).'), p, { columns: 100, marks: false, fileLink })
  expect(all(on, 'Link').map(l => l.props.href)).toEqual(['file:///repo/hooks/render.ts#L42', 'file:///repo/hooks/render.ts'])
  expect(text(on)).toContain('See the renderer and render.ts.')
  // with no file links the label still draws, as a path, and is no Link
  const off = renderReply(t, parseMarkdown('See [the renderer](hooks/render.ts#L42).'), p, { columns: 100, marks: false })
  expect(all(off, 'Link').length).toBe(0)
  expect(all(off, 'Text').some(n => n.props.color === p.path && text(n as unknown as RenderNode) === 'the renderer')).toBe(true)
})
