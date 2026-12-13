import { expect, test } from 'claude-code/testing'

import { inlineText, parseInline } from '../hooks/markdown'

test('a lone ** or __ stays as typed', async () => {
  for (const s of ['x ** 2', 'match **/*.ts files', 'a**b', 'use a __ here', '**bold so far']) {
    const out = parseInline(s)
    expect(inlineText(out)).toBe(s)
    expect(out.every(n => n.kind === 'text')).toBe(true)
  }
})

test('a spaced ** opens nothing, and a later pair is still bold', async () => {
  expect(parseInline('x ** 2 and **bold**')).toEqual([
    { kind: 'text', text: 'x ** 2 and ' },
    { kind: 'bold', children: [{ kind: 'text', text: 'bold' }] },
  ])
})

test('bold inside italic keeps both', async () => {
  expect(parseInline('*Note: use **only** this*')).toEqual([
    {
      kind: 'italic',
      children: [
        { kind: 'text', text: 'Note: use ' },
        { kind: 'bold', children: [{ kind: 'text', text: 'only' }] },
        { kind: 'text', text: ' this' },
      ],
    },
  ])
})

test('bold with a nested italic at its end still closes on the last two stars', async () => {
  expect(parseInline('**bold *nested***')).toEqual([
    { kind: 'bold', children: [{ kind: 'text', text: 'bold ' }, { kind: 'italic', children: [{ kind: 'text', text: 'nested' }] }] },
  ])
})
