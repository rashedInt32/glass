import { expect, test } from 'claude-code/testing'

import { inlineText, parseMarkdown } from '../hooks/markdown'

const title = (md: string) => {
  const b = parseMarkdown(md)[0]!
  return b.kind === 'heading' ? inlineText(b.inlines) : null
}

test('a heading that ends in # keeps it', async () => {
  expect(title('## Why C#')).toBe('Why C#')
  expect(title('# F#')).toBe('F#')
})

test('a closing run of # after a space is still dropped', async () => {
  expect(title('## Title ##')).toBe('Title')
  expect(title('# Title #')).toBe('Title')
})
