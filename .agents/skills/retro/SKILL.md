---
name: retro
description: Look back over a coding session, find the moments the agent struggled, and propose fixes to this repo's checks, pointers and review standards so the next session goes better. Proposes only; changes nothing until the user picks a candidate. Run by the user with /retro after a session that was harder than it should have been.
disable-model-invocation: true
---

# Retro

Improve the environment, not the code. For each moment the session went badly,
ask what in the repo let it happen, and propose the check, pointer or standard
that prevents it next time.

## Input

The current session, unless the user names another one. Claude Code keeps
session logs as JSONL under `~/.claude/projects/`, in a folder named after the
working directory with `/` replaced by `-`. Read a named log in parts; it is
long.

## 1. Collect the struggles

Go through the session in order and list every moment like these, each with
its evidence (the tool call, the error, the user's words):

- A file or fact took many tool calls to find.
- A mistake was caught late: by `pnpm verify`, by CI, by review, by the user.
- The user corrected the agent, or repeated an instruction.
- A command failed more than once for the same reason.
- A tool call returned far more than was needed, or took minutes.
- The agent needed information it could not reach and guessed instead.
- A steering file said something that was wrong, stale or ignored.

No evidence, no candidate. A smooth session yields an empty list; say so and
stop.

## 2. Classify, then place

First ask whether a tool could have failed on it. A mechanical violation gets a
check, because a check can fail and a sentence cannot. Only a real judgement
call becomes prose.

| What went wrong | Fix | Where it lands |
|---|---|---|
| A code shape a parser can see (banned import, naming, file location) | A lint rule with fixtures | The rule in `tooling/oxlint/rules/`, registered in `tooling/oxlint/plugin.js`, with a bad/good pair in `tooling/oxlint/fixtures/` listed in `tooling/oxlint/fixtures.json`. Enable it in `oxlint.config.ts`, or in `tooling/ratchet/oxlint.json` if legacy code breaks it |
| A pattern visible on one line | A ratchet metric | `METRICS` in `tooling/ratchet/check.mts`, then `pnpm check:ratchet --seed <metric>` to record today's counts |
| Two files that must agree (a registry and its docs, a proto and a map) | A check script | `scripts/check-<name>.mts`, as a `check:<name>` script in the root `package.json`. Add it to the `verify` chain there and as its own step in `.github/workflows/check.yml`; CI does not call `verify` |
| Behaviour only a run shows | A test | The package's own suite |
| A judgement call the reviewer missed | A review standard | `REVIEW.md` |
| A file or fact was slow to find | A one-line pointer | The nearest nested `AGENTS.md`, or a file the agent had already read on the way |
| Information was out of reach | Wider access | A script under `scripts/`, a log written to a file, read-only access to a service |
| A tool call cost too much for what it returned | A narrower command | A script under `scripts/`, or a note on the cheaper call in the nearest `AGENTS.md` |
| A steering line was stale, wrong or changed nothing | Delete it | Where it stands |

Rules for placing:

- **Root `AGENTS.md` is the last resort.** It loads into every session. A new
  rule goes to a check, to `REVIEW.md` or to a nested `AGENTS.md` first.
- **Look for the existing check before proposing one.** If a rule in
  `tooling/oxlint/rules/` or a `check:*` script already covers the mistake,
  the finding is why it did not fire or was not run.
- **Never propose raising a ratchet baseline** or adding a suppression.
  Seeding a new metric with `--seed` is not raising one. A lint rule enabled
  in `tooling/ratchet/oxlint.json` also needs its `METRICS` entry and a seed.
- **Prefer deleting and moving over adding.** A candidate that removes a line
  ranks above one that adds a line, at equal severity.
- **One session is one data point.** Mark a candidate "seen once" when it is,
  and do not propose a blocking check on that alone unless the mistake was
  costly.

## 3. Report

List the candidates, most severe first. For each:

- **What happened** — the moment, with its evidence.
- **What let it happen** — the gap in the repo.
- **Fix** — the change, concrete enough to judge: the rule's name and what it
  matches, or the exact line to add, move or delete.
- **Lands in** — the file.
- **Cost** — what it adds to every later session or CI run, and what it could
  wrongly block.

Then stop. Edit nothing until the user picks.

## 4. Apply what was picked

Make the change the way the repo makes any other. A new lint rule ships with
its fixtures, and is seeded in the ratchet if legacy code breaks it. Try a new
check against the whole repo before it joins `verify` and CI. Finish with
`pnpm verify`.
