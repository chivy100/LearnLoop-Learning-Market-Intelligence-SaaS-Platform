/** Invitations, limits, organization settings and notice preferences, over HTTP against MySQL. */
import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { applyRetention, planRetention } from '../../src/modules/organization/data-retention.js';
import { createAuditWriter } from '../../src/modules/trust-governance/audit-writer.js';
import { integrationOptions, startJourney } from '../helpers/http-journey.js';

test('[GATED MYSQL INTEGRATION] invitations, limits and settings stay inside their organization', integrationOptions, async (t) => {
  const journey = await startJourney(t, { env: { FILE_SCAN_MODE: 'accept_unscanned' } });
  const { get, post, put, patch, del, join, db, items, PASSWORD, makePlatformAdmins } = journey;
  const [admin, orgAdmin, otherAdmin, guest, stranger, teacher] = [await join('s-admin'), await join('s-orgadmin'), await join('s-otheradmin'), await join('s-guest'), await join('s-stranger'), await join('s-teacher')];
  await makePlatformAdmins(admin);
  const openOrg = async (name, owner) => {
    const orgId = (await post(admin, '/admin/orgs', { name: `QA_TEST_ ${name} ${journey.run}`, stepUpPassword: PASSWORD })).organizationId;
    await post(admin, `/admin/orgs/${orgId}/org-admins`, { userId: owner.publicId, stepUpPassword: PASSWORD });
    await patch(admin, `/admin/orgs/${orgId}/status`, { status: 'approved', reason: 'Checked', stepUpPassword: PASSWORD });
    return orgId;
  };
  const orgId = await openOrg('Alpha', orgAdmin);
  const otherId = await openOrg('Beta', otherAdmin);
  const path = `/orgs/${orgId}`;
  const invite = (email, roles = ['learner'], options) => post(orgAdmin, `${path}/invitations`, { email, roles, reason: 'Joining' }, options);
  const answer = (who, token, verb = 'accept', options) => post(who, `/invitations/${verb}`, { token }, options);
  const limits = (seatLimit, storageLimitMb = null) => put(admin, `/admin/orgs/${orgId}/limits`, { seatLimit, storageLimitMb, reason: 'QA_TEST_', stepUpPassword: PASSWORD });

  await t.test('another organization and ordinary people reach nothing', async () => {
    for (const who of [otherAdmin, stranger]) {
      await get(who, `${path}/invitations`, { status: [403, 404] });
      await get(who, `${path}/usage`, { status: [403, 404] });
      await get(who, `${path}/profile`, { status: [403, 404] });
      await put(who, `${path}/settings`, { description: 'x', contactEmail: '', websiteUrl: '' }, { status: [403, 404] });
      await post(who, `${path}/invitations`, { email: stranger.email, roles: ['learner'], reason: 'x' }, { status: [403, 404] });
    }
    await get(orgAdmin, `/admin/orgs/${orgId}/limits`, { status: 403 });
    await put(orgAdmin, `/admin/orgs/${orgId}/limits`, { seatLimit: 1000, storageLimitMb: null, reason: 'x', stepUpPassword: PASSWORD }, { status: 403 });
  });

  let token;
  await t.test('an invitation is for one address and works once', async () => {
    const created = await invite(guest.email);
    token = created.token;
    assert.equal(created.emailSent, true);
    assert.equal(journey.mails.length > 0, true);
    const [[row]] = await db.withConnection((c) => c.execute('SELECT token_hash AS hash FROM org_invitations WHERE public_id = ?', [created.invitationId]));
    assert.notEqual(row.hash, token);
    assert.equal((await invite(guest.email, ['learner'], { status: 409 })).code, 'INVITATION_PENDING');
    assert.equal((await invite(orgAdmin.email, ['learner'], { status: 403 })).code, 'SELF_ASSIGNMENT_FORBIDDEN');
    await invite(stranger.email, ['org_admin'], { status: 403 });

    assert.deepEqual(await answer(stranger, token, 'preview'), { emailMatches: false });
    assert.equal((await answer(stranger, token, 'accept', { status: 410 })).code, 'INVITATION_NOT_USABLE');
    const seen = await answer(guest, token, 'preview');
    assert.deepEqual([seen.emailMatches, seen.status, seen.roles], [true, 'pending', ['learner']]);
    const [first, second] = await Promise.all([answer(guest, token, 'accept', { status: [200, 410] }), answer(guest, token, 'accept', { status: [200, 410] })]);
    assert.deepEqual([first?.status ?? first?.code, second?.status ?? second?.code].sort(), ['INVITATION_NOT_USABLE', 'accepted']);
    assert.equal((await get(guest, `${path}/profile`)).organizationId, orgId);
    await get(guest, `/orgs/${otherId}/profile`, { status: [403, 404] });
    assert.equal(items(await get(orgAdmin, '/me/notifications')).some((notice) => notice.event === 'ORG_INVITATION_ACCEPTED'), true);
  });

  await t.test('resending replaces the code; revoking and declining end it', async () => {
    const created = await invite(stranger.email);
    const again = await post(orgAdmin, `${path}/invitations/${created.invitationId}/resend`);
    await answer(stranger, created.token, 'accept', { status: 410 });
    await post(otherAdmin, `/orgs/${otherId}/invitations/${created.invitationId}/revoke`, {}, { status: 404 });
    await post(orgAdmin, `${path}/invitations/${created.invitationId}/revoke`);
    await answer(stranger, again.token, 'accept', { status: 410 });

    const second = await invite(stranger.email);
    assert.equal((await answer(stranger, second.token, 'decline')).status, 'declined');
    await answer(stranger, second.token, 'accept', { status: 410 });
    const statuses = items(await get(orgAdmin, `${path}/invitations`)).map((item) => item.status).sort();
    assert.deepEqual(statuses, ['accepted', 'declined', 'revoked']);
  });

  await t.test('an expired invitation or a removed inviter ends it', async () => {
    const created = await invite(stranger.email);
    await db.withTransaction((tx) => tx.execute('UPDATE org_invitations SET expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE WHERE public_id = ?', [created.invitationId]));
    await answer(stranger, created.token, 'accept', { status: 410 });
    const fresh = await post(orgAdmin, `${path}/invitations/${created.invitationId}/resend`);
    await db.withTransaction((tx) => tx.execute("UPDATE organizations SET status = 'suspended' WHERE public_id = ?", [orgId]));
    await answer(stranger, fresh.token, 'accept', { status: 410 });
    await db.withTransaction((tx) => tx.execute("UPDATE organizations SET status = 'approved' WHERE public_id = ?", [orgId]));
    await post(orgAdmin, `${path}/invitations/${created.invitationId}/revoke`);
  });

  await t.test('the seat limit stops new members and waiting invitations, not the people already in', async () => {
    const saved = await limits(3);
    assert.deepEqual([saved.seatLimit, saved.usage.seats.used], [3, 2]);
    const waiting = await invite(stranger.email);
    assert.equal((await invite(teacher.email, ['instructor'], { status: 409 })).code, 'SEAT_LIMIT_REACHED');
    await post(orgAdmin, `${path}/members`, { email: teacher.email, roles: ['instructor'], reason: 'Teaches' });
    assert.equal((await answer(stranger, waiting.token, 'accept', { status: 409 })).code, 'SEAT_LIMIT_REACHED');
    assert.equal(items(await get(orgAdmin, `${path}/members`)).length, 3);
    await limits(2);
    await get(guest, `${path}/profile`);
    await limits(null);
    assert.equal((await answer(stranger, waiting.token)).status, 'accepted');
  });

  await t.test('settings and the logo belong to the organization, within its storage', async () => {
    const saved = await put(orgAdmin, `${path}/settings`, { description: 'QA_TEST_ school', contactEmail: 'Hello@Example.invalid', websiteUrl: 'https://example.invalid' });
    assert.deepEqual([saved.description, saved.contactEmail], ['QA_TEST_ school', 'hello@example.invalid']);
    await put(orgAdmin, `${path}/settings`, { description: '', contactEmail: '', websiteUrl: 'javascript:alert(1)' }, { status: 422 });
    await put(guest, `${path}/settings`, { description: 'x', contactEmail: '', websiteUrl: '' }, { status: 403 });
    const picture = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#2a7a70' } }).png().toBuffer();
    const form = () => { const body = new FormData(); body.append('file', new Blob([picture]), 'logo.png'); return body; };
    const { logoFileId } = await post(orgAdmin, `${path}/logo`, form());
    assert.equal((await get(guest, `/files/${logoFileId}`, { raw: true })).status, 200);
    await get(otherAdmin, `/files/${logoFileId}`, { status: 404 });
    await post(guest, `${path}/logo`, form(), { status: 403 });
    assert.equal((await get(orgAdmin, `${path}/usage`)).storage.usedBytes > 0, true);
    await db.withTransaction((tx) => tx.execute('UPDATE organization_limits SET storage_limit_bytes = 1 WHERE organization_id = (SELECT id FROM organizations WHERE public_id = ?)', [orgId]));
    assert.equal((await post(orgAdmin, `${path}/logo`, form(), { status: 409 })).code, 'ORG_STORAGE_LIMIT_REACHED');
    assert.equal((await del(orgAdmin, `${path}/logo`)).logoFileId, null);
    await get(guest, `/files/${logoFileId}`, { status: 404 });
  });

  await t.test('a person can turn off optional notices only', async () => {
    const before = await get(guest, '/me/notifications/preferences');
    assert.equal(before.categories.every((item) => item.muted === false), true);
    const after = await put(guest, '/me/notifications/preferences', { muted: ['community_activity', 'community_activity'] });
    assert.deepEqual(after.categories.filter((item) => item.muted).map((item) => item.code), ['community_activity']);
    await put(guest, '/me/notifications/preferences', { muted: ['ORG_MEMBER_REMOVED'] }, { status: 422 });
    assert.deepEqual((await get(stranger, '/me/notifications/preferences')).categories.filter((item) => item.muted), []);
  });

  await t.test('an administrator exports and closes the organization, and a Platform Admin reopens it', async () => {
    const open = (who, extra = {}, options) => post(who, `${path}/close`, { confirmName: `QA_TEST_ Alpha ${journey.run}`, reason: 'Term is over', stepUpPassword: PASSWORD, ...extra }, options);
    const status = (next, options) => patch(admin, `/admin/orgs/${orgId}/status`, { status: next, reason: 'Asked to', stepUpPassword: PASSWORD }, options);
    await post(guest, `${path}/export`, { stepUpPassword: PASSWORD }, { status: 403 });
    await post(otherAdmin, `${path}/export`, { stepUpPassword: PASSWORD }, { status: [403, 404] });
    await post(orgAdmin, `${path}/export`, { stepUpPassword: 'wrong password 1' }, { status: 401 });
    const exported = await post(orgAdmin, `${path}/export`, { stepUpPassword: PASSWORD });
    assert.equal(exported.members.some((member) => member.email === guest.email && member.roles === 'learner'), true);
    assert.equal(JSON.stringify(exported).includes(otherAdmin.email), false);
    assert.equal(exported.notIncluded.includes('feedback'), true);

    await open(guest, {}, { status: 403 });
    assert.equal((await open(orgAdmin, { confirmName: 'Alpha' }, { status: 422 })).code, 'ORG_NAME_MISMATCH');
    await open(orgAdmin, { stepUpPassword: 'wrong password 1' }, { status: 401 });
    assert.equal((await get(guest, `${path}/profile`)).organizationId, orgId);
    const pending = await invite('qa-test-late@example.invalid');
    await open(orgAdmin);
    for (const who of [guest, orgAdmin]) await get(who, `${path}/profile`, { status: 403 });
    assert.equal(items(await get(guest, '/me/notifications')).some((notice) => notice.event === 'ORG_CLOSED'), true);
    const [[row]] = await db.withConnection((c) => c.execute('SELECT status FROM org_invitations WHERE public_id = ?', [pending.invitationId]));
    assert.equal(row.status, 'revoked');
    assert.equal(items(await get(admin, '/admin/orgs?status=closed&limit=100')).some((item) => item.organizationPublicId === orgId), true);
    await status('suspended', { status: 409 });
    await status('approved');
    assert.equal((await get(guest, `${path}/profile`)).organizationId, orgId);
    await open(orgAdmin);
  });

  await t.test('a closed organization is erased after its period and never before', async () => {
    const audit = createAuditWriter();
    const run = () => applyRetention({ dbGateway: db, auditWriter: audit, operatorRef: 'QA_TEST_ operator' });
    await run();
    const one = async (sql) => (await db.withConnection((c) => c.execute(sql, [orgId])))[0][0];
    assert.equal((await one('SELECT erased_at AS erasedAt FROM organizations WHERE public_id = ?')).erasedAt, null);
    await db.withTransaction((tx) => tx.execute('UPDATE organizations SET closed_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 91 DAY) WHERE public_id = ?', [orgId]));
    assert.equal((await db.withConnection(planRetention)).organizations.some((item) => item.publicId === orgId), true);
    await run();
    const gone = await one('SELECT erased_at AS erasedAt, description, contact_email AS email FROM organizations WHERE public_id = ?');
    assert.deepEqual([gone.erasedAt !== null, gone.description, gone.email], [true, null, null]);
    assert.equal((await one("SELECT COUNT(*) AS n FROM org_memberships om JOIN organizations o ON o.id = om.organization_id WHERE o.public_id = ? AND om.status = 'active'")).n, 0);
    assert.equal((await one("SELECT COUNT(*) AS n FROM org_invitations i JOIN organizations o ON o.id = i.organization_id WHERE o.public_id = ? AND i.email_normalized LIKE '%@%'")).n, 0);
    assert.equal((await patch(admin, `/admin/orgs/${orgId}/status`, { status: 'approved', reason: 'Too late', stepUpPassword: PASSWORD }, { status: 409 })).code, 'ORGANIZATION_ERASED');
    assert.equal((await get(otherAdmin, `/orgs/${otherId}/profile`)).organizationId, otherId);
  });
});
