import { expect, test } from 'claude-code/testing'

import { highlight, highlightLine } from '../hooks/highlight'
import { parseInline } from '../hooks/markdown'

const kinds = (source: string, lang: string) => highlight(source, lang).map(line => line.map(s => s.kind))
const comments = (source: string, lang: string) => highlight(source, lang).flat().filter(s => s.kind === 'comment').map(s => s.text)

test('an address is not a comment in CSS, SCSS, HTML or YAML; a comment still is', async () => {
  for (const lang of ['css', 'scss', 'less']) expect(comments('a { background: url(https://x.dev/a.png); }', lang)).toEqual([])
  expect(comments('a { color: red; /* why */ }', 'css')).toEqual(['/* why */'])
  expect(comments('$a: 1; // why', 'scss')).toEqual(['// why'])
  expect(comments('<p>https://x.dev/a</p>', 'html')).toEqual([])
  expect(comments('url: https://x.dev/a#frag # why', 'yaml')).toEqual(['# why'])
  expect(comments('# top', 'yaml')).toEqual(['# top'])
  // the languages beside them read as they did
  expect(comments('x = 1 // why', 'ts')).toEqual(['// why'])
  expect(comments('x = 1# why', 'py')).toEqual(['# why'])
})

test('a Python docstring is a string to its closing quotes, over lines or on one', async () => {
  expect(kinds('"""Return the list\nfor each class in it\n"""\nreturn 1', 'py')).toEqual([['str'], ['str'], ['str'], ['kw', 'plain', 'num']])
  expect(kinds("'''one line''' if x", 'python')[0]![0]).toBe('str')
  expect(highlight('"""a""" + b', 'py')[0]!.map(s => s.text)).toEqual(['"""a"""', ' + b'])
})

test('a diff line follows no docstring: its hunk may open inside one', async () => {
  const state = { inBlock: false }
  highlightLine('    end of the docstring """', 'py', state)
  expect(highlightLine('return 1', 'py', state)[0]).toEqual({ text: 'return', kind: 'kw' })
})

test('a paragraph of unclosed stars parses in time, and stays as typed', async () => {
  // cubic before 0.26.9: this one took 25 seconds
  const text = '*a **b '.repeat(2000)
  const t0 = Date.now()
  expect(parseInline(text)).toEqual([{ kind: 'text', text }])
  expect(Date.now() - t0).toBeLessThan(3000)
})
