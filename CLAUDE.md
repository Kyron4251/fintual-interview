# CLAUDE.md — Development rules

Rules for anyone (human or AI assistant) contributing to this repository.

## Language

- All code, comments, identifiers, commit messages, PR descriptions and documentation are written in **English**.

## Stack

- Node.js + TypeScript (`strict` mode).
- Vitest for tests.
- No runtime dependencies. Dev dependencies only (TypeScript, Vitest, tooling).

## Workflow: spec-driven development

- `SPEC.md` is the single source of truth. Nothing is implemented unless it is described in the spec **and approved by the project owner**.
- The spec is built in stages: (1) skeleton/architecture, (2) classes & types, (3) methods, (4) tests, (5) implementation.
- Every design decision (especially conceptual ones: domain model, classes, types, method signatures, rounding rules) is proposed first, reviewed by the owner, and recorded in `SPEC.md` → "Decision log" before it is coded.
- If something not covered by the spec comes up during implementation, stop and propose a spec change. Do not decide silently.

## Git

- Never commit directly to `main`.
- Work on branches named `feature/<short-kebab-description>` (e.g. `feature/project-skeleton`).
- Open a Pull Request to `main` only once the owner has approved the work on that branch.
- Small, focused commits with descriptive messages.

## Domain conventions

- **Money is always an integer number of cents** (`Cents` type). Never store or compute money as fractional units.
- Weights in the allocation are fractions in `[0, 1]` that sum to `1`.
- Shares may be fractional, up to `sharePrecision` decimals (default `6`). Buys are rounded **down** and sells **up** (never above what is held), with symmetric noise cleanup, so the sells always cover the buys.
- **Never round intermediate values.** Holdings are valued with exact integers (share units and value units, see `SPEC.md`). Targets are truncated to value units and one absorber stock takes the remainder, so they sum to exactly the total; everything after that is exact integer arithmetic (D55, D58). Rounding to whole cents happens only when producing output.
- Trades worth less than 1 cent are not emitted.
- Prefer the simplest design that is easy to explain.
- Never sell more shares than held.
- If a computation would leave the exact integer range (`Number.MAX_SAFE_INTEGER`), throw. Never return an inexact monetary value.

## Code style

- Prefer small pure functions; `rebalance()` returns a plan and never mutates the portfolio.
- Validate inputs at construction time and throw descriptive errors.
- Document the *why* with comments/JSDoc, especially around rounding and edge cases. The take-home explicitly asks for the reasoning to be visible.

## Testing

- Every behavior and edge case listed in `SPEC.md` → "Tests" has at least one Vitest test.
- Tests must pass before opening a PR.
- Error assertions match only a stable, meaningful fragment of the message (substring or regex), never the full text, so that rewording a message does not break tests.
