import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { boot, bearer, ORBIT, VIEWER, OPERATOR } from './helpers.mjs';

// Frozen rizzstack.attempt/1 vocabulary (8 values) and the client lifecycle it
// is derived from (16 values). These are written out here on purpose: this is
// the approved specification, not a mirror of an implementation constant.
const SERVED_STATES = ['queued', 'provisioning', 'running', 'backoff', 'succeeded', 'failed', 'cancelled', 'unknown'];
const LIFECYCLE_STATES = [
  'queued', 'launcher_queued', 'dispatching', 'starting', 'running', 'backoff', 'disconnected',
  'cancel_requested', 'outcome_unknown', 'not_started', 'succeeded', 'failed', 'cancelled',
  'superseded', 'accepted', 'rejected',
];
const DEMO_ATTEMPT_STATES = ['queued', 'launcher_queued', 'running', 'disconnected', 'cancel_requested', 'outcome_unknown', 'not_started', 'succeeded', 'failed', 'cancelled', 'superseded'];
const SERVED_BY_LIFECYCLE = {
  queued: 'queued',
  launcher_queued: 'queued',
  dispatching: 'provisioning',
  starting: 'provisioning',
  running: 'running',
  backoff: 'backoff',
  disconnected: 'backoff',
  cancel_requested: 'running',
  outcome_unknown: 'unknown',
  not_started: 'failed',
  succeeded: 'succeeded',
  failed: 'failed',
  cancelled: 'cancelled',
  superseded: 'cancelled',
  accepted: 'succeeded',
  rejected: 'succeeded',
  provisioning: 'provisioning',
};

test('demo mode fills every panel', async () => {
  const ctx = await boot({ demo: true, tokens: new Map() });
  try {
    const health = await fetch(`${ctx.base}/healthz`);
    assert.equal((await health.json()).demo, true);
    const board = await fetch(`${ctx.base}/api/v1/board`);
    const tasks = (await board.json()).tasks;
    for (const column of ['todo', 'doing', 'review', 'blocked', 'done']) {
      assert.ok(tasks.some(task => task.column === column), column);
    }
    assert.ok(tasks.some(task => task.groupName === 'Comfyrizz build'));
    const attempts = (await (await fetch(`${ctx.base}/api/v1/attempts`)).json()).attempts;
    for (const attempt of attempts) assert.ok(SERVED_STATES.includes(attempt.state), `${attempt.attemptId} serves ${attempt.state}`);
    for (const state of DEMO_ATTEMPT_STATES) assert.ok(attempts.some(attempt => attempt.client_state === state), state);
    for (const attempt of attempts) {
      assert.ok(LIFECYCLE_STATES.includes(attempt.client_state), `${attempt.attemptId} client_state ${attempt.client_state}`);
      assert.equal(attempt.remote_state, attempt.client_state, `${attempt.attemptId} remote_state`);
    }
    const demoMapped = {
      att_lqueue: ['launcher_queued', 'queued'],
      att_disc: ['disconnected', 'backoff'],
      att_cancel: ['cancel_requested', 'running'],
      att_unknown: ['outcome_unknown', 'unknown'],
      att_notstarted: ['not_started', 'failed'],
      att_super: ['superseded', 'cancelled'],
    };
    for (const [attemptId, [clientState, servedState]] of Object.entries(demoMapped)) {
      const attempt = attempts.find(item => item.attemptId === attemptId);
      assert.ok(attempt, attemptId);
      assert.equal(attempt.client_state, clientState, attemptId);
      assert.equal(attempt.remote_state, clientState, attemptId);
      assert.equal(attempt.state, servedState, attemptId);
    }
    const running = attempts.find(attempt => attempt.attemptId === 'att_ok');
    const detail = await (await fetch(`${ctx.base}/api/v1/attempts/${running.attemptId}`)).json();
    assert.equal(detail.attempt.client_state, 'succeeded');
    assert.equal(detail.attempt.remote_state, 'succeeded');
    assert.equal(detail.attempt.state, 'succeeded');
    assert.ok(detail.attempt.files.some(file => /^[a-f0-9]{64}$/.test(file.sha256)));
    const stats = await (await fetch(`${ctx.base}/api/v1/stats`)).json();
    assert.ok(stats.samples.length > 10);
    assert.ok(stats.models.some(model => model.model === 'deepseek-v4.1-flash'));
    assert.ok(stats.throughput.length > 0);
    const grok = await (await fetch(`${ctx.base}/api/v1/grok`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'groups', op: 'state', group: 'g-comfy' }) })).json();
    const cards = grok.data.cards;
    assert.ok(cards.some(card => card.needsHuman === true));
    assert.ok(cards.some(card => card.disposition === 'auto_approved' && card.needsHuman === false));
    const overview = await (await fetch(`${ctx.base}/api/v1/overview`)).json();
    assert.ok(overview.inFlight.length > 0);
    assert.ok(overview.launchers.some(node => node.node === 'brrrrrrrr'));
    const page = await fetch(`${ctx.base}/`);
    assert.match(await page.text(), /Orbit Control Plane/);
  } finally { await ctx.stop(); }
});

test('board ingest round trip and move intent', async () => {
  const ctx = await boot();
  try {
    const ingest = await fetch(`${ctx.base}/api/v1/ingest/board`, {
      method: 'POST', headers: bearer(ORBIT),
      body: JSON.stringify({ groups: [{ id: 'g1', name: 'Comfyrizz build', tasks: [{ id: 't1', title: 'Pin the image', status: 'working', owner: 'hermes', summary: 'running' }] }] }),
    });
    assert.equal(ingest.status, 200);
    const board = await (await fetch(`${ctx.base}/api/v1/board`, { headers: bearer(VIEWER) })).json();
    assert.equal(board.tasks[0].column, 'doing');
    const moved = await fetch(`${ctx.base}/api/v1/control/tasks/t1/move`, {
      method: 'POST', headers: bearer(OPERATOR), body: JSON.stringify({ column: 'review', note: 'ready' }),
    });
    assert.equal(moved.status, 202);
    const after = await (await fetch(`${ctx.base}/api/v1/board/tasks/t1`, { headers: bearer(VIEWER) })).json();
    assert.equal(after.task.column, 'review');
    assert.ok(after.task.history.length >= 2);
  } finally { await ctx.stop(); }
});

test('sse receives an update after ingest', async () => {
  const ctx = await boot();
  let req;
  let timer;
  try {
    const hit = new Promise((resolve, reject) => {
      req = http.get(`${ctx.base}/api/v1/stream`, { headers: bearer(VIEWER) }, res => {
        res.setEncoding('utf8');
        let buf = '';
        res.on('data', chunk => {
          buf += chunk;
          if (buf.includes('heartbeat')) {
            clearTimeout(timer);
            req.destroy();
            resolve(buf);
          }
        });
      });
      req.on('error', error => { if (error.code !== 'ECONNRESET') reject(error); });
      timer = setTimeout(() => { req.destroy(); reject(new Error('sse timed out')); }, 3000);
    });
    await new Promise(resolve => setTimeout(resolve, 50));
    await fetch(`${ctx.base}/api/v1/ingest/heartbeat`, {
      method: 'POST', headers: bearer(ORBIT), body: JSON.stringify({ kind: 'orbit', detail: 'up' }),
    });
    const payload = await hit;
    assert.match(payload, /event: update/);
  } finally { clearTimeout(timer); req?.destroy(); await ctx.stop(); }
});

test('every lifecycle state is served through the attempt/1 table', async () => {
  const ctx = await boot();
  try {
    const rows = [...LIFECYCLE_STATES, 'provisioning', 'mystery_state'].map((state, index) => ({
      attemptId: `att_map_${index}`,
      taskId: `t_map_${index}`,
      state,
      node: 'node-a',
    }));
    const ingest = await fetch(`${ctx.base}/api/v1/ingest/attempts`, {
      method: 'POST', headers: bearer(ORBIT), body: JSON.stringify({ attempts: rows }),
    });
    assert.equal(ingest.status, 200);
    const served = (await (await fetch(`${ctx.base}/api/v1/attempts`, { headers: bearer(VIEWER) })).json()).attempts;
    const byId = new Map(served.map(attempt => [attempt.attemptId, attempt]));
    for (const row of rows) {
      const attempt = byId.get(row.attemptId);
      assert.ok(attempt, row.state);
      assert.ok(SERVED_STATES.includes(attempt.state), `${row.state} served ${attempt.state}`);
    }
    for (const row of rows) {
      const attempt = byId.get(row.attemptId);
      assert.equal(attempt.state, SERVED_BY_LIFECYCLE[row.state] ?? 'unknown', row.state);
      assert.equal(attempt.remote_state, row.state, row.state);
      assert.equal(attempt.client_state, LIFECYCLE_STATES.includes(row.state) ? row.state : null, row.state);
    }
    const unknownId = `att_map_${LIFECYCLE_STATES.length + 1}`;
    const detail = await (await fetch(`${ctx.base}/api/v1/attempts/${unknownId}`, { headers: bearer(VIEWER) })).json();
    assert.equal(detail.attempt.state, 'unknown');
    assert.equal(detail.attempt.remote_state, 'mystery_state');
    assert.equal(detail.attempt.client_state, null);
  } finally { await ctx.stop(); }
});

test('the review and retry guards decide on the client lifecycle', async () => {
  const ctx = await boot();
  try {
    const ingest = await fetch(`${ctx.base}/api/v1/ingest/attempts`, {
      method: 'POST', headers: bearer(ORBIT),
      body: JSON.stringify({ attempts: [
        { attemptId: 'att_done', state: 'succeeded', taskId: 't1', node: 'node-a' },
        { attemptId: 'att_live', state: 'running', taskId: 't2', node: 'node-a' },
        { attemptId: 'att_cancelling', state: 'cancel_requested', taskId: 't3', node: 'node-a' },
        { attemptId: 'att_accepted', state: 'accepted', taskId: 't4', node: 'node-a' },
        { attemptId: 'att_failed', state: 'failed', taskId: 't5', node: 'node-a' },
        { attemptId: 'att_rejected', state: 'rejected', taskId: 't6', node: 'node-a' },
      ] }),
    });
    assert.equal(ingest.status, 200);
    const control = (attemptId, action, body = {}) => fetch(`${ctx.base}/api/v1/control/attempts/${attemptId}/${action}`, {
      method: 'POST', headers: bearer(OPERATOR), body: JSON.stringify(body),
    });
    assert.equal((await control('att_done', 'review', { accepted: true })).status, 202);
    assert.equal((await control('att_live', 'review', { accepted: true })).status, 409);
    assert.equal((await control('att_accepted', 'review', { accepted: true })).status, 409, 'accepted is already reviewed');
    assert.equal((await control('att_live', 'retry')).status, 409);
    assert.equal((await control('att_cancelling', 'retry')).status, 202, 'a cancelling attempt is retryable');
    assert.equal((await control('att_failed', 'retry')).status, 202);
    assert.equal((await control('att_rejected', 'review', { accepted: true })).status, 409, 'rejected serves succeeded but is not reviewable');
  } finally { await ctx.stop(); }
});
