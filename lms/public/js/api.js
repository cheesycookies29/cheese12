async function request(method, url, body, withTotal = false) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Session expired or signed out elsewhere: send the user back to the login page.
    // A refused sign-in (wrong password or 2-step code) is not an expired session: let the form show the message.
    if (res.status === 401 && !url.includes('/auth/') && !/\/login(\/verify)?$/.test(url)) window.dispatchEvent(new Event('auth:expired'));
    throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  }
  // A long list sends how many rows match in all (X-Total-Count) beside the first ones.
  if (withTotal) return { items: data, total: Number(res.headers.get('X-Total-Count') ?? (Array.isArray(data) ? data.length : 0)) };
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  list: (url) => request('GET', url, undefined, true), // { items, total }: a list that shows its newest rows
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
};
