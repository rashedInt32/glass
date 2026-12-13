import { expect, test } from 'claude-code/testing'

import { inlineText, parseMarkdown } from '../hooks/markdown'
import { typeset, typesetText } from '../hooks/typeset'

const cp = (n: number) => String.fromCodePoint(n)
const [LDQ, RDQ, LSQ, RSQ, DOTS, RARR, LARR] = [0x201c, 0x201d, 0x2018, 0x2019, 0x2026, 0x2192, 0x2190].map(cp)

test('prose takes curly quotes, an apostrophe, an ellipsis and arrows', async () => {
  expect(typesetText('He said "it\'s done" and the build went from 12s -> 4s... really.')).toBe(`He said ${LDQ}it${RSQ}s done${RDQ} and the build went from 12s ${RARR} 4s${DOTS} really.`)
  expect(typesetText("a 'quoted' word (\"and this\") <- here")).toBe(`a ${LSQ}quoted${RSQ} word (${LDQ}and this${RDQ}) ${LARR} here`)
})

test('what reads as code stays as typed', async () => {
  for (const s of ['x="y"', '{"a": 1}', 'fn(...args)', 'a...b', 'src/.../x.ts', 'p->next', 'a 5" disk and a 6" one', '2026-12-13', "'unclosed", '"unclosed']) expect(typesetText(s)).toBe(s)
})

test('code spans, fences, links and commands in prose are never typeset', async () => {
  const md = 'Say "hi" then `echo "hi"`, see [the "docs"](https://example.com/a), or run git commit -m "fix it" now.\n\n```sh\necho "hi" -> out...\n```'
  const out = typeset(parseMarkdown(md))
  const para = out[0]!
  if (para.kind !== 'paragraph') throw new Error('not a paragraph')
  const plain = inlineText(para.inlines)
  expect(plain).toContain(`Say ${LDQ}hi${RDQ} then echo "hi"`)
  expect(plain).toContain('the "docs"')
  expect(plain).toContain('git commit -m "fix it" now.')
  expect(out[1]).toEqual({ kind: 'code', lang: 'sh', source: 'echo "hi" -> out...' })
})

test('every block that holds prose is typeset: headings, lists, quotes, tables, cards', async () => {
  const md = '## The "plan"\n\n- an "item"\n  - a "child"\n\n> a "quote"\n\n| a | b |\n| --- | --- |\n| "cell" | 1 |\n\n**Bottom line**\nVerified: it "works"'
  const flat = JSON.stringify(typeset(parseMarkdown(md)))
  for (const w of ['plan', 'item', 'child', 'quote', 'cell', 'works']) expect(flat).toContain(`${LDQ}${w}${RDQ}`)
})

test('mounted: a reply is typeset by default', async $ => {
  const ui = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'AssistantMessage', props: { text: 'He said "done" here.', isFirstOfReply: true } })
  expect(await ui.find({ type: 'Text', text: new RegExp(`${LDQ}done${RDQ}`) })).toBeDefined()
  await ui.unmount()
})

test('mounted: typography off keeps the reply as typed', { options: { typography: false } }, async $ => {
  const ui = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'AssistantMessage', props: { text: 'He said "done" here.', isFirstOfReply: true } })
  expect(await ui.find({ type: 'Text', text: /"done"/ })).toBeDefined()
  await ui.unmount()
})
