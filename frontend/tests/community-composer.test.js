import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRichText, plainText, prefixLines, wrapSelection } from '../src/features/community/rich-text.js';
import { attachmentsOf, fromDraft, hasContent, postContent, splitTags, tagProblem, EMPTY_POST } from '../src/features/community/post-draft.js';
import { interestProblem, profilePayload, splitInterests } from '../src/features/growth/profile-model.js';

const types = (tokens) => tokens.map((token) => token.type);

test('posts understand bold, italic, code, links and lists', () => {
  const [paragraph, bullets, numbers, code] = parseRichText('A **bold** and *it* with `x*y` see https://example.com/a.\n- one\n- two\n1. first\n```\n<script>\n```');
  assert.deepEqual(types(paragraph.lines[0]), ['text', 'bold', 'text', 'italic', 'text', 'code', 'text', 'link', 'text']);
  assert.equal(paragraph.lines[0][7].href, 'https://example.com/a');
  assert.deepEqual([bullets.type, bullets.items.length, numbers.type, numbers.items.length], ['bullets', 2, 'numbers', 1]);
  assert.deepEqual(code, { type: 'code', value: '<script>' });
});

test('markup and other addresses stay plain text', () => {
  const [paragraph] = parseRichText('<img onerror=alert(1)> javascript:alert(1) 2 * 3 * 4');
  assert.deepEqual(types(paragraph.lines[0]), ['text']);
  assert.equal(parseRichText('').length, 0);
  assert.equal(plainText('A **bold** `x`\n- one\n\nhttps://example.com.'), 'A bold x one https://example.com.');
});

test('the toolbar wraps the selection or a sample, and marks whole lines', () => {
  assert.deepEqual(wrapSelection('hi there', 3, 8, '**', '**', 'x'), { value: 'hi **there**', start: 5, end: 10 });
  assert.equal(wrapSelection('', 0, 0, '*', '*', 'chữ').value, '*chữ*');
  assert.equal(prefixLines('one\ntwo', 1, 6, '- ').value, '- one\n- two');
});

test('tags are read from one line, without repeats, and limited as the server limits them', () => {
  assert.deepEqual(splitTags(' #React,  sql ,SQL,,'), ['React', 'SQL']);
  assert.equal(tagProblem(['a', 'b', 'c', 'd', 'e', 'f']), 'count');
  assert.equal(tagProblem(['x'.repeat(31)]), 'word');
  assert.equal(tagProblem(['<b>']), 'word');
  assert.equal(tagProblem(['Node.js', 'C#', 'C++']), null);
});

test('a draft comes back as the composer holds it, and only image descriptions are sent', () => {
  const post = fromDraft({ title: 'T', body: 'B', tags: ['a', 'b'], files: [{ fileId: '1', mediaType: 'image/webp', alt: ' A chart ' }, { fileId: '2', mediaType: 'application/pdf', alt: null }] });
  assert.equal(post.tags, 'a, b');
  assert.deepEqual(attachmentsOf(post.files), [{ fileId: '1', alt: 'A chart' }, { fileId: '2', alt: '' }]);
  assert.deepEqual(postContent(post).tags, ['a', 'b']);
  assert.equal(hasContent(EMPTY_POST), false);
});

test('the profile form sends a picture only when it was changed', () => {
  const shown = () => 'private';
  const form = { headline: '', interests: 'API, api , SQL', languages: '' };
  const payload = profilePayload(form, shown, ['bioVisibility']);
  assert.deepEqual([payload.headline, payload.interests, payload.bioVisibility], [null, ['API', 'api', 'SQL'], 'private']);
  assert.equal('avatarFileId' in payload, false);
  assert.equal(profilePayload({ ...form, avatar: null }, shown, []).avatarFileId, null);
  assert.equal(profilePayload({ ...form, cover: { fileId: 'c' } }, shown, []).coverFileId, 'c');
  assert.equal(interestProblem(splitInterests(Array.from({ length: 11 }, (_, index) => `i${index}`).join(','))), true);
});
