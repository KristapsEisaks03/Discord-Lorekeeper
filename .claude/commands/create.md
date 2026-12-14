---
description: Build a feature with the creator agent, asking the user about anything not yet decided. Does not run a security review (use /review for that).
argument-hint: <feature description>
---

Build this with the **creator** subagent:

$ARGUMENTS

Do not run the reviewer at any point. The user runs `/review` separately when
they want one.

Steps:

1. **Read the context.** Read `docs/PLAN.md` and the code the task will touch.

2. **Find undecided questions before building.** List the decisions this task
   needs. For each, check whether the request, `docs/PLAN.md` or the existing
   code already settles it. Anything not settled that is one of these is the
   user's call:
   - a new library, service or tool
   - a database table, column or schema change
   - anything users see or type: commands, options, dashboard pages, bot wording
   - behaviour the request and plan don't describe
   - going beyond the task's scope or the current phase
   - doing something differently from `docs/PLAN.md`

   Ask about each one with AskUserQuestion (up to 4 questions per call; put the
   simplest option first and mark it "(Recommended)"). Internal details with one
   obvious answer are not questions; the creator decides and records those.
   If nothing is undecided, say so in one line and continue.

3. **Write the brief.** Choose a short kebab-case slug and write
   `.claude/briefs/<slug>.md` with:
   - `## Original request`: the task above **verbatim**
   - `## Decisions from the user`: each question and the user's answer

4. **Run the creator.** Invoke the **creator** subagent with the full task text
   and tell it to use the brief at `.claude/briefs/<slug>.md`.

5. **Relay its questions.** If the creator ends with a `NEEDS DECISION` block,
   ask the user those questions with AskUserQuestion, append the answers to the
   brief's `## Decisions from the user`, and send them to the same creator
   agent with SendMessage so it continues with its context. Repeat until it
   finishes.

6. **Report to the user:**
   - what was built, in two or three sentences
   - files changed
   - tests and checks run, with results (say plainly if anything failed)
   - the creator's assumptions worth a second look
   - plan items it completes
   - the brief path, and that they can run `/review <slug>` for a security review
