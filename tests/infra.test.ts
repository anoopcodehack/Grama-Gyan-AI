import { test, describe, beforeEach } from "node:test";
import assert from "node:assert";
import {
  checkRateLimit,
  getRateLimitStoreSize,
  clearRateLimitStore,
} from "../src/services/coreEngine.js";

describe("8. Scaling & Bounded Rate-Limiter Tests (CoreEngine)", () => {
  beforeEach(() => {
    clearRateLimitStore();
  });

  test("CoreEngine rate limiter bounds tracked clients to <= 10000", () => {
    for (let i = 0; i < 10500; i++) {
      checkRateLimit(`client_${i}`, 60, 60000);
    }
    assert.ok(getRateLimitStoreSize() <= 10000);
  });
});
