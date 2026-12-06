import { after, afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPrimeServer } from '../src/server.js';
import { createDatabase } from '../src/database.js';

const tempDirs = [];

function createTempWorker(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'primeforge-worker-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'worker.mjs');
  fs.writeFileSync(filePath, code, 'utf8');
  return filePath;
}

async function startTestServer(options = {}) {
  const instance = createPrimeServer({
    dbPath: ':memory:',
    ...options,
  });
  const server = await instance.listen(0);
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { instance, baseUrl };
}

describe('PrimeForge REST API', () => {
  const activeInstances = [];

  afterEach(async () => {
    while (activeInstances.length > 0) {
      const instance = activeInstances.pop();
      await instance.shutdown();
    }
  });

  after(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
    }
  });

  it('responds with ok on GET /health', async () => {
    const { instance, baseUrl } = await startTestServer();
    activeInstances.push(instance);

    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });

  it('generates primes and records execution metadata in SQLite', async () => {
    const { instance, baseUrl } = await startTestServer();
    activeInstances.push(instance);

    const response = await fetch(`${baseUrl}/api/primes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 1, to: 10, algorithm: 'sieve' }),
    });

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.from, 1);
    assert.equal(body.to, 10);
    assert.equal(body.algorithm, 'sieve');
    assert.deepEqual(body.primes, [2, 3, 5, 7]);
    assert.equal(body.count, 4);
    assert.equal(typeof body.elapsedMs, 'number');

    const historyResponse = await fetch(`${baseUrl}/api/executions?limit=20&offset=0`);
    assert.equal(historyResponse.status, 200);
    const history = await historyResponse.json();
    assert.equal(history.total, 1);
    assert.equal(history.limit, 20);
    assert.equal(history.offset, 0);
    assert.equal(history.executions.length, 1);

    const record = history.executions[0];
    assert.equal(record.from, 1);
    assert.equal(record.to, 10);
    assert.equal(record.algorithm, 'sieve');
    assert.equal(record.count, 4);
    assert.equal(typeof record.elapsedMs, 'number');
    assert.ok(!Number.isNaN(Date.parse(record.timestamp)));
    assert.equal('primes' in record, false);
  });

  it('returns execution history ordered from newest to oldest with pagination', async () => {
    const { instance, baseUrl } = await startTestServer();
    activeInstances.push(instance);

    for (const payload of [
      { from: 1, to: 5, algorithm: 'trial' },
      { from: 1, to: 10, algorithm: 'sieve' },
      { from: 10, to: 20, algorithm: 'segmented' },
    ]) {
      const res = await fetch(`${baseUrl}/api/primes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 200);
    }

    const page1Res = await fetch(`${baseUrl}/api/executions?limit=2&offset=0`);
    assert.equal(page1Res.status, 200);
    const page1 = await page1Res.json();
    assert.equal(page1.total, 3);
    assert.equal(page1.executions.length, 2);
    assert.equal(page1.executions[0].algorithm, 'segmented');
    assert.equal(page1.executions[1].algorithm, 'sieve');

    const page2Res = await fetch(`${baseUrl}/api/executions?limit=2&offset=2`);
    assert.equal(page2Res.status, 200);
    const page2 = await page2Res.json();
    assert.equal(page2.executions.length, 1);
    assert.equal(page2.executions[0].algorithm, 'trial');
  });

  it('returns HTTP 400 for invalid generation parameters and pagination queries', async () => {
    const { instance, baseUrl } = await startTestServer();
    activeInstances.push(instance);

    const invalidBodies = [
      { from: 10, to: 1, algorithm: 'sieve' },
      { from: 1.5, to: 10, algorithm: 'sieve' },
      { from: 1, to: 10, algorithm: 'invalid' },
      { to: 10 },
      [],
    ];

    for (const invalidBody of invalidBodies) {
      const res = await fetch(`${baseUrl}/api/primes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(invalidBody),
      });
      assert.equal(res.status, 400);
      const data = await res.json();
      assert.equal(typeof data.error, 'string');
      assert.ok(data.error.length > 0);
    }

    for (const query of ['limit=0', 'limit=101', 'offset=-1', 'limit=abc']) {
      const res = await fetch(`${baseUrl}/api/executions?${query}`);
      assert.equal(res.status, 400);
      const data = await res.json();
      assert.equal(typeof data.error, 'string');
    }
  });

  it('returns HTTP 400 for malformed JSON bodies without leaking stack traces', async () => {
    const { instance, baseUrl } = await startTestServer();
    activeInstances.push(instance);

    const res = await fetch(`${baseUrl}/api/primes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"from": 1, "to": ',
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error, 'Malformed JSON in request body.');
    assert.equal('stack' in data, false);
  });

  it('returns HTTP 503 when concurrent worker capacity is exceeded', async () => {
    const slowWorker = createTempWorker(`
      import { parentPort, workerData } from 'node:worker_threads';
      setTimeout(() => {
        parentPort.postMessage({
          ok: true,
          result: { from: workerData.from, to: workerData.to, algorithm: workerData.algorithm, primes: [2], count: 1, elapsedMs: 1 }
        });
      }, 150);
    `);

    const { instance, baseUrl } = await startTestServer({
      maxConcurrentWorkers: 1,
      workerPath: slowWorker,
    });
    activeInstances.push(instance);

    const req1 = fetch(`${baseUrl}/api/primes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 1, to: 10, algorithm: 'sieve' }),
    });

    // Give the first request a moment to reach the server and occupy the single worker slot.
    await new Promise((resolve) => setTimeout(resolve, 30));

    const res2 = await fetch(`${baseUrl}/api/primes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 1, to: 10, algorithm: 'sieve' }),
    });

    assert.equal(res2.status, 503);
    const body2 = await res2.json();
    assert.match(body2.error, /capacity/i);

    const res1 = await req1;
    assert.equal(res1.status, 200);
  });

  it('terminates timed-out workers and returns a controlled error', async () => {
    const hangingWorker = createTempWorker(`
      setInterval(() => {}, 1000);
    `);

    const { instance, baseUrl } = await startTestServer({
      workerTimeoutMs: 100,
      workerPath: hangingWorker,
    });
    activeInstances.push(instance);

    const res = await fetch(`${baseUrl}/api/primes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 1, to: 10, algorithm: 'sieve' }),
    });

    assert.equal(res.status, 500);
    const data = await res.json();
    assert.equal(data.error, 'Prime generation timed out.');
  });

  it('handles worker errors and unexpected exits cleanly', async () => {
    const crashingWorker = createTempWorker(`
      throw new Error('Simulated worker failure');
    `);

    const { instance, baseUrl } = await startTestServer({
      workerPath: crashingWorker,
    });
    activeInstances.push(instance);

    const res = await fetch(`${baseUrl}/api/primes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 1, to: 10, algorithm: 'sieve' }),
    });

    assert.equal(res.status, 500);
    const data = await res.json();
    assert.equal(data.error, 'An internal server error occurred.');
  });

  it('returns a controlled error if database insertion fails', async () => {
    const baseDb = createDatabase(':memory:');
    const failingDb = {
      recordExecution() {
        throw new Error('Disk full');
      },
      getExecutions: baseDb.getExecutions,
      close: baseDb.close,
    };

    const { instance, baseUrl } = await startTestServer({ database: failingDb });
    activeInstances.push(instance);

    const res = await fetch(`${baseUrl}/api/primes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 1, to: 10, algorithm: 'sieve' }),
    });

    assert.equal(res.status, 500);
    const data = await res.json();
    assert.equal(data.error, 'An internal server error occurred.');
  });
});
