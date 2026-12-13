import { expect, test } from 'claude-code/testing'

import { paintLine } from '../hooks/output'

const colored = (line: string) => paintLine(line).filter(s => s.color).map(s => `${s.text}:${s.color}`)

test('a zero count before an error or warning word is no alarm', async () => {
  expect(colored('214 pass  0 fail')).toEqual(['214:num', 'pass:ok', '0:num'])
  expect(colored('14 passed, 0 failed')).toEqual(['14:num', 'passed:ok', '0:num'])
  expect(colored('3 errors, 0 warnings')).toEqual(['3:num', 'errors:err', '0:num'])
  expect(colored('no errors found')).toEqual([])
  expect(colored('errors: 0, warnings: 0')).toEqual(['0:num', '0:num'])
})

test('a real failure still paints', async () => {
  expect(colored('2 failed, 10 passed')).toEqual(['2:num', 'failed:err', '10:num', 'passed:ok'])
  expect(colored('error: no such file')).toEqual(['error:err'])
  expect(colored('errors: 3')).toEqual(['errors:err', '3:num'])
  expect(colored('10 warnings')).toEqual(['10:num', 'warnings:warn'])
})
