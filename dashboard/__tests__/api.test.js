const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const yaml = require('js-yaml');

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TEST_DATA_DIR = path.join(__dirname, 'tmp-data');
const TEST_YAML_PATH = path.join(TEST_DATA_DIR, 'projects.yaml');

const SAMPLE_YAML = `
projects:
  - slug: test-alpha
    name: Test Alpha
    domain: work
    status: active
    environment: local
    path: /projects/alpha
    tags: []
    notes: Alpha notes
    last_touched: "2026-01-01"
  - slug: test-beta
    name: Test Beta
    domain: personal
    status: concept
    environment: hybrid
    path: /projects/beta
    tags: []
    notes: Beta notes
    last_touched: "2026-01-02"
    tracking:
      backlog:
        - "Item one"
        - "Item two"
`.trimStart();

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

function request(options, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : undefined;
    const opts = {
      hostname: '127.0.0.1',
      port: options.port,
      path: options.path,
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...options.headers,
      },
    };
    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        let json;
        try { json = JSON.parse(data); } catch { json = data; }
        resolve({ status: res.statusCode, body: json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// Helpers to spin up / tear down the server
// ---------------------------------------------------------------------------

function startServer() {
  // Clear module cache so each test group gets a fresh server instance
  delete require.cache[require.resolve('../server')];
  const app = require('../server');
  return new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

function stopServer(srv) {
  return new Promise((resolve) => srv.close(resolve));
}

// ---------------------------------------------------------------------------
// Setup: ensure tmp-data dir exists with the sample YAML
// ---------------------------------------------------------------------------

function writeSampleYaml() {
  fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
  fs.writeFileSync(TEST_YAML_PATH, SAMPLE_YAML, 'utf8');
}

function readCurrentProjects() {
  const raw = fs.readFileSync(TEST_YAML_PATH, 'utf8');
  const doc = yaml.load(raw);
  return doc.projects;
}

// Point the server at our temp directory for all tests
process.env.DATA_PATH = TEST_DATA_DIR;

// ---------------------------------------------------------------------------
// GET /api/projects
// ---------------------------------------------------------------------------

describe('GET /api/projects', () => {
  let srv;
  let port;

  before(async () => {
    writeSampleYaml();
    srv = await startServer();
    port = srv.address().port;
  });

  after(async () => {
    await stopServer(srv);
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  });

  it('returns 200 with a projects array', async () => {
    const res = await request({ port, path: '/api/projects' });
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body.projects), 'body.projects should be an array');
  });

  it('returns both test projects', async () => {
    const res = await request({ port, path: '/api/projects' });
    assert.strictEqual(res.body.projects.length, 2);
  });

  it('projects have expected fields', async () => {
    const res = await request({ port, path: '/api/projects' });
    const alpha = res.body.projects.find((p) => p.slug === 'test-alpha');
    assert.ok(alpha, 'test-alpha not found');
    assert.strictEqual(alpha.name, 'Test Alpha');
    assert.strictEqual(alpha.domain, 'work');
    assert.strictEqual(alpha.status, 'active');
  });

  it('preserves tracking field from test-beta', async () => {
    const res = await request({ port, path: '/api/projects' });
    const beta = res.body.projects.find((p) => p.slug === 'test-beta');
    assert.ok(beta, 'test-beta not found');
    assert.ok(beta.tracking, 'tracking should exist on test-beta');
    assert.ok(Array.isArray(beta.tracking.backlog), 'tracking.backlog should be an array');
    assert.strictEqual(beta.tracking.backlog.length, 2);
  });
});

// ---------------------------------------------------------------------------
// PUT /api/projects/:slug
// ---------------------------------------------------------------------------

describe('PUT /api/projects/:slug', () => {
  let srv;
  let port;

  beforeEach(async () => {
    writeSampleYaml();
    srv = await startServer();
    port = srv.address().port;
  });

  afterEach(async () => {
    await stopServer(srv);
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  });

  it('updates a project status and returns 200', async () => {
    const res = await request(
      { port, path: '/api/projects/test-alpha', method: 'PUT' },
      { status: 'on-hold' }
    );
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, 'on-hold');
  });

  it('persists the change to YAML', async () => {
    await request(
      { port, path: '/api/projects/test-alpha', method: 'PUT' },
      { status: 'done' }
    );
    const projects = readCurrentProjects();
    const alpha = projects.find((p) => p.slug === 'test-alpha');
    assert.strictEqual(alpha.status, 'done');
  });

  it('preserves unmodified fields', async () => {
    await request(
      { port, path: '/api/projects/test-alpha', method: 'PUT' },
      { status: 'stalled' }
    );
    const projects = readCurrentProjects();
    const alpha = projects.find((p) => p.slug === 'test-alpha');
    assert.strictEqual(alpha.name, 'Test Alpha');
    assert.strictEqual(alpha.domain, 'work');
    assert.strictEqual(alpha.notes, 'Alpha notes');
  });

  it('returns 404 for unknown slug', async () => {
    const res = await request(
      { port, path: '/api/projects/does-not-exist', method: 'PUT' },
      { status: 'active' }
    );
    assert.strictEqual(res.status, 404);
  });

  it('returns 400 for invalid status', async () => {
    const res = await request(
      { port, path: '/api/projects/test-alpha', method: 'PUT' },
      { status: 'invalid-status' }
    );
    assert.strictEqual(res.status, 400);
  });
});

// ---------------------------------------------------------------------------
// POST /api/projects
// ---------------------------------------------------------------------------

describe('POST /api/projects', () => {
  let srv;
  let port;

  beforeEach(async () => {
    writeSampleYaml();
    srv = await startServer();
    port = srv.address().port;
  });

  afterEach(async () => {
    await stopServer(srv);
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  });

  it('creates a project and returns 201', async () => {
    const res = await request(
      { port, path: '/api/projects', method: 'POST' },
      { slug: 'test-gamma', name: 'Test Gamma', domain: 'work', status: 'not-started' }
    );
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.slug, 'test-gamma');
    assert.strictEqual(res.body.name, 'Test Gamma');
  });

  it('persists new project to YAML', async () => {
    await request(
      { port, path: '/api/projects', method: 'POST' },
      { slug: 'test-gamma', name: 'Test Gamma', domain: 'work' }
    );
    const projects = readCurrentProjects();
    const gamma = projects.find((p) => p.slug === 'test-gamma');
    assert.ok(gamma, 'test-gamma should exist in YAML');
    assert.strictEqual(gamma.name, 'Test Gamma');
  });

  it('returns 400 when name is missing', async () => {
    const res = await request(
      { port, path: '/api/projects', method: 'POST' },
      { slug: 'test-gamma', domain: 'work' }
    );
    assert.strictEqual(res.status, 400);
  });

  it('returns 400 when slug is missing', async () => {
    const res = await request(
      { port, path: '/api/projects', method: 'POST' },
      { name: 'Test Gamma', domain: 'work' }
    );
    assert.strictEqual(res.status, 400);
  });

  it('returns 409 for duplicate slug', async () => {
    const res = await request(
      { port, path: '/api/projects', method: 'POST' },
      { slug: 'test-alpha', name: 'Another Alpha', domain: 'work' }
    );
    assert.strictEqual(res.status, 409);
  });

  it('returns 400 for invalid domain', async () => {
    const res = await request(
      { port, path: '/api/projects', method: 'POST' },
      { slug: 'test-gamma', name: 'Test Gamma', domain: 'invalid-domain' }
    );
    assert.strictEqual(res.status, 400);
  });

  it('returns 400 for invalid environment', async () => {
    const res = await request(
      { port, path: '/api/projects', method: 'POST' },
      { slug: 'test-gamma', name: 'Test Gamma', domain: 'work', environment: 'bad-env' }
    );
    assert.strictEqual(res.status, 400);
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/projects/:slug
// ---------------------------------------------------------------------------

describe('DELETE /api/projects/:slug', () => {
  let srv;
  let port;

  beforeEach(async () => {
    writeSampleYaml();
    srv = await startServer();
    port = srv.address().port;
  });

  afterEach(async () => {
    await stopServer(srv);
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  });

  it('deletes a project and returns 200', async () => {
    const res = await request(
      { port, path: '/api/projects/test-alpha', method: 'DELETE' }
    );
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.deleted, 'test-alpha');
  });

  it('removes project from YAML', async () => {
    await request(
      { port, path: '/api/projects/test-alpha', method: 'DELETE' }
    );
    const projects = readCurrentProjects();
    const alpha = projects.find((p) => p.slug === 'test-alpha');
    assert.strictEqual(alpha, undefined, 'test-alpha should no longer exist in YAML');
  });

  it('returns 404 for unknown slug', async () => {
    const res = await request(
      { port, path: '/api/projects/does-not-exist', method: 'DELETE' }
    );
    assert.strictEqual(res.status, 404);
  });
});
