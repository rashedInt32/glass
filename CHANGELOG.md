# Changelog

What changed in each glass release, newest first. Releases before 0.26.0
are in the git log: each one is a commit titled `<version>: <summary>`.
`SPEC.md` holds the full contract.

## 0.26.9 (2026-12-24)

### Fixed

- `/storage clean` never offers a session that is open in another
  terminal, however long it sat idle. It looks again after the dialog and
  keeps any session opened or written to since, and any CLI version now
  in use.
- `/storage clean` counts only what it removed. It said `Cleared` even
  when the removal failed.
- `/storage` and `/glass-theme` follow `CLAUDE_CONFIG_DIR`.
- A refused tool call counts as failed. Its dot drew green.
- An option change that is refused leaves glass as it was.
- A prompt past 10,000 characters draws whole, up to 80,000. A long raw
  HTML block and a table too wide to draw keep their end.
- A paragraph with many unclosed stars parses at once. 8 KB of them held
  the reply for three seconds.
- An address in CSS, SCSS, HTML or YAML code (`url(https://x)`,
  `https://x/#a`) no longer turns the rest of its line into a comment, and
  a Python docstring stays one color past its first line.

## 0.26.8 (2026-12-23)

### Fixed

- A table keeps its columns when a cell holds a hidden character. Claude
  Code 2.1.353 draws a character nobody can see, such as a zero-width
  space, as its code (`<U+200B>`), inside glass's rows too. Glass still
  counted it as nothing, so that column ruled too narrow and every column
  after it shifted. The ruler now counts the code where the engine draws
  one, and leaves a joiner, selector or word break alone where the engine
  does: in an emoji, in Arabic, Syriac, Indic, Tibetan, Myanmar, Khmer,
  Thai and Lao text, after a Mongolian letter. Checked against about 160
  samples of what 2.1.354 drew. Cuts and diff cards follow the same ruler,
  so an emoji near a cut stays whole. With
  `CLAUDE_CODE_SHOW_HIDDEN_CHARACTERS=0`, telemetry or nonessential
  traffic off, or an engine before 2.1.353, nothing changes.

## 0.26.7 (2026-12-17)

### Fixed

- One rule now decides what names a plan, in place of a list of
  wordings. `plan` is the head noun: up to two words before it, and after
  it a title, an aside or a clause such as `if you say go`.
  `Plan (waiting for your go)`, `#123 fix plan`, `Plan, waiting on your
  go` and `Release plan if you say go` drew plain and now take the card.
  `What the fix plan covers` and `How I plan to work` stay plain. Checked
  against 98 plan-like labels from real replies: 28 drew a card, 50 now.
- A reply with two plans draws two cards. `## #123 fix plan` then
  `## #123 test plan` carded only the first.
- The card's title keeps an issue number (`Plan · #123 fix plan`) and
  drops the brackets of an aside (`Plan · waiting for your go`).

## 0.26.6 (2026-12-17)

### Fixed

- A plan under a bold line draws as the plan card. A reply that wrote
  `**Plan for #123 (no code yet)**` over its steps drew plain, since only
  a `#` or `##` heading opened the card. The next bold label, such as
  `**One decision for you**`, closes it.
- `Plan for <title>` names a plan, as a heading or a bold line. The card's
  edge reads `Plan · <title> · N steps`. `Plan for the week` drew plain
  in 0.26.5.

## 0.26.5 (2026-12-16)

### Fixed

- A plan heading with a word or two before `Plan` draws as the plan card.
  `## Task plan` and `## Task plan: <title>` drew as a plain reply.
  `Plan for the week` and `Planning notes` still draw plain.
- A heading that only names the plan leaves no title in the card's top
  edge. A bare `## Plan` read `Plan · Plan · 3 steps`; it now reads
  `Plan · 3 steps`. The title is what follows the colon.

## 0.26.4 (2026-12-13)

### Fixed

- ctrl+o in fullscreen shows every line of a Bash body again, for a call
  in a group that glass opened for a failed call. Since 0.26.1 such a body
  stayed folded there, so nothing short of `/expand` showed its middle.
  It still folds in the normal view, and folds again on the way back.

## 0.26.3 (2026-12-13)

### Fixed

- The dots line puts one space between every mark. The space stood between
  tools alone, so two large dots of the same tool sat touching and read as
  one overlapped shape.

## 0.26.2 (2026-12-13)

### Added

- A plan written in a reply draws as the plan card, with no plan mode and
  no approval. The reply needs a heading of level 1 or 2 that reads `Plan`,
  `Plan: <title>` or `Implementation plan: <title>`. The card holds that
  section and ends at the next heading of the same level or above. Text
  before and after it draws as a reply does.

### Changed

- The step count in the plan card's top edge is the numbered items. A plan
  with none counts its task items. Both together read eight steps and five
  checks as `13 steps`.
- The progress rail sits right above a list's first task item. A numbered
  list followed by a checklist had the rail above the numbered steps.

## 0.26.1 (2026-12-13)

### Changed

- The dots line draws a finished call as one of three dot sizes, `∙ • ●`:
  under a second, under five, longer. A call of 30 seconds or more takes the
  warning color. The block bars of 0.26.0 read badly live: the low ones
  looked like underscores and neighbours merged into one line.

### Fixed

- A group that glass opened for a failed call printed every Bash body
  whole, 37 lines for one `ls`. Its rows now fold as any row does, and the
  failed call keeps its whole error. Known limit: in the fullscreen ctrl+o
  transcript those rows stay folded until `/expand`.

## 0.26.0 (2026-12-13)

The audit release: 28 commits, one a point, `171b3cc..b6c7207`.

### Added

- GitHub alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`,
  `[!CAUTION]`) draw as a card titled by their kind, each in its color.
- A task list with three tasks or more and at least one done opens with a
  progress rail, `━━━━━━━━╌╌╌╌╌╌╌╌  2 of 4`.
- Typeset prose: curly quotes, a real apostrophe, an ellipsis and arrows.
  Code, commands, paths and links stay as typed, and Copy takes the reply
  as Claude wrote it. Off with the `typography` option.
- A finished turn's summary ends with its time, tokens and cost.
- The user rule says how long you were away, from 30 minutes: `· 3h later`.
- A call that ran 30 seconds or longer shows its time in the warning color.
- Numbers in a table column line up on the decimal point.

### Changed

- Prose stops at 100 cells on a wide terminal. Code cards, tables and diff
  cards keep the full width.
- A table cell too wide for its column wraps inside it. Before, the cell
  was cut in the middle.
- A folded Bash body shows two lines, a count, then its last line, so a
  test run's verdict stays in view.
- A heading right under a heading keeps a blank row.
- The band shrinks to 30 cells and the plan card to 24 on a narrow
  terminal. Both held 40 and ran past the right edge under 44 columns.

### Fixed

- A lone `**`, `__` or `~~` stays as typed.
- A Bottom line written as a list keeps its code spans and links.
- A quote ends at the heading, list or fence right under it.
- A heading that ends in `#` keeps it (`## C#`).
- A paragraph indented under a list item stays in the list.
- Link labels are parsed, URLs keep their parentheses, file links open.
- A zero count before an error word (`0 failed`) takes no error color.
- Two prompts with the same text keep one row each.
- A reply keeps the gutter marks it was first drawn with.
- A tool call no longer redraws every finished user row.
- `/storage clean` keeps a worktree that holds ignored files. Only
  `node_modules` and build output are let go, and the check runs again
  right before each removal.
- A long main-screen session keeps every streamed reply. The store held
  the newest 64 messages and older replies redrew blank.
- A hot reload mid-turn keeps the turn's later calls in the tree.
- Wide text at an odd width gets the row its quote bar or card edge missed.

### Tests

- New tests cover the `/storage clean` delete paths and the theme file
  write. `installTheme` moved to `hooks/install.ts` so a test can reach it.
