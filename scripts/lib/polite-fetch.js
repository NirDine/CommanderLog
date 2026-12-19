// Rate-limited fetch with one queue per host.
//
// Every request to a host waits until `minIntervalMs` has passed since the
// previous request to that host started. 429 and 5xx responses are retried
// with exponential backoff, honouring Retry-After when the server sends one.

const USER_AGENT = 'CommanderLog/0.1 (Commander ban list aggregator)';

const hosts = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function configureHost(host, { minIntervalMs, headers = {} }) {
  hosts.set(host, { minIntervalMs, headers, chain: Promise.resolve(), last: 0 });
}

function hostState(host) {
  if (!hosts.has(host)) configureHost(host, { minIntervalMs: 1000 });
  return hosts.get(host);
}

// Serialise requests per host so the interval holds even with concurrent callers.
function schedule(host, task) {
  const state = hostState(host);
  const run = state.chain.then(async () => {
    const wait = state.last + state.minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    state.last = Date.now();
    return task(state);
  });
  state.chain = run.catch(() => {});
  return run;
}

export async function politeFetch(url, { method = 'GET', headers = {}, body, retries = 4 } = {}) {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    const res = await schedule(host, (state) =>
      fetch(url, {
        method,
        body,
        headers: { 'User-Agent': USER_AGENT, ...state.headers, ...headers },
      }),
    );
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= retries) {
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const err = new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 200)}`);
        err.status = res.status;
        throw err;
      }
      return res;
    }
    const retryAfter = Number(res.headers.get('retry-after'));
    const backoff = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt;
    console.warn(`  ${res.status} from ${host}, retrying in ${backoff}ms`);
    await sleep(backoff);
  }
}
