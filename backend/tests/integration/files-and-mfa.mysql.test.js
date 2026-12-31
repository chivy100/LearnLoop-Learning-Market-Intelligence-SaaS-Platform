import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import sharp from 'sharp';
import { codeForStep, stepAt } from '../../src/modules/identity/mfa/totp.js';
import { integrationOptions, startJourney } from '../helpers/http-journey.js';

const PDF = Buffer.from(`%PDF-1.4\n${'1 0 obj<<>>endobj\n'.repeat(10)}trailer<<>>\n%%EOF\n`);
const fromBase32 = (text) => {
  const bits = [...text].map((char) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/gu).map((byte) => Number.parseInt(byte, 2)));
};

test('[GATED MYSQL INTEGRATION] files as evidence', integrationOptions, async (t) => {
  const journey = await startJourney(t, { env: { FILE_SCAN_MODE: 'accept_unscanned' } });
  const { get, post, del, join, db, PASSWORD, items, patch } = journey;
  const [admin, orgAdmin, teacher, learner, stranger] = [await join('f-admin'), await join('f-orgadmin'), await join('f-teacher'), await join('f-learner'), await join('f-stranger')];
  await journey.makePlatformAdmins(admin);
  const { orgId } = await journey.openClass({ admin, orgAdmin, teacher, learners: [learner] });
  const upload = (who, purpose, bytes, name, options) => { const form = new FormData(); form.append('file', new Blob([bytes]), name); return post(who, `/files/${purpose}`, form, options); };
  const photo = await sharp({ create: { width: 900, height: 700, channels: 3, background: '#336699' } }).withExif({ IFD0: { Copyright: 'QA_TEST_secret-place' } }).jpeg().toBuffer();

  await t.test('an image is redrawn without its hidden data; other content is refused whatever its name', async () => {
    const file = await upload(learner, 'avatar', photo, 'my photo.jpg');
    assert.deepEqual([file.mediaType, file.width, file.height, file.name, file.scanStatus], ['image/webp', 512, 512, 'my photo.webp', 'clean']);
    const answer = await get(learner, `/files/${file.fileId}`, { raw: true });
    assert.equal(answer.headers['content-type'], 'image/webp');
    assert.match(answer.headers['content-security-policy'], /default-src 'none'; sandbox/u);
    assert.equal(answer.bytes.includes('secret-place'), false);
    assert.equal((await sharp(answer.bytes).metadata()).exif, undefined);
    for (const [purpose, bytes, name] of [['evidence', Buffer.from('<script>alert(1)</script>'), 'a.png'], ['avatar', PDF, 'a.jpg'], ['post_document', photo, 'a.pdf'], ['evidence', Buffer.concat([photo.subarray(0, 40), Buffer.alloc(400)]), 'a.jpg']]) {
      assert.ok(['FILE_TYPE_NOT_ALLOWED', 'FILE_UNREADABLE'].includes((await upload(learner, purpose, bytes, name, { status: 422 })).code), name);
    }
    assert.equal((await upload(learner, 'evidence', Buffer.alloc(11 * 1024 * 1024, 1), 'big.pdf', { status: 413 })).code, 'FILE_TOO_LARGE');
    await upload(learner, 'answer_file', PDF, 'a.pdf', { status: 422 });
    await upload({ ...stranger, token: null }, 'avatar', photo, 'a.jpg', { status: 401 });
    await get(stranger, `/files/${file.fileId}`, { status: 404 });
    await del(stranger, `/files/${file.fileId}`, { status: 404 });
    await del(learner, `/files/${file.fileId}`);
    await get(learner, `/files/${file.fileId}`, { status: 404 });
  });

  await t.test('a reviewer opens the file only while the learner shares it', async () => {
    const [[skill]] = await db.withConnection((c) => c.execute("SELECT id FROM canonical_skills WHERE status = 'active' ORDER BY id LIMIT 1"));
    const mine = await post(learner, '/growth/skills', { canonicalSkillId: String(skill.id) });
    const base = `/growth/skills/${mine.id}/evidences`;
    const file = await upload(learner, 'evidence', PDF, 'Bài làm “cuối kỳ”.pdf');
    await post(learner, base, { title: 'Both', evidenceType: 'uploaded_file', fileId: file.fileId, evidenceUrl: 'https://example.com' }, { status: 422 });
    await post(learner, base, { title: 'None', evidenceType: 'uploaded_file' }, { status: 422 });
    const evidence = await post(learner, base, { title: 'My work', evidenceType: 'uploaded_file', fileId: file.fileId });
    assert.equal(evidence.file.fileId, file.fileId);
    assert.equal((await post(learner, base, { title: 'Twice', evidenceType: 'uploaded_file', fileId: file.fileId }, { status: 409 })).code, 'FILE_ALREADY_USED');
    const foreign = await upload(stranger, 'evidence', PDF, 'x.pdf');
    assert.equal((await post(learner, base, { title: 'Stolen', evidenceType: 'uploaded_file', fileId: foreign.fileId }, { status: 422 })).code, 'FILE_NOT_USABLE');
    await del(learner, `/files/${file.fileId}`, { status: 409 });
    await get(teacher, `/files/${file.fileId}`, { status: 404 });
    await post(learner, `${base}/${evidence.id}/share`, { orgId });
    const [waiting] = items(await get(teacher, `/orgs/${orgId}/evidence-reviews`));
    assert.equal(waiting.file.fileId, file.fileId);
    const download = await get(teacher, `/files/${file.fileId}`, { raw: true });
    assert.equal(download.status, 200);
    assert.ok(download.bytes.equals(PDF));
    assert.match(download.headers['content-disposition'], /^attachment;.*filename\*=UTF-8''B%C3%A0i/u);
    for (const other of [orgAdmin, stranger, admin]) await get(other, `/files/${file.fileId}`, { status: 404 });
    await journey.call(learner, 'DELETE', `${base}/${evidence.id}/share`, { orgId });
    await get(teacher, `/files/${file.fileId}`, { status: 404 });

    const better = await upload(learner, 'evidence', photo, 'better.jpg');
    await patch(learner, `${base}/${evidence.id}`, { evidenceUrl: 'https://example.com' }, { status: 422 });
    assert.equal((await patch(learner, `${base}/${evidence.id}`, { fileId: better.fileId })).file.fileId, better.fileId);
    await get(learner, `/files/${file.fileId}`, { status: 404 });
    await del(learner, `${base}/${evidence.id}`);
    await get(learner, `/files/${better.fileId}`, { status: 404 });
  });

  await t.test('closing the account closes its files', async () => {
    const file = await upload(stranger, 'cover', photo, 'cover.jpg');
    await post(stranger, '/users/me/delete-request', { confirmation: true, currentPassword: PASSWORD });
    const [[row]] = await db.withConnection((c) => c.execute('SELECT f.deleted_at AS deletedAt, u.status FROM stored_files f JOIN users u ON u.id = f.owner_user_id WHERE f.public_id = ?', [file.fileId]));
    assert.equal(row.status, 'disabled_pseudonymized');
    assert.ok(row.deletedAt);
  });
});

test('[GATED MYSQL INTEGRATION] two-step sign-in', integrationOptions, async (t) => {
  const journey = await startJourney(t, { env: { PLATFORM_MFA_MODE: 'required' } });
  const { get, post, join, db, PASSWORD, items, login } = journey;
  const signIn = (who) => post(who, '/auth/login', { email: who.email, password: PASSWORD });
  const code = (secret, shift = 0) => codeForStep(secret, stepAt(new Date()) + shift);
  /** Forgets which codes were used, so the test does not have to wait for the clock. */
  const forgetUsedSteps = () => db.withConnection((c) => c.execute('UPDATE user_mfa_factors SET last_used_step = NULL'));
  const enable = async (who) => {
    const { setupKey, otpauthUri } = await post(who, '/me/mfa/setup', { password: PASSWORD });
    assert.match(otpauthUri, /^otpauth:\/\/totp\/LearnLoop/u);
    const secret = fromBase32(setupKey);
    const { recoveryCodes } = await post(who, '/me/mfa/confirm', { code: code(secret) });
    assert.equal(new Set(recoveryCodes).size, 10);
    return { secret, recoveryCodes };
  };
  const learner = await join('m-learner');
  const admin = await join('m-admin');
  await journey.makePlatformAdmins(admin);

  await t.test('sign-in asks for a code, a code works once, and a recovery code works once', async () => {
    await post(learner, '/me/mfa/setup', { password: 'not the password' }, { status: 401 });
    const { secret, recoveryCodes } = await enable(learner);
    const [stored] = (await db.withConnection((c) => c.execute('SELECT f.secret_encrypted AS sealed FROM user_mfa_factors f JOIN users u ON u.id = f.user_id WHERE u.public_id = ?', [learner.publicId])))[0];
    assert.equal(stored.sealed.includes(secret), false, 'the secret is not stored as it is');
    learner.cookie = null;
    const asked = await signIn(learner);
    assert.deepEqual([asked.mfaRequired, asked.accessToken, learner.cookie], [true, undefined, null], 'no session before the code');
    assert.equal((await post(learner, '/auth/login/mfa', { challengeToken: asked.challengeToken, code: code(secret) }, { status: 401 })).code, 'MFA_CODE_INVALID', 'the code used to turn it on is spent');
    const done = await post(learner, '/auth/login/mfa', { challengeToken: asked.challengeToken, code: code(secret, 1) });
    assert.ok(done.accessToken && learner.cookie);
    learner.token = done.accessToken;
    assert.equal((await post(learner, '/auth/login/mfa', { challengeToken: asked.challengeToken, code: recoveryCodes[0] }, { status: 401 })).code, 'MFA_CHALLENGE_EXPIRED');
    const again = await signIn(learner);
    await post(learner, '/auth/login/mfa', { challengeToken: again.challengeToken, code: recoveryCodes[0].toLowerCase() });
    const third = await signIn(learner);
    await post(learner, '/auth/login/mfa', { challengeToken: third.challengeToken, code: recoveryCodes[0] }, { status: 401 });
    assert.equal((await get(learner, '/me/mfa')).recoveryCodesLeft, 9);
    assert.ok(items(await get(learner, '/me/notifications')).some((notice) => notice.event === 'ACCOUNT_MFA_CHANGED' && notice.params.status === 'recovery_used'));
  });

  await t.test('guessing codes is stopped even across new sign-ins', async () => {
    const guesser = await join('m-guesser');
    await enable(guesser);
    let refused = 0;
    for (let round = 0; round < 2; round += 1) {
      const { challengeToken } = await signIn(guesser);
      for (let guess = 0; guess < 6; guess += 1) {
        const error = await post(guesser, '/auth/login/mfa', { challengeToken, code: '000000' }, { status: 401 });
        if (error.code === 'MFA_CODE_INVALID') refused += 1;
      }
    }
    assert.equal(refused, 8, 'the fifth wrong code ends each sign-in');
    await post(guesser, '/auth/login', { email: guesser.email, password: PASSWORD }, { status: 429 });
  });

  await t.test('platform administration opens only after the second step is on, and cannot be left without it', async () => {
    assert.equal((await get(admin, '/admin/users', { status: 403 })).code, 'MFA_ENROLLMENT_REQUIRED');
    assert.equal((await get(admin, '/me/mfa')).required, true);
    await get(admin, '/me/contexts');
    const { secret } = await enable(admin);
    await get(admin, '/admin/users');
    await forgetUsedSteps();
    assert.equal((await post(admin, '/me/mfa/disable', { password: PASSWORD, code: code(secret) }, { status: 409 })).code, 'MFA_REQUIRED_FOR_ROLE');
    await post(admin, `/admin/users/${admin.publicId}/mfa-reset`, { reason: 'Lost phone', stepUpPassword: PASSWORD }, { status: 409 });
    await post(admin, `/admin/users/${learner.publicId}/mfa-reset`, { reason: 'Lost phone', stepUpPassword: 'wrong' }, { status: 401 });
    await post(admin, `/admin/users/${learner.publicId}/mfa-reset`, { reason: 'Lost phone, checked by video call', stepUpPassword: PASSWORD });
    await get(learner, '/me/contexts', { status: 401 });
    await login(learner);
    const { secret: renewed } = await enable(learner);
    await forgetUsedSteps();
    await post(learner, '/me/mfa/disable', { password: PASSWORD, code: code(renewed) });
    assert.equal((await get(learner, '/me/mfa')).enabled, false);
    const [codes] = await db.withConnection((c) => c.execute("SELECT action_code AS code FROM audit_logs WHERE target_ref = ? AND action_code LIKE '%MFA%'", [learner.publicId]));
    assert.deepEqual([...new Set(codes.map((row) => row.code))].sort(), ['ACCOUNT_MFA_RESET', 'AUTH_MFA_DISABLED', 'AUTH_MFA_ENABLED', 'AUTH_MFA_RECOVERY_USED']);
  });
});
