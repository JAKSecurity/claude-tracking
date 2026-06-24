# claude-tracking

A 4-tier project tracking system with dashboard, reconciliation engine, and GitHub Projects sync — designed for Claude Code automation.

> Part of a personal Claude Code automation system. The [case study](https://jaksecurity.com/projects/ai-assistant/) shows how this tracking layer's consistency machinery (a pre-commit canonicalization render plus a daily reconciliation engine) fits the whole.

## The 4 Tiers

| Tier | What | Source of Truth |
|------|------|-----------------|
| 1 - Strategic | High-level goals | TELOS.md (optional) |
| 2 - Project | All projects with status, health, phase | projects.yaml |
| 3 - Capability | Discrete deliverables per project | Per-project BACKLOG.md |
| 4 - Work Item | Individual tasks and tickets | Per-project backlog tables |

## Features

- **Dashboard** — Node.js web UI at localhost:3000 with project cards, capability counts, backlog detail, and TELOS goal view
- **Reconciliation Engine** — Daily scheduled task that crawls all project backlogs, auto-updates health scores, promotes capabilities, and generates nudges
- **GitHub Projects Sync** — Bidirectional sync between projects.yaml and a GitHub Projects board
- **Live Enrichment** — Dashboard reads BACKLOG.md files in real-time for up-to-date capability counts

## Setup

```bash
# Install dashboard dependencies
cd dashboard && npm install

# Configure data paths
export DATA_PATH="/path/to/your/data"          # where projects.yaml lives
export TELOS_PATH="/path/to/your/TELOS.md"     # optional strategic goals file

# Start dashboard
npm start    # or: node server.js
```

## Configuration

All paths are configurable via environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `DATA_PATH` | `../data` | Directory containing projects.yaml |
| `TELOS_PATH` | `../../TELOS.md` | Path to strategic goals file |
| `PORT` | `3000` | Dashboard port |

For GitHub sync, set these in environment or `.env`:

| Variable | Description |
|----------|-------------|
| `GH_OWNER` | GitHub username |
| `GH_PROJECT_NUM` | GitHub Projects number |
| `GH_PROJECT_ID` | GraphQL project ID |
| `GH_STATUS_FIELD` | Status field ID |

## System Overview

### Tracking Hierarchy

The four tiers form a strict parent-child tree. TELOS goals sit at the top and tag projects via `telos-g*` labels. Each project row in `projects.yaml` points to a per-project `BACKLOG.md` that owns both the capabilities table (Tier 3) and the active work-item rows (Tier 4). Reconciliation rolls capability status back up; the dashboard enriches project cards live from backlog files.

![4-tier tracking hierarchy diagram](docs/diagrams/hierarchy.svg)

### Runtime Data Flow

The dashboard (Express), reconciliation engine (scheduled Claude Code task), and GitHub sync script are three independent runtime actors that all share the same file-based data layer. The dashboard reads files on demand; the reconciler writes health scores, nudges, and TELOS Live Pulse on a daily cron; the sync script pushes status changes to a GitHub Projects board and reads current board state back.

![Runtime data flow diagram](docs/diagrams/data-flow.svg)

## Architecture

```
dashboard/
  server.js         — Express API + static file server
  public/           — Frontend assets
  __tests__/        — API tests
  Dockerfile        — Container build
  package.json

scheduled-tasks/
  reconcile-tiers.md  — Daily health/capability reconciliation
  telos-review.md     — Monthly TELOS goal review

scripts/
  sync_to_github.py   — GitHub Projects bidirectional sync

examples/
  projects.yaml       — Example project data
```

## Projects.yaml Schema

See `examples/projects.yaml` for a complete example. Key fields:

```yaml
projects:
  - slug: unique-id            # URL-safe identifier
    name: "Human Name"
    domain: personal|work
    status: idea|active|on-hold|blocked|done
    health: hot|warm|stale|cold|manual|complete|paused|blocked
    path: /local/path           # for backlog enrichment
    tracking_file: docs/BACKLOG.md
    tags: [searchable, labels]
    capabilities:
      delivered: 3
      in_progress: 1
      planned: 2
      total: 6
    next_action: "What's next"
    blockers: ["What's blocking"]
```

## Health Auto-Scoring

The reconciliation engine scores health based on `last_touched`:
- **hot** — touched within 3 days
- **warm** — 3-7 days
- **stale** — 7-21 days
- **cold** — 21+ days
- **manual** — no path or separate environment

## License

MIT
