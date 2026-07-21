# Life Tracker — workspace

Sibling checkouts, separate git repos. This file lives in none of them; it loads because
Claude Code walks up the filesystem from wherever you start.

- `life-tracker-backend/` — Java. The domain lives here. Source of truth for behaviour.
- `life-tracker-contracts/` — OpenAPI spec + generated clients. Source of truth for the wire.
- `life-tracker-web/` — React SPA (Vite).
- `life-tracker-desktop/` — Electron shell around the web SPA.
- `life-tracker-mobile/` — React Native.
- `life-tracker-e2e/` — Playwright (web + Electron) and Maestro (mobile).

## The contract rule — IMPORTANT

The backend and the frontends never agree by memory. `life-tracker-contracts/openapi.yaml`
is the only place a field name is decided.

- Changing the API means: edit the spec, regenerate, then change the code. In that order.
- NEVER hand-write a request or response type in a frontend repo. Generate it.
- NEVER hand-edit a generated client. It is overwritten on the next build.
- If you need a field that isn't in the spec, STOP and say so. Do not invent it. A plausible
  guess here is worse than a question, because it compiles.

## Money crosses the wire as a string

`{ "amount": "12.34", "currency": "USD" }`. A JSON number is an IEEE 754 double in
JavaScript, so a numeric amount is already corrupted before any client reads it. This holds
in every repo, in both directions.

## Start from the repo, not from here

Start Claude in the repo you're working in. Starting here loads six repos of context for a
one-repo task. The exception is a change that genuinely spans repos — a spec change and its
consumers together.