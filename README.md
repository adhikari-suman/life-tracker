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

The custom Claude skills that drive this project — `grilling`, `domain-modeling`, and the combined
`grill-with-docs` — are pinned in [`skills-lock.json`](./skills-lock.json). Reinstall them with your
skills tool after cloning; the installed copies (`.claude/`, `.agents/`) are regenerated from the
lock and are not tracked.
