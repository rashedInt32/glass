import { expect, test } from 'claude-code/testing'

import { parseMarkdown } from '../hooks/markdown'

const PLAIN = '**Bottom line**\nVerified: ran `bun test` twice\nIssue: see [#42](https://example.com/42)\nFix: escape `a*b*c` in `render.ts`'
const rows = (md: string) => {
  const b = parseMarkdown(md)[0]!
  return b.kind === 'callout' ? b.rows : null
}

test('a Bottom line written as a list keeps its code spans and links', async () => {
  const list = '**Bottom line**\n- Verified: ran `bun test` twice\n- Issue: see [#42](https://example.com/42)\n- Fix: escape `a*b*c` in `render.ts`'
  expect(rows(list)).toEqual(rows(PLAIN))
  expect(rows(list)![2]!.inlines).toContainEqual({ kind: 'code', text: 'a*b*c' })
})

test('a bold label in a list row is the label, not text', async () => {
  const list = '**Bottom line**\n- **Verified:** ran `bun test` twice\n- **Issue**: see [#42](https://example.com/42)\n- **Fix:** escape `a*b*c` in `render.ts`'
  expect(rows(list)).toEqual(rows(PLAIN))
})

test('a list row with no label keeps a blank label and its inlines', async () => {
  expect(rows('**Bottom line**\n- just `this`')).toEqual([{ label: '', inlines: [{ kind: 'text', text: 'just ' }, { kind: 'code', text: 'this' }] }])
})
