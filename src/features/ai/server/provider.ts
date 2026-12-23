import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';

import { createMockModel } from "./mock-provider";

export const getAIProvider = () => {
  const provider = process.env.AI_PROVIDER || "openai";

  // Scripted model for automated tests; needs an explicit second opt-in.
  if (provider === "mock") {
    if (process.env.ALLOW_MOCK_AI !== "1") {
      throw new Error("AI_PROVIDER=mock requires ALLOW_MOCK_AI=1 (test environments only)");
    }
    return createMockModel();
  }

  if (provider === "gemini") {
    const google = createGoogleGenerativeAI({
      apiKey: process.env.GEMINI_API_KEY,
      fetch: async (url, options) => {
        const response = await fetch(url, options);
        if (response.status === 429) {
          // Read the body to get the detailed Gemini error (including retryDelay)
          let errorText = "";
          try {
            errorText = await response.text();
          } catch {
            // Ignore
          }
          // Throwing a standard Error prevents the AI SDK from aggressively retrying 429s
          throw new Error(`429 RESOURCE_EXHAUSTED: ${errorText}`);
        }
        return response;
      }
    });
    return google("gemini-3.5-flash");
  } else {
    const openai = createOpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });
    return openai("gpt-4o");
  }
};

/**
 * Is an AI key configured for the selected provider? Checked before a call
 * so a missing key gives a clear message instead of a provider error. Only
 * presence is checked; the key itself is never read out or logged.
 */
export const aiConfigured = (): boolean => {
  const provider = process.env.AI_PROVIDER || "openai";
  if (provider === "mock") return process.env.ALLOW_MOCK_AI === "1";
  if (provider === "gemini") return !!process.env.GEMINI_API_KEY?.trim();
  return !!process.env.OPENAI_API_KEY?.trim();
};
