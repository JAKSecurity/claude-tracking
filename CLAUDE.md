# claude-tracking

## Project Overview
4-tier project tracking system: Strategic goals (TELOS) > Projects > Capabilities > Work Items. Includes a Node.js dashboard, daily reconciliation engine, and GitHub Projects sync.

## Architecture
- `dashboard/server.js` — Express API serving project data from projects.yaml, with live backlog enrichment
- `dashboard/public/` — Frontend assets (static HTML/CSS/JS)
- `dashboard/__tests__/api.test.js` — API tests
- `scheduled-tasks/reconcile-tiers.md` — Daily reconciliation (health scoring, capability auto-promotion, nudge generation, TELOS Live Pulse)
- `scheduled-tasks/telos-review.md` — Monthly TELOS goal review with archival
- `scripts/sync_to_github.py` — GitHub Projects board sync
- `docs/TRACKING_SYSTEM.md` — Full system documentation
- `examples/projects.yaml` — Example project data

## Key Design Decisions
- **projects.yaml is the source of truth** for Tier 2 (project metadata)
- **Per-project BACKLOG.md is the source of truth** for Tier 3/4 (capabilities and work items)
- **Dashboard enriches at read time** — reads BACKLOG.md live via project paths, never caches stale data
- **Health is auto-scored** from git timestamps (hot/warm/stale/cold)
- **Capabilities auto-promote** when all linked backlog items are complete
- **All paths configurable** via DATA_PATH, TELOS_PATH environment variables

## Environment Variables
- `DATA_PATH` — directory containing projects.yaml (default: `../data`)
- `TELOS_PATH` — path to strategic goals file (default: `../../TELOS.md`)
- `PORT` — dashboard port (default: 3000)
- `GH_OWNER`, `GH_PROJECT_NUM`, etc. — GitHub Projects sync config

## Dependencies
- Node.js: express, cors, js-yaml
- Python: pyyaml (for sync script)
- Claude Code scheduled tasks (for reconciliation)
