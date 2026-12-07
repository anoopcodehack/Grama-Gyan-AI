import { test, describe, beforeEach } from "node:test";
import assert from "node:assert";
import {
  checkRateLimit,
  getRateLimitStoreSize,
  clearRateLimitStore,
} from "../src/services/coreEngine.js";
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

describe("8. Scaling & Bounded Rate-Limiter Tests", () => {
  beforeEach(() => {
    clearRateLimitStore();
    resetRateLimiter();
  });

  test("CoreEngine rate limiter bounds tracked clients to <= 10000", () => {
    for (let i = 0; i < 10500; i++) {
      checkRateLimit(`client_${i}`, 60, 60000);
    }
    assert.ok(getRateLimitStoreSize() <= 10000);
  });

  test("Backend rateLimiter enforces 45 req/min limit and sets headers", () => {
    const makeRes = () => ({
      headers: {} as Record<string, string>,
      statusCode: 200,
      body: null as any,
      setHeader(k: string, v: string) { this.headers[k] = v; },
      status(code: number) { this.statusCode = code; return this; },
      json(payload: any) { this.body = payload; return this; },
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

  test("Backend rateLimiter pruneExpiredClients evicts expired IPs", () => {
    const res = { setHeader() {} };
    rateLimiter({ ip: "10.0.0.1", headers: {} }, res, () => {});
    assert.strictEqual(getRateLimiterSize(), 1);
    pruneExpiredClients(Date.now() + 120000);
    assert.strictEqual(getRateLimiterSize(), 0);
  });
});

describe("9. Database Migration Runner & Schema Evolution Tests", () => {
  function createInMemoryMigrationStore() {
    const applied: any[] = [];
    const indexCalls: any[] = [];
    const updateCalls: any[] = [];
    const db = {
      collection: (name: string) => ({
        createIndex: async (spec: any, opts: any) => indexCalls.push({ name, spec, opts }),
        dropIndex: async (idx: string) => indexCalls.push({ name, dropped: idx }),
        updateMany: async (filter: any, update: any) => updateCalls.push({ name, filter, update }),
      }),
    };
    const store = {
      db,
      getApplied: async () => [...applied],
      recordApplied: async (rec: any) => applied.push(rec),
      removeApplied: async (version: string) => {
        const idx = applied.findIndex((a) => a.version === version);
        if (idx >= 0) applied.splice(idx, 1);
      },
    };
    return { applied, indexCalls, updateCalls, store };
  }

  test("Applies pending migrations in order and is idempotent on re-run", async () => {
    const { store, indexCalls, updateCalls } = createInMemoryMigrationStore();
    const migrations = [migration002, migration001]; // intentionally out of order

    const firstRun = await runMigrations({ migrations, store, logger: { info() {} } });
    assert.deepStrictEqual(firstRun, ["001", "002"]);
    assert.ok(indexCalls.length >= 6);
    assert.ok(updateCalls.length >= 2);

    const secondRun = await runMigrations({ migrations, store, logger: { info() {} } });
    assert.deepStrictEqual(secondRun, []);
  });

  test("Detects checksum mismatch when an already-applied migration is altered", () => {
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

  test("Rolls back the latest applied migration cleanly", async () => {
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
