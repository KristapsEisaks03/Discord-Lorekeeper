---
name: pair-feature
description: End-to-end pair-programming workflow: diagnose problem, plan architecture, co-build incrementally, and run QA unit tests. Use when starting a feature, refactor, or bugfix.
---

# Pair-Programming Lifecycle

Follow these 4 phases strictly in order. Do NOT skip ahead without user sign-off.

## Phase 1: Problem & Flow Diagnosis (Read-Only)
- Use `Read`, `Grep`, and `Glob` to trace the existing execution path.
- Summarize: (a) root cause or integration point, (b) current data flow, and (c) 2–3 edge cases or risks.
- Stop and ask: *"Does this match what you're seeing, or should we look elsewhere?"*

## Phase 2: Implementation Plan
- List the exact files to create/modify and the responsibility of each.
- Define function signatures, types, or API contracts—do NOT write full implementations yet.
- Ask how we should split the build (e.g., user writes core logic, Claude scaffolds types/tests, or step-by-step co-coding).

## Phase 3: Incremental Co-Build
- Implement ONLY the approved slice (max ~30 lines per turn).
- Explain how the new block connects to the existing app flow before moving to the next slice.

## Phase 4: QA & Unit Testing
- Once the feature is wired up, delegate to the `reviewer` agent (or switch to QA mode) to:
  1. Audit the `git diff` against Phase 2's plan for scope creep or missed edge cases.
  2. Write and run focused unit tests covering normal inputs, boundary conditions, and failure states.