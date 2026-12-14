// Requests to CORE's server. A request the server never answered (no connection, or the time limit
// a page asked for ran out) says so in words, not "Failed to fetch" (0.93, QA HU-7, HU-8).
export const NO_CONNECTION = "Couldn't reach CORE. Check your connection and try again.";
export const TOO_SLOW = 'CORE took too long to answer. Try again in a moment.';

// timeout (ms): for what a page can show without (a figure, a count): the request is given up then.
async function request(method, url, body, { timeout = 0 } = {}) {
  const stop = timeout ? new AbortController() : null;
  const timer = stop ? setTimeout(() => stop.abort(), timeout) : 0;
  try {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: stop?.signal,
      });
    } catch {
      throw Object.assign(new Error(stop?.signal.aborted ? TOO_SLOW : NO_CONNECTION), { status: 0, code: stop?.signal.aborted ? 'timeout' : 'offline' });
    }
    // A body cut off by the time limit is a request given up, never an empty answer (0.93 bug hunt:
    // {} read as a success broke the figures that read it).
    const data = await res.json().catch(() => {
      if (stop?.signal.aborted) throw Object.assign(new Error(TOO_SLOW), { status: 0, code: 'timeout' });
      return {};
    });
    if (!res.ok) {
      // Session expired or signed out elsewhere: send the user back to the login page.
      if (res.status === 401 && !url.startsWith('/api/auth/')) window.dispatchEvent(new Event('auth:expired'));
      throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, code: data.code, fresh: data.fresh });
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  get: (url, opts) => request('GET', url, undefined, opts),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body) => request('PUT', url, body),
  patch: (url, body) => request('PATCH', url, body),
  del: (url) => request('DELETE', url),
};
