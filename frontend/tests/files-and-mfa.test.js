import assert from 'node:assert/strict';
import test from 'node:test';
import axios from 'axios';
import { FILE_RULES } from '../src/api/files.js';
import { createMockAdapter } from '../src/api/mock-adapter.js';
import { buildSkillEvidencePayload } from '../src/api/skill-evidence-model.js';
import { fileProblem } from '../src/components/ui/file-rules.js';

test('a file is checked for its kind and size before it is sent', () => {
  assert.equal(fileProblem({ type: 'image/png', size: 10 }, ['image', 'pdf']), null);
  assert.match(fileProblem({ type: 'image/svg+xml', size: 10 }, ['image']), /JPEG/u);
  assert.match(fileProblem({ type: 'application/pdf', size: FILE_RULES.pdf.maxBytes + 1 }, ['image', 'pdf']), /10 MB/u);
  assert.equal(fileProblem({ type: 'application/pdf', size: FILE_RULES.pdf.maxBytes }, ['pdf']), null);
});

test('evidence is either a file or a link, never both', () => {
  const base = { userSkillId: 'skill-1', title: 'Báo cáo', evidenceUrl: 'https://example.test/a' };
  const asFile = buildSkillEvidencePayload({ ...base, evidenceType: 'uploaded_file', file: { fileId: 'f-1' } });
  assert.equal(asFile.payload.fileId, 'f-1');
  assert.equal('evidenceUrl' in asFile.payload, false);
  assert.ok(buildSkillEvidencePayload({ ...base, evidenceType: 'uploaded_file' }).errors.file);
  assert.equal('fileId' in buildSkillEvidencePayload({ ...base, evidenceType: 'portfolio', file: { fileId: 'f-1' } }).payload, false);
});

test('the sample data accepts an uploaded evidence file', async () => {
  const client = axios.create({ baseURL: '/api/v1', adapter: createMockAdapter(axios) });
  await client.post('/auth/login', { email: 'learner@example.test', password: 'QA_TEST_sample_password' });
  const form = new FormData();
  form.append('file', new File(['%PDF-1.7'], 'bao-cao.pdf', { type: 'application/pdf' }));
  const { data: { data: file } } = await client.post('/files/evidence', form);
  assert.equal(file.name, 'bao-cao.pdf');
  assert.equal(file.mediaType, 'application/pdf');
});
