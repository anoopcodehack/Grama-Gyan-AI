/**
 * Lightweight concurrency and throughput benchmark for Grama-Gyan AI core pipelines.
 * Measures RAG retrieval, MD5 LRU cache, and rate limiter latency percentiles (p50/p95/p99).
 */
import { performance } from "node:perf_hooks";
import {
  validateAndSanitizeQuery,
  checkRateLimit,
  clearRateLimitStore,
  queryCache,
  retrieveCurriculumChunks,
  matchCulturalAnalogy,
  generateDynamicCurriculumAnswer,
} from "../src/services/coreEngine.js";

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function benchmark(name, iterations, fn) {
  const latencies = new Array(iterations);
  const startAll = performance.now();
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    fn(i);
    latencies[i] = performance.now() - t0;
  }
  const totalMs = performance.now() - startAll;
  latencies.sort((a, b) => a - b);
  return {
    name,
    iterations,
    totalMs: Number(totalMs.toFixed(2)),
    opsPerSec: Math.round((iterations / totalMs) * 1000),
    p50Ms: Number(percentile(latencies, 50).toFixed(4)),
    p95Ms: Number(percentile(latencies, 95).toFixed(4)),
    p99Ms: Number(percentile(latencies, 99).toFixed(4)),
  };
}

const sampleQueries = [
  { query_text: "दाब म्हणजे काय?", profile: { name: "प्रिया", village: "शेळगाव", board: "SSC_MH", class: "9", language: "mr" } },
  { query_text: "What is buoyancy and floating?", profile: { name: "Aarav", village: "Baramati", board: "NCERT", class: "9", language: "en" } },
  { query_text: "photosynthesis chlorophyll sunlight", profile: { name: "Sneha", village: "Satara", board: "SSC_MH", class: "9", language: "en" } },
];

const results = [
  benchmark("Validation + Sanitization", 5000, (i) => {
    validateAndSanitizeQuery(sampleQueries[i % sampleQueries.length]);
  }),
  benchmark("RAG Retrieval + Analogy + Fallback", 2000, (i) => {
    const q = sampleQueries[i % sampleQueries.length];
    const chunks = retrieveCurriculumChunks(q.query_text, q.profile.board, q.profile.class, 2);
    const analogy = matchCulturalAnalogy(q.query_text);
    generateDynamicCurriculumAnswer(q.query_text, q.profile, chunks, analogy);
  }),
  benchmark("MD5 Query Cache Set/Get", 5000, (i) => {
    const hash = queryCache.computeHash(`query_${i % 250}`, "SSC_MH", "9", "en");
    if (!queryCache.get(hash)) {
      queryCache.set(hash, { text: "cached" });
    }
  }),
  benchmark("Sliding-Window Rate Limiter (12k distinct clients)", 12000, (i) => {
    checkRateLimit(`village_ip_${i}`, 60, 60000);
  }),
];

clearRateLimitStore();

console.log("=== Grama-Gyan AI Performance Benchmark ===");
console.table(results);
