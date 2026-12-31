// Load test against a test copy of LearnLoop. It signs in many test accounts, keeps a number of
// people reading (and now and then writing) for a while, and reports latency and errors.
//
//   LOAD_TEST_PASSWORD=... node scripts/load-test.mjs --url http://127.0.0.1:3000 \
//     --accounts 'qa_test_load{n}@example.test' --count 300 --concurrency 50 --seconds 120 \
//     --org <organization id> --group <study group id>
//
// Never point it at a system with real users. It refuses addresses other than this machine.
// Each account sends its own X-Forwarded-For, which only matters when the server trusts a proxy
// on this machine; otherwise the sign-in limits for one address stop the run early.
import { performance } from 'node:perf_hooks';

const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at === -1 ? fallback : args[at + 1]; };
const fail = (message) => { console.error(message); process.exit(1); };

const url = new URL(option('url', 'http://127.0.0.1:3000'));
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) fail('The load test only runs against this machine.');
const password = process.env.LOAD_TEST_PASSWORD;
if (!password) fail('Set LOAD_TEST_PASSWORD to the password of the test accounts.');
const pattern = option('accounts');
if (!pattern?.includes('{n}')) fail('--accounts needs an address pattern containing {n}.');
const count = Number(option('count', 100));
const concurrency = Number(option('concurrency', 50));
const seconds = Number(option('seconds', 60));
const thinkMs = Number(option('think-ms', 1000));
const org = option('org');
const group = option('group');
const origin = option('origin', url.origin);
const base = `${url.origin}/api/v1`;

const samples = new Map();
const problems = new Map();
let serverErrors = 0;
let limited = 0;
let total = 0;

async function call(account, label, method, path, body) {
  const started = performance.now();
  let status = 0;
  let json = {};
  try {
    const res = await fetch(base + path, {
      method,
      headers: {
        origin, 'content-type': 'application/json', 'x-csrf-protection': '1', 'x-forwarded-for': account.ip,
        ...(account.token ? { authorization: `Bearer ${account.token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    status = res.status;
    json = await res.json().catch(() => ({}));
  } catch (error) {
    json = { error: { code: error.name } };
  }
  const elapsed = performance.now() - started;
  total += 1;
  if (!samples.has(label)) samples.set(label, []);
  samples.get(label).push(elapsed);
  if (status === 429) limited += 1;
  if (status === 0 || status >= 400) {
    if (status === 0 || status >= 500) serverErrors += 1;
    const key = `${label} → ${status} ${json.error?.code ?? ''}`;
    problems.set(key, (problems.get(key) ?? 0) + 1);
  }
  return { status, data: json.data };
}

const reads = [
  ['contexts', () => '/me/contexts'],
  ['notifications', () => '/me/notifications/summary'],
  ['profile', () => '/growth/profile'],
  ['gap analysis', () => '/growth/gap-analysis'],
  ['market jobs', () => '/market/jobs'],
  ...(group ? [
    ['group feed', () => `/community/groups/${group}/posts`],
    ['group feed', () => `/community/groups/${group}/posts?sort=comments`],
    ['my groups', () => '/community/groups/mine'],
  ] : []),
  ...(org ? [['my assessments', () => `/orgs/${org}/assessments/mine`], ['organization', () => `/orgs/${org}/profile`]] : []),
];

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const accounts = Array.from({ length: count }, (_, index) => ({
  email: pattern.replace('{n}', String(index + 1)), ip: `10.${20 + Math.floor(index / 250)}.${index % 250}.9`, token: null,
}));

console.log(`Signing in ${count} accounts, ${concurrency} at a time…`);
const signInStarted = performance.now();
for (let at = 0; at < accounts.length; at += concurrency) {
  await Promise.all(accounts.slice(at, at + concurrency).map(async (account) => {
    const answer = await call(account, 'sign in', 'POST', '/auth/login', { email: account.email, password });
    account.token = answer.data?.accessToken ?? null;
  }));
}
const signedIn = accounts.filter((account) => account.token);
console.log(`${signedIn.length} signed in after ${((performance.now() - signInStarted) / 1000).toFixed(1)}s.`);
if (signedIn.length === 0) fail(`Nobody could sign in: ${[...problems.keys()].join('; ')}`);

console.log(`${concurrency} people for ${seconds}s…`);
const ends = performance.now() + seconds * 1000;
const loadStarted = performance.now();
const before = total;
await Promise.all(Array.from({ length: concurrency }, async () => {
  await pause(Math.random() * thinkMs);
  while (performance.now() < ends) {
    const account = pick(signedIn);
    if (group && Math.random() < 0.05) {
      await call(account, 'write: post', 'POST', `/community/groups/${group}/posts`, { title: 'QA_TEST_ Thử tải', body: 'Bài viết do công cụ thử tải tạo ra.', postType: 'discussion', charterAcknowledged: true });
    } else if (Math.random() < 0.05) {
      await call(account, 'write: read notices', 'POST', '/me/notifications/read', { upToId: '999999999' });
    } else {
      const [label, path] = pick(reads);
      await call(account, label, 'GET', path());
    }
    await pause(thinkMs * (0.5 + Math.random()));
  }
}));
const duration = (performance.now() - loadStarted) / 1000;

console.log('\nrequest               count    p50    p95    p99    max   (milliseconds)');
for (const [label, list] of [...samples].sort()) {
  const sorted = [...list].sort((a, b) => a - b);
  console.log(`${label.padEnd(20)} ${String(sorted.length).padStart(6)} ${[50, 95, 99, 100].map((p) => percentile(sorted, p).toFixed(0).padStart(6)).join(' ')}`);
}
console.log(`\n${total - before} requests in ${duration.toFixed(0)}s (${((total - before) / duration).toFixed(1)}/s). Server errors: ${serverErrors}. Refused by a limit: ${limited}.`);
for (const [key, times] of [...problems].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${times}× ${key}`);
