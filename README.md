# Life Tracker — workspace

The workspace meta-repository for Life Tracker. Each component lives in its **own** Git repository
under [github.com/adhikari-suman](https://github.com/adhikari-suman); this repo holds only the
shared workspace config and the script that clones the components side by side.

## Bootstrap

```sh
./scripts/bootstrap.sh
```

Clones (or fast-forward-updates) every component repo into this folder. Use SSH, or a different
owner, by overriding `REMOTE_BASE`:

```sh
REMOTE_BASE=git@github.com:adhikari-suman ./scripts/bootstrap.sh
```

## The repositories

| Repo | What |
|---|---|
| `life-tracker-backend`   | Java — the domain and the API. Source of truth for behaviour. |
| `life-tracker-contracts` | OpenAPI spec + generated clients. Source of truth for the wire. |
| `life-tracker-web`       | React SPA (Vite). |
| `life-tracker-desktop`   | Electron shell around the web SPA. |
| `life-tracker-mobile`    | React Native. |
| `life-tracker-e2e`       | Playwright (web + Electron) and Maestro (mobile). |

Each component is an independent repo — this workspace ignores their folders. The cross-repo rules
(the contract rule; money crosses the wire as a string) live in [`CLAUDE.md`](./CLAUDE.md).

## Development skills

The custom Claude skills that drive this project are pinned in [`skills-lock.json`](./skills-lock.json).
Reinstall them after cloning; the installed copies are regenerated from the lock and are not tracked
(`.agents/skills/` holds the files, `.claude/skills/` symlinks into it).

```sh
npx skills add julianoczkowski/designer-skills
npx skills add mattpocock/skills
```

### Design process — [julianoczkowski/designer-skills](https://github.com/julianoczkowski/designer-skills)

All eight skills from that repo are installed and loading. Walkthrough:
[Claude Code Skills for Designers](https://www.youtube.com/watch?v=1pV7bvbaCFg).

| Skill | What |
|---|---|
| `design-flow`              | Runs the whole sequence below as one guided workflow. |
| `grill-me`                 | Interrogates you about a design until every branch is resolved. |
| `design-brief`             | Turns the grilling into a structured brief, respecting existing code. |
| `information-architecture` | Navigation, hierarchy, page structure, URL patterns, user flows. |
| `design-tokens`            | Colour, spacing, type and motion tokens, with light and dark modes. |
| `brief-to-tasks`           | Splits the brief into ordered, independently buildable vertical slices. |
| `frontend-design`          | Builds mobile-first UI against a named aesthetic philosophy. |
| `design-review`            | Structured critique against the brief, from code or screenshot. |

The intended order is top to bottom; `design-flow` just drives it for you. Output persists under
`.design/`, organised by feature.

### Engineering — [mattpocock/skills](https://github.com/mattpocock/skills)

| Skill | What |
|---|---|
| `grilling`         | Stress-tests a plan, decision or idea. |
| `domain-modeling`  | Pins down the ubiquitous language; records ADRs. |
| `grill-with-docs`  | Grilling that emits ADRs and a glossary as it goes. Slash-only — it sets `disable-model-invocation`, so it never fires on its own. |

### Two caveats

**These are installed at the workspace root.** [`CLAUDE.md`](./CLAUDE.md) says to start Claude in the
component repo rather than here, and skills are discovered from the project you start in. Install to
`~/.claude/skills` instead if you want them available inside `life-tracker-web/` and its siblings.

**`frontend-design` writes code, and the contract rule still applies.** It will happily invent a
plausible API field name. Request and response types come from `life-tracker-contracts/openapi.yaml`
— generated, never hand-written. See [`CLAUDE.md`](./CLAUDE.md).

Three skills answer to "grill" (`grill-me`, `grilling`, `grill-with-docs`), so name the one you want.
