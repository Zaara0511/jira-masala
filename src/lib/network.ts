/**
 * Requests are always sent: the browser's online flag (navigator.onLine and
 * the "offline" event) can be wrong while the internet works, so nothing
 * waits on it. Only a request that really fails says so, in words.
 */
export const NETWORK_ERROR_MESSAGE = "Couldn't reach the server. Check your internet connection and try again.";

/** fetch, with a network failure turned into a clear message (a cancel stays a cancel). */
export const networkSafeFetch =
  (base: typeof fetch = (...args) => fetch(...args)): typeof fetch =>
  async (input, init) => {
    try {
      return await base(input, init);
    } catch (error) {
      if ((error as { name?: string })?.name === "AbortError" || init?.signal?.aborted) throw error;
      throw new Error(NETWORK_ERROR_MESSAGE, { cause: error });
    }
  };
