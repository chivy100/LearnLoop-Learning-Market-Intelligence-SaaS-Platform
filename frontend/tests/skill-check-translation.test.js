import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { localizeQuiz } from '../src/i18n/content.vi.js';

test('every sentence of every self-check has a Vietnamese translation', () => {
  // The quizzes LearnLoop ships are inserted by this migration.
  const sql = readFileSync(new URL('../../db/migrations/032_assessments.sql', import.meta.url), 'utf8');
  const quizzes = [...sql.matchAll(/NULL, '((?:[^']|'')*)', '[a-z-]+', 1, 'published', '((?:[^']|'')*)', 0\)/gu)].map(([, title, content]) => ({ title: title.replaceAll("''", "'"), ...JSON.parse(content.replaceAll("''", "'").replaceAll('\\\\', '\\')) }));
  assert.equal(quizzes.length, 6);
  const sentences = quizzes.flatMap((quiz) => [quiz.title, ...quiz.items.flatMap((item) => [item.prompt, item.explanation, ...item.options.map((option) => option.text)])]);
  // Column types and pieces of code are written the same way in both languages.
  const code = new Set(['DATE', 'HAVING', 'WHERE', 'ORDER BY', 'LIMIT', 'column IS NULL', 'column = NULL', 'column == ""', 'column = 0', '0 === "0"', 'null === undefined', '0 == "0"', 'NaN === NaN']);
  const missing = sentences.filter((sentence) => !code.has(sentence) && localizeQuiz(sentence, 'vi') === sentence);
  assert.deepEqual(missing, []);
  assert.equal(localizeQuiz(sentences[0], 'en'), sentences[0]);
});
