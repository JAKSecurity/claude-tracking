# 4-Tier Project Tracking System

> Internal reference for the hub-and-spoke tracking model that powers the AI Assistant.
> This document describes the data model, reconciliation logic, dashboard, and integration points.

---

## Quick Reference

| Tier | What it tracks | Source of truth | Update cadence |
|------|---------------|-----------------|----------------|
| 1 -- Strategic | TELOS goals (G1--G4) and missions (M1--M3) | `{TELOS_PATH}` | Monthly review + daily Live Pulse |
| 2 -- Project | 18 projects with status, health, phase, tags | `data/projects.yaml` | Daily reconciliation + manual edits |
| 3 -- Capability | Discrete things a project can do (Planned/In Progress/Delivered) | Per-project `docs/BACKLOG.md` `## Capabilities` table | Reconciliation auto-promotes; manual edits |
| 4 -- Work Item | Individual tasks and tickets | Per-project `docs/BACKLOG.md` tables + `docs/tickets/` | Manual |

**Hub repo:** `{PROJECT_ROOT}`
**Dashboard:** `http://localhost:3000`
**Reconciliation:** Daily at ~5:50 AM via `reconcile-tiers` scheduled task

---

## Purpose

The user tracks ~18 projects across work, personal, and home-lab domains. The tracking system answers three recurring questions:

1. **What should I work on next?** -- Health indicators, nudges, and the daily briefing surface the highest-value action.
2. **How far along is each project?** -- Capability progress bars and phase labels give a glance-able answer without requiring the user to context-switch into each repo.
3. **Are my projects aligned with my goals?** -- TELOS tags link projects to strategic goals; the Live Pulse shows momentum per goal.

The system is designed for a single practitioner using Claude Code as the execution engine. All automation is file-based -- no external databases, no CI pipelines.

---

## Core Concepts

### Hub-and-Spoke Model

The AI Assistant repo is the central hub. Each project repo is a spoke. The hub stores:
- The project registry (`data/projects.yaml`)
- Nudges and staging data (`data/staging/`)
- The dashboard (`dashboard/`)

Each spoke stores its own backlog (`docs/BACKLOG.md`) and tickets (`docs/tickets/`). The reconciliation engine reaches into spokes (via file paths) to read their backlogs and update the hub.

### Health

Health is a staleness indicator for active projects, auto-calculated from `last_touched`:

| Health | Meaning | Threshold |
|--------|---------|-----------|
| hot | Recently active | < 3 days |
| warm | Active but cooling | 3--7 days |
| stale | Needs attention | 7--21 days |
| cold | Risk of abandonment | > 21 days |
| manual | Cannot auto-track (no path or separate environment) | -- |

Non-active projects use fixed health values:
- `status: done` -- `health: complete`
- `status: on-hold` or `idea` -- `health: paused`
- `status: blocked` -- `health: blocked`

### Capabilities vs. Work Items

Capabilities (Tier 3) are the primary unit of project progress -- a discrete thing the system can do (e.g., "Morning briefing pipeline", "TTS audio briefings"). Work items (Tier 4) are the individual tasks that build toward a capability.

This separation matters because:
- The dashboard shows capability progress bars, not task lists.
- Reconciliation auto-promotes capabilities to Delivered when all linked work items are Done.
- Capabilities group naturally into phases (ad-hoc labels like "MVP", "Core", "Security").

### Nudges

Nudges are machine-generated recommendations stored in `data/staging/nudges.json`. They surface in the morning briefing and the dashboard. Nudge types:

| Type | Trigger |
|------|---------|
| `staleness` | Active project transitions warm->stale or stale->cold |
| `capability_blocked` | All items for a capability are Blocked |
| `capability_near_complete` | Only 1 item remaining for a capability |
| `phase_complete` | All capabilities in a phase are Delivered |
| `delegatable` | Project marked delegatable with a defined next_action |
| `no_next_action` | Active project with null or empty next_action |
| `monthly_review` | 1st of each month |
| `backlog_blocked` | Project has blocked backlog items |
| `high_priority_open` | P1 items still in Open status |

---

## Tier 1: Strategic (TELOS Goals)

**File:** `{TELOS_PATH}` (outside the AI Assistant repo)

TELOS defines the user's goals and missions. The current structure:

| ID | Goal |
|----|------|
| G1 | Agentic AI security work cited in policy |
| G2 | Ship New Bliss as a finished product |
| G3 | Continuously build technical self-sufficiency |
| G4 | Define what comes next |

| ID | Mission | Primary Goal |
|----|---------|-------------|
| M1 | Translate cybersecurity expertise into policy | G1 |
| M2 | Establish practical security frameworks for agentic AI | G1 |
| M3 | Use AI tooling to extend individual capability | G3, G4 |

### Linking Projects to Goals

Projects link to TELOS via tags in `projects.yaml`:
- `telos-g1`, `telos-g2`, etc. -- direct goal linkage
- `telos-m1`, `telos-m2`, `telos-m3` -- mission linkage (resolved to goals via the mapping above)

### Live Pulse

The `## Live Pulse` section in TELOS.md is auto-generated by the reconciliation engine. For each goal it shows linked projects with their status/health, recent wins, active fronts (projects touched this week), and relevant nudges.

---

## Tier 2: Project Kanban

**File:** `data/projects.yaml`

### Schema

```yaml
projects:
  - name: "Human-readable name"
    slug: "kebab-case-identifier"       # Primary key, immutable
    domain: "work | personal"            # Validated by dashboard server
    status: "active | done | idea | on-hold | blocked"
    phase: "Free-text phase label"       # Auto-derived from capabilities by reconciliation
    health: "hot | warm | stale | cold | manual | complete | paused | blocked"
    delegatable: true | false
    delegation_notes: "Why or why not"
    capabilities:
      delivered: 0
      in_progress: 1
      planned: 2
      total: 3
      current_focus: "Name of first In Progress capability"
    environment: "local | separate | hybrid"
    path: "C:\\path\\to\\project\\repo"  # null for projects without a local repo
    tracking_file: "docs/BACKLOG.md"     # Relative to path; null if no backlog
    tags:
      - "telos-m1"
      - "cybersecurity"
    last_touched: "2026-04-07"           # ISO date, updated from git log
    phase_progress: "14/44 backlog items complete"
    next_action: "What to do next"
    next_action_due: "2026-04-14"        # ISO date or null
    blockers:
      - "Description of blocker"
    notes: "Free-text context"
```

### Status Lifecycle

```
idea --> active --> done
  |         |
  |         +--> on-hold --> active (resume)
  |         |
  |         +--> blocked --> active (unblocked)
  |
  +--> active (started)
```

### Environment Values

| Value | Meaning |
|-------|---------|
| `local` | Project repo exists on this machine; path is valid |
| `separate` | Hosted elsewhere (e.g., work-only system); no local path |
| `hybrid` | Some files local, some remote |

Projects with `environment: separate` or null `path` get `health: manual` because the reconciliation engine cannot read their git history or backlogs.

---

## Tier 3: Capabilities

**File:** Per-project `docs/BACKLOG.md`, under the `## Capabilities` table.

### Table Format

```markdown
## Capabilities

| ID | Name | Status | Phase | Priority | Depends On | Description |
|----|------|--------|-------|----------|------------|-------------|
| C1 | Hub-and-spoke project tracking | Delivered | Core Platform | | | 4-tier tracking, projects.yaml, dashboard |
| C2 | Reconciliation engine | Delivered | Core Platform | | | Daily auto-update of health, capability sync |
| C10 | Personal task management | In Progress | Daily Ops | P2 | | Shopping list and life to-do list |
| C14 | Claude Code Channels | Planned | Interactive Access | P1 | C20 | Discord + Telegram 2-way interaction |
```

### Status Values

| Status | Meaning |
|--------|---------|
| Planned | Not started |
| In Progress | At least one linked work item is active |
| Delivered | All linked work items are Done (auto-promoted by reconciliation) |

### Priority

Capability-level priority indicates strategic importance, separate from work item priority.

| Value | Meaning |
|-------|---------|
| P1 | Critical -- on the project's critical path or strategically essential |
| P2 | Important -- significant value but not blocking the critical path |
| P3 (or blank) | Nice-to-have -- will be done eventually but not a current driver |

Priority is used by the tracking-rollup skill to select the focus capability for `current_focus` and `phase` auto-derivation. Without it, selection falls back to table order (arbitrary).

### Depends On

Structured dependency reference for a capability. Values:

| Format | Meaning | Example |
|--------|---------|---------|
| `C5` | Depends on C5 in the same project | C20 depends on C5 |
| `project-slug/C1` | Depends on C1 in another project | `home-lab-fundamentals/C1` |
| (blank) | No dependency | |

Dependencies are used by the tracking-rollup skill to synthesize the project `phase` label. If the focus capability depends on something not yet Delivered, the phase reflects the blocker. The reverse lookup (what depends on this capability) identifies what gets unlocked next.

### Phases

Phases are ad-hoc grouping labels -- just a string, not a managed entity. Examples: "MVP", "Core Platform", "Daily Ops", "Security", "Interactive Access". The dashboard groups capabilities by phase and shows a progress bar per phase.

### Auto-Promotion Rules (Reconciliation)

1. **Promote to Delivered:** If ALL backlog items referencing a capability ID are Done, and there is at least one linked item, the capability status is set to Delivered.
2. **Derive project phase and current_focus:** The tracking-rollup skill selects a focus capability using priority-weighted selection (P1 > P2 > P3, table order as tiebreak) across In Progress capabilities. `current_focus` is the focus capability's name. `phase` is synthesized from the focus capability's name, its dependencies (blocked?), and what depends on it (unlocks?). See the tracking-rollup skill for the full derivation logic.
3. **Never auto-delete:** Reconciliation only promotes; it never removes capabilities or demotes them.
4. **Blocked items:** A capability with all items Blocked retains its current status -- the `capability_blocked` nudge signals this condition separately.

---

## Tier 4: Work Items

**File:** Per-project `docs/BACKLOG.md` (index) + optional `docs/tickets/NNN-kebab-title.md` (detail).

### Backlog Table Format

```markdown
## Active

| ID | Title | Description | Status | Priority | Capability | Ticket |
|----|-------|-------------|--------|----------|------------|--------|
| [002] | YouTube summary | Build YouTube summary for briefing | Open | P3 | C7 | |
| [006] | Security assessment | Apply RA to AI Assistant | Open | P2 | C18 | |
| [018] | Define memory goals | What should the assistant remember | Open | P1 | C21 | |

## Completed

| ID | Title | Description | Completed |
|----|-------|-------------|-----------|
| [001] | TTS voice switch | Switch to better TTS voice | 2026-03-15 |
```

### Field Reference

| Column | Values / Format |
|--------|----------------|
| ID | `[NNN]` -- zero-padded 3-digit number |
| Status | Open, In Progress, Blocked, Done |
| Priority | P1 (critical), P2 (important), P3 (nice-to-have) |
| Capability | C1, C2, etc. -- links to the Capabilities table. Blank for housekeeping/tech-debt |
| Ticket | Y if a detail file exists in `docs/tickets/`, blank otherwise |

### Ticket Files

When a backlog item needs more than a one-line description, a ticket file is created at `docs/tickets/NNN-kebab-title.md`. The dashboard fetches and displays ticket content when a backlog item with `Ticket: Y` is expanded.

Ticket files may contain a `**Blocked by**:` line that the reconciliation engine parses to categorize blockers (including whether the blocker is user-dependent).

---

## Reconciliation Engine

**Scheduled task:** `reconcile-tiers` at ~5:50 AM daily
**Prompt file:** `scheduled-tasks/reconcile-tiers.md`
**Output:** Updated `data/projects.yaml`, `data/staging/nudges.json`, `TELOS.md` Live Pulse section

### Processing Steps

```
Step 1: Read projects.yaml
         |
Step 2: Calculate health for each project
         |  active + path --> hot/warm/stale/cold (from last_touched)
         |  active + no path --> manual
         |  done/idea/on-hold/blocked --> fixed health value
         |
Step 3: Crawl tier-3/4 files
         |  For each project with path + tracking_file:
         |    Parse BACKLOG.md --> capabilities, items, summary
         |    Update phase_progress counts
         |
Step 3a: Parse capabilities table
         |
Step 3b: Auto-promote capabilities + derive phase
         |
Step 3c: Extract blocked_by from ticket files
         |
Step 4: Update last_touched from git log
         |  git -C "{path}" log -1 --format="%ai"
         |
Step 5: Write updated projects.yaml
         |  capabilities summary, phase, health, last_touched
         |
Step 6: Generate nudges.json
         |  staleness, capability_blocked, capability_near_complete,
         |  phase_complete, delegatable, no_next_action, monthly_review,
         |  backlog_blocked, high_priority_open
         |  + top-level recommendation (highest-value next action)
         |
Step 7: Update TELOS.md Live Pulse section
         |  Per-goal: linked projects, recent wins, active fronts, nudges
         |
Step 8: Write status to nudges.json
```

### Nudges JSON Structure

```json
{
  "generated": "2026-04-09T05:50:00",
  "recommendation": "Single highest-value next action based on deadlines, momentum, and delegation opportunity",
  "nudges": [
    {
      "type": "staleness",
      "project": "project-slug",
      "message": "Human-readable recommendation"
    }
  ],
  "status": "success",
  "timestamp": "2026-04-09T05:50:30"
}
```

### Recommendation Priority

The `recommendation` field picks the single highest-value next action considering:
1. Approaching deadlines (highest priority)
2. Hot projects with defined next_action (maintain momentum)
3. Delegatable work on stale projects (low-effort progress)

---

## Dashboard

**Location:** `dashboard/` (serves at `http://localhost:3000`)
**Server:** `dashboard/server.js` (Express, reads/writes YAML and markdown files)
**Frontend:** `dashboard/public/`

### API Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/projects` | List all projects (enriched with live capability counts from BACKLOG.md files) |
| PUT | `/api/projects/:slug` | Update a project (validated fields only) |
| POST | `/api/projects` | Create a project (auto-bootstraps `docs/BACKLOG.md` + `docs/tickets/` if path exists) |
| DELETE | `/api/projects/:slug` | Delete a project |
| GET | `/api/projects/:slug/backlog` | Parse and return a project's backlog items, capabilities, and summary |
| GET | `/api/projects/:slug/backlog/:id` | Return a single backlog item -- ticket file content if it exists, backlog row otherwise |
| GET | `/api/nudges` | Return current nudges and recommendation |
| GET | `/api/telos` | Parse and return TELOS goals, Live Pulse section, raw markdown |

### Dashboard Views

1. **Strategic** -- TELOS goals with linked project chips colored by health.
2. **Projects** -- Kanban board grouped by Status or by Health (toggle). Cards show health dots, phase, capability progress bars, next_action, delegation badges.
3. **Capabilities** -- Per-project detail view grouping capabilities by phase with progress bars.
4. **Work Items** -- Backlog drill-down with expandable items. Clicking a backlog item with a ticket file fetches and displays the full ticket content.

### Live Capability Enrichment

The `GET /api/projects` endpoint enriches each project with live capability counts by reading the project's BACKLOG.md at request time (not relying solely on the reconciliation snapshot in projects.yaml). This means the dashboard always shows current capability data even between reconciliation runs.

### Changelog

Significant changes (status change, due date set, next action updated, project created/deleted) are appended to `data/changelog.md` with ISO timestamps.

---

## GitHub Projects Integration

**Board:** `https://github.com/users/{GITHUB_USER}/projects/{PROJECT_NUM}`
**Sync script:** `scripts/sync-to-github.sh`
**Sync command:** `/sync-github`

Projects are synced from `projects.yaml` to GitHub Projects. Status mapping:
- `active`, `blocked` --> In Progress
- `done` --> Done
- `idea`, `on-hold` --> Todo

GitHub Projects is a mirror for work-PC access (where Claude Code and the local dashboard are unavailable). The local files remain the source of truth.

---

## File References

| File | Role |
|------|------|
| `data/projects.yaml` | Project registry (source of truth for Tier 2) |
| `{TELOS_PATH}` | Strategic goals (source of truth for Tier 1) |
| `data/staging/nudges.json` | Reconciliation output (nudges + recommendation) |
| `data/changelog.md` | Dashboard-generated project change log |
| `scheduled-tasks/reconcile-tiers.md` | Canonical reconciliation task prompt |
| `dashboard/server.js` | Dashboard API server |
| `dashboard/public/` | Dashboard frontend assets |
| `scripts/sync-to-github.sh` | GitHub Projects sync script |
| Per-project `docs/BACKLOG.md` | Capability + work item tracking (source of truth for Tiers 3--4) |
| Per-project `docs/tickets/NNN-*.md` | Detailed ticket files for complex work items |

---

## Edge Cases and Limitations

1. **No local path.** Projects with `path: null` or `environment: separate` get `health: manual`. The reconciliation engine skips them entirely -- no backlog parsing, no git-based `last_touched` update, no capability sync. Health must be set manually.

2. **Health only applies to active projects.** Done projects are `complete`, on-hold/idea are `paused`, blocked are `blocked`. These are fixed values, not computed from `last_touched`.

3. **Capabilities with no linked work items.** If a capability has zero backlog items referencing its ID, it retains its current status. Auto-promotion requires at least one linked item to be complete.

4. **All items blocked.** If every item linked to a capability is Blocked, the capability retains its current status (it is not promoted to Delivered). A `capability_blocked` nudge is generated instead.

5. **Reconciliation never deletes.** It promotes capabilities, updates health, and generates nudges. It never removes capabilities, work items, or projects. Deletions are manual.

6. **Git log failures.** If `git log` fails for a project path (not a git repo, path does not exist), the existing `last_touched` value is preserved.

7. **BACKLOG.md format sensitivity.** The parser relies on markdown table structure with specific section headers (`## Capabilities`, `## Active`, `## Completed`). Backlogs without these headers may parse partially or not at all.

8. **Dashboard domain validation.** The server validates domains against `['work', 'personal']`. The `home-lab` tag used in projects.yaml is a tag, not a domain value.

9. **Scheduled task permissions.** The reconciliation task runs unattended. Any tool not pre-approved in `.claude/settings.local.json` will silently fail. New tools used by reconciliation must be added to the allow list.

10. **Single-machine assumption.** The system assumes one machine runs both Claude Code and the dashboard. NAS hosting and multi-device access are planned capabilities (C14, C17, C20) but not yet delivered.

---

## Revision History

| Date | Change |
|------|--------|
| 2026-04-09 | Initial version -- documenting the 4-tier tracking system as built |
| 2026-04-11 | Added Priority and Depends On columns to capability schema. Updated phase/current_focus derivation to use priority-weighted selection and dependency-aware synthesis. |
