import { expect, test } from 'claude-code/testing'

import { inlineText, parseMarkdown } from '../hooks/markdown'

const kinds = (md: string) => parseMarkdown(md).map(b => (b.kind === 'quote' ? `quote(${b.blocks.map(x => x.kind).join(',')})` : b.kind))

test('a heading, a list or a fence right under a quote is not in the quote', async () => {
  expect(kinds('> Note: quoted\n## Next section')).toEqual(['quote(paragraph)', 'heading'])
  expect(kinds('> Note: quoted\n- item')).toEqual(['quote(paragraph)', 'list'])
  expect(kinds('> Note: quoted\n```\ncode\n```')).toEqual(['quote(paragraph)', 'code'])
})

test('plain text right under a quote still continues its paragraph', async () => {
  const blocks = parseMarkdown('> first line\nsecond line')
  expect(blocks.length).toBe(1)
  const q = blocks[0]!
  expect(q.kind === 'quote' && q.blocks[0]!.kind === 'paragraph' ? inlineText(q.blocks[0]!.inlines) : '').toBe('first line\nsecond line')
})

test('quoted blocks stay in the quote', async () => {
  expect(kinds('> ## Title\n> - item')).toEqual(['quote(heading,list)'])
})
