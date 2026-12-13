import { expect, test } from 'claude-code/testing'

const listing = Array.from({ length: 37 }, (_, i) => `file-${i + 1}.test.ts`).join('\n') + '\n'
const ls = (id: string, isExpanded: boolean) => ({
  tool_use_id: id, tool: 'Bash', input: { command: 'ls tests' }, isRunning: false, isErrored: false, isInterrupted: false, isExpanded,
  output: { stdout: listing, stderr: '' },
})
const failedCat = (id: string) => ({
  tool_use_id: id, tool: 'Bash', input: { command: 'cat missing.ts' }, isRunning: false, isErrored: true, isInterrupted: false,
  output: 'Exit code 1\ncat: missing.ts: No such file or directory\nline three\nline four\nline five',
})

// live 2026-12-13: a failed `cat` opened its group, the engine then drew
// each row of it as expanded, and `ls tests` printed all 37 lines
test('mounted: in a group glass opened for a failure, a Bash body folds as any row does', async $ => {
  const group = await $.ui.mount({
    plugin: 'glass', surface: 'terminal', component: 'ToolGroup',
    props: { calls: [failedCat('toolu_g1'), ls('toolu_g2', false)], isActive: false, isExpanded: false },
  })
  const row = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'ToolUse', props: ls('toolu_g2', true) })
  expect(await row.find({ type: 'Text', text: /\+34 lines/ })).toBeDefined()
  expect(await row.find({ type: 'Text', text: /^file-37\.test\.ts$/ })).toBeDefined()
  expect(await row.find({ type: 'Text', text: /^file-20\.test\.ts$/ })).toBeUndefined()
  await row.unmount()
  await group.unmount()
})

test('mounted: the failed call of that group keeps its whole error', async $ => {
  const group = await $.ui.mount({
    plugin: 'glass', surface: 'terminal', component: 'ToolGroup',
    props: { calls: [failedCat('toolu_g3'), ls('toolu_g4', false)], isActive: false, isExpanded: false },
  })
  const row = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'ToolUse', props: { ...failedCat('toolu_g3'), isExpanded: true } })
  expect(await row.find({ type: 'Text', text: /\+\d+ lines?/ })).toBeUndefined()
  expect(await row.find({ type: 'Text', text: /line four/ })).toBeDefined()
  await row.unmount()
  await group.unmount()
})

test('mounted: a group the view itself expands (ctrl+o, --verbose) still draws every line', async $ => {
  const opened = await $.ui.mount({
    plugin: 'glass', surface: 'terminal', component: 'ToolGroup',
    props: { calls: [failedCat('toolu_g5'), ls('toolu_g6', false)], isActive: false, isExpanded: false },
  })
  await opened.unmount()
  const byView = await $.ui.mount({
    plugin: 'glass', surface: 'terminal', component: 'ToolGroup',
    props: { calls: [failedCat('toolu_g5'), ls('toolu_g6', true)], isActive: false, isExpanded: true },
  })
  const row = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'ToolUse', props: ls('toolu_g6', true) })
  expect(await row.find({ type: 'Text', text: /\+\d+ lines?/ })).toBeUndefined()
  expect(await row.find({ type: 'Text', text: /^file-20\.test\.ts$/ })).toBeDefined()
  await row.unmount()
  await byView.unmount()
})

test('mounted: an expanded row that was never in a group draws every line', async $ => {
  const row = await $.ui.mount({ plugin: 'glass', surface: 'terminal', component: 'ToolUse', props: ls('toolu_g7', true) })
  expect(await row.find({ type: 'Text', text: /\+\d+ lines?/ })).toBeUndefined()
  await row.unmount()
})
