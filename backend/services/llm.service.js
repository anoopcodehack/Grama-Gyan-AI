import { GoogleGenAI } from "@google/genai";
import { queryGroq } from "../config/groq.js";
import logger from "../utils/logger.js";

export class LLMConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = "LLMConfigurationError";
    this.code = "LLM_NOT_CONFIGURED";
    this.statusCode = 500;
  }
}

export class LLMProviderError extends Error {
  constructor(message, causes = []) {
    super(message);
    this.name = "LLMProviderError";
    this.code = "LLM_PROVIDERS_FAILED";
    this.statusCode = 503;
    this.causes = causes;
  }
}

let cachedGeminiKey = "";
let cachedGeminiClient = null;

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (apiKey !== cachedGeminiKey || !cachedGeminiClient) {
    cachedGeminiKey = apiKey;
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return cachedGeminiClient;
}

export function buildOfflineMockResponse(queryText) {
  return `[Mock Tutors Backplane Callback]
नमस्कार! सध्या सराव प्रणाली कार्यान्वित आहे. आपण '${queryText}' बद्दल विचारले. कृपया API की सेट केल्याची खात्री करा.`;
}

function createDefaultProviders() {
  return [
    {
      name: "gemini",
      isConfigured: () => Boolean(process.env.GEMINI_API_KEY?.trim()),
      invoke: async ({ queryText, systemInstruction }) => {
        const ai = getGeminiClient();
        if (!ai) {
          throw new LLMConfigurationError("GEMINI_API_KEY is not configured.");
        }
        const response = await ai.models.generateContent({
          model: "gemini-3.5-flash",
          contents: [{ role: "user", parts: [{ text: queryText }] }],
          config: {
            systemInstruction,
            temperature: 0.2, // low temp for curriculum grounding
          },
        });
        const text = response?.text;
        if (typeof text !== "string" || !text.trim()) {
          throw new Error("Gemini returned an empty response payload.");
        }
        return text;
      },
    },
    {
      name: "groq",
      isConfigured: () => Boolean(process.env.GROQ_API_KEY?.trim()),
      invoke: async ({ queryText, systemInstruction }) => {
        const messages = [
          { role: "system", content: systemInstruction },
          { role: "user", content: queryText },
        ];
        return queryGroq(messages);
      },
    },
  ];
}

/**
 * Executes an ordered list of LLM provider adapters through a single
 * error-handling loop, distinguishing missing credentials from provider outages.
 */
export async function executeProviderChain({
  queryText,
  systemInstruction,
  providers = createDefaultProviders(),
  allowOfflineMock = process.env.NODE_ENV !== "production" || process.env.ALLOW_OFFLINE_MOCK === "true",
}) {
  const configuredProviders = providers.filter((provider) => provider.isConfigured());

  if (configuredProviders.length === 0) {
    if (allowOfflineMock) {
      logger.warn("[LLM] No LLM provider API keys configured; returning development offline mock response.");
      return {
        text: buildOfflineMockResponse(queryText),
        provider: "mock",
        isMock: true,
      };
    }
    throw new LLMConfigurationError("No LLM provider API keys (GEMINI_API_KEY or GROQ_API_KEY) are configured.");
  }

  const failures = [];
  for (let i = 0; i < configuredProviders.length; i++) {
    const provider = configuredProviders[i];
    const hasFallback = i < configuredProviders.length - 1;
    try {
      const text = await provider.invoke({ queryText, systemInstruction });
      if (typeof text !== "string" || !text.trim()) {
        throw new Error(`Provider '${provider.name}' returned an empty response.`);
      }
      return { text, provider: provider.name, isMock: false };
    } catch (err) {
      failures.push({
        provider: provider.name,
        message: err?.message || "Unknown provider error",
        status: err?.status || err?.statusCode || null,
      });
      const logMethod = hasFallback ? "warn" : "error";
      logger[logMethod](
        `[LLM] Provider '${provider.name}' failed${hasFallback ? ", trying next provider" : ""}: ${err?.message || err}`
      );
    }
  }

  throw new LLMProviderError(
    `All configured LLM providers failed (${failures.map((f) => `${f.provider}: ${f.message}`).join("; ")})`,
    failures
  );
}

export async function generateTutorResponseWithMeta({ queryText, systemInstruction }) {
  return executeProviderChain({ queryText, systemInstruction });
}

export async function generateTutorResponse({ queryText, systemInstruction }) {
  const result = await generateTutorResponseWithMeta({ queryText, systemInstruction });
  return result.text;
}
