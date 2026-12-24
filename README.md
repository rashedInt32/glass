# glass

A desktop-app look for Claude Code's terminal transcript, as a mod. It
draws code and diff cards, a tool tree with a time on every call, commands
and paths in color, aligned tables and a card for the answer's bottom line,
in 13 palettes.

https://github.com/user-attachments/assets/365252bf-4b60-49c3-902b-b8e127592d28

## Install

```
claude plugin marketplace add rashedInt32/glass
claude plugin install glass@glass
```

Restart Claude Code, then pick a palette with `/config` under Glass. It
needs Claude Code 2.1.331 or newer. [Setup notes](#setup-notes) cover older
versions, light terminals and your own background color.

## Palettes

The same turn under each palette: pick one with `/config` under Glass.

<table>
<tr>
<td><strong>tarnish</strong> glass's own. Metals aging: copper for what is happening now, the verdigris it weathers to for what has settled, brass strings, steel paths, tarnished silver for flags. Placed in OKLCH.<br><br><img src="docs/shots/tarnish.png" alt="the demo turn under the tarnish palette"></td>
</tr>
<tr>
<td><strong>overprint</strong> glass's own. Risograph inks on black paper: fluorescent pink, aqua, yellow, orange, violet; the card tints are an ink overprinted on black. Loud by design.<br><br><img src="docs/shots/overprint.png" alt="the demo turn under the overprint palette"></td>
</tr>
<tr>
<td><strong>ironbow</strong> glass's own. The thermal camera gradient, heat for activity: yellow verb, orange builtins, magenta flags, violet strings, cold-blue paths; done is cold, so the dots are blue.<br><br><img src="docs/shots/ironbow.png" alt="the demo turn under the ironbow palette"></td>
</tr>
<tr>
<td><strong>lagoon</strong> glass's own. Daylight shallows: turquoise lead, sky, hibiscus flags, sun-yellow strings, sand paths, white-sand text. The bright one.<br><br><img src="docs/shots/lagoon.png" alt="the demo turn under the lagoon palette"></td>
</tr>
<tr>
<td><strong>iris</strong> glass's own. The flower: indigo petals lead, leaf-underside teal, honey strings, orchid flags, sky paths; the neutrals carry an indigo cast.<br><br><img src="docs/shots/iris.png" alt="the demo turn under the iris palette"></td>
</tr>
<tr>
<td><strong>tangerine</strong> glass's own. A warm lead on water's cool set: tangerine verb and tool names, water's cyan band and builtins, crimson's pink for your row and flags, lemon strings, periwinkle paths.<br><br><img src="docs/shots/tangerine.png" alt="the demo turn under the tangerine palette"></td>
</tr>
<tr>
<td><strong>prism</strong> glass's own. A starship prompt's rainbow, each color in its segment's role: coral for you, orange paths, steel-cyan strings with coral JSON keys, emerald builtins, a blue verb, purple for Claude and the prompt box; neon green done, red failed.<br><br><img src="docs/shots/prism.png" alt="the demo turn under the prism palette"></td>
</tr>
<tr>
<td><strong>prism-light</strong> glass's own, for a light terminal. prism by role on GitHub Light: each neon and pastel taken down along its own hue to 4.5:1, the yellow as a dark gold.<br><br><img src="docs/shots/prism-light.png" alt="the demo turn under the prism-light palette"></td>
</tr>
<tr>
<td><strong>tangerine-light</strong> glass's own, for a light terminal. tangerine by role on GitHub Light: orange verb, cyan band, pink for you, the lemon strings as a dark gold.<br><br><img src="docs/shots/tangerine-light.png" alt="the demo turn under the tangerine-light palette"></td>
</tr>
<tr>
<td><strong>tidepool</strong> (default) my nvim theme, mapped by role.<br><br><img src="docs/shots/tidepool.png" alt="the demo turn under the tidepool palette"></td>
</tr>
<tr>
<td><strong>water</strong> Empryo's own proxysoul-water tokens.<br><br><img src="docs/shots/water.png" alt="the demo turn under the water palette"></td>
</tr>
<tr>
<td><strong>crimson</strong> Empryo's crimson world, "the heart", from empryo.com's CSS.<br><br><img src="docs/shots/crimson.png" alt="the demo turn under the crimson palette"></td>
</tr>
<tr>
<td><strong>codex</strong> One Dark.<br><br><img src="docs/shots/codex.png" alt="the demo turn under the codex palette"></td>
</tr>
</table>

## What it draws

- **Commands in color.** Inside backticks and in plain prose: command,
  subcommand, flag, string, path, operator, number, variable, each in its
  own color. In prose a command paints only with evidence (`git push
  --follow-tags` paints, `make sure the build passes` does not).
- **Paths and links anywhere.** `src/main.rs:42:7` with its line number in
  the number color, `README.md`, `.gitignore`, `~/.config/app.toml`. URLs
  underlined; `https` links are real OSC 8 links. In fullscreen, a click
  on a file path in a reply or a tool row opens it in Claude's file viewer
  at its line.
- **A Bottom line card.** A reply opening with `**Bottom line**` (or
  `**Bottom line:**`) and
  `Verified:` / `Issue:` / `Fix:` rows becomes a tinted card with a thin
  bar and colored labels. Forms while streaming, never flickers.
- **Gutter marks.** A `▎` beside any paragraph that asks something of you:
  a question, an instruction, a risk, or a thing Claude did not do. Off for
  turns whose prompt asked for writing.
- **Private notes.** A paragraph opening with `Private` or `Privately`
  draws italic and quiet.
- **Code cards.** Fences on a tinted card sized to the code, a quiet
  language header, a line count and gutter past eight lines. glass's own
  highlighter does the coloring, in the palette's code keys; a shell fence
  takes the same colors as a command in prose.
- **Diff cards.** An Edit, Write or file-changing Bash result as a rounded
  card with the file in its top border, `╭─ SPEC.md +1 -1 ───╮`: one
  number column, `+` and `-` rows on a quiet tint, one context line each
  side, the code painted the same way, the frame on the tree trunk.
- **Plan cards.** A plan you approve in plan mode as a rounded card,
  `╭─ Plan · Alpha in hex colours · 4 steps ───╮`: its title and step count
  in the top border, the plan's file at the right, the plan drawn as a
  reply is. A plan Claude writes in a reply under a `# Plan: <title>`
  or `## Task plan` heading, or a bold `**Plan (waiting for your go)**`
  line, gets the same card, with no plan mode. A label that talks about a
  plan (`What changed in the plan`) stays plain.
- **Pictures inline.** A screenshot an MCP tool returns (chrome-devtools
  `take_screenshot`, a Figma screenshot) draws on the trunk under its row,
  so you see what Claude saw; so does an image file Claude reads, one per
  run of reads (the last; `/expand` shows them all), never one you named in
  your own prompt. JPEG, WebP and GIF are converted to PNG with macOS
  `sips`. Ghostty or kitty, plain or inside [sluice](https://github.com/rashedInt32/sluice).
  Inside tmux the row keeps its text, unless `CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1`
  says the pictures reach the terminal. Off by default, since a devtools
  run takes a screenshot each step: turn it on with
  `/config glass.screenshots=true`, or under Glass in `/config`.
- **Headings, lists, quotes, tables.** Bold colored headings with no rules,
  `•` `◦` `☐` `☑` markers, a quote bar, borderless tables with aligned
  columns, right-aligned numbers and decimals lined up on the point. A
  cell too wide for its column wraps inside it. A task list with work done
  opens with a progress rail, `━━━━━━━━╌╌╌╌╌╌╌╌  2 of 4`.
- **Alerts.** GitHub's `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`
  and `[!CAUTION]` draw as a card titled by their kind, each in its color.
- **Typeset prose.** Curly quotes, a real apostrophe, `…` and `→` in prose;
  code, commands, paths and links stay as typed, and Copy takes the reply
  as Claude wrote it. Lines stop at 100 cells on a wide terminal. Off with
  the `typography` option under Glass in `/config`.
- **Turn headers.** `◆ You · 1:11 PM ────` as one titled rule over your
  prompt, then `◉ Claude · 1:14 PM` once the turn starts, with a dots line
  under it: one mark per tool call, evenly spaced, green, a red `✗` for a
  failure, hollow while running, then `Bash ×3 · Read ×2`. A finished call
  is a dot as large as its time, `∙ • ●`, so the slow call stands out.
  Once done the line reads `5 actions · 2 edits · 1 failed · 2m 26s · 185k
  tokens · $0.58`. A prompt sent after a break says so: `◆ You · 9:02 AM ·
  3h later ────`. `/fold` tucks finished
  trees away and `/unfold` opens them.
- **A tool tree.** While a turn runs, every call is one row: `├─ ✓ Bash
  git status · 3 lines` with its wall time at the right, `○` while it
  runs, `✗` in red when it fails. A Bash command keeps its colors once
  done; other arguments step down to a quiet color, and paths draw
  relative to the project. Rows light under the
  pointer. The engine's folded runs name what they read: `├─ ▸ Read ×2
  SPEC.md · render.ts`. Bash output is painted: two lines, a count, then the last line, so a
  test run's verdict stays in view. A call of 30 seconds or more shows its
  time in the warning color.
  A finished agent is one row.
- **Background band.** While subagents run, a rounded frame above the
  prompt lists them with a face, model and effort, current tool, tokens
  and the file they last touched, five at a time. The chevron folds it to
  one strip of faces. A `view` at the end of each row opens that agent's
  transcript in the main view (Claude Code 2.1.300 or newer); the row in
  view reads `back`. Claude Code's own agent list under the prompt hides
  the agents the band lists, so no agent shows twice.
- **Event rows.** A background task's notification draws as one tree row
  with its duration; a message from another agent draws as one muted row.
- **Summary rows.** A compaction summary ends on a quiet `· summary` mark,
  as the engine's own does.
- **Server tool rows.** A tool the API ran inside the request (the advisor)
  has no tool call of its own; glass draws it after the reply as a quiet
  tree row with its duration.
- **Themes.** The diff card and the mode word under the prompt take the
  active theme's own slots, so they match the engine's panels under any
  theme. `/glass-theme` writes a theme built from the current palette to
  `~/.claude/themes/glass-<palette>.json`; pick it in `/theme` (the
  engine lets a plugin select only its built-in themes). Then the prompt
  box, mode words, permission prompts and diff panels take the palette
  too. Switching the palette while a glass theme is active rewrites the
  file. Your own theme files are never touched.
- **Notifications.** A native notification when a background agent
  finishes after its turn ended, or a turn ends with failed calls. The
  engine already notifies when a turn finishes, so glass does not. Off
  with the `notify` option under Glass in `/config`.
- **Fold and Copy.** A chevron at the right of the dots line folds that
  turn's tree; `⧉ Copy` takes the finished answer to the clipboard.
  `/fold` and `/unfold` do the same from the keyboard. Fullscreen layout
  only: the main screen turns no mouse mode on, so there is nothing to
  click.
- **Storage.** `/storage` shows how much disk Claude Code uses: transcripts
  by project, CLI versions, plugins, file history and worktrees.
  `/storage clean` offers to clear closed sessions idle 30+ days, CLI versions
  no running session uses, and clean worktrees under `.claude/worktrees`
  that sit on a branch and no live session holds. A worktree holding a
  file git ignores (local settings, a database) is never offered; only
  `node_modules` and build output are let go. It deletes
  only what you tick. `/storage clean 14` counts sessions idle 14+ days.
  A cleared session is gone from `/resume`. A cleared worktree keeps its
  branch.

Every width is measured the way the engine measures cells, so emoji and
CJK in tables stay aligned.

## Setup notes

Claude Code 2.1.323 to 2.1.330 reads the version range in `plugin.json`
and installs glass 0.21.1, the last release that fits it. Claude Code older
than 2.1.323 does not read the range.

On Claude Code's main screen (tmux by default, or
`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`), a reply streams into a live box
above the prompt and lands in the transcript once, finished, in glass's
style. That keeps the terminal's own scrollback, smooth scrolling included,
free of the second copy Claude Code otherwise prints of a reply. There the
dots line moves from under `◉ Claude` to the end of the turn, under the
reply, and draws once when the turn ends: Claude Code reprints the whole
turn when a row that has scrolled off changes. On the fullscreen layout
(`CLAUDE_CODE_NO_FLICKER=1`) a reply streams in place as usual and the dots
line stays under `◉ Claude`.

The palettes under Glass in `/config` are `tidepool`
(default), `tarnish`, `overprint`, `ironbow`, `lagoon`, `iris`, `tangerine` and `prism` (glass's own), `prism-light` and `tangerine-light` (glass's own, for a light terminal), `water` (Empryo's own proxysoul-water tokens), `crimson` (Empryo's crimson
world, "the heart", from empryo.com's own CSS) or `codex`.
Every palette but the two `-light` ones assumes a dark terminal. The light
pair is drawn for GitHub Light (`#ffffff`) and keeps 4.5:1 text on One
Light, Solarized Light and Catppuccin Latte too; on Latte the card tint
reads as the ground. Run `/glass-theme` after picking one so the engine's
own panels take a light base.

The card tints are tuned for a night-owl navy. On another background, set
yours once: `/config glass.ground=#0b1029`, or Terminal background under
Glass in `/config`. The card, user row, hover and diff row tints are then
dimmed or brightened together to sit one step off your own color, and
every hue stays as it is.

To try it from a clone without installing:

```
claude --plugin-dir /path/to/glass
```

## Design

`SPEC.md` is the contract: every element, its exact tree and colors, and
the directions that were tried and rejected, with reasons. Settled through
a design panel and an investigation against how Claude Desktop, the Codex
app and T3 Code render chat.

The `tidepool` palette maps a neovim theme of the same name by role:
strings olive, numbers and inline code pine, commands iris, builtins foam,
paths gold, links mint.

## Development

```
claude plugin validate .
npx -p typescript tsc -p .   # after the engine has laid .claude-plugin/types
claude plugin test .         # tests/*.test.ts, run in the engine's own sandbox
LC_ALL=C grep -rn '[^ -~]' hooks/   # must print nothing
```

`scripts/check.sh` runs all four and checks that both manifests carry
the same version. `scripts/demo-dump.sh before|after` writes the text
dumps `DEMO.md` compares, from `tests/demo.test.ts`. `bun scripts/show.ts`
paints the fixtures before and after in the terminal, and `bun
scripts/readme-shots.ts` shoots the palette screenshots above with
headless Chrome; both draw through `scripts/paint.ts`. CI runs it on every push and pull request, without tsc:
the types only exist once the engine has loaded the plugin.
`scripts/plain-ghostty.sh` opens a Ghostty window outside tmux running
Claude with this checkout (the installed glass off), to see screenshots as
plain Ghostty draws them; `GLASS_DEBUG=<file>` adds a debug log.

Every non-ASCII glyph is built from a code point in `hooks/glyphs.ts`.
Literals outside ASCII are forbidden in `hooks/`: the tool path that
writes files has dropped private-use glyphs before.

## License

MIT
