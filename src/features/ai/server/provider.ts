import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from "ai";

import { createMockModel } from "./mock-provider";

/**
 * AI model settings. Keys stay on the server and are only ever checked for
 * presence here; they are never read out, logged or sent to the browser.
 *
 *   Assistant chat: AI_PROVIDER (openai | gemini), AI_CHAT_MODEL (optional)
 *   Auto-fill:      AI_AUTOFILL_PROVIDERS (order, default "gemini,groq"),
 *                   AI_AUTOFILL_GEMINI_MODEL, AI_AUTOFILL_GROQ_MODEL,
 *                   AI_AUTOFILL_OPENAI_MODEL (optional)
 *   Keys:           GEMINI_API_KEY, GROQ_API_KEY, OPENAI_API_KEY
 */

type FetchFn = typeof globalThis.fetch;

/** Chat defaults (unchanged). */
export const DEFAULT_CHAT_MODELS = { openai: "gpt-4o", gemini: "gemini-3.5-flash-lite" } as const;

/** Auto-fill defaults: small, fast models with strict structured output on free tiers. */
export const DEFAULT_AUTOFILL_MODELS = {
  gemini: "gemini-3.5-flash-lite",
  groq: "openai/gpt-oss-20b",
  openai: "gpt-4o-mini",
} as const;
export type AutofillProviderName = keyof typeof DEFAULT_AUTOFILL_MODELS;

export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

const KEY_ENV: Record<AutofillProviderName, string> = {
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
  openai: "OPENAI_API_KEY",
};
const hasKey = (provider: AutofillProviderName) => !!process.env[KEY_ENV[provider]]?.trim();
const env = (name: string) => process.env[name]?.trim() || undefined;

/**
 * Gemini: a 429 is turned into a plain error that keeps Google's body (with
 * its retryDelay), so the SDK does not retry it and the caller can read
 * when to try again.
 */
export function geminiModel(modelId: string, options: { fetch?: FetchFn; apiKey?: string } = {}): LanguageModel {
  const base = options.fetch ?? ((...args: Parameters<FetchFn>) => globalThis.fetch(...args));
  const google = createGoogleGenerativeAI({
    apiKey: options.apiKey ?? process.env.GEMINI_API_KEY,
    fetch: (async (url: Parameters<FetchFn>[0], init?: Parameters<FetchFn>[1]) => {
      const response = await base(url, init);
      if (response.status === 429) {
        const body = await response.text().catch(() => "");
        throw Object.assign(new Error(`429 RESOURCE_EXHAUSTED: ${body}`), { statusCode: 429 });
      }
      return response;
    }) as FetchFn,
  });
  return google(modelId);
}

/** Groq through its OpenAI-compatible Chat Completions API (strict JSON schema). */
export function groqModel(modelId: string, options: { fetch?: FetchFn; apiKey?: string } = {}): LanguageModel {
  return createOpenAI({
    name: "groq",
    baseURL: GROQ_BASE_URL,
    apiKey: options.apiKey ?? process.env.GROQ_API_KEY,
    fetch: options.fetch,
  }).chat(modelId);
}

export function openaiModel(modelId: string, options: { fetch?: FetchFn; apiKey?: string } = {}): LanguageModel {
  return createOpenAI({ apiKey: options.apiKey ?? process.env.OPENAI_API_KEY, fetch: options.fetch })(modelId);
}

const isMock = () => {
  if (process.env.AI_PROVIDER !== "mock") return false;
  // Scripted model for automated tests; needs an explicit second opt-in.
  if (process.env.ALLOW_MOCK_AI !== "1") {
    throw new Error("AI_PROVIDER=mock requires ALLOW_MOCK_AI=1 (test environments only)");
  }
  return true;
};

/** The assistant chat's model: AI_PROVIDER picks the provider, AI_CHAT_MODEL the model. */
export const getAIProvider = () => {
  if (isMock()) return createMockModel();
  const provider = process.env.AI_PROVIDER === "gemini" ? "gemini" : "openai";
  const modelId = env("AI_CHAT_MODEL") ?? DEFAULT_CHAT_MODELS[provider];
  return provider === "gemini" ? geminiModel(modelId) : openaiModel(modelId);
};

export interface AutofillProvider {
  name: string;
  modelId: string;
  model: LanguageModel;
}

/**
 * Auto-fill providers to try, in order, skipping any without a key. With
 * AI_PROVIDER=mock each listed provider is a scripted model of that name.
 */
export function autofillProviders(): AutofillProvider[] {
  const order = (env("AI_AUTOFILL_PROVIDERS") ?? "gemini,groq")
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is AutofillProviderName => p in DEFAULT_AUTOFILL_MODELS)
    .filter((p, i, all) => all.indexOf(p) === i);

  if (isMock()) return order.map((name) => ({ name, modelId: "mock-scripted", model: createMockModel(name) }));

  return order.filter(hasKey).map((name) => {
    const modelId = env(`AI_AUTOFILL_${name.toUpperCase()}_MODEL`) ?? DEFAULT_AUTOFILL_MODELS[name];
    const model = name === "gemini" ? geminiModel(modelId) : name === "groq" ? groqModel(modelId) : openaiModel(modelId);
    return { name, modelId, model };
  });
}
