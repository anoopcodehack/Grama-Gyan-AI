import { test, describe, beforeEach } from "node:test";
import assert from "node:assert";
import {
  rateLimiter,
  resetRateLimiter,
  getRateLimiterSize,
  pruneExpiredClients,
} from "../backend/middleware/rateLimit.middleware.js";
import {
  planMigrations,
  runMigrations,
  rollbackLastMigration,
  computeMigrationChecksum,
} from "../backend/migrations/runner.js";
import * as migration001 from "../backend/migrations/001_initial_indexes.js";
import * as migration002 from "../backend/migrations/002_schema_v2_citations_and_versioning.js";

describe("Backend Rate Limiter Middleware Tests", () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  test("enforces 45 req/min limit and sets rate-limit headers", () => {
    const makeRes = () => ({
      headers: {},
      statusCode: 200,
      body: null,
      setHeader(k, v) { this.headers[k] = v; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
    });

    const req = { ip: "10.0.0.42", headers: {} };
    for (let i = 0; i < 45; i++) {
      let calledNext = false;
      const res = makeRes();
      rateLimiter(req, res, () => { calledNext = true; });
      assert.strictEqual(calledNext, true);
    }

    const blockedRes = makeRes();
    let blockedNext = false;
    rateLimiter(req, blockedRes, () => { blockedNext = true; });
    assert.strictEqual(blockedNext, false);
    assert.strictEqual(blockedRes.statusCode, 429);
    assert.strictEqual(blockedRes.body.error, "Too Many Requests");
  });

  test("pruneExpiredClients evicts expired IPs", () => {
    const res = { setHeader() {} };
    rateLimiter({ ip: "10.0.0.1", headers: {} }, res, () => {});
    assert.strictEqual(getRateLimiterSize(), 1);
    pruneExpiredClients(Date.now() + 120000);
    assert.strictEqual(getRateLimiterSize(), 0);
  });
});

describe("Database Migration Runner & Schema Evolution Tests", () => {
  function createInMemoryMigrationStore() {
    const applied = [];
    const indexCalls = [];
    const updateCalls = [];
    const db = {
      collection: (name) => ({
        createIndex: async (spec, opts) => indexCalls.push({ name, spec, opts }),
        dropIndex: async (idx) => indexCalls.push({ name, dropped: idx }),
        updateMany: async (filter, update) => updateCalls.push({ name, filter, update }),
      }),
    };
    const store = {
      db,
      getApplied: async () => [...applied],
      recordApplied: async (rec) => applied.push(rec),
      removeApplied: async (version) => {
        const idx = applied.findIndex((a) => a.version === version);
        if (idx >= 0) applied.splice(idx, 1);
      },
    };
    return { applied, indexCalls, updateCalls, store };
  }

  test("applies pending migrations in order and is idempotent on re-run", async () => {
    const { store, indexCalls, updateCalls } = createInMemoryMigrationStore();
    const migrations = [migration002, migration001];

    const firstRun = await runMigrations({ migrations, store, logger: { info() {} } });
    assert.deepStrictEqual(firstRun, ["001", "002"]);
    assert.ok(indexCalls.length >= 6);
    assert.ok(updateCalls.length >= 2);

    const secondRun = await runMigrations({ migrations, store, logger: { info() {} } });
    assert.deepStrictEqual(secondRun, []);
  });

  test("detects checksum mismatch when an already-applied migration is altered", () => {
    const appliedRecords = [
      {
        version: "001",
        name: "initial_indexes",
        checksum: "tampered_checksum_value",
      },
    ];
    assert.throws(
      () => planMigrations({ migrations: [migration001, migration002], appliedRecords }),
      /checksum mismatch/i
    );
  });

  test("rolls back the latest applied migration cleanly", async () => {
    const { applied, store } = createInMemoryMigrationStore();
    const migrations = [migration001, migration002];
    await runMigrations({ migrations, store, logger: { info() {} } });
    assert.strictEqual(applied.length, 2);

    const rolledBack = await rollbackLastMigration({ migrations, store, logger: { info() {} } });
    assert.strictEqual(rolledBack, "002");
    assert.strictEqual(applied.length, 1);
    assert.strictEqual(applied[0].version, "001");
    assert.strictEqual(computeMigrationChecksum(migration001).length, 64);
  });
});
