# telos-review

- **taskId:** `telos-review`
- **cronExpression:** `0 7 1 * *`
- **description:** Monthly TELOS review -- evaluate goals, curate projects, surface via briefing

---

## Prompt

Conduct the monthly TELOS review. Evaluate goals, curate the project list, and generate a review document.

**Project root:** `{PROJECT_ROOT}`

### Step 0: Archive current TELOS version

Before doing anything else, archive the current TELOS.md:

1. Read `{TELOS_PATH}` and extract the `*Last updated:` date from line 2
2. Ensure `{TELOS_ARCHIVE_PATH}/` directory exists (create if needed)
3. Copy the current TELOS.md to `{TELOS_ARCHIVE_PATH}/TELOS-YYYY-MM-DD.md` using the extracted date
4. If an archive with that date already exists, skip (do not overwrite)

### Step 1: Read current state

Read the following files:
- `{TELOS_PATH}` -- current goals, missions, strategies
- `{PROJECT_ROOT}/data/projects.yaml` -- all projects with health, milestones, progress
- `{PROJECT_ROOT}/data/staging/nudges.json` -- current nudges (if present)

### Step 2: Analyze each goal

For each TELOS goal (G1-G4), evaluate:
1. **Momentum:** Are linked projects active? What's the health distribution?
2. **Progress:** What milestones were completed this month? What's still open?
3. **Relevance:** Does this goal still feel relevant, or has the landscape shifted?
4. **Recommended actions:** What should the user focus on next month for this goal?

### Step 3: Curate the project list

Review all projects and flag:
- Projects that could be **archived** (done for 30+ days, no remaining milestones)
- Projects that are **stale** and need a decision (active but cold for 30+ days -- keep, pause, or drop?)
- Projects that might need to be **added** (any new initiatives mentioned in recent briefings or brain entries?)
- Projects that should **change status** (concept ready to become active, on-hold ready to resume)

### Step 4: Generate review document

Write the review to `{PROJECT_ROOT}/data/reviews/YYYY-MM-telos-review.md` (current year-month).

Ensure the `data/reviews/` directory exists (create it if needed).

Format:

```markdown
# TELOS Monthly Review -- MONTH YYYY

## Goal Assessment

### G1: [goal title]
- **Momentum:** [hot/warm/stale/cold summary of linked projects]
- **This month:** [completed milestones, key progress]
- **Recommendation:** [what to focus on next month]

### G2: [goal title]
[same format]

### G3: [goal title]
[same format]

### G4: [goal title]
[same format]

## Project Curation

### Archive candidates
[list projects that are done and could be archived, or "None"]

### Needs decision
[list stale/cold active projects that need the user's attention]

### New project candidates
[any emerging work that should be tracked, or "None"]

### Status change recommendations
[projects that should move status, or "None"]

## Questions for the User
[2-3 questions that need human judgment -- goal relevance, priority shifts, etc.]
```

Use ONLY ASCII-safe characters. No em dashes (use --), no curly quotes, no emoji.

### Step 5: Add nudge for briefing

If `{PROJECT_ROOT}/data/staging/nudges.json` exists, add a nudge:
```json
{
  "type": "monthly_review",
  "project": null,
  "message": "Monthly TELOS review complete -- see data/reviews/YYYY-MM-telos-review.md"
}
```

If the file does not exist, create it with just this nudge.

### Error handling
- If TELOS.md or projects.yaml cannot be read, log the error and skip that section
- Always write the review document even if some data is missing
- Do NOT use the Agent tool anywhere in this task
