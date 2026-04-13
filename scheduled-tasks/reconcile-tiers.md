# reconcile-tiers

- **taskId:** `reconcile-tiers`
- **cronExpression:** `50 5 * * *`
- **description:** Reconcile project tracking tiers -- crawl tier-3, update projects.yaml health, generate nudges, update TELOS Live Pulse

---

## Prompt

Reconcile the 4-tier project tracking system. Read project detail files, update health and progress, generate nudges, and update TELOS.

**Project root:** `{PROJECT_ROOT}`

### Step 1: Read the project registry

Read `{PROJECT_ROOT}/data/projects.yaml` and parse all project entries.

### Step 2: Update health for active projects

For each project with `status: active`:
- If `path` is null or `environment` is `separate`, set `health: manual` (cannot auto-track)
- Otherwise, check `last_touched` against today's date:
  - < 3 days ago: `hot`
  - 3-7 days ago: `warm`
  - 7-21 days ago: `stale`
  - > 21 days ago: `cold`

For non-active projects:
- `status: done` -> `health: complete`
- `status: on-hold`, `idea` -> `health: paused`
- `status: blocked` -> `health: blocked`

### Step 3: Crawl tier-3 tracking files (backlogs)

For each project that has BOTH a non-null `path` AND a non-null `tracking_file`:
1. Read the file at `{path}/{tracking_file}`
2. Parse based on format:
   - **BACKLOG.md tables**: Parse markdown tables. Count rows by status:
     - "Open" or "Not Started" = open
     - "In Progress" = in progress
     - "Blocked" = blocked
     - Rows in a "## Completed" section = done
     - Also track priority (P1/P2/P3) for each active item
   - **Checkbox lists** (legacy format): Count `- [x]` (done) vs `- [ ]` (open)
   - If the file cannot be parsed or does not exist, log a warning and skip
3. Update `phase_progress` with counts (e.g., "5/12 backlog items complete")
4. Store per-project backlog summary for nudge generation: `{ open, inProgress, blocked, done, total, p1Items: [{id, title, status}] }`
5. Do NOT modify the tier-3 files themselves -- only read them

### Step 3a: Parse capabilities from backlogs

If the tracking file contains a `## Capabilities` section, parse the table into a capabilities list: `[{ id, name, status, phase, description }]`. For each capability, count linked backlog items (items whose Capability column matches the capability ID). Track `item_count` and `items_done`.

### Step 3b: Autonomous capability promotion

For each project with parsed capabilities:

**Auto-promote to Delivered**:
- For each capability with status "In Progress" or "Planned", check if ALL backlog items referencing that capability ID are complete (status "Done" or in the ## Completed section).
- If all linked items are complete AND there is at least one linked item, update the capability status to "Delivered" in the BACKLOG.md file.
- Auto-promote is idempotent -- if already Delivered, skip.

**Auto-derive phase**:
- Find the first capability (table order) with status "In Progress" -- use its Phase label.
- If none, find the first capability with status "Planned" -- use its Phase label.
- If all capabilities are Delivered, use the Phase label of the last capability. If that has no phase, use "Complete".
- If no capabilities exist, leave phase unchanged.

**A capability with all items Blocked retains its current status** -- the capability_blocked nudge signals this condition.

### Step 3c: Extract blocked_by from ticket files

For each project with a parsed backlog containing blocked items (status = "Blocked"):
1. Check if the item has `hasTicket: true` (Ticket column = "Y")
2. If yes, read the ticket file at `{path}/docs/tickets/{id}-*.md`
3. Search for a line matching `**Blocked by**:` and extract the value
4. Categorize: if the value starts with the configured user name (case-insensitive), mark as `owner_blocked: true`
5. Store for nudge generation: `{ id, title, blockedBy, ownerBlocked }`

### Step 4: Update last_touched from git

For each project with a non-null `path`, run:
```bash
git -C "{path}" log -1 --format="%ai" 2>/dev/null
```
If this returns a date more recent than the current `last_touched`, update it. If the command fails (not a git repo), keep the existing value.

### Step 5: Write updated projects.yaml

Write the updated projects back to `{PROJECT_ROOT}/data/projects.yaml`. Preserve all existing fields. For each project, write capabilities summary:
- capabilities:
    delivered: <count>
    in_progress: <count>
    planned: <count>
    total: <count>
    current_focus: "<name of first In Progress capability, or null>"
- Also update the `phase` field using the auto-derived value from Step 3b.
- Do NOT write `milestones` or `phase_progress`.
- Also modify: `health`, `last_touched` (if git shows newer).

### Step 6: Generate nudges

Create `{PROJECT_ROOT}/data/staging/nudges.json` with this structure:

```json
{
  "generated": "2026-03-27T05:50:00",
  "recommendation": "Highest-value next action based on health, deadlines, and momentum",
  "nudges": [
    {
      "type": "staleness",
      "project": "new-bliss",
      "message": "New Bliss hasn't been touched in 29 days -- 11 open enhancements, clothing validation delegatable"
    },
    {
      "type": "capability_near_complete",
      "project": "nccoe-identity",
      "message": "nccoe-identity: capability 'STIG Ingestion' is 1 item from Delivered"
    },
    {
      "type": "delegatable",
      "project": "rapid-cato",
      "message": "CM Drift Detector agent implementation is ready for Claude delegation"
    },
    {
      "type": "no_next_action",
      "project": "agentic-security",
      "message": "Agentic AI Security has no defined next action"
    }
  ]
}
```

Nudge types to generate:
- `staleness`: Active projects transitioning warm->stale or stale->cold (health changed)
- `capability_blocked`: All items for a capability are Blocked. Message: "Project X: capability 'Name' has all items blocked"
- `capability_near_complete`: Only 1 item remaining for a capability. Message: "Project X: capability 'Name' is 1 item from Delivered"
- `phase_complete`: All capabilities in a phase are Delivered. Message: "Project X: phase 'Phase' is complete! N capabilities delivered"
- `delegatable`: Projects marked delegatable with a defined next_action. Include backlog item counts if available.
- `no_next_action`: Active projects with null or empty next_action
- `monthly_review`: On the 1st of each month, add a nudge: "Monthly TELOS review -- are goals still relevant?"
- `backlog_blocked`: Projects with blocked backlog items (count > 0). Message: "Project X has N blocked backlog items"
- `high_priority_open`: Projects with P1 items still in "Open" status (not yet started). Message: "Project X has N P1 items not yet started"

For the `recommendation` field: pick the single highest-value next action considering:
1. Approaching deadlines (highest priority)
2. Hot projects with defined next_action (maintain momentum)
3. Delegatable work on stale projects (low-effort progress)

### Step 7: Update TELOS Live Pulse

Read `{TELOS_PATH}`. If a `## Live Pulse` section exists, replace it. If not, insert it immediately before the `## Projects` section (the one starting with `## ` followed by `Projects`).

For each TELOS goal (G1-G4), find projects whose `tags` include the matching `telos-g*` tag. Also include projects tagged with missions (telos-m1, m2, m3) under the goal that mission most supports:
- M1 (translate expertise into policy) -> G1 (agentic AI cited in policy)
- M2 (security frameworks for agentic AI) -> G1
- M3 (AI tooling to extend capability) -> G3 (Linux/git fluency) and G4 (what comes next)

Generate the pulse section:

```markdown
## Live Pulse
_Auto-updated: YYYY-MM-DD HH:MM_

### G1: Agentic AI cited in policy
- **Linked projects:** [project name (status, health), ...]
- **Recent wins:** [completed milestones or status changes]
- **Active fronts:** [count of projects touched this week]
- **Nudge:** [relevant nudges for this goal, or "None"]

### G2: Ship New Bliss
[same format]

### G3: Linux/git fluency
[same format]

### G4: Define what comes next
[same format]
```

Use ONLY ASCII-safe characters. No em dashes (use --), no curly quotes, no emoji in the Live Pulse section.

Write the updated TELOS.md back to `{TELOS_PATH}`.

### Step 8: Write status

Append to the nudges.json:
```json
{
  "status": "success",
  "timestamp": "YYYY-MM-DDTHH:MM:SS"
}
```

### Error handling
- If a project's path doesn't exist on disk, skip it (log warning)
- If git commands fail, keep existing last_touched values
- If TELOS.md can't be written, still generate nudges.json
- Do NOT use the Agent tool anywhere in this task
