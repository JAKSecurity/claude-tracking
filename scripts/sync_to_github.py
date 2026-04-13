#!/usr/bin/env python3
"""Sync projects.yaml to GitHub Projects board.

Usage:
    python scripts/sync_to_github.py

Reads data/projects.yaml and updates the GitHub Projects board:
- Updates status column based on project status
- Creates new items for projects not yet on the board
- Requires: gh CLI authenticated with project:read and project:write scopes
"""

import json
import subprocess
import sys
from pathlib import Path

import yaml

# GitHub Projects configuration
# Set these to your own GitHub Projects values.
# Find PROJECT_ID and field IDs via: gh api graphql ...
# See README for setup instructions.
PROJECT_NUM = os.environ.get("GH_PROJECT_NUM", "1")
OWNER = os.environ.get("GH_OWNER", "your-github-username")
PROJECT_ID = os.environ.get("GH_PROJECT_ID", "")
STATUS_FIELD = os.environ.get("GH_STATUS_FIELD", "")

# Status option IDs (unique to your GitHub Projects board)
STATUS_OPTIONS = {
    "Todo": os.environ.get("GH_STATUS_TODO", ""),
    "In Progress": os.environ.get("GH_STATUS_IN_PROGRESS", ""),
    "Done": os.environ.get("GH_STATUS_DONE", ""),
}

# Map local status values to GitHub columns
STATUS_MAP = {
    "active": "In Progress",
    "done": "Done",
    "idea": "Todo",
    "on-hold": "Todo",
    "blocked": "Todo",
}


def run_gh(*args):
    """Run a gh CLI command and return stdout."""
    result = subprocess.run(
        ["gh"] + list(args),
        capture_output=True, text=True
    )
    if result.returncode != 0:
        return None, result.stderr.strip()
    return result.stdout.strip(), None


def get_board_items():
    """Get current items on the GitHub Projects board."""
    output, err = run_gh(
        "project", "item-list", PROJECT_NUM,
        "--owner", OWNER, "--format", "json"
    )
    if err:
        print(f"Error fetching board: {err}", file=sys.stderr)
        sys.exit(1)
    data = json.loads(output)
    return {item["title"]: item for item in data.get("items", [])}


def build_body(proj):
    """Build a description string for a project card."""
    parts = []
    parts.append(f"**Domain:** {proj.get('domain', '')}")
    parts.append(f"**Status:** {proj.get('status', '')}")
    if proj.get("last_touched"):
        parts.append(f"**Last touched:** {proj['last_touched']}")
    tags = proj.get("tags", [])
    if tags:
        parts.append(f"**Tags:** {', '.join(tags)}")
    if proj.get("notes"):
        parts.append(f"**Notes:** {proj['notes']}")
    return "\n".join(parts)


def update_status(item_id, status_name):
    """Update a project item's status column."""
    option_id = STATUS_OPTIONS.get(status_name)
    if not option_id:
        return False
    _, err = run_gh(
        "project", "item-edit",
        "--project-id", PROJECT_ID,
        "--id", item_id,
        "--field-id", STATUS_FIELD,
        "--single-select-option-id", option_id,
    )
    return err is None


def create_item(name, body, status_name):
    """Create a new item on the board and set its status."""
    output, err = run_gh(
        "project", "item-create", PROJECT_NUM,
        "--owner", OWNER,
        "--title", name,
        "--body", body,
    )
    if err:
        print(f"  Error creating {name}: {err}")
        return False

    # Extract item ID from output and set status
    if output:
        update_status(output, status_name)
    return True


def main():
    projects_file = Path(__file__).resolve().parent.parent / "data" / "projects.yaml"
    if not projects_file.exists():
        print(f"Error: {projects_file} not found", file=sys.stderr)
        sys.exit(1)

    with open(projects_file) as f:
        data = yaml.safe_load(f)

    print("=== Syncing projects.yaml to GitHub Projects ===\n")

    # Get current board state
    board = get_board_items()
    print(f"Current board has {len(board)} items\n")

    updated = 0
    created = 0
    unchanged = 0

    for proj in data.get("projects", []):
        name = proj["name"]
        status = proj.get("status", "not-started")
        target_col = STATUS_MAP.get(status, "Todo")

        if name in board:
            item = board[name]
            current_col = item.get("status", "")

            if current_col != target_col:
                if update_status(item["id"], target_col):
                    print(f"  Updated: {name} ({current_col} -> {target_col})")
                    updated += 1
                else:
                    print(f"  Error updating: {name}")
            else:
                unchanged += 1
        else:
            body = build_body(proj)
            if create_item(name, body, target_col):
                print(f"  Created: {name}")
                created += 1

    print(f"\nSummary: {updated} updated, {created} created, {unchanged} unchanged")
    print(f"Board: https://github.com/users/{OWNER}/projects/{PROJECT_NUM}")


if __name__ == "__main__":
    main()
