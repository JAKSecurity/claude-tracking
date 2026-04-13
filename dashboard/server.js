const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DATA_DIR = process.env.DATA_PATH || path.join(__dirname, '..', 'data');
const YAML_PATH = path.join(DATA_DIR, 'projects.yaml');
const CHANGELOG_PATH = path.join(DATA_DIR, 'changelog.md');
const NUDGES_PATH = path.join(DATA_DIR, 'staging', 'nudges.json');
const TELOS_PATH = process.env.TELOS_PATH || path.join(__dirname, '..', '..', 'TELOS.md');

// ---------------------------------------------------------------------------
// Allowed enum values
// ---------------------------------------------------------------------------

const VALID_STATUSES = ['idea', 'active', 'on-hold', 'blocked', 'done'];
const VALID_DOMAINS = ['work', 'personal'];
const VALID_ENVIRONMENTS = ['local', 'separate', 'hybrid'];

// Fields that can be updated via PUT
const UPDATABLE_FIELDS = [
  'name', 'domain', 'status', 'environment', 'path',
  'tags', 'notes', 'last_touched', 'tracking_file',
  'due_date', 'next_action', 'next_action_due',
  'phase', 'health', 'delegatable',
  'delegation_notes', 'capabilities', 'blockers',
];

// ---------------------------------------------------------------------------
// Validation helper
// ---------------------------------------------------------------------------

function validate(body) {
  const errors = [];
  if (body.status && !VALID_STATUSES.includes(body.status)) {
    errors.push(`Invalid status: ${body.status}`);
  }
  if (body.domain && !VALID_DOMAINS.includes(body.domain)) {
    errors.push(`Invalid domain: ${body.domain}`);
  }
  if (body.environment && !VALID_ENVIRONMENTS.includes(body.environment)) {
    errors.push(`Invalid environment: ${body.environment}`);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Changelog helper
// ---------------------------------------------------------------------------

function logChange(projectName, slug, changeType, details) {
  const now = new Date().toISOString();
  const entry = `- [${now}] **${projectName}** (${slug}): ${changeType} — ${details}\n`;

  // Ensure changelog exists with header
  if (!fs.existsSync(CHANGELOG_PATH)) {
    fs.writeFileSync(CHANGELOG_PATH, '# Project Changelog\n\n', 'utf8');
  }

  // Append entry
  fs.appendFileSync(CHANGELOG_PATH, entry, 'utf8');
}

// ---------------------------------------------------------------------------
// YAML I/O helpers
// ---------------------------------------------------------------------------

function readProjects() {
  const raw = fs.readFileSync(YAML_PATH, 'utf8');
  const doc = yaml.load(raw);
  return doc.projects || [];
}

function writeProjects(projects) {
  const doc = { projects };
  const yamlStr = yaml.dump(doc, { lineWidth: 120, noRefs: true, quotingType: '"' });
  fs.writeFileSync(YAML_PATH, yamlStr, 'utf8');
}

// ---------------------------------------------------------------------------
// Live capability enrichment
// ---------------------------------------------------------------------------

function enrichWithLiveCapabilities(project) {
  if (!project.path || !project.tracking_file) return;

  try {
    const backlogPath = path.join(project.path, project.tracking_file);
    if (!fs.existsSync(backlogPath)) return;

    const content = fs.readFileSync(backlogPath, 'utf8');
    const { capabilities } = parseBacklogMarkdown(content);

    if (capabilities.length === 0) {
      project.capabilities = { delivered: 0, in_progress: 0, planned: 0, total: 0, current_focus: null };
      return;
    }

    const delivered = capabilities.filter(c => c.status === 'Delivered').length;
    const inProgress = capabilities.filter(c => c.status === 'In Progress').length;
    const planned = capabilities.filter(c => c.status === 'Planned').length;
    const firstInProgress = capabilities.find(c => c.status === 'In Progress');

    project.capabilities = {
      delivered,
      in_progress: inProgress,
      planned,
      total: capabilities.length,
      current_focus: firstInProgress ? firstInProgress.name : null,
    };
  } catch (err) {
    console.warn(`[enrichment] Failed to parse backlog for ${project.slug}: ${err.message}`);
    // Keep existing projects.yaml capabilities as fallback
  }
}

// ---------------------------------------------------------------------------
// GET /api/projects
// ---------------------------------------------------------------------------

app.get('/api/projects', (req, res) => {
  try {
    const projects = readProjects();
    projects.forEach(enrichWithLiveCapabilities);
    res.json({ projects });
  } catch (err) {
    res.status(500).json({ error: 'Failed to read projects.yaml', details: err.message });
  }
});

// ---------------------------------------------------------------------------
// PUT /api/projects/:slug
// ---------------------------------------------------------------------------

app.put('/api/projects/:slug', (req, res) => {
  try {
    const { slug } = req.params;
    const projects = readProjects();
    const idx = projects.findIndex((p) => p.slug === slug);

    if (idx === -1) {
      return res.status(404).json({ error: `Project not found: ${slug}` });
    }

    const errors = validate(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ error: 'Validation failed', details: errors });
    }

    const previous = { ...projects[idx] };

    // Merge only allowed fields
    const updated = { ...projects[idx] };
    for (const field of UPDATABLE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updated[field] = req.body[field];
      }
    }
    projects[idx] = updated;
    writeProjects(projects);

    // Log significant changes to changelog
    if (req.body.status && req.body.status !== previous.status) {
      logChange(updated.name, slug, 'status change', `${previous.status} → ${updated.status}`);
    }
    if (req.body.due_date && req.body.due_date !== previous.due_date) {
      logChange(updated.name, slug, 'due date set', updated.due_date);
    }
    if (req.body.next_action && req.body.next_action !== previous.next_action) {
      logChange(updated.name, slug, 'next action updated', updated.next_action);
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update project', details: err.message });
  }
});

// ---------------------------------------------------------------------------
// POST /api/projects
// ---------------------------------------------------------------------------

app.post('/api/projects', (req, res) => {
  try {
    const { slug, name } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'name is required' });
    }
    if (!slug) {
      return res.status(400).json({ error: 'slug is required' });
    }

    const errors = validate(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ error: 'Validation failed', details: errors });
    }

    const projects = readProjects();
    if (projects.some((p) => p.slug === slug)) {
      return res.status(409).json({ error: `Duplicate slug: ${slug}` });
    }

    const now = new Date().toISOString().slice(0, 10);
    const project = {
      slug,
      name,
      domain: req.body.domain || 'personal',
      status: req.body.status || 'idea',
      environment: req.body.environment || 'local',
      path: req.body.path || '',
      tags: req.body.tags || [],
      notes: req.body.notes || '',
      last_touched: req.body.last_touched || now,
      ...(req.body.tracking ? { tracking: req.body.tracking } : {}),
      ...(req.body.due_date ? { due_date: req.body.due_date } : {}),
      ...(req.body.next_action ? { next_action: req.body.next_action } : {}),
      ...(req.body.next_action_due ? { next_action_due: req.body.next_action_due } : {}),
    };

    // Bootstrap backlog structure if project has a path
    if (project.path && fs.existsSync(project.path)) {
      const docsDir = path.join(project.path, 'docs');
      const ticketsDir = path.join(docsDir, 'tickets');
      const backlogFile = path.join(docsDir, 'BACKLOG.md');

      if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
      if (!fs.existsSync(ticketsDir)) fs.mkdirSync(ticketsDir, { recursive: true });
      if (!fs.existsSync(backlogFile)) {
        const today = new Date().toISOString().slice(0, 10);
        const template = `# ${name} -- Backlog\n> Last verified: ${today}\n\n## Capabilities\n\n| ID | Name | Status | Phase | Description |\n|----|------|--------|-------|-------------|\n\n## Active\n\n| ID | Title | Description | Status | Priority | Capability | Ticket |\n|----|-------|-------------|--------|----------|------------|--------|\n\n## Completed\n\n| ID | Title | Description | Completed |\n|----|-------|-------------|-----------|`
        + `\n\n## Links\n`;
        fs.writeFileSync(backlogFile, template, 'utf8');
      }
      project.tracking_file = 'docs/BACKLOG.md';
    }

    projects.push(project);
    writeProjects(projects);

    logChange(project.name, slug, 'created', `new project (${project.status}, ${project.domain})`);

    res.status(201).json(project);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create project', details: err.message });
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/projects/:slug
// ---------------------------------------------------------------------------

app.delete('/api/projects/:slug', (req, res) => {
  try {
    const { slug } = req.params;
    const projects = readProjects();
    const idx = projects.findIndex((p) => p.slug === slug);

    if (idx === -1) {
      return res.status(404).json({ error: `Project not found: ${slug}` });
    }

    const deletedProject = projects[idx];
    projects.splice(idx, 1);
    writeProjects(projects);

    logChange(deletedProject.name, slug, 'deleted', 'project removed');

    res.json({ deleted: slug });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete project', details: err.message });
  }
});

// ---------------------------------------------------------------------------
// Backlog markdown parser
// ---------------------------------------------------------------------------

function parseBacklogMarkdown(content) {
  const items = [];
  const lines = content.split('\n');

  // Find "Last verified" date
  let lastVerified = null;
  const verifiedMatch = content.match(/Last verified:\s*(\d{4}-\d{2}-\d{2})/);
  if (verifiedMatch) lastVerified = verifiedMatch[1];

  // Identify sections by ## headers
  // Default to 'active' so backlogs without explicit ## Active header still parse
  let currentSection = 'active';
  let currentCategory = null;
  let headerColumns = [];
  let capabilities = [];

  for (const line of lines) {
    const trimmed = line.trim();

    // Section headers
    if (/^##\s+Capabilities/i.test(trimmed)) { currentSection = 'capabilities'; headerColumns = []; continue; }
    if (/^##\s+(Active|Backlog)/i.test(trimmed)) { currentSection = 'active'; currentCategory = null; headerColumns = []; continue; }
    if (/^##\s+Completed/i.test(trimmed)) { currentSection = 'completed'; currentCategory = null; headerColumns = []; continue; }
    if (/^##\s+Links/i.test(trimmed)) { currentSection = 'links'; continue; }
    if (/^##\s+Future/i.test(trimmed) || /^##\s+Reference/i.test(trimmed)) { currentSection = 'other'; continue; }

    // Category sub-headers within Active
    if (/^###\s+/.test(trimmed) && currentSection === 'active') {
      currentCategory = trimmed.replace(/^###\s+/, '').trim();
      headerColumns = [];
      continue;
    }

    if (!currentSection || currentSection === 'links' || currentSection === 'other') continue;

    // Table header row — detect column positions (first column must be ID, #, or Item)
    if (/^\|\s*(?:ID|#)\s*\|/i.test(trimmed) || /^\|\s*Item\s*\|/i.test(trimmed)) {
      // Split on | and drop first/last empty strings from leading/trailing pipes
      const raw = trimmed.split('|').map(c => c.trim().toLowerCase());
      headerColumns = raw.slice(1, raw.length - 1);
      continue;
    }

    // Skip separator rows
    if (/^\|[\s\-|:]+\|$/.test(trimmed)) continue;

    // Parse table data rows
    if (/^\|/.test(trimmed) && headerColumns.length > 0) {
      // Capabilities table rows → build capability objects (not items)
      if (currentSection === 'capabilities') {
        const raw = trimmed.split('|').map(c => c.trim());
        const cols = raw.slice(1, raw.length - 1);
        if (cols.length >= 2) {
          const cap = {};
          for (let i = 0; i < headerColumns.length && i < cols.length; i++) {
            const h = headerColumns[i];
            const v = cols[i];
            if (h === 'id') cap.id = v;
            else if (h === 'name') cap.name = v;
            else if (h === 'status') cap.status = v;
            else if (h === 'phase') cap.phase = v;
            else if (h === 'description' || h === 'desc') cap.description = v;
          }
          if (cap.id) capabilities.push(cap);
        }
        continue; // skip normal item parsing
      }

      const raw = trimmed.split('|').map(c => c.trim());
      const cols = raw.slice(1, raw.length - 1);
      if (cols.length < 2) continue;

      const item = { category: currentCategory };

      for (let i = 0; i < headerColumns.length && i < cols.length; i++) {
        const h = headerColumns[i];
        const v = cols[i];

        if (h === 'id' || h === '#') {
          item.id = v.replace(/^\[|\]$/g, '').replace(/^0+/, '') || '0';
        } else if (h === 'title' || h === 'name' || h === 'item') {
          item.title = v;
        } else if (h === 'description' || h === 'desc') {
          item.description = v;
        } else if (h === 'status') {
          item.status = normalizeStatus(v);
        } else if (h === 'priority') {
          item.priority = v;
        } else if (h === 'ticket') {
          item.hasTicket = v.toUpperCase() === 'Y';
        } else if (h === 'completed' || h === 'completion date' || h === 'done') {
          item.completed = v;
        } else if (h === 'capability') {
          item.capability = v || null;
        }
      }

      // Defaults
      if (!item.status && currentSection === 'completed') item.status = 'Done';
      if (!item.status) item.status = 'Open';
      if (!item.hasTicket) item.hasTicket = false;
      if (!item.id) item.id = item.title || '?';

      item.section = currentSection;
      items.push(item);
    }
  }

  // Enrich capabilities with linked item counts
  capabilities.forEach(cap => {
    const linked = items.filter(i => i.capability === cap.id);
    cap.item_count = linked.length;
    cap.items_done = linked.filter(i => i.status === 'Done').length;
  });

  // Build summary (count by status, not section — some backlogs have no ## Completed section)
  const summary = {
    total: items.length,
    open: items.filter(i => i.status === 'Open' || i.status === 'Future').length,
    inProgress: items.filter(i => i.status === 'In Progress').length,
    blocked: items.filter(i => i.status === 'Blocked').length,
    done: items.filter(i => i.status === 'Done').length,
  };

  return { items, capabilities, summary, lastVerified };
}

function normalizeStatus(raw) {
  const s = raw.toLowerCase().replace(/[^a-z\s-]/g, '').trim();
  if (/^(open|not started)/.test(s)) return 'Open';
  if (/^(in progress|in-progress|partial)/.test(s)) return 'In Progress';
  if (/^blocked/.test(s)) return 'Blocked';
  if (/^(done|complete)/.test(s)) return 'Done';
  if (/^future/.test(s)) return 'Future';
  if (/^superseded/.test(s)) return 'Done';
  return raw.trim();
}

// ---------------------------------------------------------------------------
// GET /api/projects/:slug/backlog
// ---------------------------------------------------------------------------

app.get('/api/projects/:slug/backlog', (req, res) => {
  try {
    const { slug } = req.params;
    const projects = readProjects();
    const project = projects.find(p => p.slug === slug);

    if (!project) {
      return res.status(404).json({ error: `Project not found: ${slug}` });
    }

    if (!project.path || !project.tracking_file) {
      return res.json({ items: [], summary: { total: 0, open: 0, inProgress: 0, blocked: 0, done: 0 }, status: 'no-backlog' });
    }

    const backlogPath = path.join(project.path, project.tracking_file);
    if (!fs.existsSync(backlogPath)) {
      return res.json({ items: [], summary: { total: 0, open: 0, inProgress: 0, blocked: 0, done: 0 }, status: 'no-backlog' });
    }

    const content = fs.readFileSync(backlogPath, 'utf8');
    const result = parseBacklogMarkdown(content);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read backlog', details: err.message });
  }
});

// ---------------------------------------------------------------------------
// GET /api/projects/:slug/backlog/:id
// ---------------------------------------------------------------------------

app.get('/api/projects/:slug/backlog/:id', (req, res) => {
  try {
    const { slug, id } = req.params;
    const projects = readProjects();
    const project = projects.find(p => p.slug === slug);

    if (!project) {
      return res.status(404).json({ error: `Project not found: ${slug}` });
    }

    if (!project.path) {
      return res.status(404).json({ error: 'Project has no path' });
    }

    // Look for ticket file: docs/tickets/{id padded}-*.md
    const ticketsDir = path.join(project.path, 'docs', 'tickets');
    const paddedId = id.padStart(3, '0');

    if (fs.existsSync(ticketsDir)) {
      const files = fs.readdirSync(ticketsDir);
      const ticketFile = files.find(f => f.startsWith(paddedId + '-') && f.endsWith('.md'));

      if (ticketFile) {
        const content = fs.readFileSync(path.join(ticketsDir, ticketFile), 'utf8');
        return res.json({ found: true, source: 'ticket', filename: ticketFile, content });
      }
    }

    // Fallback: return the backlog row data
    if (project.tracking_file) {
      const backlogPath = path.join(project.path, project.tracking_file);
      if (fs.existsSync(backlogPath)) {
        const content = fs.readFileSync(backlogPath, 'utf8');
        const { items } = parseBacklogMarkdown(content);
        const item = items.find(i => i.id === id || i.id === paddedId || i.id === String(parseInt(id)));
        if (item) {
          return res.json({ found: true, source: 'backlog-row', item });
        }
      }
    }

    res.json({ found: false });
  } catch (err) {
    res.status(500).json({ error: 'Failed to read ticket', details: err.message });
  }
});

// ---------------------------------------------------------------------------
// GET /api/nudges
// ---------------------------------------------------------------------------

app.get('/api/nudges', (req, res) => {
  try {
    if (!fs.existsSync(NUDGES_PATH)) {
      return res.json({ nudges: [], recommendation: null });
    }
    const raw = fs.readFileSync(NUDGES_PATH, 'utf8');
    const data = JSON.parse(raw);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read nudges', details: err.message });
  }
});

// ---------------------------------------------------------------------------
// GET /api/telos
// ---------------------------------------------------------------------------

app.get('/api/telos', (req, res) => {
  try {
    if (!fs.existsSync(TELOS_PATH)) {
      return res.json({ goals: [], raw: null });
    }
    const raw = fs.readFileSync(TELOS_PATH, 'utf8');

    // Parse TELOS goals (G1-G4) from the markdown
    const goals = [];
    const goalRegex = /\*\*G(\d+):\s*(.+?)\*\*/g;
    let match;
    while ((match = goalRegex.exec(raw)) !== null) {
      goals.push({ id: `G${match[1]}`, title: match[2].trim() });
    }

    // Parse Live Pulse section if it exists
    let livePulse = null;
    const pulseMatch = raw.match(/## Live Pulse\n([\s\S]*?)(?=\n## |\n---|\Z)/);
    if (pulseMatch) {
      livePulse = pulseMatch[1].trim();
    }

    res.json({ goals, livePulse, raw });
  } catch (err) {
    res.status(500).json({ error: 'Failed to read TELOS', details: err.message });
  }
});

// ---------------------------------------------------------------------------
// Start server (when run directly)
// ---------------------------------------------------------------------------

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`Dashboard running at http://localhost:${PORT}`));
}

module.exports = app;
