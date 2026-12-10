---
name: agent-eval
description: Measure whether a piece of agent-facing text (an AGENTS.md, DESIGN.md, a skill) changes what an agent builds, by a blinded with/without comparison, and keep or drop the text by a rule fixed before the first run. Costs real money and hours. Run by the user with /agent-eval.
disable-model-invocation: true
---

# Agent eval

Instruction text is kept when it measurably changes what an agent builds, and
deleted when it does not. The harness in `tooling/agent-eval/` measures that.

## When to run one

An eval costs about $2 and ten minutes per run, and a comparison needs at
least six runs. Run one only when:

- **Someone wants to add or grow an instruction file or a skill.** The text
  earns its place on one task that exercises it.
- **The default model changes.** Run the evals in
  `tooling/agent-eval/evals/` once, if any are there; guidance that helped
  the old model is often dead weight for the new one.
- **The same agent mistake shows up in review again, and no check can catch
  it.** Try the check first: a lint rule, a ratchet metric or a test fixes
  the mistake in every session and costs nothing to keep. An eval is for
  what is left.

Not on a schedule and not in CI: three runs per cell are too noisy to gate
anything.

## Procedure

1. **Write the eval before anything runs.** A file in
   `tooling/agent-eval/evals/`: the question, the conditions (what the
   control removes), the tasks, and the rule (how far the treatment must
   lead). Commit it. This is the pre-registration; the harness hashes it with
   the tasks and probes, and marks any later change as post-hoc.
2. `pnpm agent-eval plan <eval>` builds one history-free snapshot per
   condition and draws the run order at random.
3. `pnpm agent-eval selftest <eval>` runs no agent. It proves each condition's
   session is given exactly its snapshot's text, and that every probe grades
   the reference solutions correctly. Nothing runs until it passes.
4. `pnpm agent-eval run <eval>` does the runs, one at a time by default. It
   can be started again after an interruption.
5. `pnpm agent-eval judge <eval>`, then `pnpm agent-eval score <eval>`. Score
   prints the scorecard, the instruction files no run opened, any leak, and
   KEEP or DROP.
6. **Act on the verdict.** Delete what failed the rule. Turn a mistake that
   recurred across conditions into a check, not into new prose.
7. `pnpm agent-eval clean <eval>`.

If a probe turns out to be wrong after the runs: fix it, add the case to the
task's references, `pnpm agent-eval reprobe <eval>`, and report both results.
The scorecard says POST-HOC; so must you.

## Writing a task

A folder in `tooling/agent-eval/tasks/`; copy an existing one.

- `task.txt` is what a maintainer would actually ask. It names no file, no
  convention and no instruction document.
- `probe.mts` grades behaviour: it runs `pnpm verify` and hidden tests that
  call or render what was built. Never a pattern over the diff. Two of the
  first round's five pattern probes failed correct solutions.
- `references/good.patch` is a solution that must pass every probe.
  `expected.json` lists what the untouched tree passes, and each
  `bad-*.patch` with the probes it must fail.
- `judge.txt` is for what a test cannot see (scope, composition, where the
  logic lives). Keep it to the smaller share of the points.
- Pick a task where a good and a careless solution differ. Both seed tasks
  score near the top in every condition; a new eval deserves a harder one.

## Reading the result

- A lead below the rule's bar means drop, also when the text "feels" useful.
- A file no run opened was not tested; the eval says nothing about it.
- A leak makes the comparison invalid. Fix the cause and run again.
- Three runs per cell decide these files on this kind of task, nothing wider.
