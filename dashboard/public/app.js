/* ============================================================
   app.js — 3-Tier Project Dashboard Client
   ============================================================ */

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let projects = [];
let nudges = {};
let telosData = {};
let currentFilter = 'all';     // 'all' | 'work' | 'personal'
let currentTier = 'projects';  // 'strategic' | 'projects' | 'detail'
let currentGrouping = 'status'; // 'status' | 'health'
let editingSlug = null;
let detailProject = null;      // project being viewed in tier-3

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

async function fetchProjects() {
  const res = await fetch('/api/projects');
  if (!res.ok) throw new Error(`Failed to fetch projects: ${res.status}`);
  const data = await res.json();
  projects = data.projects || [];
  renderCurrentView();
}

async function fetchNudges() {
  try {
    const res = await fetch('/api/nudges');
    if (res.ok) {
      nudges = await res.json();
      renderNudges();
    }
  } catch (e) {
    console.warn('Could not load nudges:', e);
  }
}

async function fetchTelos() {
  try {
    const res = await fetch('/api/telos');
    if (res.ok) {
      telosData = await res.json();
    }
  } catch (e) {
    console.warn('Could not load TELOS:', e);
  }
}

async function updateProject(slug, updates) {
  const res = await fetch(`/api/projects/${encodeURIComponent(slug)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `PUT failed: ${res.status}`);
  }
  return res.json();
}

async function createProject(data) {
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `POST failed: ${res.status}`);
  }
  return res.json();
}

async function deleteProject(slug) {
  const res = await fetch(`/api/projects/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `DELETE failed: ${res.status}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Health helpers
// ---------------------------------------------------------------------------

const HEALTH_COLORS = {
  hot: '#ef4444',
  warm: '#f59e0b',
  stale: '#a855f7',
  cold: '#6b7280',
  paused: '#374151',
  complete: '#22c55e',
  manual: '#6b7280',
};

function getHealthLabel(health) {
  const labels = {
    hot: 'Hot', warm: 'Warm', stale: 'Stale', cold: 'Cold',
    paused: 'Paused', complete: 'Complete', manual: 'Manual',
  };
  return labels[health] || health;
}

// ---------------------------------------------------------------------------
// Nudges rendering
// ---------------------------------------------------------------------------

function renderNudges() {
  const bar = document.getElementById('nudges-bar');
  const recEl = document.getElementById('nudges-recommendation');
  const listEl = document.getElementById('nudges-list');

  if (!nudges.nudges || nudges.nudges.length === 0) {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;

  if (nudges.recommendation) {
    recEl.textContent = nudges.recommendation;
    recEl.hidden = false;
  } else {
    recEl.hidden = true;
  }

  listEl.innerHTML = '';
  nudges.nudges.forEach((n) => {
    const item = document.createElement('div');
    item.className = `nudge-item nudge-${n.type}`;
    item.innerHTML = `<span class="nudge-type">${n.type}</span> <span class="nudge-msg">${escapeHtml(n.message)}</span>`;
    item.addEventListener('click', () => {
      const proj = projects.find((p) => p.slug === n.project);
      if (proj) openDetail(proj);
    });
    listEl.appendChild(item);
  });
}

// ---------------------------------------------------------------------------
// Strategic view (Tier 1)
// ---------------------------------------------------------------------------

function renderStrategicView() {
  const container = document.getElementById('telos-goals');
  container.innerHTML = '';

  const goals = telosData.goals || [];
  if (goals.length === 0) {
    container.innerHTML = '<p class="empty-message">No TELOS goals found. Ensure TELOS.md exists.</p>';
    return;
  }

  // Map mission tags to goals
  const missionToGoal = { 'telos-m1': 'G1', 'telos-m2': 'G1', 'telos-m3': 'G3' };

  goals.forEach((goal) => {
    const goalTag = `telos-${goal.id.toLowerCase()}`;

    // Find linked projects
    const linked = projects.filter((p) => {
      const tags = p.tags || [];
      if (tags.includes(goalTag)) return true;
      // Also match mission-linked projects
      return tags.some((t) => missionToGoal[t] === goal.id);
    });

    const card = document.createElement('div');
    card.className = 'strategic-goal';

    // Goal header
    const header = document.createElement('div');
    header.className = 'goal-header';
    header.innerHTML = `<span class="goal-id">${goal.id}</span> <span class="goal-title">${escapeHtml(goal.title)}</span>`;
    card.appendChild(header);

    // Linked projects
    const projList = document.createElement('div');
    projList.className = 'goal-projects';

    if (linked.length === 0) {
      projList.innerHTML = '<span class="text-muted">No linked projects</span>';
    } else {
      linked.forEach((p) => {
        const chip = document.createElement('span');
        chip.className = `project-chip health-${p.health || 'paused'}`;
        chip.textContent = p.name;
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          openDetail(p);
        });
        projList.appendChild(chip);
      });
    }
    card.appendChild(projList);

    // Stats
    const stats = document.createElement('div');
    stats.className = 'goal-stats';
    const activeCount = linked.filter((p) => p.status === 'active').length;
    const hotCount = linked.filter((p) => p.health === 'hot' || p.health === 'warm').length;
    const staleCount = linked.filter((p) => p.health === 'stale' || p.health === 'cold').length;
    stats.innerHTML = `
      <span>${linked.length} projects</span>
      <span>${activeCount} active</span>
      ${hotCount > 0 ? `<span class="stat-good">${hotCount} momentum</span>` : ''}
      ${staleCount > 0 ? `<span class="stat-warn">${staleCount} need attention</span>` : ''}
    `;
    card.appendChild(stats);

    // Click to filter projects view
    card.addEventListener('click', () => {
      switchTier('projects');
      // Filter to this goal's projects (use tag filter)
      highlightGoalProjects(linked.map((p) => p.slug));
    });

    container.appendChild(card);
  });
}

let highlightedSlugs = null;

function highlightGoalProjects(slugs) {
  highlightedSlugs = slugs;
  renderCurrentView();
  // Clear highlight after user interacts
  setTimeout(() => {
    highlightedSlugs = null;
  }, 10000);
}

// ---------------------------------------------------------------------------
// Detail view (Tier 3)
// ---------------------------------------------------------------------------

function openDetail(project) {
  detailProject = project;
  switchTier('detail');
  window.scrollTo(0, 0);
}

function renderDetailView() {
  if (!detailProject) return;
  const p = detailProject;
  const title = document.getElementById('detail-title');
  const content = document.getElementById('detail-content');

  title.textContent = p.name;
  content.innerHTML = '';

  // Health + status bar
  const statusBar = document.createElement('div');
  statusBar.className = 'detail-status-bar';
  statusBar.innerHTML = `
    <span class="health-dot ${p.health || 'paused'}"></span>
    <span>${getHealthLabel(p.health)}</span>
    <span class="detail-sep">|</span>
    <span>${p.status}</span>
    <span class="detail-sep">|</span>
    <span>${p.domain}</span>
    ${p.delegatable ? '<span class="delegate-badge">Delegatable</span>' : ''}
  `;
  content.appendChild(statusBar);

  // Phase
  if (p.phase) {
    const phaseEl = document.createElement('div');
    phaseEl.className = 'detail-section';
    phaseEl.innerHTML = `<h3>Phase</h3><p>${escapeHtml(p.phase)}</p>`;
    content.appendChild(phaseEl);
  }

  // Next action (editable)
  const naSection = document.createElement('div');
  naSection.className = 'detail-section';
  naSection.innerHTML = `<h3>Next Action</h3>`;
  const naRow = document.createElement('div');
  naRow.className = 'detail-editable-row';
  const naInput = document.createElement('input');
  naInput.type = 'text';
  naInput.className = 'detail-inline-input';
  naInput.value = p.next_action || '';
  naInput.placeholder = 'Define next concrete step...';
  const naSave = document.createElement('button');
  naSave.className = 'btn-inline-save';
  naSave.textContent = 'Save';
  naSave.addEventListener('click', async () => {
    try {
      await updateProject(p.slug, { next_action: naInput.value || null });
      p.next_action = naInput.value || null;
      naSave.textContent = 'Saved';
      setTimeout(() => { naSave.textContent = 'Save'; }, 1500);
    } catch (err) {
      alert(`Failed: ${err.message}`);
    }
  });
  naRow.appendChild(naInput);
  naRow.appendChild(naSave);
  naSection.appendChild(naRow);
  if (p.next_action_due) {
    const dueEl = document.createElement('div');
    dueEl.className = 'detail-due';
    dueEl.textContent = `Due: ${p.next_action_due}`;
    naSection.appendChild(dueEl);
  }
  content.appendChild(naSection);

  // Capabilities section (async loaded from backlog API)
  if (p.tracking_file && p.path) {
    const capSection = document.createElement('div');
    capSection.className = 'detail-section';
    capSection.innerHTML = '<h3>Capabilities</h3><div class="capabilities-loading">Loading...</div>';
    content.appendChild(capSection);

    fetch(`/api/projects/${encodeURIComponent(p.slug)}/backlog`)
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!data || !data.capabilities || data.capabilities.length === 0) {
          capSection.innerHTML = '<h3>Capabilities</h3><p class="text-muted">No capabilities defined</p>';
          return;
        }
        renderCapabilitiesSection(capSection, data.capabilities);
        // Also render backlog below (reuse the data, avoid duplicate fetch)
        if (data.items && data.items.length > 0) {
          const blSection = document.createElement('div');
          blSection.className = 'detail-section';
          renderBacklogSection(blSection, data, p.slug);
          if (capSection.nextSibling) {
            capSection.parentNode.insertBefore(blSection, capSection.nextSibling);
          } else {
            capSection.parentNode.appendChild(blSection);
          }
        }
      })
      .catch(() => {
        capSection.innerHTML = '<h3>Capabilities</h3><p class="text-muted">Could not load capabilities</p>';
      });
  } else if (p.capabilities && p.capabilities.total > 0) {
    // Fallback: render from projects.yaml summary (no backlog file)
    const capSection = document.createElement('div');
    capSection.className = 'detail-section';
    capSection.innerHTML = `<h3>Capabilities</h3><p class="text-muted">${p.capabilities.delivered} delivered, ${p.capabilities.in_progress} in progress, ${p.capabilities.planned} planned</p>`;
    content.appendChild(capSection);
  }

  // Delegation notes
  if (p.delegatable && p.delegation_notes) {
    const delSection = document.createElement('div');
    delSection.className = 'detail-section';
    delSection.innerHTML = `<h3>Delegation Notes</h3><p class="delegation-text">${escapeHtml(p.delegation_notes)}</p>`;
    content.appendChild(delSection);
  }

  // Blockers
  if (p.blockers && p.blockers.length > 0) {
    const blockSection = document.createElement('div');
    blockSection.className = 'detail-section';
    blockSection.innerHTML = `<h3>Blockers</h3><ul>${p.blockers.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`;
    content.appendChild(blockSection);
  }

  // Notes
  if (p.notes) {
    const notesSection = document.createElement('div');
    notesSection.className = 'detail-section';
    notesSection.innerHTML = `<h3>Notes</h3><p>${escapeHtml(p.notes)}</p>`;
    content.appendChild(notesSection);
  }

  // Meta
  const metaSection = document.createElement('div');
  metaSection.className = 'detail-section detail-meta';
  const metaParts = [];
  if (p.path) metaParts.push(`Path: ${p.path}`);
  if (p.last_touched) metaParts.push(`Last touched: ${p.last_touched}`);
  if (p.tracking_file) metaParts.push(`Tracking: ${p.tracking_file}`);
  if (p.environment) metaParts.push(`Environment: ${p.environment}`);
  metaSection.innerHTML = `<h3>Details</h3><p class="text-muted">${metaParts.join(' | ')}</p>`;
  content.appendChild(metaSection);

  // Edit button
  const editBtn = document.createElement('button');
  editBtn.className = 'btn-add';
  editBtn.textContent = 'Edit Project';
  editBtn.style.marginTop = '16px';
  editBtn.addEventListener('click', () => openModal(p));
  content.appendChild(editBtn);
}

// ---------------------------------------------------------------------------
// Backlog renderer
// ---------------------------------------------------------------------------

function renderBacklogSection(container, data, slug) {
  const { items, summary, capabilities } = data;
  const active = items.filter(i => i.section === 'active');
  const completed = items.filter(i => i.section === 'completed');

  container.innerHTML = '<h3>Backlog</h3>';

  // Summary bar
  const summaryBar = document.createElement('div');
  summaryBar.className = 'backlog-summary';
  summaryBar.innerHTML = `
    <span>${summary.total} items:</span>
    ${summary.open ? `<span class="bl-count bl-open">${summary.open} open</span>` : ''}
    ${summary.inProgress ? `<span class="bl-count bl-in-progress">${summary.inProgress} in progress</span>` : ''}
    ${summary.blocked ? `<span class="bl-count bl-blocked">${summary.blocked} blocked</span>` : ''}
    ${summary.done ? `<span class="bl-count bl-done">${summary.done} done</span>` : ''}
  `;
  container.appendChild(summaryBar);

  // Build capability lookup for names
  const capLookup = {};
  if (capabilities) {
    capabilities.forEach(cap => {
      capLookup[cap.id] = cap;
    });
  }

  // Group active items by capability
  if (active.length > 0) {
    const list = document.createElement('div');
    list.className = 'backlog-list';

    // Build groups: items with capability grouped under that cap, others under "Ungrouped"
    const groups = {};
    const groupOrder = [];
    active.forEach(item => {
      const key = item.capability || '_ungrouped';
      if (!groups[key]) {
        groups[key] = [];
        groupOrder.push(key);
      }
      groups[key].push(item);
    });

    // Sort: capability groups first (by ID), ungrouped last
    groupOrder.sort((a, b) => {
      if (a === '_ungrouped') return 1;
      if (b === '_ungrouped') return -1;
      return a.localeCompare(b, undefined, { numeric: true });
    });

    groupOrder.forEach(key => {
      // Render group header
      if (key !== '_ungrouped') {
        const cap = capLookup[key];
        const groupHeader = document.createElement('div');
        groupHeader.className = 'bl-cap-group-header';
        groupHeader.dataset.capability = key;
        const capName = cap ? cap.name : key;
        const capStatus = cap ? cap.status : '';
        const statusClass = capStatus ? `bl-cap-status-${capStatus.toLowerCase().replace(/\s+/g, '-')}` : '';
        groupHeader.innerHTML = `
          <span class="bl-cap-badge ${statusClass}">${escapeHtml(key)}</span>
          <span class="bl-cap-group-name">${escapeHtml(capName)}</span>
        `;
        list.appendChild(groupHeader);
      } else if (groupOrder.length > 1) {
        // Only show "General" header if there are also capability-grouped items
        const groupHeader = document.createElement('div');
        groupHeader.className = 'bl-cap-group-header';
        groupHeader.innerHTML = `
          <span class="bl-cap-badge bl-cap-status-none">--</span>
          <span class="bl-cap-group-name">General</span>
        `;
        list.appendChild(groupHeader);
      }

      groups[key].forEach(item => {
        const row = document.createElement('div');
        row.className = `backlog-item bl-status-${item.status.toLowerCase().replace(/\s+/g, '-')}`;
        if (item.capability) row.dataset.capability = item.capability;
        row.innerHTML = `
          <span class="bl-id">[${item.id.padStart(3, '0')}]</span>
          <span class="bl-priority bl-priority-${(item.priority || 'p3').toLowerCase()}">${escapeHtml(item.priority || '')}</span>
          <span class="bl-status-badge">${escapeHtml(item.status)}</span>
          <span class="bl-title">${escapeHtml(item.title || '')}</span>
          ${item.description ? `<span class="bl-desc-inline">${escapeHtml(item.description)}</span>` : ''}
          ${item.hasTicket ? '<span class="bl-ticket-badge" title="Has ticket file">T</span>' : ''}
        `;

        // Expandable detail
        const detail = document.createElement('div');
        detail.className = 'backlog-detail';
        detail.hidden = true;

        row.addEventListener('click', () => {
          if (!detail.hidden) {
            detail.hidden = true;
            return;
          }
          // Collapse any other open details
          container.querySelectorAll('.backlog-detail').forEach(d => { d.hidden = true; });

          if (detail.dataset.loaded) {
            detail.hidden = false;
            return;
          }

          if (item.hasTicket) {
            detail.innerHTML = '<p class="text-muted">Loading ticket...</p>';
            detail.hidden = false;
            fetch(`/api/projects/${encodeURIComponent(slug)}/backlog/${item.id}`)
              .then(r => r.ok ? r.json() : null)
              .then(ticketData => {
                if (ticketData && ticketData.found && ticketData.source === 'ticket') {
                  detail.innerHTML = `<pre class="bl-ticket-content">${escapeHtml(ticketData.content)}</pre>`;
                } else {
                  detail.innerHTML = `<p class="bl-description">${escapeHtml(item.description || 'No description')}</p>`;
                }
                detail.dataset.loaded = 'true';
              })
              .catch(() => {
                detail.innerHTML = `<p class="bl-description">${escapeHtml(item.description || 'No description')}</p>`;
                detail.dataset.loaded = 'true';
              });
          } else {
            detail.innerHTML = `<p class="bl-description">${escapeHtml(item.description || 'No description')}</p>`;
            detail.dataset.loaded = 'true';
            detail.hidden = false;
          }
        });

        list.appendChild(row);
        list.appendChild(detail);
      });
    });

    container.appendChild(list);
  }

  // Completed toggle
  if (completed.length > 0) {
    const toggle = document.createElement('button');
    toggle.className = 'backlog-completed-toggle';
    toggle.textContent = `Show ${completed.length} completed`;
    const completedList = document.createElement('div');
    completedList.className = 'backlog-completed-list';
    completedList.hidden = true;

    completed.forEach(item => {
      const row = document.createElement('div');
      row.className = 'backlog-item bl-status-done';
      row.innerHTML = `
        <span class="bl-id">[${item.id.padStart(3, '0')}]</span>
        <span class="bl-title bl-done-title">${escapeHtml(item.title || '')}</span>
        <span class="bl-completed-date">${escapeHtml(item.completed || '')}</span>
      `;
      completedList.appendChild(row);
    });

    toggle.addEventListener('click', () => {
      completedList.hidden = !completedList.hidden;
      toggle.textContent = completedList.hidden
        ? `Show ${completed.length} completed`
        : `Hide ${completed.length} completed`;
    });

    container.appendChild(toggle);
    container.appendChild(completedList);
  }
}

// ---------------------------------------------------------------------------
// Capabilities renderer
// ---------------------------------------------------------------------------

function renderCapabilitiesSection(container, capabilities) {
  container.innerHTML = '<h3>Capabilities</h3>';

  // Group by phase
  const phases = [];
  const phaseMap = {};
  capabilities.forEach(cap => {
    const phase = cap.phase || 'Ungrouped';
    if (!phaseMap[phase]) {
      phaseMap[phase] = [];
      phases.push(phase);
    }
    phaseMap[phase].push(cap);
  });

  phases.forEach(phase => {
    const group = document.createElement('div');
    group.className = 'cap-phase-group';

    const phaseLabel = document.createElement('div');
    phaseLabel.className = 'cap-phase-label';
    phaseLabel.textContent = phase;
    group.appendChild(phaseLabel);

    phaseMap[phase].forEach(cap => {
      const row = document.createElement('div');
      row.className = `cap-row cap-${cap.status.toLowerCase().replace(/\s+/g, '-')}`;
      if (cap.id) row.dataset.capability = cap.id;

      const icon = cap.status === 'Delivered' ? '\u2713' : cap.status === 'In Progress' ? '\u25CF' : '\u25CB';
      const iconClass = cap.status === 'Delivered' ? 'cap-delivered' : cap.status === 'In Progress' ? 'cap-in-progress' : 'cap-planned';

      // Count linked backlog items for this capability
      const itemCount = cap.item_count || 0;
      const itemBadge = itemCount > 0 ? `<span class="cap-item-count">${itemCount} item${itemCount > 1 ? 's' : ''}</span>` : '';

      row.innerHTML = `
        <span class="cap-icon ${iconClass}">${icon}</span>
        <span class="cap-id">${escapeHtml(cap.id)}</span>
        <span class="cap-name">${escapeHtml(cap.name)}</span>
        <span class="cap-status">${escapeHtml(cap.status)}</span>
        ${itemBadge}
      `;

      // Click to highlight related backlog items
      if (itemCount > 0) {
        row.style.cursor = 'pointer';
        row.addEventListener('click', () => {
          const capId = cap.id;
          const isActive = row.classList.contains('cap-highlight-active');

          // Clear all highlights
          document.querySelectorAll('.cap-highlight-active').forEach(el => el.classList.remove('cap-highlight-active'));
          document.querySelectorAll('.bl-highlight').forEach(el => el.classList.remove('bl-highlight'));
          document.querySelectorAll('.bl-cap-group-highlight').forEach(el => el.classList.remove('bl-cap-group-highlight'));
          document.querySelectorAll('.bl-dimmed').forEach(el => el.classList.remove('bl-dimmed'));

          if (!isActive) {
            // Highlight this capability row
            row.classList.add('cap-highlight-active');

            // Highlight matching backlog items and group header, dim others
            const backlogList = document.querySelector('.backlog-list');
            if (backlogList) {
              backlogList.querySelectorAll('.backlog-item').forEach(bi => {
                if (bi.dataset.capability === capId) {
                  bi.classList.add('bl-highlight');
                } else {
                  bi.classList.add('bl-dimmed');
                }
              });
              backlogList.querySelectorAll('.bl-cap-group-header').forEach(gh => {
                if (gh.dataset.capability === capId) {
                  gh.classList.add('bl-cap-group-highlight');
                } else {
                  gh.classList.add('bl-dimmed');
                }
              });

              // Scroll to the group header
              const targetHeader = backlogList.querySelector(`.bl-cap-group-header[data-capability="${capId}"]`);
              if (targetHeader) {
                targetHeader.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }
            }
          }
        });
      }

      group.appendChild(row);
    });

    container.appendChild(group);
  });

  // Progress bar
  const delivered = capabilities.filter(c => c.status === 'Delivered').length;
  const total = capabilities.length;
  const pct = total > 0 ? Math.round((delivered / total) * 100) : 0;

  const progress = document.createElement('div');
  progress.className = 'cap-progress';
  progress.innerHTML = `
    <div class="cap-progress-label">
      <span>${delivered} of ${total} capabilities delivered</span>
      <span>${pct}%</span>
    </div>
    <div class="cap-progress-bar">
      <div class="cap-progress-fill" style="width: ${pct}%"></div>
    </div>
  `;
  container.appendChild(progress);
}

// ---------------------------------------------------------------------------
// Tier switching
// ---------------------------------------------------------------------------

function switchTier(tier) {
  currentTier = tier;

  // Update tier nav buttons
  document.querySelectorAll('.tier-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tier === tier || (tier === 'detail' && btn.dataset.tier === 'projects'));
  });

  // Toggle visibility — hide ALL views first, then show the right one
  document.getElementById('strategic-view').hidden = true;
  document.getElementById('detail-view').hidden = true;
  document.getElementById('board-status').hidden = true;
  document.getElementById('board-health').hidden = true;

  if (tier === 'strategic') {
    document.getElementById('strategic-view').hidden = false;
  } else if (tier === 'detail') {
    document.getElementById('detail-view').hidden = false;
  } else {
    document.getElementById(currentGrouping === 'health' ? 'board-health' : 'board-status').hidden = false;
  }

  // Toggle topbar controls visibility
  document.querySelector('.filter-pills').style.display = tier === 'strategic' ? 'none' : '';
  document.querySelector('.topbar-right').style.display = tier === 'detail' ? 'none' : '';

  renderCurrentView();
}

function renderCurrentView() {
  if (currentTier === 'strategic') {
    renderStrategicView();
  } else if (currentTier === 'detail') {
    renderDetailView();
  } else {
    renderBoard();
  }
}

// ---------------------------------------------------------------------------
// Card element factory
// ---------------------------------------------------------------------------

function createCardElement(project) {
  const card = document.createElement('div');
  card.className = 'card';
  card.dataset.slug = project.slug;
  card.dataset.domain = project.domain || 'personal';
  card.draggable = true;

  // Apply domain filter
  if (currentFilter !== 'all' && project.domain !== currentFilter) {
    card.classList.add('filtered-out');
  }

  // Highlight if from goal filter
  if (highlightedSlugs && !highlightedSlugs.includes(project.slug)) {
    card.classList.add('dimmed');
  }

  // --- Card header ---
  const header = document.createElement('div');
  header.className = 'card-header';

  const nameRow = document.createElement('div');
  nameRow.className = 'card-name-row';

  // Health dot
  const healthDot = document.createElement('span');
  healthDot.className = `health-dot-sm ${project.health || 'paused'}`;
  healthDot.title = getHealthLabel(project.health);
  nameRow.appendChild(healthDot);

  const name = document.createElement('span');
  name.className = 'card-name';
  name.textContent = project.name;
  nameRow.appendChild(name);

  const badges = document.createElement('div');
  badges.className = 'card-badges';

  const domainBadge = document.createElement('span');
  domainBadge.className = `domain-badge ${project.domain || 'personal'}`;
  domainBadge.textContent = project.domain === 'work' ? 'W' : 'P';
  badges.appendChild(domainBadge);

  if (project.delegatable) {
    const delBadge = document.createElement('span');
    delBadge.className = 'delegate-badge-sm';
    delBadge.textContent = 'D';
    delBadge.title = 'Delegatable to Claude';
    badges.appendChild(delBadge);
  }

  header.appendChild(nameRow);
  header.appendChild(badges);
  card.appendChild(header);

  // --- Capability progress ---
  if (project.capabilities && project.capabilities.total > 0) {
    const caps = project.capabilities;

    // Compact view: progress bar + current focus
    const compactCap = document.createElement('div');
    compactCap.className = 'card-cap-bar';
    const pct = caps.total > 0 ? Math.round((caps.delivered / caps.total) * 100) : 0;
    compactCap.innerHTML = `
      <div class="card-cap-label">
        <span>${caps.delivered}/${caps.total} capabilities</span>
        ${project.phase ? `<span>${escapeHtml(project.phase)}</span>` : ''}
      </div>
      <div class="card-cap-track"><div class="card-cap-fill" style="width:${pct}%"></div></div>
    `;
    if (caps.current_focus) {
      const focusEl = document.createElement('div');
      focusEl.className = 'card-cap-focus';
      focusEl.innerHTML = `<span class="cap-icon cap-in-progress">\u25CF</span>${escapeHtml(caps.current_focus)}`;
      compactCap.appendChild(focusEl);
    }
    card.appendChild(compactCap);

    // Detailed view: mini capability list
    const detailedCap = document.createElement('div');
    detailedCap.className = 'card-details card-cap-list-container';
    let detailHtml = '';
    if (caps.delivered > 0) detailHtml += `<div class="card-cap-list-item"><span class="cap-icon cap-delivered">\u2713</span><span>${caps.delivered} delivered</span></div>`;
    if (caps.in_progress > 0) detailHtml += `<div class="card-cap-list-item"><span class="cap-icon cap-in-progress">\u25CF</span><span>${caps.in_progress} in progress${caps.current_focus ? ': ' + escapeHtml(caps.current_focus) : ''}</span></div>`;
    if (caps.planned > 0) detailHtml += `<div class="card-cap-list-item"><span class="cap-icon cap-planned">\u25CB</span><span>${caps.planned} planned</span></div>`;
    detailedCap.innerHTML = detailHtml;
    card.appendChild(detailedCap);

  } else if (project.phase && project.phase !== 'Not started' && project.phase !== 'Complete') {
    // Fallback for projects without capabilities -- show phase
    const phaseEl = document.createElement('div');
    phaseEl.className = 'card-phase';
    phaseEl.textContent = project.phase;
    card.appendChild(phaseEl);
  }

  // --- Next action ---
  if (project.next_action) {
    const naEl = document.createElement('div');
    naEl.className = 'card-next-action';
    let naText = project.next_action;
    if (project.next_action_due) naText += ` (by ${project.next_action_due})`;
    naEl.textContent = naText;
    card.appendChild(naEl);
  }

  // --- Due date badge ---
  if (project.due_date) {
    const dueEl = document.createElement('div');
    const dueDate = new Date(project.due_date + 'T00:00:00');
    const now = new Date();
    const diffDays = Math.floor((dueDate - now) / (1000 * 60 * 60 * 24));
    dueEl.className = 'card-due';
    if (diffDays < 0) {
      dueEl.classList.add('overdue');
      dueEl.textContent = `Overdue: ${project.due_date}`;
    } else if (diffDays <= 7) {
      dueEl.classList.add('due-soon');
      dueEl.textContent = `Due: ${project.due_date} (${diffDays}d)`;
    } else {
      dueEl.textContent = `Due: ${project.due_date}`;
    }
    card.appendChild(dueEl);
  }

  // --- Tags (compact) ---
  const tags = Array.isArray(project.tags) ? project.tags : [];
  if (tags.length > 0) {
    const tagsEl = document.createElement('div');
    tagsEl.className = 'card-tags';
    tags.forEach((tag) => {
      const span = document.createElement('span');
      span.className = 'tag';
      span.textContent = tag.trim();
      tagsEl.appendChild(span);
    });
    card.appendChild(tagsEl);
  }

  // --- Detailed section ---
  const details = document.createElement('div');
  details.className = 'card-details';

  const meta = document.createElement('div');
  meta.className = 'card-meta';
  const metaLines = [];
  if (project.environment) metaLines.push(`Env: ${project.environment}`);
  if (project.last_touched) metaLines.push(`Last: ${project.last_touched}`);
  if (project.tracking_file) metaLines.push(`Track: ${project.tracking_file}`);
  meta.textContent = metaLines.join(' | ');
  details.appendChild(meta);

  if (project.notes) {
    const notesEl = document.createElement('div');
    notesEl.className = 'card-notes';
    notesEl.textContent = project.notes;
    details.appendChild(notesEl);
  }

  card.appendChild(details);

  // --- Click to open detail ---
  card.addEventListener('click', () => openDetail(project));

  // --- Drag events ---
  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', project.slug);
    card.classList.add('dragging');
  });

  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
  });

  return card;
}

// ---------------------------------------------------------------------------
// Render board
// ---------------------------------------------------------------------------

function renderBoard() {
  if (currentGrouping === 'status') {
    renderBoardByStatus();
  } else {
    renderBoardByHealth();
  }
}

function renderBoardByStatus() {
  document.getElementById('board-status').hidden = false;
  document.getElementById('board-health').hidden = true;

  document.querySelectorAll('#board-status .column-cards').forEach((col) => {
    col.innerHTML = '';
  });

  projects.forEach((project) => {
    const status = project.status || 'idea';
    const container = document.querySelector(`#board-status .column-cards[data-status="${status}"]`);
    if (!container) return;
    container.appendChild(createCardElement(project));
  });

  updateColumnCounts();
}

function renderBoardByHealth() {
  document.getElementById('board-status').hidden = true;
  document.getElementById('board-health').hidden = false;

  document.querySelectorAll('#board-health .column-cards').forEach((col) => {
    col.innerHTML = '';
  });

  projects.forEach((project) => {
    const health = project.health || 'paused';
    // Map 'manual' to 'paused' for display
    const col = health === 'manual' ? 'paused' : health;
    const container = document.querySelector(`#board-health .column-cards[data-health="${col}"]`);
    if (!container) return;
    container.appendChild(createCardElement(project));
  });

  updateHealthCounts();
}

// ---------------------------------------------------------------------------
// Column counts
// ---------------------------------------------------------------------------

function updateColumnCounts() {
  document.querySelectorAll('#board-status .column-cards').forEach((container) => {
    const status = container.dataset.status;
    const visible = container.querySelectorAll('.card:not(.filtered-out)').length;
    const badge = document.querySelector(`.column-count[data-count-for="${status}"]`);
    if (badge) badge.textContent = visible;
  });
}

function updateHealthCounts() {
  document.querySelectorAll('#board-health .column-cards').forEach((container) => {
    const health = container.dataset.health;
    const visible = container.querySelectorAll('.card:not(.filtered-out)').length;
    const badge = document.querySelector(`.column-count[data-count-for-health="${health}"]`);
    if (badge) badge.textContent = visible;
  });
}

// ---------------------------------------------------------------------------
// Domain Filter
// ---------------------------------------------------------------------------

function applyFilter(filter) {
  currentFilter = filter;

  document.querySelectorAll('.pill').forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.filter === filter);
  });

  document.querySelectorAll('.card').forEach((card) => {
    const domain = card.dataset.domain;
    if (filter === 'all' || domain === filter) {
      card.classList.remove('filtered-out');
    } else {
      card.classList.add('filtered-out');
    }
  });

  updateColumnCounts();
  updateHealthCounts();
}

// ---------------------------------------------------------------------------
// View Toggle (Compact / Detailed)
// ---------------------------------------------------------------------------

function applyViewToggle(detailed) {
  document.body.classList.toggle('detailed', detailed);
}

// ---------------------------------------------------------------------------
// Grouping Toggle (Status / Health)
// ---------------------------------------------------------------------------

function applyGroupToggle(byHealth) {
  currentGrouping = byHealth ? 'health' : 'status';
  if (currentTier === 'projects') {
    renderBoard();
  }
}

// ---------------------------------------------------------------------------
// Drag & Drop
// ---------------------------------------------------------------------------

function setupDragDrop() {
  // Status columns
  document.querySelectorAll('#board-status .column-cards').forEach((container) => {
    setupDropZone(container, 'status');
  });
}

function setupDropZone(container, type) {
  container.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    container.classList.add('drag-over');
  });

  container.addEventListener('dragleave', (e) => {
    if (!container.contains(e.relatedTarget)) {
      container.classList.remove('drag-over');
    }
  });

  container.addEventListener('drop', async (e) => {
    e.preventDefault();
    container.classList.remove('drag-over');

    const slug = e.dataTransfer.getData('text/plain');
    const newValue = container.dataset.status;
    if (!slug || !newValue) return;

    const project = projects.find((p) => p.slug === slug);
    if (!project || project.status === newValue) return;

    const today = new Date().toISOString().slice(0, 10);
    try {
      await updateProject(slug, { status: newValue, last_touched: today });
      await fetchProjects();
    } catch (err) {
      console.error('Drop update failed:', err);
      alert(`Failed to update project: ${err.message}`);
    }
  });
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

function openModal(project = null) {
  editingSlug = project ? project.slug : null;

  const overlay = document.getElementById('modal-overlay');
  const title = document.getElementById('modal-title');
  const btnDelete = document.getElementById('btn-delete');
  const slugInput = document.getElementById('field-slug');

  if (project) {
    title.textContent = 'Edit Project';
    btnDelete.hidden = false;
    slugInput.readOnly = true;
  } else {
    title.textContent = 'New Project';
    btnDelete.hidden = true;
    slugInput.readOnly = false;
  }

  document.getElementById('field-name').value = project?.name || '';
  slugInput.value = project?.slug || '';
  document.getElementById('field-domain').value = project?.domain || 'personal';
  document.getElementById('field-status').value = project?.status || 'idea';
  document.getElementById('field-phase').value = project?.phase || '';
  document.getElementById('field-environment').value = project?.environment || 'local';
  document.getElementById('field-last-touched').value = project?.last_touched || '';
  document.getElementById('field-path').value = project?.path || '';
  document.getElementById('field-due-date').value = project?.due_date || '';
  document.getElementById('field-next-action').value = project?.next_action || '';
  document.getElementById('field-next-action-due').value = project?.next_action_due || '';
  document.getElementById('field-delegatable').value = project?.delegatable ? 'true' : 'false';
  document.getElementById('field-delegation-notes').value = project?.delegation_notes || '';
  document.getElementById('field-notes').value = project?.notes || '';

  const tags = Array.isArray(project?.tags) ? project.tags.join(', ') : (project?.tags || '');
  document.getElementById('field-tags').value = tags;

  overlay.classList.add('open');
  document.getElementById('field-name').focus();
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
  editingSlug = null;
}

function generateSlug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function getFormData() {
  const name = document.getElementById('field-name').value.trim();
  const slug = document.getElementById('field-slug').value.trim();
  const domain = document.getElementById('field-domain').value;
  const status = document.getElementById('field-status').value;
  const phase = document.getElementById('field-phase').value.trim();
  const environment = document.getElementById('field-environment').value;
  const last_touched = document.getElementById('field-last-touched').value;
  const path = document.getElementById('field-path').value.trim();
  const notes = document.getElementById('field-notes').value.trim();
  const delegatable = document.getElementById('field-delegatable').value === 'true';
  const delegation_notes = document.getElementById('field-delegation-notes').value.trim();

  const tagsRaw = document.getElementById('field-tags').value;
  const tags = tagsRaw.split(',').map((t) => t.trim()).filter(Boolean);

  const due_date = document.getElementById('field-due-date').value;
  const next_action = document.getElementById('field-next-action').value.trim();
  const next_action_due = document.getElementById('field-next-action-due').value;

  const data = { name, slug, domain, status, environment, notes, tags, delegatable };
  if (phase) data.phase = phase;
  if (delegation_notes) data.delegation_notes = delegation_notes;
  if (last_touched) data.last_touched = last_touched;
  if (path) data.path = path;
  data.due_date = due_date || null;
  data.next_action = next_action || null;
  data.next_action_due = next_action_due || null;

  return data;
}

async function handleFormSubmit(e) {
  e.preventDefault();
  const data = getFormData();

  if (!data.name) {
    alert('Project name is required.');
    return;
  }
  if (!data.slug) {
    alert('Slug is required.');
    return;
  }

  const btnSave = document.getElementById('btn-save');
  btnSave.disabled = true;
  btnSave.textContent = 'Saving...';

  try {
    if (editingSlug) {
      const { slug, ...updates } = data;
      await updateProject(editingSlug, updates);
    } else {
      await createProject(data);
    }
    closeModal();
    await fetchProjects();
  } catch (err) {
    alert(`Failed to save: ${err.message}`);
  } finally {
    btnSave.disabled = false;
    btnSave.textContent = 'Save';
  }
}

async function handleDelete() {
  if (!editingSlug) return;
  const project = projects.find((p) => p.slug === editingSlug);
  if (!confirm(`Delete "${project?.name || editingSlug}"? This cannot be undone.`)) return;

  try {
    await deleteProject(editingSlug);
    closeModal();
    await fetchProjects();
  } catch (err) {
    alert(`Failed to delete: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Auto-slug
// ---------------------------------------------------------------------------

function setupAutoSlug() {
  const nameInput = document.getElementById('field-name');
  const slugInput = document.getElementById('field-slug');
  nameInput.addEventListener('input', () => {
    if (!slugInput.readOnly) {
      slugInput.value = generateSlug(nameInput.value);
    }
  });
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

function init() {
  // Filter pills
  document.querySelectorAll('.pill').forEach((pill) => {
    pill.addEventListener('click', () => applyFilter(pill.dataset.filter));
  });

  // Tier navigation
  document.querySelectorAll('.tier-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTier(btn.dataset.tier));
  });

  // View toggle
  const viewToggle = document.getElementById('view-toggle');
  viewToggle.addEventListener('change', () => applyViewToggle(viewToggle.checked));

  // Group toggle
  const groupToggle = document.getElementById('group-toggle');
  groupToggle.addEventListener('change', () => applyGroupToggle(groupToggle.checked));

  // Detail back button
  document.getElementById('detail-back').addEventListener('click', () => switchTier('projects'));

  // New project
  document.getElementById('btn-new-project').addEventListener('click', () => openModal(null));

  // Modal
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('btn-cancel').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-overlay')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  // Form
  document.getElementById('project-form').addEventListener('submit', handleFormSubmit);
  document.getElementById('btn-delete').addEventListener('click', handleDelete);

  // Auto-slug
  setupAutoSlug();

  // Drag & drop
  setupDragDrop();

  // Load data
  Promise.all([fetchProjects(), fetchNudges(), fetchTelos()]).catch((err) => {
    console.error('Failed to load data:', err);
  });
}

document.addEventListener('DOMContentLoaded', init);
