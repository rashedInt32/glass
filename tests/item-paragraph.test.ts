import { expect, test } from 'claude-code/testing'

import { inlineText, parseMarkdown } from '../hooks/markdown'

test('a paragraph indented under a numbered item stays in the list', async () => {
  const blocks = parseMarkdown('1. **Step one**\n\n   Explanation here,\n   on two lines.\n\n2. **Step two**')
  expect(blocks.map(b => b.kind)).toEqual(['list'])
  const list = blocks[0]!
  if (list.kind !== 'list') throw new Error('not a list')
  expect(list.items.map(it => it.marker)).toEqual(['1.', '2.'])
  const under = list.items[0]!.blocks ?? []
  expect(under.map(b => b.kind)).toEqual(['paragraph'])
  expect(under[0]!.kind === 'paragraph' ? inlineText(under[0]!.inlines) : '').toBe('Explanation here,\non two lines.')
  expect(list.items[1]!.blocks).toBeUndefined()
})

test('a paragraph at the margin after a blank line still ends the list', async () => {
  expect(parseMarkdown('- a\n\nplain text').map(b => b.kind)).toEqual(['list', 'paragraph'])
})

test('an indented line with no blank before it still joins the item text', async () => {
  const list = parseMarkdown('- first\n  second')[0]!
  expect(list.kind === 'list' ? inlineText(list.items[0]!.inlines) : '').toBe('first\nsecond')
})
