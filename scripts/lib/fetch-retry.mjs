// fetch-retry.mjs - shared bounded retry for read-only JSON GETs.
// Retries only transient failures: network errors, timeouts, HTTP 429 and HTTP 5xx.
// Other HTTP 4xx responses fail immediately. Each attempt has its own timeout.

export function isTransientStatus(status) {
  return status === 429 || (Number.isInteger(status) && status >= 500);
}

/**
 * GET a JSON document with bounded retries and per-attempt timeout.
 * Never retries a parseable 2xx response; payload validation stays with the caller.
 */
export async function fetchJsonWithRetry(url, {
  fetchImpl = fetch,
  attempts = 3,
  timeoutMs = 25000,
  retryDelayMs = 1500,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  headers = {},
  onRetry = null,
} = {}) {
  const total = Math.max(1, Number(attempts) || 1);
  let lastErr;
  for (let attempt = 1; attempt <= total; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort("timeout"), timeoutMs);
    try {
      const res = await fetchImpl(url, { signal: ctrl.signal, headers });
      if (!res || !res.ok) {
        const status = res ? res.status : 0;
        const err = new Error("http " + status);
        err.status = status;
        err.transient = isTransientStatus(status);
        throw err;
      }
      return await res.json();
    } catch (e) {
      lastErr = e;
      const transient = e && (e.status ? e.transient === true : true);
      if (!transient || attempt >= total) throw e;
      if (typeof onRetry === "function") onRetry(attempt, total, e);
      await sleep(retryDelayMs * attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}
