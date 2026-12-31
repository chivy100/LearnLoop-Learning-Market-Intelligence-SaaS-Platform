/**
 * A server started as in production code, spoken to over real HTTP with real MySQL behind it.
 * Only the first two Platform Admins and the delivery of email are set up by the tests.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { parseEnv } from '../../src/config/env.js';
import { createDbGateway } from '../../src/db/gateway.js';
import { createServerRuntime } from '../../src/server.js';

export const ORIGIN = 'http://127.0.0.1:5173';
export const integrationOptions = Object.freeze({
  timeout: 120_000,
  skip: process.env.LEARNLOOP_MYSQL_INTEGRATION === '1' ? false : 'Requires explicit LEARNLOOP_MYSQL_INTEGRATION=1; default suite never connects to MySQL',
});

export async function startJourney(t, { env = {} } = {}) {
  assert.equal(process.env.LEARNLOOP_MYSQL_INTEGRATION_CONFIRM, 'learnloop_test');
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `Journey ${randomUUID()}`;
  const storage = await mkdtemp(path.join(os.tmpdir(), 'learnloop-files-'));
  const rawEnv = { ...process.env, CORS_ALLOWED_ORIGINS: `http://localhost:5173,${ORIGIN}`, PORT: '1', LOG_LEVEL: 'error', FILE_STORAGE_DIR: storage, ...env };
  const config = parseEnv(rawEnv);
  assert.equal(config.MYSQL_DATABASE, 'learnloop_test');
  assert.ok(![3307, 3308].includes(config.MYSQL_PORT));

  const mails = [];
  const collect = (kind) => async (payload) => { mails.push({ kind, ...payload }); return { accepted: true, mode: 'test' }; };
  const runtime = createServerRuntime({ rawEnv, mailer: { mode: 'test', sendVerificationEmail: collect('verify'), sendPasswordResetEmail: collect('reset'), sendPasswordChangedEmail: collect('changed'), sendInvitationEmail: collect('invite') } });
  await new Promise((resolve) => { runtime.server.listen(0, '127.0.0.1', resolve); });
  const { port } = runtime.server.address();
  const db = createDbGateway({ config });
  t.after(async () => { await db.close(); await runtime.shutdown(); await rm(storage, { recursive: true, force: true }); });

  let nextAddress = 10;
  /** Each person has an address of their own, as real visitors do, so the per-address limits stay as configured. */
  function person(label) {
    return { label, email: `${label}-${run}@example.invalid`, address: `127.0.0.${nextAddress++}`, cookie: null, token: null };
  }
  function call(who, method, path, body, { status = null, headers = {}, raw = false } = {}) {
    const multipart = body instanceof FormData;
    return (async () => {
      const encoded = multipart ? new Response(body) : null;
      const data = multipart ? Buffer.from(await encoded.arrayBuffer()) : body === undefined ? null : Buffer.from(JSON.stringify(body));
      const answer = await new Promise((resolve, reject) => {
        const request = http.request({
          host: '127.0.0.1', port, method, path: `/api/v1${path}`, localAddress: who.address,
          headers: {
            origin: ORIGIN, 'x-csrf-protection': '1',
            ...(data ? { 'content-type': multipart ? encoded.headers.get('content-type') : 'application/json', 'content-length': data.length } : {}),
            ...(who.token ? { authorization: `Bearer ${who.token}` } : {}), ...(who.cookie ? { cookie: who.cookie } : {}), ...headers,
          },
        }, (response) => {
          const chunks = [];
          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, bytes: Buffer.concat(chunks), text: Buffer.concat(chunks).toString('utf8') }));
        });
        request.on('error', reject);
        request.end(data ?? undefined);
      });
      const cookie = answer.headers['set-cookie']?.[0]?.split(';')[0];
      if (cookie) who.cookie = cookie;
      if (raw) return answer;
      const json = answer.text ? JSON.parse(answer.text) : null;
      const expected = status ?? [200, 201, 202, 204];
      assert.ok([expected].flat().includes(answer.status), `${who.label}: ${method} ${path} answered ${answer.status}, expected ${expected}: ${answer.text.slice(0, 500)}`);
      return answer.status < 400 ? json?.data : json?.error;
    })();
  }
  const get = (who, path, options) => call(who, 'GET', path, undefined, options);
  const post = (who, path, body = {}, options = {}) => call(who, 'POST', path, body, options);
  const patch = (who, path, body, options) => call(who, 'PATCH', path, body, options);
  const items = (data) => data?.items ?? data;
  const mailFor = (kind, who) => mails.findLast((mail) => mail.kind === kind && mail.toEmail === who.email);

  async function login(who, password = PASSWORD) {
    const data = await post(who, '/auth/login', { email: who.email, password });
    who.token = data.accessToken;
    who.publicId = data.user.publicId;
    return data;
  }
  async function join(label) {
    const who = person(label);
    await post(who, '/auth/register', { email: who.email, password: PASSWORD, displayName: label, ageConfirmed: true });
    await post(who, '/auth/verify-email', { token: mailFor('verify', who).oneTimeToken });
    await login(who);
    return who;
  }
  const put = (who, path, body, options) => call(who, 'PUT', path, body, options);
  const del = (who, path, options) => call(who, 'DELETE', path, undefined, options);

  async function makePlatformAdmins(...people) {
    await db.withTransaction(async (tx) => {
      for (const one of people) await tx.execute("INSERT INTO platform_role_grants (user_id, role_code, status) SELECT id, 'platform_admin', 'active' FROM users WHERE public_id = ?", [one.publicId]);
    });
  }

  /** An approved organization with one class: its admin, its teacher and its learners. */
  async function openClass({ admin, orgAdmin, teacher, learners, name = 'Class' }) {
    const tag = randomUUID().slice(0, 8);
    const orgId = (await post(admin, '/admin/orgs', { name: `QA_TEST_ ${name} ${tag}`, stepUpPassword: PASSWORD })).organizationId;
    await post(admin, `/admin/orgs/${orgId}/org-admins`, { userId: orgAdmin.publicId, stepUpPassword: PASSWORD });
    await patch(admin, `/admin/orgs/${orgId}/status`, { status: 'approved', reason: 'Checked', stepUpPassword: PASSWORD });
    await post(orgAdmin, `/orgs/${orgId}/members`, { email: teacher.email, roles: ['instructor'], reason: 'Teaches' });
    for (const learner of learners) await post(orgAdmin, `/orgs/${orgId}/members`, { email: learner.email, roles: ['learner'], reason: 'Studies' });
    const members = items(await get(orgAdmin, `/orgs/${orgId}/members`));
    const membershipOf = (who) => { const found = members.find((member) => member.userPublicId === who.publicId || member.email === who.email); return String(found.id ?? found.membershipId); };
    const base = `/orgs/${orgId}/education`;
    const unit = await post(orgAdmin, `${base}/units`, { code: `U-${tag}`, name: 'Faculty' });
    const program = await post(orgAdmin, `${base}/programs`, { educationUnitId: String(unit.id), code: `P-${tag}`, name: 'Program' });
    const cohortId = String((await post(orgAdmin, `${base}/cohorts`, { programId: String(program.id), code: `C-${tag}`, name, termLabel: '2026-2027' })).id);
    await post(orgAdmin, `${base}/cohorts/${cohortId}/instructors`, { orgMembershipId: membershipOf(teacher), roleScope: 'instructor' });
    for (const learner of learners) await post(orgAdmin, `${base}/cohorts/${cohortId}/members`, { orgMembershipId: membershipOf(learner) });
    return { orgId, cohortId, membershipOf };
  }

  return { run, PASSWORD, port, config, runtime, db, mails, person, call, get, post, patch, put, del, items, mailFor, login, join, makePlatformAdmins, openClass };
}
