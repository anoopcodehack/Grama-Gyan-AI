import crypto from "crypto";
import mongoose from "mongoose";
import QueryCache from "../models/QueryCache.model.js";
import { retrieveRelevantChunks } from "./retrieval.service.js";
import { findAnalogyForQuery } from "./analogy.service.js";
import { assemblePromptContext } from "./promptBuilder.service.js";
import { generateTutorResponseWithMeta } from "./llm.service.js";
import { CULTURAL_ANALOGIES } from "../../src/data/textbooks.js";
import logger from "../utils/logger.js";

function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

async function readCachedQuery(queryHash) {
  if (!isDatabaseConnected()) {
    logger.warn("[Cache] Skipping cache read; MongoDB is not connected.", {
      queryHash,
      readyState: mongoose.connection.readyState,
    });
    return { cached: null, status: "db_disconnected" };
  }

  try {
    const cached = await QueryCache.findOne({ query_hash: queryHash });
    return { cached, status: cached ? "hit" : "miss" };
  } catch (cacheErr) {
    logger.error("[Cache] Failed to read from QueryCache.", {
      queryHash,
      errorName: cacheErr?.name,
      errorCode: cacheErr?.code,
      message: cacheErr?.message,
    });
    return { cached: null, status: "read_error", error: cacheErr };
  }
}

async function writeCachedQuery(entry) {
  if (!isDatabaseConnected()) {
    logger.warn("[Cache] Skipping cache write; MongoDB is not connected.", {
      queryHash: entry.query_hash,
      readyState: mongoose.connection.readyState,
    });
    return { persisted: false, status: "db_disconnected" };
  }

  try {
    await QueryCache.findOneAndUpdate(
      { query_hash: entry.query_hash },
      { $setOnInsert: entry },
      { upsert: true, new: false, setDefaultsOnInsert: true }
    );
    return { persisted: true, status: "stored" };
  } catch (dbErr) {
    if (dbErr?.code === 11000) {
      logger.info("[Cache] Concurrent cache insert already exists for query.", {
        queryHash: entry.query_hash,
      });
      return { persisted: true, status: "already_exists" };
    }

    logger.error("[Cache] Failed to persist QueryCache entry; potential data loss.", {
      queryHash: entry.query_hash,
      errorName: dbErr?.name,
      errorCode: dbErr?.code,
      message: dbErr?.message,
    });

    if (process.env.STRICT_CACHE_PERSISTENCE === "true") {
      throw dbErr;
    }

    return { persisted: false, status: "write_error", error: dbErr };
  }
}

// Main handler for scientific queries
export async function handleScientificQuery(req, res) {
  try {
    const { query_text, profile } = req.body;
    if (!query_text || !profile) {
      return res.status(400).json({ error: "Missing query_text or profile" });
    }

    const { board, class: classNum, language } = profile;

    // 1. Semantic cache lookup using md5 hash of variables
    const queryHash = crypto
      .createHash("md5")
      .update(`${query_text.trim().toLowerCase()}_${board}_${classNum}_${language}`)
      .digest("hex");

    const cacheRead = await readCachedQuery(queryHash);
    if (cacheRead.cached) {
      logger.info("[Cache Hit] Served response from local Atlas query cache.", { queryHash });
      res.setHeader("X-Cache-Status", "hit");
      return res.json({
        text: cacheRead.cached.response_text,
        conceptDetected: cacheRead.cached.analogyUsed ? cacheRead.cached.analogyUsed.concept : "Curriculum Standard",
        citations: cacheRead.cached.citations,
        analogyUsed: cacheRead.cached.analogyUsed,
        isOfflineCached: true,
      });
    }

    // 2. Retrieve state textbook chunks
    const chunks = await retrieveRelevantChunks(query_text, board, classNum, language);

    // 3. Match native village analogies
    const matchedAnalogy = await findAnalogyForQuery(query_text);

    // 4. Synthesize instructions & prompt body
    const systemInstruction = assemblePromptContext({
      profile,
      query_text,
      chunks,
      matchedAnalogy,
    });

    // 5. Query Gemini Flash or fallback Low Latency LLM
    const llmResult = await generateTutorResponseWithMeta({
      queryText: query_text,
      systemInstruction,
    });

    const outputPayload = {
      text: llmResult.text,
      provider: llmResult.provider,
      conceptDetected: matchedAnalogy ? matchedAnalogy.concept : "Science Concepts",
      citations: chunks.map((c) => ({
        chapter: c.chapter,
        chapter_number: c.chapter_number,
        page: c.page,
        snippet: c.content,
        subject: c.subject,
      })),
      analogyUsed: matchedAnalogy
        ? {
            concept: matchedAnalogy.concept,
            text: language === "mr" ? matchedAnalogy.text_mr : matchedAnalogy.text_en,
            type: matchedAnalogy.type,
          }
        : undefined,
    };

    // 6. Persist in Cache (skip mock responses; surface DB errors via logs & response header)
    if (llmResult.isMock) {
      res.setHeader("X-Cache-Status", "skipped-mock");
    } else {
      const cacheWrite = await writeCachedQuery({
        query_hash: queryHash,
        query_text,
        board,
        classNum: String(classNum),
        language,
        response_text: llmResult.text,
        citations: outputPayload.citations,
        analogyUsed: outputPayload.analogyUsed,
      });
      res.setHeader("X-Cache-Status", cacheRead.status === "read_error" ? `read-error;${cacheWrite.status}` : cacheWrite.status);
    }

    res.json(outputPayload);
  } catch (err) {
    logger.error("[Orchestrator Error]", {
      code: err?.code,
      message: err?.message,
      causes: err?.causes,
    });
    const statusCode = err?.statusCode || 500;
    res.status(statusCode).json({
      error: err?.code || "ORCHESTRATOR_ERROR",
      message: "Something went wrong in the orchestrator.",
      detail: err.message,
    });
  }
}

// Community Analogy preserve in memory/Active state
const customStorageList = [];
export async function handleAnalogySubmission(req, res) {
  try {
    const { concept, text, contributor, language } = req.body;
    if (!concept || !text) {
      return res.status(400).json({ error: "Missing concept or text fields" });
    }

    const payload = {
      id: `custom_${Date.now()}`,
      concept,
      keywords: [concept.toLowerCase()],
      text_mr: language === "mr" ? text : "",
      text_en: language !== "mr" ? text : "",
      region: "Community Contributed",
      type: "user_contributed",
      contributor: contributor || "Anonymous Teacher",
      timestamp: new Date().toISOString()
    };

    customStorageList.push(payload);
    CULTURAL_ANALOGIES.push({
      concept: concept.toLowerCase(),
      keywords: [concept.toLowerCase()],
      text_mr: language === "mr" ? text : "",
      text_en: language !== "mr" ? text : "",
      region: "Community Contributed",
      type: "community_wisdom",
    });

    res.json({
      success: true,
      message: "Successfully received child teaching analogy.",
      data: payload
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export function getCommunityAnalogies(req, res) {
  res.json({ custom: customStorageList, base_count: CULTURAL_ANALOGIES.length });
}
