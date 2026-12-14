---
description: Security-review a feature with the reviewer agent. Run it manually after /create when you want a review.
argument-hint: [brief slug or path; defaults to the most recent brief]
---

Run a security review with the **reviewer** subagent.

Target: $ARGUMENTS

Steps:

1. **Find the brief.**
   - A slug was given: use `.claude/briefs/<slug>.md`.
   - A path was given: use it.
   - Nothing was given: use the most recently modified file in
     `.claude/briefs/`, and tell the user which one you picked.
   - No brief exists: tell the reviewer to review the uncommitted changes
     against `docs/PLAN.md` without a brief.

2. **Run the reviewer.** Invoke the **reviewer** subagent with the brief path
   (or the no-brief instruction).

3. **Do not fix anything.** Report to the user:
   - the verdict
   - findings by severity, one line each
   - the path to the report in `.claude/reviews/`

   Then ask whether they want any of the findings fixed. If they do, fixes go
   through `/create` like any other change.
